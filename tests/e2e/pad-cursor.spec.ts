/**
 * PADC (owner, 2026-12-09): the controller's cursor in the editor and its on-screen keyboard. A stand-in controller
 * (navigator.getGamepads, as pad-build.spec.ts) brings the cursor up with the D-pad, steers it with the left stick to a
 * tab, a button, a text box and a list; A clicks; the keyboard types a name with the D-pad and A; a list opens as
 * buttons; B closes the window; in the 3D view Y goes back to building at the crosshair.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

type Btn = { pressed: boolean; touched: boolean; value: number };
type Pad = { id: string; index: number; axes: number[]; buttons: Btn[] };
type PadWin = { __pads: Pad[]; __plugged: number };

const A = 0;
const B = 1;
const X = 2;
const Y = 3;
const LT = 6;
const RIGHT = 15;
const DOWN = 13;
const UP = 12;

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as PadWin;
    w.__pads = [
      {
        id: 'Test Pad (STANDARD GAMEPAD Vendor: 045e Product: 02ea)',
        index: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        ...{ connected: true, mapping: 'standard', timestamp: 0 },
      },
    ];
    w.__plugged = 0;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [0, 1, 2, 3].map((i) => (i < w.__plugged ? w.__pads[i] : null)) });
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.setItem('sfm.padPrompt', 'off');
  });
}
const frames = (page: Page, n = 4) =>
  page.evaluate((n) => new Promise<void>((done) => { let k = 0; const f = () => (++k >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
async function hold(page: Page, button: number, on: boolean): Promise<void> {
  await page.evaluate(([b, on]) => ((window as unknown as PadWin).__pads[0].buttons[b] = { pressed: on, touched: on, value: on ? 1 : 0 }), [button, on] as const);
  await page.waitForTimeout(40);
  await frames(page);
}
async function hit(page: Page, button: number): Promise<void> {
  await hold(page, button, true);
  await hold(page, button, false);
}
const axes = (page: Page, a: number[]) => page.evaluate((a) => ((window as unknown as PadWin).__pads[0].axes = a), a);
const cursorAt = async (page: Page) => {
  const c = page.getByTestId('pad-cursor');
  return { x: Number(await c.getAttribute('data-x')), y: Number(await c.getAttribute('data-y')) };
};

/** Steer the cursor with the left stick to a point (as a person would), then let go. */
async function steerTo(page: Page, tx: number, ty: number): Promise<void> {
  for (let i = 0; i < 120; i++) {
    const at = await cursorAt(page);
    const dx = tx - at.x;
    const dy = ty - at.y;
    const d = Math.hypot(dx, dy);
    if (d < 5) break;
    // Far: full tilt; near: a small tilt (past the dead zone) so it does not overshoot.
    const m = d > 200 ? 1 : d > 60 ? 0.6 : 0.3;
    await axes(page, [(dx / d) * m, (dy / d) * m, 0, 0]);
    await page.waitForTimeout(d > 200 ? 60 : 30);
    await axes(page, [0, 0, 0, 0]);
    await frames(page, 2);
  }
  await axes(page, [0, 0, 0, 0]);
  await frames(page, 2);
  const at = await cursorAt(page);
  expect(Math.hypot(tx - at.x, ty - at.y), 'the cursor reached its target').toBeLessThan(12);
}

/**
 * Steer to `target`: first, if it is out of sight in a scrolling panel, put the cursor over the panel and scroll it
 * with the right stick until it shows; then to its middle.
 */
async function steer(page: Page, target: Locator): Promise<void> {
  const vh = page.viewportSize()!.height;
  for (let i = 0; i < 30; i++) {
    const b = (await target.boundingBox())!;
    if (b.y > 30 && b.y + b.height < vh - 30) break;
    const over = await target.evaluate((el) => {
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      const r = (p ?? document.body).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: Math.max(r.top + 20, Math.min(r.top + r.height / 2, r.bottom - 20)) };
    });
    await steerTo(page, over.x, over.y);
    await axes(page, [0, 0, 0, b.y > vh / 2 ? 1 : -1]);
    await page.waitForTimeout(150);
    await axes(page, [0, 0, 0, 0]);
    await frames(page, 2);
  }
  const box = (await target.boundingBox())!;
  expect(box.y + box.height, 'scrolled into sight').toBeLessThan(vh);
  await steerTo(page, box.x + Math.min(box.width / 2, 40), box.y + box.height / 2);
}

