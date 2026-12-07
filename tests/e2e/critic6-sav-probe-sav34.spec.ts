/**
 * Critic 6 (saving) probes for SAV-34 (a slow picture import never replaces or closes a window that is not its own) and
 * SAV-35 (a signing key write and a save both done: not left "unsaved"), with SAV-3's "calls answer busy while Recover asks".
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';
import { collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-sav/shots';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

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

/** Pictures named "Slow…" take `ms` to read. */
async function slowPhotos(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name.startsWith('Slow')) await new Promise((r) => setTimeout(r, ms));
      return (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
    };
  }, ms);
}

async function importSlowPhoto(page: Page, name = 'Slow photo.png'): Promise<void> {
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: pngOf(64, 64) });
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

async function secondTab(context: BrowserContext, id: string): Promise<Page> {
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  return other;
}

test('S1. a slow picture finishes while the recovery question shows: its notice goes over the question; do AI calls still answer busy?', async ({ page, context }) => {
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
  await slowPhotos(page, 4000);
  await importSlowPhoto(page);
  await page.evaluate((y) => window.sfm.openProject(y), y);
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  const whileAsked = await page.evaluate(() => ({ r: window.sfm.createRoom(30, 30, 6, 6), err: window.sfm.lastError()?.code ?? null }));
  await expect(page.getByTestId('notice-dialog')).toBeVisible({ timeout: 10_000 });
  const underNotice = await page.evaluate(async () => {
    const r = window.sfm.createRoom(30, 30, 6, 6);
    const err = window.sfm.lastError()?.code ?? null;
    const b = await Promise.resolve(window.sfm.batch('AI: retry', () => window.sfm.createRoom(40, 2, 6, 6))).then(
      (v) => `ok ${v}`,
      (e: Error) => `error ${e.message.slice(0, 60)}`,
    );
    return { r, err, b, cells: [window.sfm.getCell(30, 30)?.kind, window.sfm.getCell(40, 2)?.kind], undo: window.sfm.history().undo };
  });
  await page.screenshot({ path: `${SHOTS}/s1-notice-over-recover.png` });
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await page.getByTestId('recover-accept').click();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ cells: [window.sfm.getCell(30, 30)?.kind, window.sfm.getCell(40, 2)?.kind, window.sfm.getCell(4, 3)?.kind], undo: window.sfm.history().undo }));
  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() => [window.sfm.getCell(30, 30)?.kind, window.sfm.getCell(40, 2)?.kind, window.sfm.getCell(4, 3)?.kind]);
  console.log(JSON.stringify({ whileAsked, underNotice, after, undone }, null, 1));
  expect(whileAsked.err).toBe('busy');
  expect(underNotice.err, 'an AI call while the recovery question is still waiting (under the notice)').toBe('busy');
  expect(errors).toEqual([]);
});

