/**
 * Critic 3 (saving and the player shell): held-out tests the builders never saw. Each states what SHOULD happen for
 * the owner or the player; a failure is a bug.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, dragCells, openTab } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** The kinds of these cells of the first floor of the saved project (null: not saved). */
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

/** Keep one store of browser storage busy (a slow disk) until release(). */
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
const at = (page: Page, cells: [number, number][]) => page.evaluate((cells) => cells.map(([x, y]) => window.sfm.getCell(x, y)?.kind ?? '?'), cells);

// ------------------------------------------------------------------ 1. an AI request, and the other tab's save opened meanwhile

test('1. an AI request waits; the other tab’s save is opened ("Open the other copy"); the request fails: the other tab’s room stays on screen and in storage', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Held out reload', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { aiDone: Promise<string>; finishAi: () => void };
    w.aiDone = window.sfm
      .batch('AI: a room, then wait', async () => {
        window.sfm.createRoom(2, 2, 6, 6);
        await new Promise<void>((r) => (w.finishAi = r));
        throw new Error('the AI got something wrong');
      })
      .catch((e: Error) => e.message);
  });
  expect(await other.evaluate(async () => (window.sfm.createRoom(20, 2, 6, 6), window.sfm.save()))).toBe(true);
  await other.close();
  await page.bringToFront();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('confirm-dialog')).toContainText('saved in another tab or window');
  await page.getByTestId('confirm-alt').click(); // Open the other copy (drop mine)
  await expect.poll(() => at(page, [[20, 2]])).toEqual(['wall']);
  await page.evaluate(() => (window as unknown as { finishAi: () => void }).finishAi());
  expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('the AI got something wrong');
  expect(
    await at(page, [
      [20, 2],
      [2, 2],
    ]),
    'on screen after the request failed',
  ).toEqual(['wall', 'empty']);
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  const asked = await page.getByTestId('confirm-dialog').isVisible();
  const stored = await storedKinds(page, id, [[20, 2]]);
  expect(stored![0] === 'wall' || asked, 'the other tab’s saved room was written over with no question').toBe(true);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 2. two tabs saving at the same moment

test('2. two tabs with the project open save at the same moment (a script in each, as two AI helpers would): a tab told "saved" always has its room in storage', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  await home(page);
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByTestId('home').or(b.getByTestId('editor'))).toBeVisible();
  const lost: string[] = [];
  for (let round = 0; round < 6; round++) {
    const id = await page.evaluate(async (round) => {
      await window.sfm.newProject(`At once ${round}`, 'empty');
      return window.sfm.getProject()!.id;
    }, round);
    await b.reload(); // opens the last project: this one
    await expect.poll(() => b.evaluate(() => window.sfm?.getProject()?.id), { timeout: 20_000 }).toBe(id);
    for (const p of [page, b])
      await p.evaluate(() => {
        const w = window as unknown as { go?: BroadcastChannel; saved?: Promise<boolean> };
        w.go?.close();
        w.go = new BroadcastChannel('critic3-ss-heldout-go');
        w.go.onmessage = () => (w.saved = window.sfm.save());
      });
    await page.evaluate(() => window.sfm.createRoom(2, 2, 6, 6));
    await b.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
    await page.evaluate(() => {
      const c = new BroadcastChannel('critic3-ss-heldout-go');
      c.postMessage('now');
      c.close();
    });
    const ok: boolean[] = [];
    for (const p of [page, b]) {
      await expect.poll(() => p.evaluate(() => !!(window as unknown as { saved?: Promise<boolean> }).saved)).toBe(true);
      ok.push(await p.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved));
    }
    const stored = await storedKinds(page, id, [
      [2, 2],
      [20, 2],
    ]);
    // A tab told "saved" whose room is not in storage lost it (it is not even marked unsaved any more).
    if (ok[0] && stored![0] !== 'wall') lost.push(`round ${round}: this tab's room`);
    if (ok[1] && stored![1] !== 'wall') lost.push(`round ${round}: the other tab's room`);
    for (const p of [page, b]) if (await p.getByTestId('confirm-dialog').isVisible()) await p.keyboard.press('Escape');
  }
  expect(lost).toEqual([]);
});

