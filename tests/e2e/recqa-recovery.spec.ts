/**
 * RECQA (independent recovery tester), held-out end-to-end tests written from the owner's spec
 * (owner-spec-recovery.md Phases 3, 5, 9, 10, 12, 16) before reading the builder's code. They drive the real UI the way
 * the owner would click; window.sfm is used only to make edits quickly, to run AI batches and generators (as an AI
 * helper would), and to read the result. Locators use the spec's own words ("Version History", "Create Backup",
 * "Recover Project", the interrupted-session sentence); `ui` below is the only place that knows the app's controls.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { SourceMapConsumer } from 'source-map-js';
import { gunzipSync } from 'node:zlib';
import { readZip } from '../../src/project/zip';
import { collectErrors, newProject, openTab } from './helpers';

const INTERRUPTED = 'An interrupted session was detected. A recoverable version of this project is available.';
const JARGON = /indexeddb|json|serializ|snapshot id|hash|checksum|uuid|blob|quota|localstorage|transaction|schema|\bprj_|\bver_|\bbak_/i;

// ------------------------------------------------------------------ the app's controls (the only app-specific part)
const ui = {
  /** Open the project menu entry named `name`, in at most two clicks (U1). Returns the clicks it took. */
  async reach(page: Page, name: RegExp): Promise<number> {
    const direct = page.getByRole('button', { name }).or(page.getByRole('menuitem', { name })).first();
    if (await direct.isVisible().catch(() => false)) {
      await direct.click();
      return 1;
    }
    for (const opener of [/^history$/i, /^project$/i, /project menu/i, /^menu$/i, /^file$/i, /more/i, /^backup/i, /version/i]) {
      const o = page.getByRole('button', { name: opener }).first();
      if (!(await o.isVisible().catch(() => false))) continue;
      await o.click();
      const item = page.getByRole('menuitem', { name }).or(page.getByRole('button', { name })).first();
      if (await item.isVisible({ timeout: 1000 }).catch(() => false)) {
        await item.click();
        return 2;
      }
      await page.keyboard.press('Escape');
    }
    throw new Error(`No control named ${name} within two clicks of the editor`);
  },
  history: (page: Page): Locator =>
    page
      .getByRole('dialog')
      .filter({ hasText: /version history/i })
      .last(),
  /** The row of a version whose text matches `text` (innermost element holding it and a Restore button). */
  row: (dlg: Locator, text: RegExp): Locator =>
    dlg
      .locator('li, tr, [role="listitem"], [role="row"], [data-version], div')
      .filter({ hasText: text })
      .filter({ has: dlg.page().getByRole('button', { name: /restore/i }) })
      .last(),
  async openHistory(page: Page): Promise<Locator> {
    await ui.reach(page, /version history/i);
    const d = ui.history(page);
    await expect(d).toBeVisible();
    // TSAVE-2: the window reads its list from browser storage after it opens, saying "Loading…" until then; the
    // tests read the list, so they wait for it (reading at once failed when storage was slow to answer, e.g. under load).
    await expect(d.getByText(/^Loading…$/)).toHaveCount(0, { timeout: 30_000 });
    return d;
  },
  async createBackup(page: Page): Promise<number> {
    return ui.reach(page, /create backup|back up now|make a backup|manual backup/i);
  },
  /** Restore the row matching `text`, through the confirmation. Returns the confirmation's text. */
  async restore(page: Page, dlg: Locator, text: RegExp): Promise<string> {
    await ui
      .row(dlg, text)
      .getByRole('button', { name: /restore/i })
      .first()
      .click();
    // The app asks inside the Version History window (its confirmation panel).
    const confirm = page.getByTestId('vh-confirm').or(page.getByRole('alertdialog')).last();
    await expect(confirm).toBeVisible();
    const said = (await confirm.innerText()).replace(/\s+/g, ' ');
    await confirm
      .getByRole('button', { name: /^(restore( this version)?|yes.*|continue)$/i })
      .last()
      .click();
    return said;
  },
};

async function sfm<T>(page: Page, fn: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(([f, a]) => (window.sfm as unknown as Record<string, (...x: unknown[]) => unknown>)[f as string](...(a as unknown[])) as T, [
    fn,
    args,
  ] as const);
}
const mapNames = (page: Page) => page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.name));
const projectId = (page: Page) => page.evaluate(() => window.sfm.getProject()!.id);

/** Raw records of every object store, for checks below the UI (what browser storage really holds). */
async function rawStores(page: Page, dbName = 'simple-fps-maker'): Promise<Record<string, { key: unknown; value: unknown }[]>> {
  return page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => {
          const db = r.result;
          const names = [...db.objectStoreNames];
          const out: Record<string, { key: unknown; value: unknown }[]> = {};
          const tx = db.transaction(names);
          for (const n of names) {
            out[n] = [];
            const c = tx.objectStore(n).openCursor();
            c.onsuccess = () => {
              const cur = c.result;
              if (!cur) return;
              out[n].push({ key: cur.key, value: cur.value });
              cur.continue();
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
        r.onerror = () => reject(r.error);
      }),
    dbName,
  );
}

/** A timestamped step line in the test output (where a stuck test got to). */
const step = (s: string) => console.log(`[RECQA step ${new Date().toISOString().slice(11, 19)}] ${s}`);
const wait = (ms: number, v: string) => new Promise<string>((r) => setTimeout(() => r(v), ms));