test('the controller cursor works the editor: a tab, a window, the on-screen keyboard, a list, B closes, Y builds again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await fakePad(page);
  await page.goto('/');
  await page.evaluate(async () => {
    await window.sfm.newProject('Pad cursor', 'empty');
    window.sfm.createRoom(4, 4, 20, 10);
    window.sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => ((window as unknown as PadWin).__plugged = 1));
  await page.waitForTimeout(700);
  const cursor = page.getByTestId('pad-cursor');
  await expect(cursor).toBeHidden();

  // The D-pad brings it up and moves it.
  await hit(page, RIGHT);
  await expect(cursor).toBeVisible();
  const a = await cursorAt(page);
  await hold(page, RIGHT, true);
  await page.waitForTimeout(400);
  await hold(page, RIGHT, false);
  expect((await cursorAt(page)).x, 'held, the D-pad moves it on').toBeGreaterThan(a.x + 20);

  // A on the Story tab opens it; A on "Intercom voice" opens the speaker window.
  await steer(page, page.getByTestId('tab-story'));
  await hit(page, A);
  await expect(page.getByTestId('tab-story')).toHaveAttribute('aria-selected', 'true');
  await steer(page, page.getByTestId('story-speakers-intercom'));
  await hit(page, A);
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();

  // A on the name box: the on-screen keyboard. Clear it with X, type "Hi" (Shift with LT; the D-pad picks keys), Done.
  await steer(page, page.getByTestId('speaker-name'));
  await hit(page, A);
  const kb = page.getByTestId('pad-keyboard');
  await expect(kb).toBeVisible();
  await expect(cursor).toBeHidden();
  await page.evaluate(() => {
    const el = document.querySelector<HTMLInputElement>('[data-testid="speaker-name"]')!;
    el.setSelectionRange(el.value.length, el.value.length);
  });
  for (let i = 0; i < 'Intercom'.length; i++) await hit(page, X);
  await expect(page.getByTestId('speaker-name')).toHaveValue('');
  await hit(page, LT); // Shift
  await hit(page, DOWN); // q → a
  for (let i = 0; i < 5; i++) await hit(page, RIGHT); // a → h
  await expect(page.getByTestId('pad-key-h')).toHaveClass(/\bon\b/);
  await hit(page, A);
  await hit(page, UP); // h → y (the key above)
  await hit(page, RIGHT);
  await hit(page, RIGHT); // y → u → i
  await expect(page.getByTestId('pad-key-i')).toHaveClass(/\bon\b/);
  await hit(page, A);
  await expect(page.getByTestId('speaker-name')).toHaveValue('Hi');
  await expect(page.getByTestId('pad-keyboard-text')).toHaveText('Hi');
  await hit(page, B); // Done: the box keeps what was typed
  await expect(kb).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sfm.speakers()[0].name)).toBe('Hi');
  await expect(cursor).toBeVisible();

  // A list: A opens its choices as buttons; A on one picks it.
  await steer(page, page.getByTestId('speaker-voice'));
  await hit(page, A);
  await expect(page.getByTestId('pad-choice')).toBeVisible();
  const female = page.getByTestId('pad-choice').getByText('Female voice (any device)');
  await steer(page, female);
  await hit(page, A);
  await expect(page.getByTestId('pad-choice')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sfm.speakers()[0].voice)).toBe('@female');

  // B: back (the window closes, as Esc).
  await hit(page, B);
  await expect(page.getByTestId('story-speaker-dialog')).toBeHidden();

  // The 3D view: Y hides the cursor and the controller builds at the crosshair again; the D-pad brings the cursor back.
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await hit(page, DOWN);
  await expect(cursor).toBeVisible();
  await hit(page, Y);
  await expect(cursor).toBeHidden();
  await hit(page, DOWN);
  await expect(cursor).toBeVisible();
  expect(errors).toEqual([]);
});