// ------------------------------------------------------------------ 3. a picture too big that hides its size from a quick look

test('3. a JPEG 8193 pixels wide with two fill bytes (0xFF, allowed by the JPEG standard) before its frame header is refused before it is decoded, with its size: library and studio sheet', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const b64 = await page.evaluate(async () => {
    await window.sfm.newProject('Hidden size', 'empty');
    const c = document.createElement('canvas');
    c.width = 8193;
    c.height = 8;
    c.getContext('2d')!.fillRect(0, 0, 10, 8);
    const b = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/jpeg', 0.5))).arrayBuffer());
    let sof = -1;
    for (let p = 2; p + 3 < b.length; ) {
      if (b[p] !== 0xff) break;
      if (b[p + 1] === 0xc0 || b[p + 1] === 0xc2) {
        sof = p;
        break;
      }
      p += 2 + ((b[p + 2] << 8) | b[p + 3]);
    }
    if (sof < 0) return '';
    const out = new Uint8Array(b.length + 2);
    out.set(b.subarray(0, sof), 0);
    out.set([0xff, 0xff], sof); // fill bytes before a marker (JPEG B.1.1.2)
    out.set(b.subarray(sof), sof + 2);
    let bin = '';
    for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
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
  await (await chooser).setFiles({ name: 'Panorama.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
  await expect(page.getByTestId('notice-dialog')).toBeVisible({ timeout: 20_000 });
  const library = await page.getByTestId('notice-dialog').innerText();
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  const sheet = await page.evaluate(
    (b64) =>
      window.studio.openSheet(`data:image/jpeg;base64,${b64}`).then(
        () => 'opened',
        (e: Error) => e.message,
      ),
    b64,
  );
  const decoded = await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded);
  console.log(JSON.stringify({ library, sheet, decoded }));
  expect(decoded.filter((w) => w > 8192), 'decoded at full size before being refused').toEqual([]);
  expect(library).toContain('8193');
  expect(sheet).toContain('8193');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 4. the copy window finishing after the owner moved on

test('4. "Copy from another project" on a slow disk, closed with Esc while it works; the owner starts a drawing: the copy finishing never closes the drawing', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Source of bricks', 'empty');
    await sfm.addArt('Blue bricks', 'texture', Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#3050c0')), 'wall');
    await sfm.save();
    await sfm.newProject('Wants bricks', 'empty');
    await sfm.save();
  });
  await openTab(page, 'library');
  await page.getByTestId('lib-copy-from').click();
  await page.locator('[data-testid^="copy-asset-"]').first().check();
  await holdStore(page, 'files');
  await page.getByTestId('copy-assets-go').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('copy-assets')).toHaveCount(0);
  await page.getByTestId('lib-new-sprite').click();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await page.getByTestId('pa-name').fill('My hero');
  const box = (await page.getByTestId('pa-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await release(page);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.map((a) => a.name))).toContain('Blue bricks');
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('pixel-art'), 'the drawing window, with its unsaved drawing').toBeVisible();
  await expect(page.getByTestId('pa-name')).toHaveValue('My hero');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 5. SAV-3 / SAV-10: every way to undo and redo afterwards

test('5. an AI request saves on a slow disk and waits; the owner draws; another script’s plain batch runs; the request fails: undo and redo every way never bring its room back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Every way', 'empty');
    window.sfm.setTool('room');
    return window.sfm.getProject()!.id;
  });
  await holdStore(page, 'meta');
  await page.evaluate(() => {
    const w = window as unknown as { aiDone: Promise<string>; finishAi: () => void; saved: unknown };
    w.aiDone = window.sfm
      .batch('AI: room, save, wait', async () => {
        window.sfm.createRoom(40, 2, 6, 6);
        w.saved = await window.sfm.save();
        await new Promise<void>((r) => (w.finishAi = r));
        throw new Error('the AI got something wrong');
      })
      .catch((e: Error) => e.message);
  });
  await dragCells(page, [20, 14], [27, 20]); // the owner draws while the save waits
  await page.evaluate(() => window.sfm.batch('Script: plain room', () => window.sfm.createRoom(2, 20, 6, 6)));
  await release(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { saved: unknown }).saved)).toBe(true);
  await page.evaluate(() => (window as unknown as { finishAi: () => void }).finishAi());
  expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('the AI got something wrong');
  const cells: [number, number][] = [
    [40, 2],
    [20, 14],
    [2, 20],
  ];
  const seen: string[] = [(await at(page, cells)).join(' ')];
  const steps: [string, () => Promise<void>][] = [
    ['Ctrl+Z', () => page.keyboard.press('Control+z')],
    ['Undo button', () => page.getByTestId('undo-button').click()],
    ['Ctrl+Shift+Z', () => page.keyboard.press('Control+Shift+z')],
    ['Redo button', () => page.getByTestId('redo-button').click()],
    ['Ctrl+Z', () => page.keyboard.press('Control+z')],
    ['Ctrl+Y', () => page.keyboard.press('Control+y')],
  ];
  for (const [, step] of steps) {
    await step();
    seen.push((await at(page, cells)).join(' '));
  }
  expect(seen).toEqual([
    'empty wall wall',
    'empty wall empty', // Ctrl+Z: the plain batch's room
    'empty empty empty', // Undo button: the owner's room
    'empty wall empty', // Ctrl+Shift+Z
    'empty wall wall', // Redo button
    'empty wall empty',
    'empty wall wall',
  ]);
  // Saving now stores what is on screen: the failed request's room (saved while it ran) is gone from storage too.
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await storedKinds(page, id, cells)).toEqual(['empty', 'wall', 'wall']);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 6. GEN-2: a fresh profile, scripts while storage opens