test('S2. a slow picture finishes while the owner sets up Adjust texture: that window stays, with what was set, and the owner is told', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Adjust', 'empty'));
  await slowPhotos(page, 3000);
  await importSlowPhoto(page);
  await page.getByTestId('lib-adjust').click();
  await expect(page.getByTestId('adjust-texture')).toBeVisible();
  const inputs = page.getByTestId('adjust-texture').locator('input[type="range"]');
  const n = await inputs.count();
  if (n) await inputs.first().fill('40');
  const set = n ? await inputs.first().inputValue() : null;
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/s2-adjust-texture-after-slow-import.png` });
  const told = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : '';
  if (told) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  const still = await page.getByTestId('adjust-texture').count();
  const value = still && n ? await inputs.first().inputValue() : null;
  const pixel = await page.getByTestId('pixel-art').count();
  console.log(JSON.stringify({ n, set, told, still, value, pixel }));
  expect(still, 'Adjust texture still open').toBe(1);
  expect(value).toBe(set);
  expect(told).toContain('was not opened');
  expect(errors).toEqual([]);
});

test('S3. two slow pictures in a row: the first opens its window; the second never replaces it', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Two', 'empty'));
  await slowPhotos(page, 2000);
  await importSlowPhoto(page, 'Slow one.png');
  await page.waitForTimeout(300);
  await importSlowPhoto(page, 'Slow two.png').catch(() => {});
  await page.waitForTimeout(2500);
  const first = (await page.getByTestId('pixel-art').count()) ? await page.getByTestId('pa-name').inputValue() : null;
  if (first) await page.getByTestId('pa-name').fill('Kept name');
  await page.waitForTimeout(3000);
  const told = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : '';
  if (told) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  const name = (await page.getByTestId('pixel-art').count()) ? await page.getByTestId('pa-name').inputValue() : null;
  console.log(JSON.stringify({ first, told, name }));
  if (first) expect(name).toBe('Kept name');
  expect(errors).toEqual([]);
});

test('S4. a slow picture finishes while a playtest runs: what happens?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Playing', 'empty');
    window.sfm.createRoom(4, 4, 12, 8);
    window.sfm.placePlayerStart(6, 7, 0);
    window.sfm.placeThing(13, 7, 'exit');
  });
  await slowPhotos(page, 2500);
  await importSlowPhoto(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.waitForTimeout(3500);
  const state = await page.evaluate(() => ({ playing: !!window.sfm.play.state(), pixel: !!document.querySelector('[data-testid="pixel-art"]'), notice: !!document.querySelector('[data-testid="notice-dialog"]') }));
  await page.screenshot({ path: `${SHOTS}/s4-slow-picture-during-playtest.png` });
  console.log(JSON.stringify(state));
  expect(errors).toEqual([]);
});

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

const storedKey = (page: Page, id: string) =>
  page.evaluate(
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

for (const order of ['key first, then Ctrl+S', 'key while an AI request waits, which then fails'] as const)
  test(`K. SAV-35 (${order}): when the key write and the save are done, nothing is left "unsaved" and both are stored`, async ({ page }) => {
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
    if (order === 'key first, then Ctrl+S') await page.evaluate(() => window.sfm.createRoom(30, 2, 6, 6));
    else
      await page.evaluate(() => {
        const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
        w.done = window.sfm
          .batch('AI: request', async () => {
            window.sfm.createRoom(40, 20, 6, 6);
            const ok = await new Promise<boolean>((r) => (w.finish = r));
            if (!ok) throw new Error('the AI got something wrong');
            return 'ok';
          })
          .catch((e: Error) => `error: ${e.message}`);
      });
    await page.getByTestId('export-button').click();
    await page.getByTestId('export-platform-android').click();
    await holdDisk(page);
    await page.getByTestId('export-go').click();
    await page.waitForTimeout(1500);
    if (order === 'key first, then Ctrl+S') await page.keyboard.press('Control+s');
    await page.waitForTimeout(500);
    await releaseDisk(page);
    await expect(page.locator('.toast', { hasText: 'Phone.apk' }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    let said = '';
    if (order !== 'key first, then Ctrl+S') {
      said = await page.evaluate(async () => {
        (window as unknown as { finish: (ok: boolean) => void }).finish(false);
        return (window as unknown as { done: Promise<string> }).done;
      });
      await page.waitForTimeout(500);
    }
    const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
    const dirty = await page.evaluate(() => window.sfm.isDirty());
    const st = await storedKey(page, id);
    const open = await page.evaluate(() => ({ key: !!window.sfm.getProject()!.settings.export.signingKey, ai: window.sfm.getCell(40, 20)?.kind }));
    console.log(JSON.stringify({ order, said, asked, dirty, st, open }));
    expect(asked).toBe(false);
    expect(dirty, 'left marked unsaved').toBe(false);
    expect(st.key).toBe(true);
    if (order === 'key first, then Ctrl+S') expect(st.room).toBe('wall');
    else expect(open).toEqual({ key: true, ai: 'empty' });
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });

test('S5. Animation studio: a slow picture chosen with "Picture…" finishes after the owner closed that drawing and started a new one: does it land in the new drawing?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Studio', 'empty'));
  await slowPhotos(page, 4000);
  await openTab(page, 'library');
  await page.getByTestId('lib-new-animation').click();
  await expect(page.getByTestId('studio')).toBeVisible();
  await page.getByTestId('st-begin').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('st-import-image').click();
  await (await chooser).setFiles({ name: 'Slow photo.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  // The owner changes their mind: closes this drawing and starts another, and draws in it.
  await page.keyboard.press('Escape');
  if (await page.getByTestId('st-discard').count()) await page.getByTestId('st-discard').click();
  await expect(page.getByTestId('studio')).toHaveCount(0);
  await page.getByTestId('lib-new-animation').click();
  await page.getByTestId('st-begin').click();
  const canvas = page.getByTestId('st-canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.2);
  const shot = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const mine = await shot();
  const undoBefore = await page.getByTestId('st-undo').isEnabled();
  await page.waitForTimeout(5000);
  const after = await shot();
  await page.screenshot({ path: `${SHOTS}/s5-studio-slow-picture.png` });
  console.log(JSON.stringify({ changed: after !== mine, undoBefore, name: await page.getByTestId('st-name').inputValue().catch(() => null) }));
  let undoneOnce = false;
  if (after !== mine && (await page.getByTestId('st-undo').isEnabled())) {
    await page.getByTestId('st-undo').click();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.2);
    await page.waitForTimeout(200);
    undoneOnce = (await shot()) === mine;
    await page.screenshot({ path: `${SHOTS}/s5-studio-after-one-undo.png` });
  }
  console.log(JSON.stringify({ undoneOnce, status: await page.getByTestId('st-status').textContent() }));
  expect(after === mine, 'the new drawing is as the owner left it').toBe(true);
  expect(errors).toEqual([]);
});
