/**
 * Critic 4 (saving and the player shell): held-out tests the builders never saw. Each states what SHOULD happen for
 * the owner or the player; a failure is a bug. Probes print what they saw (JSON).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** Keep one store of browser storage busy (a slow disk) until release(). */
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

/** The kinds of these cells of the first floor of the saved project. */
async function storedKinds(page: Page, id: string, cells: [number, number][]): Promise<string[] | null> {
  return page.evaluate(
    ({ id, cells }) =>
      new Promise<string[] | null>((resolve) => {
        const r = indexedDB.open('simple-fps-maker', 1);
        r.onsuccess = () => {
          const db = r.result;
          const g = db.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            db.close();
            const rec = g.result as { project: { levels: { floors: { width: number; cells: { kind: string }[] }[] }[] } } | undefined;
            if (!rec) return resolve(null);
            const f = rec.project.levels[0].floors[0];
            resolve(cells.map(([x, y]) => f.cells[y * f.width + x].kind));
          };
        };
      }),
    { id, cells },
  );
}
const at = (page: Page, cells: [number, number][]) => page.evaluate((cells) => cells.map(([x, y]) => window.sfm.getCell(x, y)?.kind ?? '?'), cells);

/** How many recovery copies of a project the browser holds. */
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

// ------------------------------------------------------------------ 1. SH-26: the on-screen pause button in a conversation that holds the game

for (const vp of [
  { name: 'phone', width: 844, height: 390 },
  { name: 'desktop', width: 1600, height: 940 },
] as const)
  test.describe(`1. ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === 'phone', isMobile: vp.name === 'phone' });
    test(`1 (${vp.name}). a conversation that can't be skipped asks a question; the player presses the on-screen pause button: no pause menu under the conversation, and no answer taken while paused`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const errors = collectErrors(page);
      if (vp.name === 'phone') await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
      await home(page);
      const talk = await page.evaluate(async () => {
        const sfm = window.sfm;
        await sfm.newProject('Pause in a talk', 'empty');
        sfm.createRoom(4, 4, 26, 10, { roomHeight: 32 });
        sfm.placePlayerStart(6, 8, 0);
        sfm.placeThing(28, 8, 'exit');
        const t = sfm.addDialogue('Question', { skippable: false });
        const ask = sfm.addLine(t, 'Which way, soldier? Think before you answer.', { voiced: false });
        sfm.addChoice(t, ask, 'Left', { set: { went_left: true } });
        sfm.addChoice(t, ask, 'Right', { set: { went_right: true } });
        return t;
      });
      await expect(page.getByTestId('editor')).toBeVisible();
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
      expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
      await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
      const btn = page.getByTestId(vp.name === 'phone' ? 'touch-pause' : 'play-pause');
      if (await btn.isVisible()) {
        if (vp.name === 'phone') await btn.tap();
        else await btn.click();
      }
      await page.waitForTimeout(400);
      const menu = await page.getByTestId('play-menu').count();
      // Every menu button, scrolled into the menu's view, must be what the player sees at its centre.
      const covered = menu
        ? await page.evaluate(() => {
            const out: string[] = [];
            for (const b of document.querySelectorAll<HTMLElement>('[data-testid="play-menu"] button')) {
              b.scrollIntoView({ block: 'center' });
              const r = b.getBoundingClientRect();
              if (!r.width || !r.height) continue;
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (!hit || !b.contains(hit)) out.push(`${b.textContent?.trim()} (under ${hit ? (hit as HTMLElement).className || hit.tagName : 'nothing'})`);
            }
            return out;
          })
        : [];
      let answeredWhilePaused = false;
      if (menu && (await page.getByTestId('dialogue').isVisible())) {
        await page.getByTestId('dialogue-choices').getByText('Right').click({ force: true });
        await page.waitForTimeout(300);
        answeredWhilePaused = (await page.getByTestId('play-menu').count()) > 0 && (await page.getByTestId('dialogue').count()) === 0;
      }
      await page.screenshot({ path: `.agents/critic5-ss/c4copy-shots/heldout1-${vp.name}.png` });
      console.log(JSON.stringify({ vp: vp.name, menu, covered, answeredWhilePaused }));
      expect(covered, 'pause menu buttons hidden under the conversation box').toEqual([]);
      expect(answeredWhilePaused, 'the question answered while the game was paused').toBe(false);
      expect(errors).toEqual([]);
    });
  });

// ------------------------------------------------------------------ 2. one tab, two saves at the same moment

