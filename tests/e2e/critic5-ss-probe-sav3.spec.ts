/**
 * Critic 5 (saving) probes for SAV-3: an AI request waiting while the open project is replaced or the owner works.
 * Each prints what it saw (JSON); the held-out tests take the ones that matter.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors, dragCells } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** Cells as letters (w wall, f floor, . empty, other: first letter), one string per row. */
const grid = (page: Page, x0: number, y0: number, x1: number, y1: number) =>
  page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      const out: string[] = [];
      for (let y = y0; y <= y1; y++) {
        let s = '';
        for (let x = x0; x <= x1; x++) {
          const k = window.sfm.getCell(x, y)?.kind ?? '?';
          s += k === 'empty' ? '.' : k[0];
        }
        out.push(s);
      }
      return out;
    },
    { x0, y0, x1, y1 },
  );

async function copies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const db = r.result;
          const q = db.transaction('autosave').objectStore('autosave').getAllKeys();
          q.onsuccess = () => {
            db.close();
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

/** An AI request: `rooms` drawn by its code, then it waits until finish(ok); `after` drawn once it is told to go on. */
async function waiting(page: Page, rooms: number[][], after: number[][] = []): Promise<void> {
  await page.evaluate(
    ({ rooms, after }) => {
      const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
      w.done = window.sfm
        .batch('AI: request', async () => {
          for (const [x, y, a, b] of rooms) window.sfm.createRoom(x, y, a, b);
          const ok = await new Promise<boolean>((r) => (w.finish = r));
          for (const [x, y, a, b] of after) window.sfm.createRoom(x, y, a, b);
          if (!ok) throw new Error('the AI got something wrong');
          return 'ok';
        })
        .catch((e: Error) => `error: ${e.message}`);
    },
    { rooms, after },
  );
}
const finish = async (page: Page, ok: boolean) => {
  await page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);
  return page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
};

for (const ending of ['fails', 'succeeds'] as const) {
  test(`P1 (${ending}). the owner draws a room (Room tool) that overlaps the waiting AI room: the owner's room is whole afterwards`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    // The owner's room alone, for comparison.
    await page.evaluate(async () => {
      await window.sfm.newProject('Alone', 'empty');
      window.sfm.setTool('room');
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await dragCells(page, [6, 4], [13, 9]);
    const alone = await grid(page, 1, 3, 15, 10);
    await page.evaluate(async () => {
      await window.sfm.newProject('Overlap', 'empty');
      window.sfm.setTool('room');
    });
    await waiting(page, [[2, 3, 8, 6]]);
    const aiOnly = await grid(page, 1, 3, 15, 10);
    await dragCells(page, [6, 4], [13, 9]);
    const both = await grid(page, 1, 3, 15, 10);
    const said = await finish(page, ending === 'succeeds');
    await page.waitForTimeout(300);
    const after = await grid(page, 1, 3, 15, 10);
    const undo = await page.evaluate(() => window.sfm.history().undo);
    console.log(JSON.stringify({ ending, said, alone, aiOnly, both, after, undo }, null, 1));
    if (ending === 'fails') expect(after, "after the failure: the owner's room as drawn alone").toEqual(alone);
    expect(errors).toEqual([]);
  });

  test(`P2 (${ending}). Recover while the request waits, the recovered room overlapping the AI's: the recovered room is whole`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    const id = await page.evaluate(async () => {
      await window.sfm.newProject('Recover overlap', 'empty');
      return window.sfm.getProject()!.id;
    });
    const other = await secondTab(context, id);
    await other.evaluate(() => window.sfm.createRoom(6, 3, 8, 6));
    const recovered = await grid(other, 1, 2, 15, 10);
    await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
    await other.close();
    await page.reload();
    await expect(page.getByTestId('recover-dialog')).toBeVisible();
    await waiting(page, [[2, 3, 8, 6]]);
    await page.getByTestId('recover-accept').click();
    await page.waitForTimeout(300);
    const afterRecover = await grid(page, 1, 2, 15, 10);
    const said = await finish(page, ending === 'succeeds');
    await page.waitForTimeout(300);
    const after = await grid(page, 1, 2, 15, 10);
    const steps: string[][] = [];
    for (const k of ['Control+z', 'Control+z', 'Control+y', 'Control+y']) {
      await page.keyboard.press(k);
      steps.push(await grid(page, 1, 2, 15, 10));
    }
    console.log(JSON.stringify({ ending, said, recovered, afterRecover, after, steps, undo: await page.evaluate(() => window.sfm.history()) }, null, 1));
    expect(afterRecover).toEqual(recovered);
    expect(after, 'after the request ended: the recovered room as it was').toEqual(recovered);
    expect(errors).toEqual([]);
  });

  test(`P3 (${ending}). the same room: the AI retries the crashed tab's request while the recovery question shows`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    const id = await page.evaluate(async () => {
      await window.sfm.newProject('Retry', 'empty');
      return window.sfm.getProject()!.id;
    });
    const other = await secondTab(context, id);
    await other.evaluate(() => window.sfm.createRoom(4, 3, 8, 6));
    const recovered = await grid(other, 1, 2, 15, 10);
    await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
    await other.close();
    await page.reload();
    await expect(page.getByTestId('recover-dialog')).toBeVisible();
    await waiting(page, [[4, 3, 8, 6]]);
    await page.getByTestId('recover-accept').click();
    const said = await finish(page, ending === 'succeeds');
    await page.waitForTimeout(300);
    const after = await grid(page, 1, 2, 15, 10);
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(800);
    await page.reload();
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.waitForTimeout(800);
    const reloaded = await grid(page, 1, 2, 15, 10);
    const dialogs = await page.locator('[role="dialog"]').allInnerTexts();
    console.log(JSON.stringify({ ending, said, recovered, after, reloaded, dialogs }, null, 1));
    expect(after).toEqual(recovered);
    expect(reloaded).toEqual(recovered);
    expect(errors).toEqual([]);
  });

  test(`P4 (${ending}). another project opened while the request waits; the request then draws: where does its room go?`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const ids = await page.evaluate(async () => {
      await window.sfm.newProject('Project B', 'empty');
      window.sfm.createRoom(20, 2, 6, 6);
      await window.sfm.save();
      const b = window.sfm.getProject()!.id;
      await window.sfm.newProject('Project A', 'empty');
      return { a: window.sfm.getProject()!.id, b };
    });
    await waiting(page, [[2, 2, 6, 6]], [[2, 20, 6, 6]]);
    // The owner opens B from the home screen (A has unsaved changes: the AI's room; they don't save).
    await page.locator('[data-tip="Open another project"]').click();
    if (await page.getByRole('button', { name: "Don't Save" }).count()) await page.getByRole('button', { name: "Don't Save" }).click();
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate((b) => window.sfm.openProject(b), ids.b);
    await expect(page.getByTestId('editor')).toBeVisible();
    const said = await finish(page, ending === 'succeeds');
    await page.waitForTimeout(300);
    const inB = await page.evaluate(() => ({ name: window.sfm.getProject()!.name, ai2: window.sfm.getCell(2, 20)?.kind, dirty: window.sfm.isDirty(), undo: window.sfm.history().undo }));
    const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
    console.log(JSON.stringify({ ending, said, inB, toasts }, null, 1));
    expect(inB.ai2, "a room of A's request drawn into project B").toBe('empty');
    expect(errors).toEqual([]);
  });
}

