/**
 * Critic 5 (saving) probes for SAV-32 with SAV-4: the Android signing key being saved while the owner (or a helper)
 * saves, in one tab (no question may come) and in two or three tabs (real conflicts must still be asked about).
 * Prints what it saw (JSON).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** A slow disk: the project list store is busy until release(). */
async function hold(page: Page): Promise<void> {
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
const release = (page: Page) => page.evaluate(() => ((window as unknown as { busy: boolean }).busy = false));
const hasKey = (page: Page) => page.evaluate(() => !!(window.sfm.getProject()!.settings as { export: { signingKey?: unknown } }).export.signingKey);
const asked = (page: Page) => page.getByText('Saved somewhere else meanwhile').isVisible();

/** What storage has for project `id`: the room at (x, y) and whether the key is there. */
async function stored(page: Page, id: string, x: number, y: number): Promise<{ room: string; key: boolean; updatedAt: number }> {
  return page.evaluate(
    ({ id, x, y }) =>
      new Promise((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const db = r.result;
          const g = db.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            db.close();
            const p = (g.result as { project: Record<string, never> }).project as unknown as {
              updatedAt: number;
              settings: { export: { signingKey?: unknown } };
              levels: { floors: { width: number; cells: { kind: string }[] }[] }[];
            };
            const f = p.levels[0].floors[0];
            resolve({ room: f.cells[y * f.width + x].kind, key: !!p.settings.export.signingKey, updatedAt: p.updatedAt });
          };
        };
      }),
    { id, x, y },
  );
}

async function project(page: Page, name: string): Promise<string> {
  return page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 12, 8, { roomHeight: 32 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    await sfm.save();
    sfm.createRoom(30, 2, 6, 6); // unsaved work
    return sfm.getProject()!.id;
  }, name);
}

async function openAndroid(page: Page): Promise<void> {
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-android').click();
}