test('6. a fresh browser profile still opening its storage: listProjects, importBackup, then save and backupFile all work, with no "not available"', async ({ browser }) => {
  test.setTimeout(150_000);
  // A backup file, made in another profile.
  const maker = await browser.newContext();
  const m = await maker.newPage();
  await home(m);
  const file = await m.evaluate(async () => {
    await window.sfm.newProject('Brought from home', 'empty');
    window.sfm.createRoom(2, 2, 6, 6);
    return (await window.sfm.backupFile()).base64;
  });
  await maker.close();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    const was = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
    Object.defineProperty(IDBOpenDBRequest.prototype, 'onsuccess', {
      configurable: true,
      get() {
        return was.get!.call(this);
      },
      set(fn: ((ev: Event) => void) | null) {
        was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), 2500)));
      },
    });
  });
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await expect(page.getByText('Opening browser storage…')).toBeVisible();
  const r = await page.evaluate(async (file) => {
    const sfm = window.sfm;
    const out: Record<string, unknown> = { early: sfm.listProjects().length };
    try {
      const id = await sfm.importBackup(file);
      out.imported = !!id;
      out.open = sfm.getProject()?.name;
      out.room = sfm.getCell(2, 2)?.kind;
      sfm.createRoom(20, 2, 6, 6);
      out.saved = await sfm.save();
      out.backup = (await sfm.backupFile()).bytes > 0;
      out.listed = sfm.listProjects().map((p) => p.name);
    } catch (e) {
      out.error = (e as Error).message;
    }
    out.lastError = sfm.lastError();
    return out;
  }, file);
  console.log(JSON.stringify(r));
  expect(r).toMatchObject({ imported: true, open: 'Brought from home', room: 'wall', saved: true, backup: true, listed: ['Brought from home'] });
  expect(errors.filter((e) => /not available/i.test(e))).toEqual([]);
  await ctx.close();
});

