/**
 * Critic 5 (API) probe for API-40 and API-12: every way an owner's hold can lose its release. Mouse,
 * pen and touch on the map, the Light slider, a number box, the right-click menu. After the hold is
 * lost, scripts must not be told "busy" for ever, a call waiting on the hold must go on, and moving
 * over the map with nothing pressed must paint nothing.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { cellPoint } from './helpers';

async function open(page: Page, name: string): Promise<CDPSession> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 14, 12);
    window.sfm.createRoom(30, 2, 10, 8);
    window.sfm.placeThing(8, 6, 'pickup_health');
  });
  return page.context().newCDPSession(page);
}

/** One changing call: null when it worked, else its error code ('busy'). */
const busy = (page: Page) =>
  page.evaluate(() => {
    try {
      window.sfm.select([{ x: 5, y: 5 }]);
    } catch {
      // the code says
    }
    return window.sfm.lastError()?.code ?? null;
  });

const mouse = (cdp: CDPSession, type: string, x: number, y: number, buttons: number, pointerType: 'mouse' | 'pen' = 'mouse', button = 'left') =>
  cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : button, buttons, clickCount: 1, pointerType } as never);

const kinds = (page: Page, cells: [number, number][]) => page.evaluate((cs) => cs.map(([x, y]) => window.sfm.getCell(x, y)?.kind), cells);

/**
 * Start sfm.newProject just before the hold, with storage made slow, so it is still writing the open
 * project's recovery copy when the owner presses: it then waits for the hold to end (as the builders'
 * own test does). A call made while the hold is already on answers busy at once instead (documented).
 */
const startWaiting = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { made: string; slowed?: boolean; before: string };
    if (!w.slowed) {
      w.slowed = true;
      const was = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
      Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
        configurable: true,
        get() {
          return was.get!.call(this);
        },
        set(fn: ((ev: Event) => void) | null) {
          was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), 1200)));
        },
      });
    }
    window.sfm.createRoom(44, 2, 6, 6); // unsaved: leaving writes its recovery copy first
    w.made = 'waiting';
    w.before = window.sfm.getProject()!.id;
    window.sfm.newProject('After the hold', 'empty').then(
      () => (w.made = 'done'),
      (e) => (w.made = 'failed: ' + String(e).slice(0, 60)),
    );
  });
/** Keep holding past the slowed recovery copy, then say which project is open (the old one while it waits). */
const holdOn = async (page: Page) => {
  await page.waitForTimeout(1700);
  return page.evaluate(() => (window.sfm.getProject()!.id === (window as unknown as { before: string }).before ? 'old still open' : 'swapped while held'));
};
const waited = async (page: Page) => {
  for (let i = 0; i < 120; i++) {
    const m = await page.evaluate(() => (window as unknown as { made: string }).made);
    if (m !== 'waiting') return m;
    await page.waitForTimeout(100);
  }
  return 'still waiting after 12 s';
};

const log: Record<string, unknown> = {};
test.afterEach(({}, info) => fs.writeFileSync(`.agents/critic5-api/probe-hold-${info.title.split(' ')[0]}.json`, JSON.stringify(log, null, 1)));

test('K1 pen: a pen lifted while its release is lost, then hovering, paints nothing and frees scripts', async ({ page }) => {
  const cdp = await open(page, 'K1');
  await page.evaluate(() => window.sfm.setTool('wall'));
  const a = await cellPoint(page, 20, 20);
  const b = await cellPoint(page, 24, 20);
  await mouse(cdp, 'mouseMoved', a.x, a.y, 0, 'pen');
  await startWaiting(page);
  await mouse(cdp, 'mousePressed', a.x, a.y, 1, 'pen');
  await mouse(cdp, 'mouseMoved', b.x, b.y, 1, 'pen');
  const during = await busy(page);
  const meanwhile = await holdOn(page);
  // The pen is lifted but the browser never says so: it hovers down the map.
  for (const y of [22, 24, 26]) {
    const p = await cellPoint(page, 24, y);
    await mouse(cdp, 'mouseMoved', p.x, p.y, 0, 'pen');
  }
  const painted = await kinds(page, [[24, 22], [24, 24], [24, 26]]);
  const after = await busy(page);
  const made = await waited(page);
  log.K1 = { during, meanwhile, painted, after, made };
  expect(during).toBe('busy');
  expect.soft(meanwhile, 'newProject waits').toBe('old still open');
  expect.soft(painted, 'hovering the pen paints nothing').toEqual(['empty', 'empty', 'empty']);
  expect.soft(after, 'scripts after the pen hovered with nothing pressed').toBeNull();
  expect(made, 'newProject waiting on the hold').toBe('done');
});

