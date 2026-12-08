/**
 * ORIG: where a picture came from travels with it. Import a picture in My files, write its source, creator and
 * license (right-click → Source and license…), export the game, open the exported file offline: the title screen's
 * Options list it under Credits. The window says Simple FPS Maker - Retro does not check licenses.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { collectErrors, newProject, openTab } from './helpers';
import { openGame } from './qa-save-helpers';

/** A small grey PNG (grey, 8 bits): enough for the picture importer. */
function png(w: number, h: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (b: Buffer) => {
    let c = 0xffffffff;
    for (const v of b) c = table[(c ^ v) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  const rows = Buffer.alloc((w + 1) * h, 0x80).map((v, i) => (i % (w + 1) ? (i % 7 ? v : 0x30) : 0));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('an imported picture keeps its source and license, and the exported game lists it in its credits', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'Credits Test', 'starter-room');

  // Import a picture the way a person does: My files → Import a picture → the picture window → Save.
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles([{ name: 'Lantern Moth.png', mimeType: 'image/png', buffer: png(16, 16) }]);
  const save = page.getByTestId('pa-save-close').or(page.getByTestId('pa-save')).first();
  await expect(save).toBeVisible({ timeout: 20_000 });
  await save.click();
  const id = await page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.name === 'Lantern Moth')?.id ?? '');
  expect(id).not.toBe('');
  await expect(page.getByTestId(`art-${id}`)).toBeVisible();

  // Right-click → Source and license…: the window, its honest note, and saving.
  await page.getByTestId(`art-${id}`).click({ button: 'right' });
  await page.getByText('Source and license…').click();
  const dialog = page.getByTestId('credit-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('does not check licenses');
  await page.getByTestId('credit-source').fill('Night Garden Pack');
  await page.getByTestId('credit-creator').fill('R. Okonkwo');
  await page.getByTestId('credit-license').fill('CC BY 4.0');
  await page.getByTestId('credit-save').click();
  await expect(dialog).toHaveCount(0);
  const credit = await page.evaluate((x) => window.sfm.getProject()!.assets.find((a) => a.id === x)?.credit, id);
  expect(credit).toEqual({ source: 'Night Garden Pack', creator: 'R. Okonkwo', license: 'CC BY 4.0' });

  // One undo step takes it away again; redo puts it back.
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate((x) => window.sfm.getProject()!.assets.find((a) => a.id === x)?.credit ?? null, id)).toBeNull();
  await page.evaluate(() => window.sfm.redo());
  expect(await page.evaluate((x) => window.sfm.getProject()!.assets.find((a) => a.id === x)?.credit ?? null, id)).toEqual(credit);

  // Reopening the window shows what was written.
  await page.getByTestId(`art-${id}`).click({ button: 'right' });
  await page.getByText('Source and license…').click();
  await expect(page.getByTestId('credit-license')).toHaveValue('CC BY 4.0');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('credit-dialog')).toHaveCount(0);

  // Export the game and open the file with no network: Options → Credits lists the picture.
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out).toBeTruthy();
  mkdirSync(info.outputDir, { recursive: true });
  const path = info.outputPath('credits-game.html');
  writeFileSync(path, Buffer.from(out!.base64, 'base64'));
  const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
  await game.getByTestId('title-options').click();
  const credits = game.getByTestId('game-credits');
  await expect(credits).toBeVisible();
  await expect(credits.getByTestId('game-credit')).toHaveCount(1);
  await expect(credits).toContainText('Lantern Moth');
  await expect(credits).toContainText('R. Okonkwo');
  await expect(credits).toContainText('CC BY 4.0');
  await expect(credits).toContainText('Night Garden Pack');
  await credits.scrollIntoViewIfNeeded();
  await game.screenshot({ path: info.outputPath('credits-in-game.png') });
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();
  expect(errors).toEqual([]);
});