// ------------------------------------------------------------------ 7. SAV-29: the studio's sheet PNG, too big

test('7. a sprite sheet PNG 8193 × 4 opened in the Animation studio (Open a file…, and window.studio.openSheet) is refused with its size, never "could not be read", and is not decoded', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await home(page);
  const b64 = await page.evaluate(async () => {
    await window.sfm.newProject('Wide sheet', 'empty');
    const c = document.createElement('canvas');
    c.width = 8193;
    c.height = 4;
    c.getContext('2d')!.fillRect(0, 0, 4, 4);
    const b = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'))).arrayBuffer());
    let bin = '';
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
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
  await openTab(page, 'library');
  await page.getByTestId('lib-new-animation').click();
  await expect(page.getByTestId('st-start')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('st-open').click();
  await (
    await chooser
  ).setFiles([
    { name: 'Walk.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') },
    { name: 'Walk.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ frameW: 4, frameH: 4, animations: [{ name: 'walk', frames: [0, 1], fps: 8, loop: true }] })) },
  ]);
  await expect(page.getByText('8193 × 4').first()).toBeVisible({ timeout: 15_000 });
  const shown = await page.evaluate(() => [...document.querySelectorAll('.toast, [role="alert"], [data-testid="notice-dialog"]')].map((e) => e.textContent ?? '').join(' | '));
  await expect(page.getByTestId('st-start')).toBeVisible(); // nothing was opened
  const api = await page.evaluate(
    (b64) =>
      window.studio.openSheet(`data:image/png;base64,${b64}`).then(
        () => 'opened',
        (e: Error) => e.message,
      ),
    b64,
  );
  const decoded = await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded);
  console.log(JSON.stringify({ shown, api, decoded }));
  expect(shown).not.toMatch(/could not be read/i);
  expect(api).toContain('8193 × 4');
  expect(decoded.filter((w) => w > 8192)).toEqual([]);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 8. SH-25: a controller in a cutscene that can be skipped

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Held-out Pad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.play.touch', 'off');
  });
}
async function tap(page: Page, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [button, on] as const,
    );
  await set(true);
  await page.waitForTimeout(180);
  await set(false);
  await page.waitForTimeout(250);
}

test('8. controller only, a cutscene that can be skipped with a three-line conversation: each A goes one line (as Enter does), the cutscene goes on after it, and B then skips the rest', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('A goes one line', 'empty');
    sfm.createRoom(4, 4, 26, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(28, 8, 'exit');
    const t = sfm.addDialogue('Three', { skippable: true });
    for (const text of ['First line.', 'Second line.', 'Third line.']) sfm.addLine(t, text, { voiced: false });
    const cut = sfm.story.addCutscene('Talk', [{ do: 'dialogue', id: t }, { do: 'text', text: 'After the talk', seconds: 30 }] as never, true);
    sfm.story.addEvent('Talk', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.2);
    p.holdTime(false);
  });
  await expect(page.getByTestId('cutscene')).toBeVisible();
  const lines: (string | null)[] = [];
  const line = () => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
  for (let i = 0; i < 3; i++) {
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
    lines.push(await line());
    await tap(page, 0); // A
  }
  await page.waitForTimeout(300);
  const afterTalk = { dialogue: await page.getByTestId('dialogue').count(), cutscene: await page.getByTestId('cutscene').count() };
  await tap(page, 1); // B
  await page.waitForTimeout(400);
  const end = {
    cutscene: await page.getByTestId('cutscene').count(),
    menu: await page.getByTestId('play-menu').count(),
    paused: await page.evaluate(() => window.sfm.play.state()!.paused),
  };
  console.log(JSON.stringify({ lines, afterTalk, end }));
  expect(lines).toEqual(['First line.', 'Second line.', 'Third line.']);
  expect(afterTalk).toEqual({ dialogue: 0, cutscene: 1 });
  expect(end).toEqual({ cutscene: 0, menu: 0, paused: false });
  expect(errors).toEqual([]);
});
