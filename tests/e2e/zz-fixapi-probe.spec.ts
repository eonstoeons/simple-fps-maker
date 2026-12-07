// Temporary probe (fix-api): why does a save in a waiting batch answer false while the owner drags a room? Deleted after use.
import { expect, test } from '@playwright/test';
import { dragCells } from './helpers';

test('save in a batch while the owner drags a room', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(async () => {
    await window.sfm.newProject('Save and wait', 'empty');
    window.sfm.setTool('room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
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
  }, 2000);
  await page.evaluate(() => {
    const w = window as unknown as { saved: Promise<unknown>; log: string[] };
    w.log = [];
    let saved!: (ok: unknown) => void;
    w.saved = new Promise((r) => (saved = r));
    void window.sfm
      .batch('AI: room, save, wait', async () => {
        w.log.push(`room ${window.sfm.createRoom(2, 2, 6, 6)} ${JSON.stringify(window.sfm.lastError())}`);
        const ok = await window.sfm.save();
        saved({ ok, err: window.sfm.lastError() });
        await new Promise<void>(() => {});
      })
      .catch((e) => w.log.push(`batch threw ${e}`));
  });
  await dragCells(page, [20, 14], [27, 20]);
  const r = await page.evaluate(async () => ({ saved: await (window as unknown as { saved: Promise<unknown> }).saved, log: (window as unknown as { log: string[] }).log }));
  console.log(JSON.stringify(r, null, 1));
});
