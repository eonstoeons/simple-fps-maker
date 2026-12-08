/**
 * Critic 6 (saving) probes for SAV-3 round 6, part 2: other tabs, maps, story and settings, undo, saving and crashing,
 * long requests and two scripts while an AI request waits. Each prints what it saw (JSON).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors, dragCells, openTab } from './helpers';

const SHOTS = '.agents/critic6-sav/shots';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

const kinds = (page: Page, cells: [number, number][]) =>
  page.evaluate((cells) => cells.map(([x, y]) => window.sfm.getCell(x, y)?.kind ?? '?').join(' '), cells);

async function request(page: Page, first: string, then = '', label = 'AI: request'): Promise<void> {
  await page.evaluate(
    ({ first, then, label }) => {
      const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
      const run = (code: string) => new Function('sfm', code)(window.sfm);
      w.done = window.sfm
        .batch(label, async () => {
          run(first);
          const ok = await new Promise<boolean>((r) => (w.finish = r));
          run(then);
          if (!ok) throw new Error('the AI got something wrong');
          return 'ok';
        })
        .catch((e: Error) => `error: ${e.message}`);
    },
    { first, then, label },
  );
}
const finish = async (page: Page, ok: boolean) => {
  await page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);
  return page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
};
const toasts = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
const log = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('[data-testid="activity"] li, .log-entry, .activity li')].map((t) => t.textContent).slice(-8));

async function secondTab(context: BrowserContext, id: string): Promise<Page> {
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  return other;
}

/** What browser storage holds for project `id`: its name and the kinds of some cells of its first map. */
const stored = (page: Page, id: string, cells: [number, number][]) =>
  page.evaluate(
    ({ id, cells }) =>
      new Promise<string>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const g = r.result.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            r.result.close();
            if (!g.result) return resolve('not stored');
            const p = g.result.project as { name: string; levels: { floors: { width: number; cells: { kind: string }[] }[] }[] };
            const f = p.levels[0].floors[0];
            resolve(`${p.name}: ${cells.map(([x, y]) => f.cells[y * f.width + x].kind).join(' ')}`);
          };
        };
      }),
    { id, cells },
  );

test('M1. two tabs: a request waits; the other tab saves; the owner saves here and picks "Save mine as a copy"; the request fails: what is in the copy?', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Two tabs', 'empty');
    window.sfm.createRoom(20, 2, 6, 6);
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await request(page, 'sfm.createRoom(2, 2, 6, 6)', 'sfm.createRoom(2, 20, 6, 6)');
  const other = await secondTab(context, id);
  await other.evaluate(async () => (window.sfm.createRoom(40, 2, 6, 6), window.sfm.save()));
  await other.close();
  await page.bringToFront();
  await page.keyboard.press('Control+s');
  await page.getByRole('button', { name: 'Save mine as a copy' }).click();
  await page.waitForTimeout(800);
  const cells: [number, number][] = [
    [2, 2],
    [2, 20],
    [20, 2],
    [40, 2],
  ];
  const copy = await page.evaluate(() => ({ id: window.sfm.getProject()!.id, name: window.sfm.getProject()!.name }));
  const inCopy = await kinds(page, cells);
  const t1 = await toasts(page);
  const said = await finish(page, false);
  await page.waitForTimeout(500);
  const afterFail = await kinds(page, cells);
  const t2 = await toasts(page);
  const storedCopy = await stored(page, copy.id, cells);
  await page.screenshot({ path: `${SHOTS}/m1-save-mine-as-copy.png` });
  console.log(JSON.stringify({ copy, inCopy, t1, said, afterFail, t2, storedCopy, dirty: await page.evaluate(() => window.sfm.isDirty()) }, null, 1));
  expect(errors).toEqual([]);
});