/** Where the page's JavaScript is now (CDP pause), mapped to the source when the build has source maps. */
async function stackOf(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  const paused = new Promise<string>((resolve) => {
    // (The protocol's own event type: AUD-8.)
    cdp.on('Debugger.paused', (e) => {
      const out = e.callFrames.slice(0, 12).map((f) => {
        const file = f.url.replace(/^https?:\/\/[^/]+\//, '');
        const map = `.agents/recqa/dist/${file}.map`;
        if (file && existsSync(map)) {
          const c = new SourceMapConsumer(JSON.parse(readFileSync(map, 'utf8')));
          const o = c.originalPositionFor({ line: f.location.lineNumber + 1, column: f.location.columnNumber ?? 0 });
          if (o.source) return `${o.name ?? f.functionName ?? '?'} ${o.source.replace(/^.*?src\//, 'src/')}:${o.line}`;
        }
        return `${f.functionName || '(anon)'} ${file}:${f.location.lineNumber + 1}:${f.location.columnNumber}`;
      });
      resolve(out.join(' <- '));
    });
  });
  // A JavaScript dialog (beforeunload, alert, confirm) left open blocks the page the same way: say so if one is.
  const dialog = await Promise.race([
    cdp.send('Page.handleJavaScriptDialog', { accept: false }).then(
      () => 'a JavaScript dialog was open (closed now); ',
      () => '',
    ),
    wait(3000, 'Page.handleJavaScriptDialog did not answer; '),
  ]);
  await Promise.race([cdp.send('Debugger.enable'), wait(5000, 'x')]);
  await Promise.race([cdp.send('Debugger.pause'), wait(5000, 'x')]);
  const where = await Promise.race([paused, wait(8000, 'no JavaScript running (the page is waiting, not busy)')]);
  // Let the test end: the stuck page is crashed so closing it does not wait on it (Chrome never answers Page.crash).
  await Promise.race([cdp.send('Page.crash').catch(() => undefined), wait(3000, 'x')]);
  return dialog + where;
}

/** After a reload or a fresh page: the app answers, and sfm.openProject(id) finishes, in reasonable time (else: where it is stuck). */
async function openAfterLoad(page: Page, id: string): Promise<void> {
  const t0 = Date.now();
  const alive = await Promise.race([page.evaluate(() => 'alive'), wait(10_000, 'frozen')]);
  const opened =
    alive === 'alive' ? await Promise.race([page.evaluate((i) => window.sfm.openProject(i).then(() => 'opened'), id), wait(20_000, 'stuck')]) : 'frozen';
  if (opened === 'opened') {
    // The work an open starts in the background (its version, checks) must not freeze the page afterwards either.
    await page.waitForTimeout(3000);
    const after = await Promise.race([page.evaluate(() => 'alive'), wait(10_000, 'frozen')]);
    if (after === 'alive') return;
    const where = await stackOf(page);
    console.log(`[RECQA hang] frozen 3 s after sfm.openProject returned (${Date.now() - t0} ms after load); JS at: ${where}`);
    throw new Error(`The page froze after sfm.openProject returned. JS at: ${where}`);
  }
  const where = await stackOf(page);
  console.log(`[RECQA hang] ${opened} ${Date.now() - t0} ms after load; JS at: ${where}`);
  throw new Error(`After loading, the app ${opened === 'frozen' ? 'did not answer for 10 s' : 'did not finish sfm.openProject in 20 s'}. JS at: ${where}`);
}

// Any test that fails: if its page no longer answers, say where its JavaScript is stuck (RQA-7).
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const r = await Promise.race([page.evaluate(() => 'alive').catch(() => 'gone'), wait(5000, 'frozen')]);
  if (r !== 'frozen') return;
  const where = await stackOf(page);
  console.log(`[RECQA hang] after "${info.title.slice(0, 40)}" failed, the page was frozen; JS at: ${where}`);
});

/** Reload as the owner does (F5), saying first whether the app has unsaved changes (a "Leave this page?" prompt is expected only then). */
async function reload(page: Page): Promise<void> {
  const dirty = await Promise.race([page.evaluate(() => String(window.sfm.isDirty())), wait(5000, 'no answer')]);
  console.log(`[RECQA reload] unsaved changes before the reload: ${dirty}`);
  await page.reload();
}

/** The tab dies at once (its renderer crashes, as when the browser is killed); a new tab of the same browser profile is returned. */
async function killTab(page: Page): Promise<Page> {
  const context = page.context();
  const cdp = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash', { timeout: 10_000 }).catch(() => null);
  step('crashing the tab');
  // TSAVE-2: Chrome never answers Page.crash (the tab it would answer from is gone), so the crash event is awaited,
  // not the command (awaiting it used the whole test time, and the browser context was closed by then).
  void cdp.send('Page.crash').catch(() => undefined);
  await crashed;
  step('crashed; closing it');
  await Promise.race([page.close({ runBeforeUnload: false }).catch(() => undefined), wait(10_000, 'x')]);
  step('opening a new tab');
  const again = await context.newPage();
  step('new tab open');
  return again;
}

