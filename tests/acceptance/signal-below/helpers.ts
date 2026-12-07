/**
 * Helpers for the acceptance test "THE SIGNAL BELOW". Everything here clicks, drags and types in the
 * visible editor, the way the owner does. The only window.sfm calls are READ-ONLY:
 *  - sfm.getView() tells where a map cell is on the screen, so the mouse can be aimed at it;
 *  - sfm.getCell / getLevel / getProject / things / problems / play.state read what happened.
 * Nothing in this file creates or changes project data through the API.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
/** Screenshots kept with the test log. */
export const SHOTS = resolve(ROOT, 'docs/qa/acceptance/shots');
/** Backups (.sfm) each spec saves through the Backup button; the next spec opens the latest with Open → Import. */
export const BACKUPS = resolve(ROOT, '.agents/acceptance');
/** A plain text record of what each run saw (appended, never rewritten). */
export const RUNLOG = resolve(BACKUPS, 'acceptance-run.log');

mkdirSync(SHOTS, { recursive: true });
mkdirSync(BACKUPS, { recursive: true });

export function note(line: string): void {
  appendFileSync(RUNLOG, `${new Date().toISOString()} ${line}\n`);
}

export async function shot(page: Page | Locator, name: string): Promise<string> {
  const path = resolve(SHOTS, `${name}.png`);
  await page.screenshot({ path, animations: 'disabled' } as never);
  return path;
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** The home screen (from the editor: the Open button). */
export async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
}

/** New project → name → template → Create. */
export async function newProject(page: Page, name: string, template = 'empty'): Promise<void> {
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId(`template-${template}`).click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Show a library tab (clicking an open tab would close it). */
export async function openTab(page: Page, id: string): Promise<void> {
  const tab = page.getByTestId(`tab-${id}`);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** A tool on the tool strip. */
export async function tool(page: Page, id: string): Promise<void> {
  await page.locator(`[data-tool="${id}"]`).click();
}

/** Screen position of the centre of map cell (x, y). Read-only: sfm.getView() gives the map's scroll and zoom. */
export async function cellPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  return { x: box.x + v.x + (x + 0.5) * v.zoom, y: box.y + v.y + (y + 0.5) * v.zoom };
}

export async function clickCell(page: Page, x: number, y: number): Promise<void> {
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
}

/** Press on one cell, move through the cells in between, release on the last. */
export async function dragCells(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

/** Read-only: one cell of the floor being edited. */
export async function cell(page: Page, x: number, y: number) {
  return page.evaluate(([cx, cy]) => window.sfm.getCell(cx, cy), [x, y] as const);
}

/** Read-only: the map checker's errors and warnings (notes left out). */
export async function serious(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity !== 'info')
      .map((p) => `${p.severity}: ${p.id} ${p.message}`),
  );
}

/** Pick a floor in the floor strip beside the map (index 0 = the lowest). */
export async function pickFloor(page: Page, index: number): Promise<void> {
  await page.getByTestId(`floor-${index}`).click();
}

/** Save with the Save button and wait until the top bar says so. */
export async function save(page: Page): Promise<void> {
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
}

/** The Backup button (top bar): downloads a .sfm file; it is kept as BACKUPS/<name>. */
export async function backup(page: Page, name: string): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Backup', exact: true }).click()]);
  const file = resolve(BACKUPS, name);
  await download.saveAs(file);
  note(`backup saved: ${file} (${statSync(file).size} bytes, browser named it "${download.suggestedFilename()}")`);
  return file;
}

/** Open → Import on the home screen with a backup file (the file chooser is answered with the file). */
export async function importBackup(page: Page, file: string): Promise<void> {
  if (!existsSync(file)) throw new Error(`No backup at ${file}: run the earlier spec first.`);
  await home(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(file);
  // A project already in this browser asks: a copy or replace it.
  const ask = page.getByTestId('confirm-dialog');
  await expect(page.getByTestId('editor').or(ask).first()).toBeVisible({ timeout: 60_000 });
  if (await ask.isVisible().catch(() => false)) {
    note(`import asked: ${(await ask.innerText()).replace(/\s+/g, ' ').slice(0, 200)}`);
    await ask.getByRole('button', { name: /replace/i }).click();
  }
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
}

/** The newest backup whose name starts with `prefix`. */
export function latestBackup(prefix: string): string {
  const files = readdirSync(BACKUPS)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.sfm'))
    .map((f) => resolve(BACKUPS, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!files.length) throw new Error(`No backup starting with ${prefix} in ${BACKUPS}: run the earlier spec first.`);
  return files[0];
}

/** Open the right panel's "Game settings" (nothing selected) on one of its tabs. */
export async function openGameSettings(page: Page, tab?: string): Promise<void> {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Difficulty, weapons and enemies/ }).click();
  await expect(page.getByTestId('game-settings')).toBeVisible();
  if (tab) await page.getByTestId('game-settings-tabs').getByText(tab, { exact: true }).click();
}

/** A switch (Toggle): its test id is on the checkbox; the person clicks its label. */
export async function setToggle(page: Page, testId: string, on: boolean): Promise<void> {
  const box = page.getByTestId(testId);
  if ((await box.isChecked()) !== on) await box.locator('xpath=..').click();
  await expect(box).toBeChecked({ checked: on });
}

/** Type into a field that keeps its value when it loses focus (CommitText). */
export async function commit(page: Page, testId: string, text: string): Promise<void> {
  const box = page.getByTestId(testId);
  await box.click();
  await box.fill(text);
  await box.press('Tab');
}