test('2. one tab only: the first Android app makes the signing key and saves it on a slow disk; an AI helper saves (sfm.save) meanwhile: no question about "another tab or window"', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('One tab', 'empty');
    sfm.createRoom(4, 4, 12, 8, { roomHeight: 32 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    await sfm.save();
    sfm.createRoom(30, 2, 6, 6); // the owner's unsaved room
  });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-android').click();
  await holdStore(page, 'meta');
  await page.getByTestId('export-go').click();
  // The key is in the project (and its save waits for the disk).
  await expect
    .poll(() => page.evaluate(() => !!(window.sfm.getProject()!.settings as { export: { signingKey?: unknown } }).export.signingKey), { timeout: 60_000 })
    .toBe(true);
  await page.evaluate(() => {
    (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
  });
  await page.waitForTimeout(300);
  await release(page);
  const saved = await page.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
  await page.waitForTimeout(1000);
  const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
  console.log(JSON.stringify({ saved, asked, lastError: await page.evaluate(() => window.sfm.lastError()) }));
  expect(asked, 'asked which version to keep, with no other tab or window').toBe(false);
  expect(saved).toBe(true);
});

// ------------------------------------------------------------------ 3. SAV-3: Recover while an AI request waits

test('3. the recovery question is showing when an AI request starts and waits; the owner recovers; the request fails: the recovered changes stay, undo and redo never bring the failed request’s room back, and Ctrl+S keeps them', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Recover while asked', 'empty');
    return window.sfm.getProject()!.id;
  });
  // Another tab draws a room and crashes before saving: its recovery copy is left.
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('editor')).toBeVisible();
  await other.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
  await other.close();
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  // While the question shows, an AI helper starts a request: a room, then it waits.
  await page.evaluate(() => {
    const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
    w.done = window.sfm
      .batch('AI: request', async () => {
        window.sfm.createRoom(2, 20, 6, 6);
        const ok = await new Promise<boolean>((r) => (w.finish = r));
        if (!ok) throw new Error('the AI got something wrong');
        return 'ok';
      })
      .catch((e: Error) => e.message);
  });
  await page.getByTestId('recover-accept').click();
  await expect.poll(() => at(page, [[20, 2]])).toEqual(['wall']);
  await page.evaluate(() => (window as unknown as { finish: (ok: boolean) => void }).finish(false));
  expect(await page.evaluate(() => (window as unknown as { done: Promise<string> }).done)).toBe('the AI got something wrong');
  await page.waitForTimeout(300);
  const cells: [number, number][] = [
    [20, 2], // recovered
    [2, 20], // the failed request's
  ];
  const seen = [(await at(page, cells)).join(' ')];
  for (const key of ['Control+z', 'Control+y', 'Control+z', 'Control+Shift+z']) {
    await page.keyboard.press(key);
    seen.push((await at(page, cells)).join(' '));
  }
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const stored = await storedKinds(page, id, cells);
  console.log(JSON.stringify({ seen, stored }));
  expect(seen[0], 'after the request failed').toBe('wall empty');
  expect(
    seen.filter((s) => s.endsWith('wall')),
    'the failed request’s room brought back by undo or redo',
  ).toEqual([]);
  expect(seen.at(-1)).toBe('wall empty');
  expect(stored).toEqual(['wall', 'empty']);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ 4. SAV-31: the art windows that save slowly

for (const which of ['Adjust texture', 'Sprite sheet', 'Pixel art'] as const)
  test(`4 (${which}). its Save waits on a slow disk; the owner closes it and starts a new sprite, names it and draws: the save finishing never closes that drawing`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    const png = await page.evaluate(async () => {
      await window.sfm.newProject(`Slow ${Math.random()}`, 'empty');
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 32;
      const g = c.getContext('2d')!;
      g.fillStyle = '#c03030';
      g.fillRect(0, 0, 32, 32);
      g.fillStyle = '#3050c0';
      g.fillRect(32, 0, 32, 32);
      const b = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'))).arrayBuffer());
      let s = '';
      for (const x of b) s += String.fromCharCode(x);
      return btoa(s);
    });
    await openTab(page, 'library');
    const before = await page.evaluate(() => window.sfm.getProject()!.assets.length);
    if (which === 'Adjust texture') {
      await page.getByTestId('lib-adjust').click();
      await expect(page.getByTestId('adjust-save')).toBeEnabled({ timeout: 10_000 });
      await holdStore(page, 'files');
      await page.getByTestId('adjust-save').click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('adjust-texture')).toHaveCount(0);
    } else if (which === 'Sprite sheet') {
      const chooser = page.waitForEvent('filechooser');
      await page.getByTestId('lib-import-sheet').click();
      await (
        await chooser
      ).setFiles([
        { name: 'Two frames.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
        {
          name: 'Two frames.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify({ frameW: 32, frameH: 32, animations: [{ name: 'walk', frames: [0, 1], fps: 8, loop: true }] })),
        },
      ]);
      await expect(page.getByTestId('sheet-save')).toBeEnabled({ timeout: 10_000 });
      await holdStore(page, 'files');
      await page.getByTestId('sheet-save').click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('sprite-sheet')).toHaveCount(0);
    } else {
      await page.getByTestId('lib-new-texture').click();
      const box = (await page.getByTestId('pa-canvas').boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await holdStore(page, 'files');
      await page.getByTestId('pa-save').click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      if (await page.getByTestId('pa-discard').count()) await page.getByTestId('pa-discard').click();
      await expect(page.getByTestId('pixel-art')).toHaveCount(0);
    }
    // The owner does not wait: a new sprite, named and drawn.
    await page.getByTestId('lib-new-sprite').click();
    await expect(page.getByTestId('pixel-art')).toBeVisible();
    await page.getByTestId('pa-name').fill('My hero');
    const box = (await page.getByTestId('pa-canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 });
    await page.mouse.up();
    await release(page);
    await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.length), { timeout: 20_000 }).toBe(before + 1);
    await page.waitForTimeout(800);
    await expect(page.getByTestId('pixel-art'), 'the drawing window, with its unsaved drawing').toBeVisible();
    await expect(page.getByTestId('pa-name')).toHaveValue('My hero');
    expect(errors).toEqual([]);
  });

