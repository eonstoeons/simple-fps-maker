import { expect, type Page } from '@playwright/test';

/** Screen position of the centre of map cell (x, y). */
export async function cellPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  return { x: box.x + v.x + (x + 0.5) * v.zoom, y: box.y + v.y + (y + 0.5) * v.zoom };
}

/**
 * QA3D-E1: scroll the 2D map so cell x, y is well inside its pane, as the owner would before clicking it. In Map + 3D the
 * pane is narrower and the map stays centred where it was (AUD-12), so a cell near the map's edge can be outside it (a
 * click there lands on the floor bar). Waits first until the pane and the view stay put: the map re-centres itself in a
 * ResizeObserver, after layout. Nothing changes when the cell is already well inside.
 */
export async function showCell(page: Page, x: number, y: number): Promise<void> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await page.getByTestId('map-canvas').boundingBox(), await page.evaluate(() => window.sfm.getView())]);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [100] },
    )
    .toBe(true);
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  const px = v.x + (x + 0.5) * v.zoom;
  const py = v.y + (y + 0.5) * v.zoom;
  const edge = 2 * v.zoom;
  if (px >= edge && py >= edge && px <= box.width - edge && py <= box.height - edge) return;
  const to = { x: Math.round(box.width / 2 - (x + 0.5) * v.zoom), y: Math.round(box.height / 2 - (y + 0.5) * v.zoom), zoom: v.zoom };
  await page.evaluate((to) => window.sfm.setView(to), to);
  await expect.poll(() => page.evaluate(() => window.sfm.getView())).toMatchObject(to);
}

export async function clickCell(page: Page, x: number, y: number, opts: { button?: 'left' | 'right' } = {}): Promise<void> {
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y, opts);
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

export async function cell(page: Page, x: number, y: number) {
  return page.evaluate(([cx, cy]) => window.sfm.getCell(cx, cy), [x, y] as const);
}

/** Make a project from a template through the New Project dialog. */
export async function newProject(page: Page, name: string, template: 'starter-room' | 'two-rooms' | 'empty'): Promise<void> {
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId(`template-${template}`).click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Show a library tab in the left sidebar (clicking an open tab would close it). */
export async function openTab(page: Page, id: string): Promise<void> {
  const tab = page.getByTestId(`tab-${id}`);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export async function problemIds(page: Page): Promise<string[]> {
  return page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

/** A multiplayer mode, as the title screen groups them (spec 1 §6.1). */
export type MpMode = 'coop' | 'horde' | 'deathmatch' | 'team';

/** The title screen's button for a mode: Co-op, Horde, or Multiplayer (Deathmatch and Team). */
export const titleButton = (mode: MpMode): string => ({ coop: 'title-coop', horde: 'title-horde', deathmatch: 'title-multiplayer', team: 'title-multiplayer' })[mode];

/**
 * Mark every map of the open project for a multiplayer mode (Map properties → This map is for). Tests written before
 * maps had types played every map in every mode; the title screen now only offers a mode that has maps.
 */
export async function markMapsFor(page: Page, mode: MpMode): Promise<void> {
  await page.evaluate((m) => {
    const sfm = window.sfm;
    for (const l of sfm.getProject()!.levels) sfm.setMapTypes(l.id, { [m]: true });
  }, mode);
}