async function start(page: Page, name: string): Promise<string[]> {
  const errors = collectErrors(page);
  // Every JavaScript dialog is logged: one left open blocks the page. "Leave this page?" (beforeunload) is answered
  // Leave, as the owner does who reloads on purpose; any other dialog is dismissed.
  page.context().on('dialog', (d) => {
    console.log(`[RECQA dialog] ${d.type()}: ${d.message().slice(0, 120)}`);
    void (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => undefined);
  });
  await page.goto('/');
  await newProject(page, name, 'starter-room');
  return errors;
}

test.describe('RECQA backups and version history (UI)', () => {
  test('U1 U2 B1 H1: Create Backup is one action, quiet, and Version History lists it with time, type and safe-to-restore', async ({ page }) => {
    const errors = await start(page, 'RQA Manual');
    await sfm(page, 'createRoom', 30, 30, 5, 5);
    const clicks = await ui.createBackup(page);
    expect(clicks, 'Create Backup is one menu choice away').toBeLessThanOrEqual(2);
    // A quiet confirmation at most: no dialog to answer for a one-action backup.
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 3000 });
    const dlg = await ui.openHistory(page);
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    expect(text).toMatch(/manual/i);
    expect(text).toMatch(/RQA Manual/);
    expect(text).toMatch(/\d{1,2}:\d{2}/); // a time of day
    expect(text).toMatch(/safe to restore|can be restored|restorable|checked|ok/i);
    expect(text).not.toMatch(JARGON);
    expect(errors).toEqual([]);
  });

  test('H3 H4 H5 U5 H12: restore an earlier version after a plain confirmation; the current state is backed up first and can be restored back; Ctrl+Z cannot mix them', async ({
    page,
  }) => {
    const errors = await start(page, 'RQA Restore');
    await sfm(page, 'save');
    await ui.createBackup(page);
    await page.keyboard.press('Escape');
    await sfm(page, 'addMap', 'starter-room', 'RQA added map');
    await sfm(page, 'save');
    expect(await mapNames(page)).toContain('RQA added map');
    let dlg = await ui.openHistory(page);
    const said = await ui.restore(page, dlg, /manual/i);
    // The spec's warning: what restoring does and that the current state is backed up first.
    expect(said).toMatch(/replace/i);
    expect(said).toMatch(/backup|back up|saved first|copy of your current/i);
    await expect.poll(() => mapNames(page)).not.toContain('RQA added map');
    // RQA-7: a restore is saved; nothing is left unsaved by it.
    expect(await page.evaluate(() => window.sfm.isDirty()), 'the restore left the project unsaved').toBe(false);
    // Ctrl+Z right after a restore must not bring back half of anything: either nothing, or the whole pre-restore state.
    await page.keyboard.press('Escape');
    await page
      .getByTestId('map-canvas')
      .click({ position: { x: 5, y: 5 } })
      .catch(() => {});
    await page.keyboard.press('Control+z');
    const afterUndo = await mapNames(page);
    expect(afterUndo.includes('RQA added map') ? afterUndo.length : afterUndo.length + 1).toBe(2);
    await page.keyboard.press('Control+y');
    // The state from before the restore is a version of its own.
    dlg = await ui.openHistory(page);
    expect((await dlg.innerText()).replace(/\s+/g, ' ')).toMatch(/before restor|restored|previous current|before going back/i);
    await ui.restore(page, dlg, /before restor|previous current|before going back/i);
    await expect.poll(() => mapNames(page)).toContain('RQA added map');
    // A restored project is a normal project: it saves, and reopens as restored.
    await sfm(page, 'save');
    const id = await projectId(page);
    await reload(page);
    await openAfterLoad(page, id);
    expect(await mapNames(page)).toContain('RQA added map');
    expect(errors).toEqual([]);
  });

  test('H11: Version History survives closing and reopening the app', async ({ page }) => {
    await start(page, 'RQA Restart');
    await sfm(page, 'save');
    await ui.createBackup(page);
    const id = await projectId(page);
    // RQA-7: making a backup of a saved project leaves it saved (no "unsaved changes", no "Leave site?" prompt).
    await expect.poll(async () => ((await page.evaluate(() => window.sfm.backups.list())) ?? []).length).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.sfm.isDirty()), 'Create Backup made the saved project unsaved').toBe(false);
    let dlg = await ui.openHistory(page);
    const before = (await dlg.innerText()).replace(/\s+/g, ' ');
    expect(before).toMatch(/manual/i);
    await reload(page);
    await openAfterLoad(page, id);
    await page.keyboard.press('Escape');
    dlg = await ui.openHistory(page);
    expect((await dlg.innerText()).replace(/\s+/g, ' ')).toMatch(/manual/i);
  });

  // Splitting the reload freeze seen in H3/H11 (10:37 build): which step it needs.
  for (const v of [
    { name: 'a: backup finished before the window opens, window open at reload', waitBackup: true, window: true, close: false },
    { name: 'b: window opened while the backup is written, closed before reload', waitBackup: false, window: true, close: true },
    { name: 'c: no window, reload right after Create Backup', waitBackup: false, window: false, close: false },
  ])
    test(`H11 split ${v.name}`, async ({ page }) => {
      await start(page, 'RQA Split');
      await sfm(page, 'save');
      await ui.createBackup(page);
      const id = await projectId(page);
      if (v.waitBackup) await expect.poll(async () => ((await page.evaluate(() => window.sfm.backups.list())) ?? []).length).toBeGreaterThan(0);
      if (v.window) await ui.openHistory(page);
      if (v.close) {
        await page.keyboard.press('Escape');
        await expect(ui.history(page)).toBeHidden();
      }
      await reload(page);
      await openAfterLoad(page, id);
    });

  test('B3 T1: an AI batch makes a Before AI Modification version; a failing one leaves the project exactly as it was', async ({ page }) => {
    const errors = await start(page, 'RQA AI');
    await sfm(page, 'save');
    const before = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels));
    await page.evaluate(() => {
      window.sfm.batch('AI: add a big room', (s) => {
        s.createRoom(30, 30, 10, 10);
      });
    });
    let dlg = await ui.openHistory(page);
    expect((await dlg.innerText()).replace(/\s+/g, ' ')).toMatch(/before (an? )?ai|ai (edit|modification|change)/i);
    await page.keyboard.press('Escape');
    const mid = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels));
    const threw = await page.evaluate(() => {
      try {
        window.sfm.batch('AI: half then fail', (s) => {
          s.createRoom(5, 40, 6, 6);
          throw new Error('model gave up');
        });
        return false;
      } catch {
        return true;
      }
    });
    expect(threw).toBe(true);
    expect(await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels))).toBe(mid);
    // And the version before the first batch restores the project from before any AI change.
    dlg = await ui.openHistory(page);
    await ui.restore(page, dlg, /before (an? )?ai|ai (edit|modification|change)/i);
    await expect.poll(() => page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels))).toBe(before);
    expect(errors).toEqual([]);
  });

  test('B4 B5: map generation and game-pack (campaign) generation each make a Before ... version first', async ({ page }) => {
    test.setTimeout(180_000);
    await start(page, 'RQA Gen');
    await sfm(page, 'save');
    await page.evaluate(() => window.sfm.generateMap({ code: 'RQAE-0001', size: 'small' }));
    let dlg = await ui.openHistory(page);
    expect((await dlg.innerText()).replace(/\s+/g, ' ')).toMatch(/before .*(generat|new map|random map)/i);
    await page.keyboard.press('Escape');
    // TSAVE-2: the window's text is not read again once it is closed (that waited for it until the test timed out),
    // and the pack is made after the script's burst of changes is over: changes a script makes within 30 s of each
    // other share the one version made before the first (SCRIPT_BACKUP_GAP_MS), so a pack made at once kept none of
    // its own and the check below passed on the map generation's version.
    await expect(dlg).toBeHidden();
    await page.waitForTimeout(31_000);
    const r = await page.evaluate(() =>
      (window.sfm as unknown as { generatePack: (o: unknown) => unknown }).generatePack({
        title: 'RQA Pack',
        seed: 'RQAP',
        campaign: { count: 1, story: false },
      }),
    );
    expect(r).toBeTruthy();
    dlg = await ui.openHistory(page);
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    expect(text, 'the pack kept a version of its own').toMatch(/before (campaign|game pack|pack)/i);
    expect(text, 'the map generation’s version is still there').toMatch(/before map generation/i);
  });

  test('U3 U4: no technical words in Version History; routine editing and autosave show no backup pop-ups', async ({ page }) => {
    await start(page, 'RQA Quiet');
    await sfm(page, 'save');
    for (let i = 0; i < 6; i++) {
      await sfm(page, 'createRoom', 30 + i * 6, 30, 4, 4);
      await page.waitForTimeout(700);
    }
    await page.waitForTimeout(4000); // autosave delay is 3 s by default
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const toasts = await page.locator('[role="status"], [role="alert"], .toast, [data-testid*="toast"]').allInnerTexts();
    expect(toasts.join(' ')).not.toMatch(/backup|version/i);
    const dlg = await ui.openHistory(page);
    expect(await dlg.innerText()).not.toMatch(JARGON);
  });
});

