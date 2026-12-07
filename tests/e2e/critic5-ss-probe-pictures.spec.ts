/**
 * Critic 5 (saving) probes for SAV-33 (BMP sizes, real files from .agents/critic5-ss/files, made by make-bmps.cjs)
 * and SAV-34 (a slow picture import finishing after the owner opened another window). Prints what it saw (JSON).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { collectErrors, openTab } from './helpers';

const FILES = resolve('.agents/critic5-ss/files');

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** Every picture the app decodes is recorded (its width); files whose name starts with "Slow" take 3 s. */
async function watchDecodes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { decoded: number[] };
    w.decoded = [];
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name.startsWith('Slow')) await new Promise((r) => setTimeout(r, 3000));
      const bmp = await (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
      w.decoded.push(bmp.width);
      return bmp;
    };
  });
}

const notice = async (page: Page) => ((await page.getByTestId('notice-dialog').count()) ? (await page.getByTestId('notice-dialog').innerText()).replace(/\s+/g, ' ') : null);
const toasts = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => (t.textContent ?? '').slice(0, 160)));

test('B1. BMP files through the library import, the pixel art maker’s Import and the sprite sheet import: the size said is the real one', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('BMPs', 'empty'));
  await watchDecodes(page);
  await openTab(page, 'library');
  const names = [
    'os2-small.bmp',
    'os2-wide.bmp',
    'os2-tall.bmp',
    'os2-max.bmp',
    'os2v2-wide.bmp',
    'win-small-topdown.bmp',
    'win-wide.bmp',
    'win-wide-topdown.bmp',
    'win-tall-topdown.bmp',
    'v5-wide-topdown.bmp',
    'v5-small.bmp',
    'win-8192-ok.bmp',
  ];
  const out: Record<string, unknown> = {};
  for (const name of names) {
    const file = resolve(FILES, name);
    const row: Record<string, unknown> = {};
    for (const via of ['library', 'pixel art', 'sheet'] as const) {
      await page.evaluate(() => ((window as unknown as { decoded: number[] }).decoded = []));
      if (via === 'library') {
        const chooser = page.waitForEvent('filechooser');
        await page.getByTestId('lib-import').click();
        await (await chooser).setFiles(file);
      } else if (via === 'sheet') {
        const chooser = page.waitForEvent('filechooser');
        await page.getByTestId('lib-import-sheet').click();
        await (await chooser).setFiles(file);
      } else {
        await page.getByTestId('lib-new-texture').click();
        await page.getByTestId('pa-import-file').setInputFiles(file);
      }
      await page.waitForTimeout(1500);
      const said = (await notice(page)) ?? (await toasts(page)).filter((t) => /pixels|read|picture/i.test(t)).join(' | ');
      const opened = { pixelArt: await page.getByTestId('pixel-art').count(), sheet: await page.getByTestId('sprite-sheet').count() };
      row[via] = { said, opened, decoded: await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded) };
      if (await page.getByTestId('notice-dialog').count()) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
      for (let i = 0; i < 3 && ((await page.getByTestId('pixel-art').count()) || (await page.getByTestId('sprite-sheet').count())); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        if (await page.getByTestId('pa-discard').count()) await page.getByTestId('pa-discard').click();
        if (await page.getByRole('button', { name: /^(Discard|Close without saving|Don't Save)/ }).count())
          await page.getByRole('button', { name: /^(Discard|Close without saving|Don't Save)/ }).first().click();
      }
      await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    }
    out[name] = row;
  }
  console.log(JSON.stringify(out, null, 1));
  const expectSize: Record<string, string> = {
    'os2-wide.bmp': '8193 × 8',
    'os2-tall.bmp': '8 × 8193',
    'os2-max.bmp': '65535 × 65535',
    'os2v2-wide.bmp': '8193 × 8',
    'win-wide.bmp': '8193 × 8',
    'win-wide-topdown.bmp': '8193 × 8',
    'win-tall-topdown.bmp': '8 × 8193',
    'v5-wide-topdown.bmp': '8193 × 4',
  };
  for (const [n, size] of Object.entries(expectSize))
    for (const via of ['library', 'pixel art', 'sheet']) {
      const r = (out[n] as Record<string, { said: string; decoded: number[] }>)[via];
      expect.soft(r.said, `${n} via ${via}`).toContain(size);
      expect.soft(r.decoded.filter((w) => w > 8192), `${n} via ${via}: decoded at full size`).toEqual([]);
    }
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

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
  const rows = Buffer.alloc((w + 1) * h, 0x80);
  for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The colours the drawing window's canvas shows in its middle (to tell a drawing is still there). */
const canvasInk = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="pa-canvas"]');
    if (!c) return null;
    const g = c.getContext('2d')!;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] !== d[i + 1] || d[i + 1] !== d[i + 2])) n++;
    return n;
  });