// ------------------------------------------------------------------ 5. SAV-4: three tabs, three save paths, at the same moment

async function tabWith(context: BrowserContext, id: string): Promise<Page> {
  const p = await context.newPage();
  await p.goto('/');
  await p.waitForFunction(() => !!window.sfm);
  await p.evaluate((id) => window.sfm.openProject(id), id);
  await expect(p.getByTestId('editor')).toBeVisible();
  return p;
}

test('5. three tabs on one project save at the same moment, five rounds (Ctrl+S in one, sfm.save in two): exactly one is saved, the two others are asked and keep their room open; storage has only the saved one', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Three at once', 'empty');
    return window.sfm.getProject()!.id;
  });
  const tabs = [page, await tabWith(context, id), await tabWith(context, id)];
  for (const [i, p] of tabs.entries())
    await p.evaluate((i) => {
      const w = window as unknown as { go: BroadcastChannel; result: Promise<boolean> | null };
      w.result = null;
      w.go = new BroadcastChannel('critic4-three');
      w.go.onmessage = () => {
        if (i === 0) {
          // Ctrl+S, as the keyboard sends it.
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
          w.result = Promise.resolve(true);
        } else w.result = window.sfm.save();
      };
    }, i);
  const rounds: string[] = [];
  for (let r = 0; r < 5; r++) {
    const spots = tabs.map((_, i) => ({ x: 1 + i * 14, y: 1 + r * 8 }));
    for (const [i, p] of tabs.entries()) await p.evaluate(({ x, y }) => window.sfm.createRoom(x, y, 5, 5), spots[i]);
    await page.evaluate(() => {
      const c = new BroadcastChannel('critic4-three');
      c.postMessage('now');
      c.close();
    });
    await page.waitForTimeout(2500);
    const state = [];
    for (const [i, p] of tabs.entries()) {
      const asked = await p.getByText('Saved somewhere else meanwhile').isVisible();
      const dirty = await p.evaluate(() => window.sfm.isDirty());
      const mine = (await at(p, [[spots[i].x, spots[i].y]]))[0];
      state.push({ asked, dirty, mine });
    }
    const stored = await storedKinds(
      page,
      id,
      spots.map((s) => [s.x, s.y]),
    );
    const winners = state.map((s, i) => (!s.asked && !s.dirty ? i : -1)).filter((i) => i >= 0);
    const ok =
      winners.length === 1 &&
      state.every((s, i) => (i === winners[0] ? true : s.asked && s.dirty && s.mine === 'wall')) &&
      stored!.every((k, i) => (i === winners[0] ? k === 'wall' : k === 'empty'));
    rounds.push(ok ? 'one saved, two asked, nothing lost' : JSON.stringify({ state, stored }));
    // The two asked open the saved copy, so every tab goes on from it.
    for (const [i, p] of tabs.entries())
      if (i !== winners[0] && (await p.getByText('Saved somewhere else meanwhile').isVisible())) {
        await p.getByRole('button', { name: 'Open the other copy (drop mine)' }).click();
        await expect.poll(() => at(p, [[spots[winners[0] ?? 0].x, spots[winners[0] ?? 0].y]])).toEqual(['wall']);
      }
  }
  console.log(JSON.stringify(rounds));
  expect(new Set(rounds)).toEqual(new Set(['one saved, two asked, nothing lost']));
});