test.describe('RECQA crash recovery (UI)', () => {
  test('C1 C2 C3: refresh while editing: the interrupted-session notice with its four choices; Ignore keeps the saved project; Recover brings the work back', async ({
    page,
  }) => {
    const errors = await start(page, 'RQA Crash');
    await sfm(page, 'save');
    const id = await projectId(page);
    const savedNames = await mapNames(page);
    await sfm(page, 'addMap', 'starter-room', 'RQA unsaved map');
    await page.waitForTimeout(4500); // past the autosave delay
    await reload(page);
    await openAfterLoad(page, id);
    const notice = page.getByText(INTERRUPTED);
    await expect(notice).toBeVisible();
    const box = page.getByRole('dialog').filter({ hasText: INTERRUPTED });
    await expect(box.getByRole('button', { name: /recover/i }).first()).toBeVisible();
    await expect(box.getByRole('button', { name: /last (normally )?saved|open (the )?saved/i }).first()).toBeVisible();
    await expect(box.getByRole('button', { name: /compare/i }).first()).toBeVisible();
    await expect(box.getByRole('button', { name: /ignore|not now|later/i }).first()).toBeVisible();
    // Never automatically overwritten: until the owner chooses, the saved project is what is open.
    expect(await mapNames(page)).toEqual(savedNames);
    await box
      .getByRole('button', { name: /ignore|not now|later/i })
      .first()
      .click();
    expect(await mapNames(page)).toEqual(savedNames);
    // Ignored "for now": offered again next time.
    await reload(page);
    await openAfterLoad(page, id);
    await expect(page.getByText(INTERRUPTED)).toBeVisible();
    await page
      .getByRole('dialog')
      .filter({ hasText: INTERRUPTED })
      .getByRole('button', { name: /recover/i })
      .first()
      .click();
    await expect.poll(() => mapNames(page)).toContain('RQA unsaved map');
    expect(errors).toEqual([]);
  });

  test('C4: damaged recovery data is never offered as good and never stops the saved project opening', async ({ page }) => {
    const errors = await start(page, 'RQA Corrupt');
    await sfm(page, 'save');
    const id = await projectId(page);
    await sfm(page, 'addMap', 'starter-room', 'RQA unsaved map');
    await page.waitForTimeout(4500);
    // Damage every stored copy of this project that is not the saved project itself (recovery copies, versions).
    await page.evaluate(
      (pid) =>
        new Promise<void>((resolve, reject) => {
          const r = indexedDB.open('simple-fps-maker');
          r.onsuccess = () => {
            const db = r.result;
            const names = [...db.objectStoreNames].filter((n) => !['meta', 'data', 'files'].includes(n));
            const tx = db.transaction(names, 'readwrite');
            for (const n of names) {
              const c = tx.objectStore(n).openCursor();
              c.onsuccess = () => {
                const cur = c.result;
                if (!cur) return;
                if (JSON.stringify(cur.key).includes(pid) || JSON.stringify(cur.value).slice(0, 4000).includes(pid)) {
                  const v = cur.value as Record<string, unknown>;
                  const bad = { ...v };
                  for (const k of Object.keys(bad))
                    if (k !== 'id' && k !== 'key' && k !== 'projectId' && typeof bad[k] === 'object') bad[k] = { levels: 'garbage', x: [1, 2, 3] };
                  for (const k of Object.keys(bad)) if (typeof bad[k] === 'string' && (bad[k] as string).length > 200) bad[k] = '{"levels": [ broken';
                  cur.update(bad);
                }
                cur.continue();
              };
            }
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          r.onerror = () => reject(r.error);
        }),
      id,
    );
    await reload(page);
    await openAfterLoad(page, id);
    await expect(page.getByTestId('editor')).toBeVisible();
    // Whatever is shown, the damaged copy is not offered as a good recovery that would load garbage.
    const recover = page
      .getByRole('dialog')
      .filter({ hasText: INTERRUPTED })
      .getByRole('button', { name: /recover/i });
    if (
      await recover
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      await recover.first().click();
      // If it was offered, recovering must not replace the project with damaged data.
      const levels = await page.evaluate(() => window.sfm.getProject()!.levels.length);
      expect(levels).toBeGreaterThanOrEqual(1);
    }
    expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('RQA Corrupt');
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });

  test('C5: the tab crashes in the middle of a save: the project still opens whole (the old or the new copy, never a mix)', async ({ page }) => {
    await start(page, 'RQA Kill Save');
    await sfm(page, 'save');
    const id = await projectId(page);
    for (let i = 0; i < 8; i++) await sfm(page, 'addMap', 'starter-room', `RQA big ${i}`);
    await page.evaluate(() => void window.sfm.save());
    const again = await killTab(page);
    await again.goto('/');
    await openAfterLoad(again, id);
    const names = await again.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.name));
    const big = names.filter((n) => n.startsWith('RQA big'));
    expect([0, 8]).toContain(big.length);
  });

  test('C6: the tab crashes while a game pack is being built: the project opens as before the build (nothing half-added), and opening does not hang', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await start(page, 'RQA Kill Gen');
    await sfm(page, 'save');
    const id = await projectId(page);
    const before = await mapNames(page);
    await openTab(page, 'maps');
    await page.getByTestId('generate-pack').click();
    await expect(page.getByTestId('pack-dialog')).toBeVisible();
    await page.getByTestId('pack-generate').click();
    await expect(page.getByTestId('pack-progress')).toBeVisible();
    await page.waitForTimeout(1500);
    const again = await killTab(page);
    await again.goto('/');
    await openAfterLoad(again, id);
    await again.keyboard.press('Escape');
    const names = await again.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.name));
    expect(names, 'the saved project is the one from before the build').toEqual(before);
  });

  test('C7: the tab crashes while an AI batch waits: what is saved is the project from before the batch; any recovery offered is whole', async ({ page }) => {
    await start(page, 'RQA Kill AI');
    await sfm(page, 'save');
    const id = await projectId(page);
    const before = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels));
    await page.evaluate(() => {
      void window.sfm.batch('AI: slow job', async (s) => {
        s.createRoom(30, 30, 6, 6);
        await new Promise((r) => setTimeout(r, 4500));
        s.createRoom(40, 30, 6, 6);
        await new Promise(() => {});
      });
    });
    await page.waitForTimeout(5500);
    const again = await killTab(page);
    await again.goto('/');
    await openAfterLoad(again, id);
    expect(await again.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels))).toBe(before);
  });
});