for (const meanwhile of ['new texture', 'new sprite', 'open own texture', 'animation studio', 'sprite sheet', 'adjust texture', 'story document'] as const)
  test(`R1 (${meanwhile}). a slow picture Import finishes after the owner opened "${meanwhile}" and worked in it: that work stays, and the owner is told`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    const own = await page.evaluate(async () => {
      await window.sfm.newProject('Slow import', 'empty');
      const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 2 ? '#c03030' : '#3050c0')));
      return window.sfm.addArt('My bricks', 'texture', rows, 'wall');
    });
    await watchDecodes(page);
    await openTab(page, 'library');
    const before = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.story.documents));
    // The owner imports a big photo (slow), and does not wait.
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import').click();
    await (await chooser).setFiles({ name: 'Slow photo.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
    const work: Record<string, unknown> = {};
    const draw = async () => {
      const box = (await page.getByTestId('pa-canvas').boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 10 });
      await page.mouse.up();
    };
    if (meanwhile === 'new texture' || meanwhile === 'new sprite') {
      await page.getByTestId(meanwhile === 'new texture' ? 'lib-new-texture' : 'lib-new-sprite').click();
      await page.getByTestId('pa-color').evaluate((el: HTMLInputElement) => {
        el.value = '#20c040';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.getByTestId('pa-name').fill('My own drawing');
      await draw();
      work.ink = await canvasInk(page);
    } else if (meanwhile === 'open own texture') {
      await page.getByTestId(`art-edit-${own}`).click();
      await page.getByTestId('pa-name').fill('My bricks, redone');
      await draw();
      work.ink = await canvasInk(page);
    } else if (meanwhile === 'animation studio') {
      await page.getByTestId('lib-new-animation').click();
      await page.waitForTimeout(500);
      const c = page.locator('[data-testid="studio"] canvas').first();
      const box = await c.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 });
        await page.mouse.up();
      }
    } else if (meanwhile === 'sprite sheet') {
      const ch = page.waitForEvent('filechooser');
      await page.getByTestId('lib-import-sheet').click();
      await (await ch).setFiles({ name: 'Walk sheet.png', mimeType: 'image/png', buffer: pngOf(64, 32) });
      await expect(page.getByTestId('sprite-sheet')).toBeVisible();
      const nameBox = page.getByTestId('sheet-name');
      await nameBox.fill('My walking man');
      work.sheetName = await nameBox.inputValue();
    } else if (meanwhile === 'adjust texture') {
      await page.getByTestId('lib-adjust').click();
      await expect(page.getByTestId('adjust-texture')).toBeVisible();
      const slider = page.getByTestId('adjust-texture').locator('input[type="range"]').first();
      await slider.focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    } else {
      await openTab(page, 'story');
      await page.getByTestId('story-docs-new').click();
      await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
      await page.getByTestId('doc-page-text-0').click();
      await page.keyboard.type('Day 3. The generator failed again. I can hear them in the vents', { delay: 5 });
    }
    // The photo is read now (3 s in all).
    await page.waitForTimeout(4500);
    const seen = {
      notice: await notice(page),
      pixelArt: await page.getByTestId('pixel-art').count(),
      studio: await page.getByTestId('studio').count(),
      sheet: await page.getByTestId('sprite-sheet').count(),
      adjust: await page.getByTestId('adjust-texture').count(),
      storyDoc: await page.getByTestId('story-doc-dialog').count(),
      paName: (await page.getByTestId('pa-name').count()) ? await page.getByTestId('pa-name').inputValue() : null,
      ink: await canvasInk(page),
    };
    await page.screenshot({ path: `.agents/critic5-ss/shots/r1-${meanwhile.replace(/ /g, '-')}.png` });
    if (await page.getByTestId('notice-dialog').count()) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
    await page.waitForTimeout(300);
    const afterOk = {
      pixelArt: await page.getByTestId('pixel-art').count(),
      studio: await page.getByTestId('studio').count(),
      sheet: await page.getByTestId('sprite-sheet').count(),
      adjust: await page.getByTestId('adjust-texture').count(),
      storyDoc: await page.getByTestId('story-doc-dialog').count(),
      paName: (await page.getByTestId('pa-name').count()) ? await page.getByTestId('pa-name').inputValue() : null,
      ink: await canvasInk(page),
      docText: await page.evaluate(() => window.sfm.getProject()!.story.documents.map((d) => d.pages.map((p) => (p as { text?: string }).text ?? p)).flat()),
    };
    console.log(JSON.stringify({ meanwhile, work, seen, afterOk, docsBefore: before }, null, 1));
    // The window the owner was working in is still there, with their work; they were told the photo was not opened.
    expect.soft(seen.notice ?? '', 'the owner told the photo was not opened').toContain('was not opened');
    if (meanwhile === 'sprite sheet') expect.soft(afterOk.sheet, 'the sprite sheet window').toBe(1);
    if (meanwhile === 'adjust texture') expect.soft(afterOk.adjust, 'the adjust texture window').toBe(1);
    if (meanwhile === 'story document')
      expect.soft(afterOk.storyDoc + (JSON.stringify(afterOk.docText).includes('generator') ? 1 : 0), 'the words typed in the document').toBeGreaterThan(0);
    if (meanwhile === 'animation studio') expect.soft(afterOk.studio).toBe(1);
    if (/texture|sprite$|own/.test(meanwhile) && meanwhile !== 'adjust texture') {
      expect.soft(afterOk.pixelArt).toBe(1);
      expect.soft(afterOk.paName).toBe(meanwhile === 'open own texture' ? 'My bricks, redone' : 'My own drawing');
      expect.soft(afterOk.ink, 'the drawing still drawn').toBe(work.ink);
    }
    expect(errors).toEqual([]);
  });
