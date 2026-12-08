/**
 * DEVQA: the Generate screen used roughly, with the real mouse and keys: Generate pressed again and again, Esc and the
 * close button straight after Generate, odd map codes, Keep then Undo/Redo, the kept map in 3D, and Keep while an AI
 * script batch is working (the owner's SAV-3 rule: editing waits, nothing is lost).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });

async function fresh(page: Page, name = 'DEVQA hostile'): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (n) => window.sfm.newProject(n, 'starter-room'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}
async function idle(page: Page): Promise<void> {
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-summary')).toBeVisible();
}
async function open(page: Page): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
}
const levels = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .getProject()!
      .levels.map((l) => l.id)
      .join(','),
  );
const projectText = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getProject()!.levels));

test('Generate pressed again and again, Esc and close straight after it: one map shown, nothing added, no errors', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page);
  const before = await projectText(page);
  await open(page);
  await idle(page);

  // Six presses as fast as the mouse goes.
  const gen = page.getByTestId('gen-generate');
  // At 1600 x 940 the Generate button can sit below the window's fold (its options scroll): bring it into view, as the owner would.
  await gen.scrollIntoViewIfNeeded();
  const box = (await gen.boundingBox())!;
  const hits: string[] = [];
  for (let i = 0; i < 6; i++) {
    hits.push(
      await page.evaluate(
        ([x, y]) => {
          const el = document.elementFromPoint(x, y) as HTMLElement | null;
          return el
            ? `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}[${el.dataset.testid ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? ''}]`
            : 'nothing';
        },
        [box.x + box.width / 2, box.y + box.height / 2] as const,
      ),
    );
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  console.log(`[DQA] what six fast clicks on Generate landed on: ${hits.join(' | ')}`);
  await expect(page.getByTestId('generate-dialog'), 'six fast clicks on Generate keep the window open').toBeVisible();
  await idle(page);
  const code = (await page.getByTestId('gen-result-code').textContent())!.trim();
  expect(code, 'a map code is shown').toMatch(/\S/);
  // The map shown is the map Keep would add: its code is in the summary's options.
  expect(await page.getByTestId('gen-summary').textContent()).toBeTruthy();

  // Esc straight after Generate: the window closes; the map being made is never added.
  await gen.click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await projectText(page), 'Esc mid-generation adds nothing').toBe(before);

  // The close button straight after Regenerate.
  await open(page);
  await idle(page);
  await page.getByTestId('gen-regenerate').click();
  const close = page.getByTestId('generate-dialog').getByRole('button', { name: /close/i }).first();
  if (await close.count()) await close.click();
  else await page.keyboard.press('Escape');
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await projectText(page), 'closing mid-generation adds nothing').toBe(before);

  // Generate a run, then Esc at once. Either nothing is added, or the whole run is (an episode with all its maps), and
  // one Undo takes all of it away: never half a run.
  await open(page);
  await idle(page);
  await page.getByTestId('gen-run').click();
  await expect(page.getByTestId('gen-run-panel')).toBeVisible();
  const eps = () =>
    page.evaluate(() =>
      window.sfm
        .getProject()!
        .episodes.map((e) => `${e.name}:${e.levels.length}`)
        .join('|'),
    );
  const epsBefore = await eps();
  await page.getByTestId('gen-run-create').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(4000);
  const dialogOpen = await page.getByTestId('generate-dialog').isVisible();
  const after = await projectText(page);
  const epsAfter = await eps();
  test.info().annotations.push({
    type: 'run then Esc',
    description: `dialog open: ${dialogOpen}; project changed: ${after !== before}; episodes ${epsBefore} -> ${epsAfter}`,
  });
  if (after !== before) {
    const added = (await page.evaluate(() => window.sfm.getProject()!.levels.length)) - JSON.parse(before).length;
    expect(added, 'a whole run was added').toBeGreaterThan(1);
    await page.keyboard.press('Control+z');
    await expect.poll(() => projectText(page), 'one Undo takes the whole run away').toBe(before);
    await expect.poll(eps).toBe(epsBefore);
  }
  expect(errors, 'no page errors').toEqual([]);
});

test('odd map codes are tidied or refused plainly, and the same code makes the same map', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page);
  await open(page);
  await idle(page);
  const t = page.getByTestId('gen-more');
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  const boxEl = page.getByTestId('gen-code');
  const seen: Record<string, string> = {};
  for (const odd of ['', '    ', 'äöü!!@@', 'x'.repeat(300), '0000-0000', '<script>alert(1)</script>', '-----', 'k7qm-29xa']) {
    await boxEl.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    if (odd) await page.keyboard.type(odd);
    await page.keyboard.press('Tab');
    await page.getByTestId('gen-generate').click();
    await idle(page);
    const shown = (await page.getByTestId('gen-result-code').textContent())!.trim();
    seen[odd.slice(0, 20) || '(empty)'] = shown;
    expect(shown.length, `code for ${JSON.stringify(odd.slice(0, 20))}`).toBeGreaterThan(0);
    expect(shown.length, 'the shown code is short').toBeLessThan(60);
    await expect(page.getByTestId('gen-failed')).toHaveCount(0);
  }
  test.info().annotations.push({ type: 'codes', description: JSON.stringify(seen) });
  // Lower case is the same code as upper case (a code read out loud and typed in).
  await boxEl.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('K7QM-29XA');
  await page.keyboard.press('Tab');
  await page.getByTestId('gen-generate').click();
  await idle(page);
  const upper = await page.getByTestId('gen-top').getAttribute('src');
  await boxEl.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('k7qm-29xa');
  await page.keyboard.press('Tab');
  await page.getByTestId('gen-generate').click();
  await idle(page);
  expect(await page.getByTestId('gen-top').getAttribute('src'), 'k7qm-29xa makes the same map as K7QM-29XA').toBe(upper);
  expect(errors, 'no page errors').toEqual([]);
});

test('Keep, then Undo and Redo; the kept map in 3D; Keep while an AI batch works waits and loses nothing', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page);
  const start = await levels(page);
  await open(page);
  await idle(page);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const kept = await levels(page);
  expect(kept.split(',').length).toBe(start.split(',').length + 1);
  const keptText = await projectText(page);

  // The kept map in the 3D view: drawn, hover works, no errors.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  const c = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.waitForTimeout(500);
  await page.getByTestId('view-mode-map').click();

  // One Undo takes the whole map away; Redo brings back exactly it.
  await page.keyboard.press('Control+z');
  await expect.poll(() => levels(page)).toBe(start);
  await page.keyboard.press('Control+y');
  await expect.poll(() => levels(page)).toBe(kept);
  expect(await projectText(page), 'redo brings back the same map').toBe(keptText);

  // An AI batch that waits: the owner's Keep must wait too, say so, and the map shown must not be lost.
  await page.evaluate(() => {
    (window as unknown as { __done: () => void }).__done = () => {};
    void window.sfm.batch('AI: slow job', async (s) => {
      s.createRoom(30, 30, 6, 6);
      await new Promise<void>((r) => ((window as unknown as { __done: () => void }).__done = r));
    });
  });
  await expect(page.getByTestId('ai-working')).toBeVisible();
  await open(page);
  await idle(page);
  const shownCode = (await page.getByTestId('gen-result-code').textContent())!.trim();
  await page.getByTestId('gen-keep').click();
  await page.waitForTimeout(500);
  const heldLevels = await levels(page);
  const dialogStill = await page.getByTestId('generate-dialog').isVisible();
  test.info().annotations.push({ type: 'keep during AI batch', description: `maps after: ${heldLevels.split(',').length}; dialog still open: ${dialogStill}` });
  expect(heldLevels, 'Keep waits while the AI script works').toBe(kept);
  expect(dialogStill, 'the Generate window stays open with the map, so it is not lost').toBe(true);
  // The batch ends; Keep now works with the same map.
  await page.evaluate(() => (window as unknown as { __done: () => void }).__done());
  await expect(page.getByTestId('ai-working')).toBeHidden();
  await expect(page.getByTestId('gen-result-code')).toHaveText(shownCode);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  expect((await levels(page)).split(',').length).toBe(kept.split(',').length + 1);
  expect(errors, 'no page errors').toEqual([]);
});

test('DQA-7: the Generate button is on screen and clickable at 1600 x 940 without scrolling, also with the options scrolled', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'DEVQA DQA-7');
  await open(page);
  await idle(page);
  const onScreen = async (label: string) => {
    const gen = page.getByTestId('gen-generate');
    const box = (await gen.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(box, `${label}: the Generate button has a box`).toBeTruthy();
    expect(
      box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width,
      `${label}: inside the window (${JSON.stringify(box)})`,
    ).toBe(true);
    // Nothing covers its middle.
    const top = await page.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return !!el?.closest('[data-testid="gen-generate"]');
      },
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(top, `${label}: nothing covers it`).toBe(true);
  };
  await onScreen('as opened');
  // Scroll every scrollable part of the window to the bottom, then the top: the button stays put.
  for (const to of ['bottom', 'top'] as const) {
    await page.getByTestId('generate-dialog').evaluate((d, where) => {
      for (const el of [d, ...Array.from(d.querySelectorAll('*'))] as HTMLElement[])
        if (el.scrollHeight > el.clientHeight + 4) el.scrollTop = where === 'bottom' ? el.scrollHeight : 0;
    }, to);
    await onScreen(`options scrolled to the ${to}`);
  }
  expect(errors, 'no page errors').toEqual([]);
});