test.describe('RECQA export and portability', () => {
  test('K4: a restored project exports as standalone HTML with the restored content and none of the version history; exporting changes nothing', async ({
    page,
  }) => {
    await start(page, 'RQA Export');
    // A unique map name, so the export can be searched for what must be in it.
    await sfm(page, 'addMap', 'starter-room', 'RQAKEEPTOKEN');
    await sfm(page, 'save');
    step('K4 backup');
    await ui.createBackup(page);
    await page.keyboard.press('Escape');
    await sfm(page, 'addMap', 'starter-room', 'RQA gone after restore');
    await sfm(page, 'save');
    step('K4 open history');
    const dlg = await ui.openHistory(page);
    await ui.restore(page, dlg, /manual/i);
    step('K4 restore clicked');
    await expect.poll(() => mapNames(page)).not.toContain('RQA gone after restore');
    await page.keyboard.press('Escape');
    step('K4 read stores');
    const storesBefore = JSON.stringify(await rawStores(page));
    const versionsBefore = JSON.stringify(await rawStores(page, 'simple-fps-maker-versions'));
    const projBefore = await page.evaluate(() => JSON.stringify(window.sfm.getProject()));
    step('K4 export');
    const out = await page.evaluate(async () => {
      const r = (await window.sfm.exportGame()) as { base64: string } | null;
      return r?.base64 ?? null;
    });
    step('K4 exported');
    expect(out, 'the export ran').not.toBeNull();
    const html = Buffer.from(out!, 'base64').toString('utf8');
    expect(html.length).toBeGreaterThan(1000);
    // TSAVE-2: the game's data is a zipped package inside the page (base64), so what the game holds is read from
    // what it unpacks to (a text search of the page cannot find a map name in it). The version names are looked for
    // there, not in the page: the page is the app itself, whose code holds those words.
    const tag = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html);
    expect(tag, 'the game data is inside the page').toBeTruthy();
    const zip = await readZip(new Uint8Array(Buffer.from(tag![1], 'base64')));
    const game = new TextDecoder().decode(zip.get('project.json')!);
    const data = [...zip].filter(([k]) => !k.startsWith('assets/')).map(([, v]) => new TextDecoder().decode(v));
    expect(data.length, 'the game data has its project and manifest').toBeGreaterThanOrEqual(2);
    expect(game).toContain('RQAKEEPTOKEN');
    expect(html).not.toContain('RQA gone after restore');
    expect(data.join('\n')).not.toContain('RQA gone after restore');
    expect(data.join('\n')).not.toMatch(/Before Restor|Manual (backup|snapshot)|Automatic Backup|Before AI/i);
    expect(await page.evaluate(() => JSON.stringify(window.sfm.getProject()))).toBe(projBefore);
    // Exporting deletes no backup data.
    step('K4 read stores again');
    const after = await rawStores(page);
    const countOf = (s: Record<string, { key: unknown }[]>) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.length]));
    expect(countOf(after)).toEqual(countOf(JSON.parse(storesBefore)));
    const vAfter = await rawStores(page, 'simple-fps-maker-versions');
    expect(Object.values(vAfter).flat().length, 'Version History has something to lose').toBeGreaterThan(0);
    expect(countOf(vAfter)).toEqual(countOf(JSON.parse(versionsBefore)));
  });
});