test('M2. a request waits on map 1; the owner switches to map 2 (their own map); the request draws again: which map gets its room?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const maps = await page.evaluate(async () => {
    await window.sfm.newProject('Two maps', 'empty');
    const m1 = window.sfm.getLevel()!.id;
    window.sfm.createRoom(2, 2, 6, 6);
    const m2 = window.sfm.addMap('empty', 'My second map');
    window.sfm.createRoom(20, 20, 10, 10);
    window.sfm.switchMap(m1);
    await window.sfm.save();
    return { m1, m2 };
  });
  await request(page, 'sfm.createRoom(10, 2, 6, 6)', 'sfm.createRoom(40, 40, 6, 6)');
  await openTab(page, 'maps');
  await page.getByTestId('map-row').nth(1).click();
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.name)).toBe('My second map');
  const said = await finish(page, true);
  await page.waitForTimeout(300);
  const where = await page.evaluate(
    ({ m1, m2 }) => {
      const p = window.sfm.getProject()!;
      const at = (id: string, x: number, y: number) => {
        const f = p.levels.find((l) => l.id === id)!.floors[0];
        return f.cells[y * f.width + x].kind;
      };
      return { map1: [at(m1, 10, 2), at(m1, 40, 40)], map2: [at(m2, 10, 2), at(m2, 40, 40)], on: window.sfm.getLevel()!.name };
    },
    maps,
  );
  await page.screenshot({ path: `${SHOTS}/m2-switch-map-mid-request.png` });
  console.log(JSON.stringify({ said, where, toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});

// owner chose to pause editing during AI batches, 2026-12-07: a new story document tried while the request waits is
// refused with a short note (no dialog, nothing half made); when the request fails nothing of it stays, and the
// document and the difficulty's name made then are kept.
test('M3. a request waits; the owner tries to write a story document: refused with a note; the request fails: the owner writes it and renames a difficulty in Game settings: both are kept', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Story and settings', 'empty');
    window.sfm.createRoom(2, 2, 10, 8);
    await window.sfm.save();
  });
  await request(page, 'sfm.createRoom(20, 2, 6, 6)');
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
  await expect(page.getByTestId('story-doc-dialog')).toHaveCount(0);
  const waiting = await page.evaluate(() => window.sfm.getProject()!.story.documents.length);
  expect(waiting, 'refused: no document made').toBe(0);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.sfm.getCell(20, 2)?.kind), 'the request’s room is gone').toBe('empty');
  await page.getByTestId('story-docs-new').click();
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('doc-page-text-0').click();
  await page.keyboard.type('The lift is broken. Take the stairs.', { delay: 5 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.getByTestId('story-doc-dialog').count()) await page.getByTestId('story-doc-dialog').getByRole('button', { name: /Done|Close|OK/ }).first().click().catch(() => {});
  await page.evaluate(() => window.sfm.select([]));
  const settingsBtn = page.getByTestId('open-game-settings');
  let renamed = false;
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await expect(page.getByTestId('game-settings')).toBeVisible();
    const tab = page.getByTestId('game-settings-tabs').getByText(/Difficult/).first();
    if (await tab.count()) await tab.click();
    if (await page.getByTestId('gs-diff-name').count()) {
      await page.getByTestId('gs-diff-name').fill('Nightmare run');
      await page.getByTestId('gs-diff-name').press('Enter');
      renamed = true;
    }
    await page.getByTestId('game-settings-done').click();
  }
  const mid = { waiting };
  const after = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return {
      docs: p.story.documents.map((d) => JSON.stringify(d.pages)),
      diffs: Object.values(p.settings.difficulty.levels).map((l) => l.name),
      health: (p.settings as unknown as { player?: { health?: number } }).player?.health,
      ai: window.sfm.getCell(20, 2)?.kind,
    };
  });
  await page.screenshot({ path: `${SHOTS}/m3-story-and-settings.png` });
  console.log(JSON.stringify({ renamed, mid, said, after, toasts: await toasts(page) }, null, 1));
  expect(after.docs.join(''), 'the document the owner wrote').toContain('Take the stairs');
  if (renamed) expect(after.diffs, 'the difficulty the owner renamed').toContain('Nightmare run');
  expect(after.ai, 'the request’s room').toBe('empty');
  expect(errors).toEqual([]);
});

