/**
 * Critic 4 (saving) probes. Each prints what it saw (JSON).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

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

test('S1: the first APK makes a signing key and saves it on a slow disk; an AI helper saves (sfm.save) meanwhile in the same tab: no "saved somewhere else" question', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Key race', 'empty');
    sfm.createRoom(4, 4, 12, 8, { roomHeight: 32 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    await sfm.save();
    sfm.createRoom(30, 2, 6, 6); // unsaved work of the owner
  });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-android').click();
  await holdStore(page, 'meta');
  await page.getByTestId('export-go').click();
  let keyed = true;
  await expect
    .poll(() => page.evaluate(() => !!(window.sfm.getProject()!.settings as { export: { signingKey?: unknown } }).export.signingKey), { timeout: 30_000 })
    .toBe(true)
    .catch(() => (keyed = false));
  await page.evaluate(() => {
    (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
  });
  await page.waitForTimeout(300);
  await release(page);
  const saved = await page.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
  await page.waitForTimeout(1500);
  const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
  const lastError = await page.evaluate(() => window.sfm.lastError());
  const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
  console.log(JSON.stringify({ keyed, saved, asked, lastError, toasts }));
  expect(keyed).toBe(true);
  expect(asked, 'a question about another tab, with no other tab').toBe(false);
  expect(saved).toBe(true);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('S2: a picture being imported decodes slowly; meanwhile the owner starts a texture and draws: the import never replaces the drawing', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const b64 = await page.evaluate(async () => {
    await window.sfm.newProject('Slow import', 'empty');
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    c.getContext('2d')!.fillRect(0, 0, 32, 32);
    const b = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'))).arrayBuffer());
    let bin = '';
    for (const x of b) bin += String.fromCharCode(x);
    // A big photo takes a while to decode on this PC (here 3 s).
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      await new Promise((r) => setTimeout(r, 3000));
      return (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
    };
    return btoa(bin);
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name: 'Holiday photo.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  // The owner does not wait: a new texture, named, drawn.
  await page.getByTestId('lib-new-texture').click();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await page.getByTestId('pa-name').fill('My own wall');
  const box = (await page.getByTestId('pa-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(4500);
  const windows = await page.getByTestId('pixel-art').count();
  const name = windows ? await page.getByTestId('pa-name').inputValue() : null;
  const title = windows ? await page.getByTestId('pixel-art').locator('h2, .modal-title, header').first().innerText().catch(() => '?') : null;
  await page.screenshot({ path: '.agents/critic5-ss/c4copy-shots/s2-after-import.png' });
  // Adapted (FXB): the import that finishes late is now refused with a notice (SAV-34 fix, critic approved:
  // "The picture was not opened… so that the window you opened meanwhile stays as it is"); the owner reads it
  // and presses OK. The window's own button for a new drawing is "Add to my textures" ("Save changes" only for
  // art that is already there), so the probe's /^Save/ never matched it. The checks below are unchanged.
  const told = page.getByTestId('notice-dialog');
  if (await told.isVisible()) {
    console.log('told:', await told.innerText());
    await told.getByRole('button', { name: 'OK' }).click();
  }
  // The owner saves the drawing they were making (a wall texture).
  if (windows) await page.getByTestId('pixel-art').getByRole('button', { name: /^(Save|Add to my)/ }).first().click();
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(() => window.sfm.getProject()!.assets.map((a) => ({ name: a.name, kind: a.kind, category: a.category })));
  console.log(JSON.stringify({ windows, name, title, saved }));
  expect(saved, "the owner's drawing saved as the wall texture it was").toEqual([{ name: 'My own wall', kind: 'texture', category: 'wall' }]);
  expect(name, 'the drawing window the owner was working in').toBe('My own wall');
  expect(errors).toEqual([]);
});

test('S3: odd picture files over 8192 pixels through the library import: an icon holding a wide PNG, an old-style BMP, a PNG named .jpg', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const files = await page.evaluate(async () => {
    await window.sfm.newProject('Odd pictures', 'empty');
    const c = document.createElement('canvas');
    c.width = 8193;
    c.height = 8;
    c.getContext('2d')!.fillRect(0, 0, 10, 8);
    const png = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'))).arrayBuffer());
    const ico = new Uint8Array(22 + png.length);
    const dv = new DataView(ico.buffer);
    dv.setUint16(2, 1, true);
    dv.setUint16(4, 1, true);
    dv.setUint16(10, 1, true);
    dv.setUint16(12, 32, true);
    dv.setUint32(14, png.length, true);
    dv.setUint32(18, 22, true);
    ico.set(png, 22);
    const row = Math.ceil((8193 * 3) / 4) * 4;
    const bmp = new Uint8Array(26 + row * 8);
    const bv = new DataView(bmp.buffer);
    bmp[0] = 0x42;
    bmp[1] = 0x4d;
    bv.setUint32(2, bmp.length, true);
    bv.setUint32(10, 26, true);
    bv.setUint32(14, 12, true);
    bv.setUint16(18, 8193, true);
    bv.setUint16(20, 8, true);
    bv.setUint16(22, 1, true);
    bv.setUint16(24, 24, true);
    const b64 = (b: Uint8Array) => {
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const w = window as unknown as { decoded: number[] };
    w.decoded = [];
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      const bmp = await (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
      w.decoded.push(bmp.width);
      return bmp;
    };
    return { ico: b64(ico), bmp: b64(bmp), png: b64(png) };
  });
  await openTab(page, 'library');
  const out: Record<string, unknown> = {};
  for (const [name, mime, data] of [
    ['Icon.png', 'image/png', files.ico],
    ['Old.png', 'image/png', files.bmp],
    ['Wide.jpg', 'image/jpeg', files.png],
  ] as const) {
    await page.evaluate(() => ((window as unknown as { decoded: number[] }).decoded = []));
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import').click();
    await (await chooser).setFiles({ name, mimeType: mime, buffer: Buffer.from(data, 'base64') });
    await page.waitForTimeout(2500);
    const notice = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : null;
    const drawing = await page.getByTestId('pixel-art').count();
    out[name] = { notice, drawing, decoded: await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded) };
    if (notice) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
    if (drawing) await page.keyboard.press('Escape');
  }
  console.log(JSON.stringify(out));
  expect(errors).toEqual([]);
});