test.describe('RECQA compatibility in the browser', () => {
  test('K1: browser storage from before Version History (833de2f) opens: every project, its pictures, and the unsaved work left behind is offered', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const dump = JSON.parse(gunzipSync(readFileSync('tests/fixtures/recqa/pre-recovery-idb.json.gz')).toString('utf8')) as {
      dbName: string;
      dbVersion: number;
      ids: Record<string, string>;
      stores: Record<string, unknown[]>;
    };
    // A blank page of the app's own address (same browser storage), so the old data is in place before the app starts.
    await page.route('**/rqa-blank', (r) => r.fulfill({ body: '<html><body>blank</body></html>', contentType: 'text/html' }));
    await page.goto('/rqa-blank');
    await page.evaluate(
      (d) =>
        new Promise<void>((resolve, reject) => {
          const dec = (v: unknown): unknown => {
            if (Array.isArray(v)) return v.map(dec);
            if (v && typeof v === 'object') {
              const o = v as Record<string, unknown>;
              if (typeof o.__u8 === 'string' && Object.keys(o).length === 1) return Uint8Array.from(atob(o.__u8), (c) => c.charCodeAt(0));
              return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, dec(x)]));
            }
            return v;
          };
          const r = indexedDB.open(d.dbName, d.dbVersion);
          r.onupgradeneeded = () => {
            const db = r.result;
            for (const s of ['meta', 'data', 'backup', 'autosave']) db.createObjectStore(s, { keyPath: 'id' });
            db.createObjectStore('files', { keyPath: 'key' }).createIndex('projectId', 'projectId');
          };
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction(Object.keys(d.stores), 'readwrite');
            for (const [s, recs] of Object.entries(d.stores)) for (const rec of recs) tx.objectStore(s).put(dec(rec));
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          r.onerror = () => reject(r.error);
        }),
      dump,
    );
    await page.goto('/');
    for (const name of ['Old Release Test', 'Old Generated Campaign', 'Old Legacy Rich', 'Old Small'])
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    // The representative project: its six maps and its seven pictures and sounds, nothing repaired.
    await page.evaluate((id) => window.sfm.openProject(id), dump.ids.rep);
    expect(await mapNames(page)).toEqual(['Gate (second save)', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two']);
    expect(await page.evaluate(() => window.sfm.getProject()!.assets.length)).toBe(7);
    // No message says it was repaired or damaged: no window, pop-up note or Activity line ("… needed repairs" too).
    // (TSAVE-2: not any text on the page, which also matched the built-in "Damaged Wall" texture on the texture shelf.)
    const said = page.locator('[role="dialog"], [data-testid="toasts"], [data-testid="activity-list"]').filter({ hasText: /repair|damaged/i });
    await expect(said).toHaveCount(0);
    // The generated campaign: its unsaved change, left by a tab that closed, is offered (not applied).
    await page.keyboard.press('Escape');
    await page.evaluate((id) => window.sfm.openProject(id), dump.ids.gen);
    await expect(
      page
        .getByRole('dialog')
        .filter({ hasText: /recover|interrupted|unsaved/i })
        .first(),
    ).toBeVisible();
    expect(await mapNames(page)).not.toContain('Edited but not saved');
    expect(await page.evaluate(() => window.sfm.getProject()!.settings.checkpointRespawn)).toBe('persistent');
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });
});