test('M4. undo mid-request: the AI draws, the owner draws over it, presses Ctrl+Z and Ctrl+Y; the AI draws more and fails: undo chain', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Undo mid', 'empty');
    window.sfm.createRoom(30, 2, 6, 6);
    await window.sfm.save();
    window.sfm.setTool('room');
  });
  await request(page, 'sfm.createRoom(2, 3, 8, 6)', 'sfm.createRoom(2, 20, 6, 6)');
  await dragCells(page, [6, 4], [13, 9]);
  const cells: [number, number][] = [
    [2, 3],
    [13, 9],
    [2, 20],
    [30, 2],
  ];
  const seen: Record<string, string> = { drawn: await kinds(page, cells) };
  await page.keyboard.press('Control+z');
  seen.undo1 = await kinds(page, cells);
  await page.keyboard.press('Control+y');
  seen.redo1 = await kinds(page, cells);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  seen.failed = await kinds(page, cells);
  const hist = await page.evaluate(() => window.sfm.history());
  for (const k of ['Control+z', 'Control+z', 'Control+z', 'Control+z', 'Control+y', 'Control+y', 'Control+y', 'Control+y']) {
    await page.keyboard.press(k);
    seen[`${Object.keys(seen).length} ${k}`] = await kinds(page, cells);
  }
  console.log(JSON.stringify({ said, seen, hist, toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});

test('M5. a request opens another project inside itself, then draws: nothing lands in either project', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const a = await page.evaluate(async () => {
    await window.sfm.newProject('Project A', 'empty');
    window.sfm.createRoom(30, 2, 6, 6);
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  const out = await page.evaluate(async () => {
    const r = await window.sfm
      .batch('AI: opens B', async (s) => {
        s.createRoom(2, 2, 6, 6);
        await s.newProject('Project B', 'empty');
        const drew = s.createRoom(2, 20, 6, 6);
        return { drew, err: s.lastError() };
      })
      .catch((e: Error) => ({ error: e.message }));
    return { r, open: window.sfm.getProject()!.name, b: [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(2, 20)?.kind], changes: window.sfm.changes().slice(-1) };
  });
  await page.evaluate((a) => window.sfm.openProject(a), a);
  await page.waitForTimeout(800);
  const inA = await kinds(page, [
    [2, 2],
    [2, 20],
    [30, 2],
  ]);
  const dialogs = await page.locator('[role="dialog"]').allInnerTexts();
  console.log(JSON.stringify({ out, inA, dialogs, toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});

test('M6. Ctrl+S while the request waits, then the owner draws, then the tab crashes; reopened and recovered: owner’s room, no AI half-work it did not ask for?', async ({ page, context }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Crash', 'empty');
    await window.sfm.save();
    window.sfm.setTool('room');
    return window.sfm.getProject()!.id;
  });
  await request(page, 'sfm.createRoom(2, 2, 6, 6)');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await dragCells(page, [12, 4], [18, 9]);
  const cells: [number, number][] = [
    [2, 2],
    [12, 4],
  ];
  const before = await kinds(page, cells);
  await page.waitForTimeout(5000); // the recovery copy is written
  const storedNow = await stored(page, id, cells);
  // The tab crashes: a new tab opens the project.
  const fresh = await context.newPage();
  await page.close();
  await fresh.goto('/');
  await fresh.waitForFunction(() => !!window.sfm);
  await fresh.evaluate((id) => window.sfm.openProject(id), id);
  await fresh.waitForTimeout(1500);
  const asked = await fresh.getByTestId('recover-dialog').isVisible();
  if (asked) await fresh.getByTestId('recover-accept').click();
  await fresh.waitForTimeout(500);
  const after = await kinds(fresh, cells);
  const undo = await fresh.evaluate(() => window.sfm.history().undo);
  await fresh.keyboard.press('Control+z');
  const undone = await kinds(fresh, cells);
  console.log(JSON.stringify({ before, storedNow, asked, after, undo, undone }, null, 1));
  expect(after, 'the owner’s room is recovered').toContain('wall');
  expect(errors).toEqual([]);
});

// owner chose to pause editing during AI batches, 2026-12-07: the owner's 210 steps tried while the long request runs
// are refused (with a note); when it fails none of the AI's steps stay, and the same 210 steps made then are all kept.
test('M7. a long request (300 AI steps) while the owner tries 210 steps: refused; it fails: none of the AI’s, and the owner’s 210 steps made then are all kept', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Long', 'empty');
    await window.sfm.save();
  });
  const t0 = Date.now();
  const r = await page.evaluate(async () => {
    const w = window as unknown as { done: Promise<string>; finish: (ok: boolean) => void };
    let n = 0;
    w.done = window.sfm
      .batch('AI: long', async () => {
        for (let i = 0; i < 300; i++) {
          window.sfm.paint([{ x: i % 60, y: 40 + Math.floor(i / 60) }], 'wall');
          await new Promise((r) => setTimeout(r, 1));
          n++;
        }
        await new Promise<boolean>((r) => (w.finish = r));
        throw new Error('the AI got something wrong');
      })
      .catch((e: Error) => `error: ${e.message}`);
    return n;
  });
  // The owner's own steps meanwhile: 210 single-cell walls by hand (Wall tool clicks are slow in a test, so sfm-free store steps through the UI keys).
  await page.evaluate(() => window.sfm.setTool('wall'));
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  let clicks = 0;
  const steps = async () => {
    for (let i = 0; i < 210; i++) {
      const x = i % 30;
      const y = 2 + Math.floor(i / 30) * 2;
      await page.mouse.click(box.x + v.x + (x + 0.5) * v.zoom, box.y + v.y + (y + 0.5) * v.zoom);
      clicks++;
    }
  };
  const count = () =>
    page.evaluate(() => {
      let owner = 0;
      for (let i = 0; i < 210; i++) if (window.sfm.getCell(i % 30, 2 + Math.floor(i / 30) * 2)?.kind === 'wall') owner++;
      return owner;
    });
  await steps();
  await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
  expect(await count(), 'refused while the request runs').toBe(0);
  await page.waitForFunction(() => typeof (window as unknown as { finish?: unknown }).finish === 'function', undefined, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { finish: (ok: boolean) => void }).finish(false));
  const said = await page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
  await page.waitForTimeout(500);
  await steps();
  const result = await page.evaluate(() => {
    let owner = 0;
    let ai = 0;
    for (let i = 0; i < 210; i++) if (window.sfm.getCell(i % 30, 2 + Math.floor(i / 30) * 2)?.kind === 'wall') owner++;
    for (let i = 0; i < 300; i++) if (window.sfm.getCell(i % 60, 40 + Math.floor(i / 60))?.kind === 'wall') ai++;
    return { owner, ai, undo: window.sfm.history().undo.length };
  });
  console.log(JSON.stringify({ r, clicks, said, result, ms: Date.now() - t0, toasts: await toasts(page) }, null, 1));
  expect(said).toBe('error: the AI got something wrong');
  expect(result.owner).toBe(210);
  expect(result.ai).toBe(0);
  expect(result.undo, 'one undo step each (as many as undo keeps)').toBe(200);
  expect(errors).toEqual([]);
});

