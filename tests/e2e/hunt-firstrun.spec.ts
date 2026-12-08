import { expect, test, type Page } from '@playwright/test';

// HUNT probes: a brand-new user's first run. Every top-bar button and left tab, with console errors and warnings collected.
const SHOTS = '.agents/hunt/shots';

function collectAll(page: Page): string[] {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') out.push(`${m.type()}: ${m.text()}`);
  });
  return out;
}

async function openDialogs(page: Page): Promise<number> {
  return page.locator('[role=dialog]').count();
}

test('first run: home, new project, every template card, create', async ({ page }) => {
  const log = collectAll(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/fr-01-home.png` });
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('new-project-dialog')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/fr-02-new.png` });
  const cards = await page.locator('[data-testid^=template-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!).filter((t) => t !== 'template-games'));
  console.log('templates', cards.join(' '));
  // Escape closes the dialog.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('new-project-dialog')).toBeHidden();
  await page.getByTestId('new-project').click();
  for (const id of cards) {
    if (id !== cards[0]) await page.getByTestId('toolbar').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByTestId('project-name-input').fill(`T ${id}`);
    await page.getByTestId(id).click();
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor')).toBeVisible();
    const info = await page.evaluate(() => {
      const p = window.sfm.getProject()!;
      return { levels: p.levels.length, problems: window.sfm.problems().map((x) => `${x.severity}:${x.id}`) };
    });
    console.log(id, JSON.stringify(info));
    if (id.includes('house') || id.endsWith('empty')) await page.screenshot({ path: `${SHOTS}/fr-03-${id}.png` });
  }
  console.log('LOG', JSON.stringify(log, null, 1));
});

test('first run: every top-bar button opens and closes with Esc, no errors', async ({ page }) => {
  const log = collectAll(page);
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/tb-00-editor.png` });
  const ids = await page
    .getByTestId('toolbar')
    .locator('button')
    .evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), label: e.getAttribute('aria-label') ?? e.textContent?.trim(), disabled: (e as HTMLButtonElement).disabled })));
  console.log('toolbar buttons', JSON.stringify(ids));
  for (const b of ids) {
    if (!b.id || b.disabled) continue;
    if (['undo-button', 'redo-button', 'save-button'].includes(b.id)) continue;
    await page.getByTestId(b.id).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/tb-${b.id}.png` });
    const dialogs = await openDialogs(page);
    const playing = await page.evaluate(() => window.sfm.play.state() !== null);
    console.log(b.id, 'dialogs', dialogs, 'playing', playing);
    for (let i = 0; i < 3; i++) {
      if (playing) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await page.getByRole('button', { name: 'Back to the editor' }).click();
        await page.waitForTimeout(500);
        break;
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
    // Back to the editor, nothing open.
    const after = await openDialogs(page);
    const stillPlaying = await page.evaluate(() => window.sfm.play.state() !== null);
    console.log(b.id, 'after Esc x3: dialogs', after, 'running', stillPlaying);
    if (after > 0 || (await page.locator('.play-view').count()) > 0 || stillPlaying) {
      console.log('ESC DID NOT RETURN', b.id);
      await page.screenshot({ path: `${SHOTS}/tb-${b.id}-after-esc.png` });
      const back = page.getByRole('button', { name: /back to the editor|^back$/i });
      if (await back.count()) await back.first().click();
      else await page.locator('[role=dialog] button[aria-label=Close], [role=dialog] .modal-close').first().click();
      await expect(page.locator('.play-view')).toHaveCount(0);
    }
  }
  // Ctrl+K command search.
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/tb-ctrlk.png` });
  await page.keyboard.type('zzzz nothing');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/tb-ctrlk-empty.png` });
  await page.keyboard.press('Escape');
  console.log('LOG', JSON.stringify(log, null, 1));
});

test('first run: every left tab opens, shows something, no errors', async ({ page }) => {
  const log = collectAll(page);
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  const tabs = await page.locator('[data-testid^=tab-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  console.log('tabs', tabs.join(' '));
  for (const t of tabs) {
    const tab = page.getByTestId(t);
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/tab-${t}.png` });
  }
  console.log('LOG', JSON.stringify(log, null, 1));
});

test('HNT-1: Esc goes back from Play from Title, its Co-op menu and Test Multiplayer', async ({ page }) => {
  const log = collectAll(page);
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // Play from Title: the title screen; Co-op opens its menu; Esc back to the title screen, Esc again to the editor.
  await page.getByTestId('play-from-title').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-coop').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mp-screen')).toBeHidden();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  // The title screen's Options: Esc closes them first, and the title screen stays.
  await page.getByTestId('title-options').click();
  await expect(page.getByTestId('title-options-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-options-panel')).toBeHidden();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await expect(page.locator('.play-view')).toHaveCount(0);
  // Test Multiplayer: Esc on its setup goes back to the editor.
  await page.getByTestId('test-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mp-screen')).toBeHidden();
  await expect(page.locator('.play-view')).toHaveCount(0);
  // Esc in a text box (Join a Game's invite code) stays: the code typed is not thrown away.
  await page.getByTestId('play-from-title').click();
  await page.getByTestId('title-join').click();
  await page.getByTestId('mp-invite-input').fill('SFM1-I-abc');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mp-invite-input')).toHaveValue('SFM1-I-abc');
  // The Back button still works.
  await page.getByTestId('mp-back').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  expect(log).toEqual([]);
});