test.describe('RECQA storage section', () => {
  test('S2 S4 U7: Backup and Storage Settings show what is stored and warn when space is low; the interval is kept after a reload', async ({ page }) => {
    // The browser says its storage is 90% full.
    await page.addInitScript(() => {
      const s = navigator.storage as unknown as { estimate: () => Promise<{ usage: number; quota: number }> };
      if (s) s.estimate = async () => ({ usage: 900 * 1024 * 1024, quota: 1000 * 1024 * 1024 });
    });
    const errors = await start(page, 'RQA Storage');
    await sfm(page, 'save');
    await ui.createBackup(page);
    await ui.reach(page, /backup and storage settings/i);
    const box = page.getByTestId('vh-storage');
    await expect(box).toBeVisible();
    const usage = (await page.getByTestId('vh-usage').innerText()).replace(/\s+/g, ' ');
    expect(usage).toMatch(/Backup storage used: \d/);
    expect(usage).toMatch(/Stored versions: [1-9]/);
    expect(usage).toMatch(/Manual backups: 1\b/);
    await expect(page.getByTestId('vh-low')).toBeVisible();
    expect(await box.innerText()).not.toMatch(JARGON);
    const every = page.getByTestId('vh-every').locator('input');
    await every.fill('5');
    await every.press('Enter');
    await page.keyboard.press('Escape');
    const sid = await projectId(page);
    await reload(page);
    await openAfterLoad(page, sid);
    await ui.reach(page, /backup and storage settings/i);
    await expect(page.getByTestId('vh-every').locator('input')).toHaveValue('5');
    expect(errors).toEqual([]);
  });
});

test.describe('RECQA two tabs', () => {
  test("A6: two tabs on one project: a backup made in one is listed in the other; a restore in one never silently drops the other tab's unsaved work", async ({
    page,
    context,
  }) => {
    await start(page, 'RQA Two Tabs');
    await sfm(page, 'save');
    const id = await projectId(page);
    await ui.createBackup(page);
    const b = await context.newPage();
    await b.goto('/');
    await openAfterLoad(b, id);
    await b.keyboard.press('Escape');
    // Tab A: unsaved work.
    await sfm(page, 'addMap', 'starter-room', 'RQA tab A unsaved');
    // Tab B: unsaved work of its own too, so its restore keeps a new version first. (TSAVE-2: with nothing changed in
    // tab B, the manual backup already holds its project, and since RQA-1 a restore then reuses that version instead of
    // making another, so there was no version made in tab B for tab A to list.)
    await sfm(b, 'addMap', 'starter-room', 'RQA tab B unsaved');
    // Tab B: restores the manual backup through the window.
    const dlg = await ui.openHistory(b);
    expect((await dlg.innerText()).replace(/\s+/g, ' ')).toMatch(/manual/i);
    await ui.restore(b, dlg, /manual/i);
    await expect(b.getByTestId('vh-note')).toBeVisible();
    await expect(b.getByTestId('vh-note')).toContainText('Before Restoring a Version');
    expect(await mapNames(b)).not.toContain('RQA tab B unsaved');
    // Tab A saves: it must not silently replace what tab B restored, and A's work stays open.
    await page.keyboard.press('Escape');
    const saved = await page.evaluate(() => window.sfm.save());
    expect(saved, 'tab A is asked which version to keep, not silently saved over the restore').toBe(false);
    await expect(
      page
        .getByRole('dialog')
        .filter({ hasText: /another tab|other (tab|window|copy)/i })
        .first(),
    ).toBeVisible();
    expect(await mapNames(page)).toContain('RQA tab A unsaved');
    // Both tabs see the same history: tab A lists the version tab B made before restoring.
    await page.keyboard.press('Escape');
    const a = await ui.openHistory(page);
    await expect(
      a
        .getByTestId('vh-item')
        .filter({ hasText: /before restor/i })
        .first(),
    ).toBeVisible();
  });
});