test('K2 touch: a touch drag cancelled, or lost while the window goes away, frees scripts', async ({ page }) => {
  const cdp = await open(page, 'K2');
  await page.evaluate(() => window.sfm.setTool('wall'));
  const out: Record<string, unknown> = {};
  for (const ending of ['touchCancel', 'blur', 'hidden'] as const) {
    const a = await cellPoint(page, 20, 18);
    const b = await cellPoint(page, 23, 18);
    await startWaiting(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (a.x + b.x) / 2, y: a.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x, y: b.y, id: 1 }] });
    const during = await busy(page);
    const meanwhile = await holdOn(page);
    if (ending === 'touchCancel') await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    else if (ending === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    const after = await busy(page);
    const made = await waited(page);
    if (ending === 'hidden')
      await page.evaluate(() => {
        delete (document as unknown as Record<string, unknown>).hidden;
        delete (document as unknown as Record<string, unknown>).visibilityState;
      });
    out[ending] = { during, meanwhile, after, made };
    // The browser still thinks finger 1 is down after blur or hidden: lift it before the next case.
    if (ending !== 'touchCancel') await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.evaluate(() => {
      window.sfm.createRoom(2, 2, 14, 12);
      window.sfm.setTool('wall');
    });
    await page.waitForTimeout(300);
  }
  log.K2 = out;
  for (const [k, v] of Object.entries(out)) expect.soft(v, k).toEqual({ during: 'busy', meanwhile: 'old still open', after: null, made: 'done' });
});

test('K3 the Light slider: blur, a release off the window, and a lost release', async ({ page }) => {
  const cdp = await open(page, 'K3');
  const out: Record<string, unknown> = {};
  for (const ending of ['blur', 'released off the window', 'lost, then a click on the map', 'lost, then only moving over the map'] as const) {
    await page.evaluate(() => {
      window.sfm.setTool('select');
      window.sfm.selectRoom(5, 5);
    });
    const slider = page.getByTestId('prop-light');
    await expect(slider).toBeVisible();
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await mouse(cdp, 'mouseMoved', box.x + box.width * 0.8, y, 0);
    await startWaiting(page);
    await mouse(cdp, 'mousePressed', box.x + box.width * 0.8, y, 1);
    await mouse(cdp, 'mouseMoved', box.x + box.width * 0.5, y, 1);
    const during = await busy(page);
    const meanwhile = await holdOn(page);
    const m = await cellPoint(page, 24, 22);
    if (ending === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else if (ending === 'released off the window') {
      await mouse(cdp, 'mouseMoved', -30, y, 1);
      await mouse(cdp, 'mouseReleased', -30, y, 0);
    } else if (ending === 'lost, then a click on the map') {
      await mouse(cdp, 'mouseMoved', m.x, m.y, 0);
      await mouse(cdp, 'mousePressed', m.x, m.y, 1);
      await mouse(cdp, 'mouseReleased', m.x, m.y, 0);
    } else {
      await mouse(cdp, 'mouseMoved', m.x, m.y, 0);
      await mouse(cdp, 'mouseMoved', m.x + 30, m.y, 0);
    }
    const after = await busy(page);
    const made = await waited(page);
    out[ending] = { during, meanwhile, after, made };
    await page.evaluate(() => {
      window.sfm.createRoom(2, 2, 14, 12);
      window.sfm.createRoom(30, 2, 10, 8);
    });
  }
  log.K3 = out;
  for (const [k, v] of Object.entries(out)) expect.soft(v, k).toMatchObject({ during: 'busy', after: null, made: 'done' });
});

test('K4 a number box typed in, then the window loses focus or the tab is hidden for real', async ({ page, context }) => {
  const cdp = await open(page, 'K4');
  const out: Record<string, unknown> = {};
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.selectRoom(5, 5);
  });
  const box = page.getByTestId('prop-floor-height').locator('input');
  await box.click();
  // Asked for first; the owner starts typing while it writes the recovery copy.
  await startWaiting(page);
  await box.fill('');
  await page.keyboard.type('3');
  out.typing = await busy(page);
  out.meanwhile = await holdOn(page);
  // Real focus loss: stop pretending every page is focused, then bring another tab to the front.
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await page.evaluate(() => {
    const w = window as unknown as { seen: string[] };
    w.seen = [];
    window.addEventListener('blur', () => w.seen.push('window blur'));
    document.addEventListener('visibilitychange', () => w.seen.push('visibility ' + document.visibilityState));
    document.addEventListener('focusout', (e) => w.seen.push('focusout ' + (e.target as HTMLElement).tagName));
  });
  const other = await context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await page.waitForTimeout(500);
  out.events = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  out.hasFocus = await page.evaluate(() => document.hasFocus());
  out.after = await busy(page);
  out.made = await waited(page);
  out.open = await page.evaluate(() => window.sfm.getProject()!.name);
  out.projects = await page.evaluate(() => window.sfm.listProjects().map((p) => p.name));
  log.K4 = out;
  await other.close();
  expect(out.typing).toBe('busy');
  expect.soft(out.after, 'scripts once the window lost focus').toBeNull();
  expect.soft(out.made, 'newProject waiting on the typing').toBe('done');
});