test('M8. two scripts: request one waits; script two runs a batch that does not wait (a room over request one’s room) and starts one that waits (refused); request one fails', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Two scripts', 'empty');
    await window.sfm.save();
  });
  await request(page, 'sfm.createRoom(2, 3, 8, 6)', '', 'AI: one');
  const two = await page.evaluate(async () => {
    const sync = window.sfm.batch('AI: two', () => window.sfm.createRoom(6, 4, 8, 6));
    const waits = await window.sfm.batch('AI: three', async () => window.sfm.createRoom(30, 30, 6, 6)).then(
      () => 'ran',
      (e: Error) => `refused: ${e.message.slice(0, 80)}`,
    );
    return { sync, waits, at30: window.sfm.getCell(30, 30)?.kind };
  });
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const out: string[] = [];
    for (let y = 3; y <= 10; y++) {
      let s = '';
      for (let x = 1; x <= 15; x++) {
        const k = window.sfm.getCell(x, y)?.kind ?? '?';
        s += k === 'empty' ? '.' : k[0];
      }
      out.push(s);
    }
    return out;
  });
  console.log(JSON.stringify({ two, said, after, changes: await page.evaluate(() => window.sfm.changes()), toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});

test('M9. a request works on map 2; the owner deletes map 2; the request draws again and succeeds: where is its room?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const maps = await page.evaluate(async () => {
    await window.sfm.newProject('Delete its map', 'empty');
    const m1 = window.sfm.getLevel()!.id;
    window.sfm.createRoom(2, 2, 10, 10);
    const m2 = window.sfm.addMap('empty', 'Scratch map');
    await window.sfm.save();
    return { m1, m2 };
  });
  await request(page, 'sfm.createRoom(2, 20, 6, 6)', 'sfm.createRoom(6, 6, 8, 8)');
  await openTab(page, 'maps');
  await page.getByTestId('map-row').nth(1).click({ button: 'right' });
  await page.getByText(/^Delete map/).first().click();
  await page.getByRole('button', { name: 'Delete Map' }).click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(300);
  const mapsNow = await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.name));
  const said = await finish(page, true);
  await page.waitForTimeout(300);
  const map1 = await page.evaluate(() => {
    const out: string[] = [];
    for (let y = 1; y <= 14; y++) {
      let s = '';
      for (let x = 1; x <= 14; x++) {
        const k = window.sfm.getCell(x, y)?.kind ?? '?';
        s += k === 'empty' ? '.' : k[0];
      }
      out.push(s);
    }
    return out;
  });
  await page.screenshot({ path: `${SHOTS}/m9-delete-request-map.png` });
  console.log(JSON.stringify({ maps, mapsNow, said, on: await page.evaluate(() => window.sfm.getLevel()!.name), map1, toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});