for (const order of ['key first', 'save first'] as const)
  test(`K1 (${order}). one tab, five rounds: the signing key and a save on a slow disk: never asked, both kept, not left "unsaved"`, async ({ page }) => {
    test.setTimeout(400_000);
    const errors = collectErrors(page);
    await home(page);
    const rounds: unknown[] = [];
    for (let r = 0; r < 5; r++) {
      const id = await project(page, `Key ${order} ${r}`);
      await openAndroid(page);
      await hold(page);
      const how = r % 2 ? 'Ctrl+S' : 'sfm.save';
      const save = async () => {
        if (how === 'Ctrl+S') {
          await page.keyboard.press('Control+s');
          await page.evaluate(() => ((window as unknown as { saved: Promise<boolean> }).saved = Promise.resolve(true)));
        } else await page.evaluate(() => {
            (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
          });
      };
      if (order === 'key first') {
        await page.getByTestId('export-go').click();
        await expect.poll(() => hasKey(page), { timeout: 60_000 }).toBe(true);
        await save();
      } else {
        await save();
        await page.waitForTimeout(200);
        await page.getByTestId('export-go').click();
        await expect.poll(() => hasKey(page), { timeout: 60_000 }).toBe(true);
      }
      await page.waitForTimeout(300);
      await release(page);
      const saved = await page.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
      await expect(page.locator('.toast', { hasText: `Key ${order} ${r}.apk` }).first()).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(800);
      const q = await asked(page);
      const dirty = await page.evaluate(() => window.sfm.isDirty());
      const st = await stored(page, id, 30, 2);
      const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
      rounds.push({ r, how, saved, asked: q, dirty, stored: st.room, key: st.key, toasts });
      if (q) await page.getByRole('button', { name: 'Save mine as a copy' }).click();
      await page.keyboard.press('Escape');
      if (await page.getByRole('button', { name: "Don't Save" }).count()) await page.getByRole('button', { name: "Don't Save" }).click();
    }
    console.log(JSON.stringify(rounds, null, 1));
    for (const x of rounds as { asked: boolean; stored: string; key: boolean; dirty: boolean }[]) {
      expect.soft(x.asked, 'asked about another tab, with one tab').toBe(false);
      expect.soft([x.stored, x.key], 'the room and the key saved').toEqual(['wall', true]);
      expect.soft(x.dirty, 'shown as unsaved after both were saved').toBe(false);
    }
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });

async function tabWith(context: BrowserContext, id: string): Promise<Page> {
  const p = await context.newPage();
  await p.goto('/');
  await p.waitForFunction(() => !!window.sfm);
  await p.evaluate((id) => window.sfm.openProject(id), id);
  await expect(p.getByTestId('editor')).toBeVisible();
  return p;
}

for (const order of ['key first', 'other first'] as const)
  test(`K2 (${order}). two tabs: the other tab saves while the key is being written: the real conflict is asked about, nothing replaced`, async ({
    page,
    context,
  }) => {
    test.setTimeout(200_000);
    await home(page);
    const id = await project(page, `Two ${order}`);
    const other = await tabWith(context, id);
    await other.evaluate(() => window.sfm.createRoom(40, 2, 6, 6)); // the other tab's work
    await page.bringToFront();
    await openAndroid(page);
    await hold(page);
    if (order === 'key first') {
      await page.getByTestId('export-go').click();
      await expect.poll(() => hasKey(page), { timeout: 60_000 }).toBe(true);
      await other.evaluate(() => {
            (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
          });
    } else {
      await other.evaluate(() => {
            (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
          });
      await page.waitForTimeout(200);
      await page.getByTestId('export-go').click();
      await expect.poll(() => hasKey(page), { timeout: 60_000 }).toBe(true);
    }
    await page.waitForTimeout(300);
    await release(page);
    const otherSaved = await other.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
    await expect(page.locator('.toast', { hasText: `Two ${order}.apk` }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    const afterKey = await stored(page, id, 40, 2);
    // This tab now saves (Ctrl+S, after closing the export window).
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(1000);
    const mineAsked = await asked(page);
    const otherAsked = await asked(other);
    const end = await stored(page, id, 40, 2);
    const mine = await stored(page, id, 30, 2);
    const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
    console.log(JSON.stringify({ order, otherSaved, otherAsked, afterKey, mineAsked, end, mine, toasts }, null, 1));
    if (order === 'other first') {
      expect(otherSaved, 'the other tab saved first').toBe(true);
      expect(mineAsked, 'this tab asked before replacing the other tab’s save').toBe(true);
      expect(end.room, 'the other tab’s room is still saved').toBe('wall');
    } else {
      expect(otherSaved || otherAsked, 'the other tab either saved or was asked').toBe(true);
      if (otherSaved) expect(mineAsked).toBe(true);
    }
  });

test('K3. three tabs, three rounds: key in tab A while B and C save on the same slow disk: one write wins each time, the others are asked', async ({
  page,
  context,
}) => {
  test.setTimeout(400_000);
  await home(page);
  const rounds: unknown[] = [];
  for (let r = 0; r < 3; r++) {
    const id = await project(page, `Three ${r}`);
    const b = await tabWith(context, id);
    const c = await tabWith(context, id);
    await b.evaluate(() => window.sfm.createRoom(40, 2, 6, 6));
    await c.evaluate(() => window.sfm.createRoom(50, 2, 6, 6));
    await page.bringToFront();
    await openAndroid(page);
    await hold(page);
    await page.getByTestId('export-go').click();
    await expect.poll(() => hasKey(page), { timeout: 60_000 }).toBe(true);
    for (const t of r % 2 ? [c, b] : [b, c]) await t.evaluate(() => {
            (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
          });
    await page.waitForTimeout(300);
    await release(page);
    const bs = await b.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
    const cs = await c.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
    await expect(page.locator('.toast', { hasText: `Three ${r}.apk` }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(1000);
    const st = { a: await stored(page, id, 30, 2), b: await stored(page, id, 40, 2), c: await stored(page, id, 50, 2) };
    const q = { a: await asked(page), b: await asked(b), c: await asked(c) };
    rounds.push({ r, bs, cs, asked: q, stored: { a: st.a.room, b: st.b.room, c: st.c.room, key: st.a.key } });
    await b.close();
    await c.close();
    if (q.a) await page.getByRole('button', { name: 'Save mine as a copy' }).click();
    await page.waitForTimeout(500);
  }
  console.log(JSON.stringify(rounds, null, 1));
  for (const x of rounds as { bs: boolean; cs: boolean; asked: Record<string, boolean>; stored: Record<string, unknown> }[]) {
    // The key was written first (it waited first): B and C must both be asked, A's save goes through with the key.
    expect.soft([x.bs, x.cs], 'B and C saves refused (written over the key otherwise)').toEqual([false, false]);
    expect.soft(x.asked, 'who was asked').toEqual({ a: false, b: true, c: true });
    expect.soft(x.stored, 'what is stored').toEqual({ a: 'wall', b: 'empty', c: 'empty', key: true });
  }
});