test.describe('RECQA restore during generation', () => {
  test('A3: a version restored while a game pack is being built: the project is the restored version, never the pack mixed into it', async ({ page }) => {
    test.setTimeout(300_000);
    const errors = await start(page, 'RQA Restore During Pack');
    await sfm(page, 'save');
    const before = await mapNames(page);
    const v = await page.evaluate(() => window.sfm.backups.create('RQA before pack'));
    expect(v, 'a manual backup was made').toBeTruthy();
    await openTab(page, 'maps');
    await page.getByTestId('generate-pack').click();
    await expect(page.getByTestId('pack-dialog')).toBeVisible();
    // A small pack (two campaign maps, nothing else) keeps the run short; still several steps, so there is time to restore.
    for (const id of ['pack-horde', 'pack-deathmatch', 'pack-team']) {
      const box = page.getByTestId(id);
      if (await box.isChecked().catch(() => false)) await box.setChecked(false).catch(() => undefined);
    }
    await page.getByTestId('pack-generate').click();
    await expect(page.getByTestId('pack-progress')).toBeVisible();
    // While it builds: a script restores the backup (the owner cannot reach the window while the pack window is open).
    const restored = await page.evaluate((id) => window.sfm.backups.restore(id), (v as { id: string }).id);
    const said = await page.evaluate(() => window.sfm.lastError());
    console.log(`[A3] restore during pack build: ${restored} ${JSON.stringify(said)}`);
    // Wait for the build to end either way (summary, or the window says nothing was added).
    await expect(page.getByTestId('pack-progress')).toHaveCount(0, { timeout: 240_000 });
    const names = await mapNames(page);
    if (restored) {
      // The restored version is what is open: the pack built from the old state is not added on top of it.
      expect(names, 'restored, then the pack must not be added').toEqual(before);
    } else {
      // Refused: the pack goes in whole (or is refused whole); either way never half.
      expect(names.length === before.length || names.length >= before.length + 2, `whole or nothing: ${names.join(', ')}`).toBe(true);
      expect(String((said as { message?: string } | null)?.message ?? said)).toMatch(/running|wait|busy|generat/i);
    }
    expect(errors.filter((e) => !/changed while the pack/i.test(e))).toEqual([]);
  });
});

test.describe('RECQA keyboard', () => {
  test('U6: Version History works from the keyboard: Tab reaches its buttons, Esc closes it, focus is not trapped afterwards', async ({ page }) => {
    const errors = await start(page, 'RQA Keyboard');
    await sfm(page, 'save');
    await ui.createBackup(page);
    await page.keyboard.press('Escape');
    const dlg = await ui.openHistory(page);
    // Tab through the window: focus stays inside it and lands on its buttons (Restore… among them).
    const seen: string[] = [];
    for (let k = 0; k < 25; k++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return a
          ? { inside: !!a.closest('[role="dialog"]'), tag: a.tagName, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 40) }
          : null;
      });
      expect(f?.inside, `Tab ${k} stays in the window (${JSON.stringify(f)})`).toBe(true);
      if (f?.tag === 'BUTTON') seen.push(f.text);
    }
    expect(seen.join(' | ')).toMatch(/restore/i);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    // After closing, the keyboard reaches the toolbar again (History button).
    let back = false;
    for (let k = 0; k < 40 && !back; k++) {
      await page.keyboard.press('Tab');
      back = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'history-button');
    }
    expect(back, 'Tab reaches the History button after the window closed').toBe(true);
    expect(errors).toEqual([]);
  });

  test('U6b (TSAVE-3): the keyboard goes round inside Version History both ways: Tab from its last button to its first, Shift+Tab back', async ({ page }) => {
    const errors = await start(page, 'RQA Keyboard Round');
    await sfm(page, 'save');
    await ui.createBackup(page);
    await page.keyboard.press('Escape');
    const dlg = await ui.openHistory(page);
    const focused = () =>
      page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return { inside: !!a?.closest('[role="dialog"]'), name: (a?.getAttribute('aria-label') || a?.innerText || '').trim().slice(0, 40) };
      });
    // The window's last button is Done and its first is Close (its corner X).
    await dlg.getByRole('button', { name: 'Done' }).focus();
    await page.keyboard.press('Tab');
    expect(await focused(), 'Tab from Done goes round to the first button').toEqual({ inside: true, name: 'Close' });
    await page.keyboard.press('Shift+Tab');
    expect(await focused(), 'Shift+Tab from the first button goes round to Done').toEqual({ inside: true, name: 'Done' });
    // Shift+Tab all the way round stays inside and passes its Restore… buttons.
    const seen: string[] = [];
    for (let k = 0; k < 30; k++) {
      await page.keyboard.press('Shift+Tab');
      const f = await focused();
      expect(f.inside, `Shift+Tab ${k} stays in the window (${JSON.stringify(f)})`).toBe(true);
      seen.push(f.name);
    }
    expect(seen.join(' | ')).toMatch(/restore/i);
    // Closed: the keyboard is not held any more (Tab reaches the toolbar's History button).
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    let back = false;
    for (let k = 0; k < 40 && !back; k++) {
      await page.keyboard.press('Tab');
      back = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'history-button');
    }
    expect(back, 'Tab reaches the History button after the window closed').toBe(true);
    expect(errors).toEqual([]);
  });
});
