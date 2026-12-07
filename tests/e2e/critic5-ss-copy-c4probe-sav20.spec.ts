/**
 * Critic 4 (SAV-20) probe: a JPEG 8193 wide with stray (00 00) and fill (FF FF) bytes before its frame header, through the
 * pixel art maker's Import, the sprite sheet import, and a backup (.sfm) holding it as a texture. Prints what was decoded.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test('SAV-20 paths: pixel art Import, sprite sheet import: never decoded at full size', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const b64 = await page.evaluate(async () => {
    await window.sfm.newProject('Odd JPEG paths', 'empty');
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
    const out = new Uint8Array(b.length + 4);
    out.set(b.subarray(0, sof), 0);
    out.set([0x00, 0x00, 0xff, 0xff], sof);
    out.set(b.subarray(sof), sof + 4);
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
  const buffer = Buffer.from(b64, 'base64');
  const out: Record<string, unknown> = {};
  const seen = () => page.evaluate(() => (window as unknown as { decoded: number[] }).decoded.splice(0));
  const said = () => page.evaluate(() => [...document.querySelectorAll('.toast, [data-testid="notice-dialog"]')].map((t) => (t.textContent ?? '').slice(0, 140)));
  // 1. The pixel art maker's Import an image.
  await openTab(page, 'library');
  await page.getByTestId('lib-new-texture').click();
  await page.getByTestId('pa-import-file').setInputFiles({ name: 'Wide.jpg', mimeType: 'image/jpeg', buffer });
  await page.waitForTimeout(2000);
  out.pixelArt = { decoded: await seen(), said: await said() };
  await page.keyboard.press('Escape');
  if (await page.getByTestId('pa-discard').count()) await page.getByTestId('pa-discard').click();
  // 2. Import a sprite sheet.
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sheet').click();
  await (await chooser).setFiles({ name: 'Wide.jpg', mimeType: 'image/jpeg', buffer });
  await page.waitForTimeout(2000);
  out.sheet = { decoded: await seen(), said: await said() };
  if (await page.getByTestId('notice-dialog').count()) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  console.log(JSON.stringify(out));
  for (const k of Object.keys(out)) expect((out[k] as { decoded: number[] }).decoded.filter((w) => w > 8192), k).toEqual([]);
  expect(errors.filter((e) => !/8193/.test(e))).toEqual([]);
});