for (const how of ['reopen from home', 'open the other copy', 'import Replace'] as const)
  for (const ending of ['fails', 'succeeds'] as const)
    test(`P5 (${how}, ${ending}). the version is replaced while the request waits; it then draws again and ${ending}: what stays, through undo, redo, Ctrl+S and a reload`, async ({
      page,
      context,
    }) => {
      test.setTimeout(150_000);
      const errors = collectErrors(page);
      await home(page);
      const id = await page.evaluate(async () => {
        await window.sfm.newProject('Replaced', 'empty');
        window.sfm.createRoom(20, 2, 6, 6);
        await window.sfm.save();
        return window.sfm.getProject()!.id;
      });
      const cells = () => page.evaluate(() => ({ ai1: window.sfm.getCell(2, 2)?.kind, ai2: window.sfm.getCell(2, 20)?.kind, kept: window.sfm.getCell(20, 2)?.kind, other: window.sfm.getCell(40, 2)?.kind }));
      let backup = '';
      if (how === 'import Replace') backup = await page.evaluate(async () => (await window.sfm.backupFile()).base64);
      await waiting(page, [[2, 2, 6, 6]], [[2, 20, 6, 6]]);
      if (how === 'reopen from home') {
        await page.locator('[data-tip="Open another project"]').click();
        await page.getByRole('button', { name: "Don't Save" }).click();
        await expect(page.getByTestId('home')).toBeVisible();
        await page.evaluate((id) => window.sfm.openProject(id), id);
      } else if (how === 'open the other copy') {
        const other = await secondTab(context, id);
        expect(await other.evaluate(async () => (window.sfm.createRoom(40, 2, 6, 6), window.sfm.save()))).toBe(true);
        await other.close();
        await page.bringToFront();
        await page.keyboard.press('Control+s');
        await page.getByRole('button', { name: 'Open the other copy (drop mine)' }).click();
      } else {
        await page.locator('[data-tip="Open another project"]').click();
        await page.getByRole('button', { name: "Don't Save" }).click();
        await expect(page.getByTestId('home')).toBeVisible();
        await page.getByTestId('import-input').setInputFiles({ name: 'Replaced.sfm', mimeType: 'application/octet-stream', buffer: Buffer.from(backup, 'base64') });
        await page.getByTestId('import-replace').click();
      }
      await expect(page.getByTestId('editor')).toBeVisible();
      await page.waitForTimeout(500);
      const replaced = await cells();
      const said = await finish(page, ending === 'succeeds');
      await page.waitForTimeout(300);
      const seen = [await cells()];
      const undo = await page.evaluate(() => window.sfm.history());
      for (const k of ['Control+z', 'Control+z', 'Control+y', 'Control+y']) {
        await page.keyboard.press(k);
        seen.push(await cells());
      }
      await page.keyboard.press('Control+s');
      await page.waitForTimeout(800);
      const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
      await page.reload();
      await expect(page.getByTestId('editor').or(page.getByTestId('home'))).toBeVisible();
      await page.waitForTimeout(800);
      const reloaded = (await page.getByTestId('editor').count()) ? await cells() : null;
      const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
      console.log(JSON.stringify({ how, ending, said, replaced, seen, undo, asked, reloaded, toasts }, null, 1));
      expect(replaced.ai1, 'the dropped version’s AI room is not in the version opened').toBe('empty');
      expect(errors).toEqual([]);
    });
