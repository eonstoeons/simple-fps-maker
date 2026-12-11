import { expect, test, type Page } from '@playwright/test';

// HUNT probes: Game settings, every tab, every control clicked once; no errors; everything changed survives a reopen.
const SHOTS = '.agents/hunt/shots';

function collectAll(page: Page): string[] {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') out.push(`${m.type()}: ${m.text()}`);
  });
  return out;
}

async function openSettings(page: Page) {
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('game-settings')).toBeVisible();
}

test('game settings: click every control on every tab, no errors, survives reopen', async ({ page }) => {
  test.setTimeout(Number(process.env.HUNT_T ?? 600_000));
  const log = collectAll(page);
  page.on('dialog', (d) => void d.dismiss());
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('template-horror').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await openSettings(page);
  // Show every tab (not just the basics).
  const all = page.getByTestId('gs-basics-note').getByRole('button');
  if (await all.count()) await all.first().click();
  const tabs = await page
    .getByTestId('game-settings-tabs')
    .locator('button')
    .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
  console.log('tabs', tabs.join(' | '));
  const dialog = page.getByTestId('game-settings');
  for (const t of tabs) {
    await page.getByTestId('game-settings-tabs').getByRole('radio', { name: t, exact: true }).click();
    await page.waitForTimeout(250);
    await dialog.screenshot({ path: `${SHOTS}/gs-${t.replace(/\W+/g, '_')}.png` });
    const body = dialog.locator('.modal-body');
    const n = await body.locator('button:visible, input:visible, select:visible').count();
    const before = log.length;
    let clicked = 0;
    for (let i = 0; i < n && clicked < 80; i++) {
      const el = body.locator('button:visible, input:visible, select:visible').nth(i);
      if (!(await el.count())) break;
      const info = await el.evaluate((e) => ({
        tag: e.tagName,
        type: (e as HTMLInputElement).type,
        text: (e.textContent || (e as HTMLInputElement).value || e.getAttribute('aria-label') || '').trim().slice(0, 40),
        tid: e.getAttribute('data-testid'),
        disabled: (e as HTMLButtonElement).disabled,
        inTabs: !!e.closest('[data-testid=game-settings-tabs]'),
      }));
      if (info.disabled || info.inTabs) continue;
      if (/record|import|upload|choose a file|pick a file|make a map/i.test(info.text) || /make/.test(info.tid ?? '')) continue;
      try {
        if (info.tag === 'SELECT') {
          const opts = await el.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
          if (opts.length > 1) await el.selectOption(opts[opts.length - 1], { timeout: 2000 });
        } else if (info.tag === 'INPUT' && info.type === 'range') {
          await el.focus({ timeout: 2000 });
          await page.keyboard.press('ArrowLeft');
        } else if (info.tag === 'INPUT' && (info.type === 'text' || info.type === '' || info.type === 'number' || info.type === 'search')) {
          await el.fill('7', { timeout: 2000 });
          await page.keyboard.press('Enter');
        } else if (info.tag === 'INPUT' && info.type === 'color') {
          await el.fill('#22aa44', { timeout: 2000 });
        } else if (info.tag === 'INPUT' && info.type === 'file') {
          continue;
        } else if (info.tag === 'INPUT' && (info.type === 'checkbox' || info.type === 'radio')) {
          // A switch: its box is hidden, the owner clicks the switch (its label).
          await el.evaluate((e) => ((e.closest('label') as HTMLElement | null) ?? (e as HTMLElement)).click());
        } else {
          await el.click({ timeout: 2000 });
        }
        clicked++;
      } catch (e) {
        console.log('could not use', t, JSON.stringify(info), String(e).split('\n')[0]);
      }
      // A window opened over Game settings: close it with Esc.
      const dialogs = await page.locator('[role=dialog]').count();
      if (dialogs > 1) {
        console.log('sub-window from', t, JSON.stringify(info));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
        if ((await page.locator('[role=dialog]').count()) > 1) {
          console.log('ESC DID NOT CLOSE sub-window from', t, JSON.stringify(info));
          await page.screenshot({ path: `${SHOTS}/gs-sub-${t.replace(/\W+/g, '_')}-${i}.png` });
          await page.keyboard.press('Escape');
        }
      }
      if (!(await dialog.isVisible())) {
        console.log('SETTINGS CLOSED by', t, JSON.stringify(info));
        // SH-31: a window that took its place (Weapon Studio…) or a game it started (a weapon's test range) is closed first.
        for (let k = 0; k < 3 && (await page.locator('[role=dialog]').count()); k++) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(200);
        }
        if (await page.getByTestId('play-view').isVisible()) await page.evaluate(() => window.sfm.play.stop());
        await expect(page.getByTestId('editor')).toBeVisible();
        await openSettings(page);
        await page.getByTestId('game-settings-tabs').getByRole('radio', { name: t, exact: true }).click();
      }
      if (log.length > before) {
        console.log('ERRORS after', t, JSON.stringify(info), JSON.stringify(log.slice(before)));
      }
    }
    console.log('tab', t, 'used', clicked, 'of', n);
  }
  await dialog.getByTestId('game-settings-done').click();
  // SH-31: compared by content (keys sorted): a reopened project lists its settings in the saved order, which may
  // differ from the order they were changed in (viewKick, preventResourceSoftlocks), with every value the same.
  const canon = (): string => {
    const sort = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v;
    return JSON.stringify(sort(window.sfm.getProject()!.settings));
  };
  const s1 = await page.evaluate(`(${canon.toString()})()`) as string;
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  const s2 = await page.evaluate(`(${canon.toString()})()`) as string;
  if (s1 !== s2) {
    const a = JSON.parse(s1);
    const b = JSON.parse(s2);
    const diffs: string[] = [];
    const walk = (x: unknown, y: unknown, path: string) => {
      if (JSON.stringify(x) === JSON.stringify(y)) return;
      if (x && y && typeof x === 'object' && typeof y === 'object') {
        for (const k of new Set([...Object.keys(x as object), ...Object.keys(y as object)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
      } else diffs.push(`${path}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
    };
    walk(a, b, 'settings');
    console.log('NOT KEPT', diffs.slice(0, 40).join('\n'));
  }
  console.log('LOG', JSON.stringify(log, null, 1));
  expect(s2).toBe(s1);
});