test('K5 the right-click menu: open, then the window loses focus or Esc; a waiting call goes on', async ({ page }) => {
  const cdp = await open(page, 'K5');
  const out: Record<string, unknown> = {};
  for (const ending of ['blur', 'Escape', 'click elsewhere'] as const) {
    await page.evaluate(() => window.sfm.setTool('select'));
    const p = await cellPoint(page, 6, 6);
    await startWaiting(page);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const during = await busy(page);
    const meanwhile = await holdOn(page);
    if (ending === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else if (ending === 'Escape') await page.keyboard.press('Escape');
    else {
      const mb = (await page.getByRole('menu').boundingBox())!;
      const q = { x: mb.x + mb.width + 60, y: mb.y + 20 };
      await mouse(cdp, 'mouseMoved', q.x, q.y, 0);
      await mouse(cdp, 'mousePressed', q.x, q.y, 1);
      await mouse(cdp, 'mouseReleased', q.x, q.y, 0);
    }
    const after = await busy(page);
    const made = await waited(page);
    out[ending] = { during, meanwhile, after, made, menu: await page.getByRole('menu').count() };
    await page.evaluate(() => {
      window.sfm.createRoom(2, 2, 14, 12);
    });
  }
  log.K5 = out;
  for (const [k, v] of Object.entries(out)) expect.soft(v, k).toMatchObject({ during: 'busy', after: null, made: 'done', menu: 0 });
});

test('K6 every map drag, each way its release is lost: scripts go on, waiting calls go on, hovering paints nothing', async ({ page }) => {
  test.setTimeout(400_000);
  const cdp = await open(page, 'K6');
  const out: Record<string, unknown> = {};
  const drags: [string, string, [number, number], [number, number], string?][] = [
    ['paint', 'wall', [20, 18], [24, 18]],
    ['room', 'room', [18, 16], [26, 24]],
    ['corridor', 'corridor', [16, 6], [24, 6]],
    ['select', 'select', [18, 16], [24, 22]],
    ['move object', 'select', [8, 6], [10, 9]],
    ['pan', 'hand', [20, 20], [24, 24]],
    ['stairs', 'stairs', [20, 26], [20, 30]],
    ['middle pan', 'select', [20, 20], [22, 22], 'middle'],
  ];
  for (const [name, tool, from, to, button] of drags)
    for (const ending of ['blur', 'hidden', 'moved with no button', 'native context menu, then back over the map'] as const) {
      await page.evaluate((t) => window.sfm.setTool(t as never), tool);
      const view0 = await page.evaluate(() => window.sfm.getView());
      const a = await cellPoint(page, ...from);
      const b = await cellPoint(page, ...to);
      const btn = button ?? 'left';
      const held = btn === 'middle' ? 4 : 1;
      await mouse(cdp, 'mouseMoved', a.x, a.y, 0);
      await startWaiting(page);
      await mouse(cdp, 'mousePressed', a.x, a.y, held, 'mouse', btn);
      await mouse(cdp, 'mouseMoved', (a.x + b.x) / 2, (a.y + b.y) / 2, held, 'mouse', btn);
      await mouse(cdp, 'mouseMoved', b.x, b.y, held, 'mouse', btn);
      const during = await busy(page);
      const meanwhile = await holdOn(page);
      if (ending === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      else if (ending === 'hidden')
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
          delete (document as unknown as Record<string, unknown>).hidden;
        });
      else if (ending === 'native context menu, then back over the map') {
        const tb = (await page.getByTestId('right-erase').boundingBox())!;
        await mouse(cdp, 'mouseMoved', tb.x + 4, tb.y + 4, held, 'mouse', btn);
        await mouse(cdp, 'mousePressed', tb.x + 4, tb.y + 4, held | 2, 'mouse', 'right');
        await mouse(cdp, 'mouseReleased', tb.x + 4, tb.y + 4, held, 'mouse', 'right');
        await page.keyboard.press('Escape');
      }
      // Back over the map, nothing pressed: hover down a column of empty cells.
      for (const y of [32, 34, 36]) {
        const p = await cellPoint(page, 22, y);
        await mouse(cdp, 'mouseMoved', p.x, p.y, 0);
      }
      const painted = await kinds(page, [[22, 32], [22, 34], [22, 36]]);
      const after = await busy(page);
      const made = await waited(page);
      const view1 = await page.evaluate(() => window.sfm.getView());
      out[`${name} / ${ending}`] = { during, meanwhile, after, made, painted: painted.filter((k) => k !== 'empty').length };
      // Fresh map for the next one (newProject made an empty project).
      await page.evaluate(
        (v) => {
          window.sfm.createRoom(2, 2, 14, 12);
          window.sfm.createRoom(30, 2, 10, 8);
          window.sfm.placeThing(8, 6, 'pickup_health');
          window.sfm.setView(v);
        },
        view0,
      );
      void view1;
    }
  log.K6 = out;
  const bad = Object.entries(out).filter(([, v]) => JSON.stringify(v) !== JSON.stringify({ during: 'busy', meanwhile: 'old still open', after: null, made: 'done', painted: 0 }));
  expect(bad).toEqual([]);
});
