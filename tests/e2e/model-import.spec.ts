/**
 * 3D model to sprites, through its window: a textured cube and an animated (skinned) strip from the model module's
 * own test models are opened, drawn and added as sprite sheets; the textures are decoded in the browser; the
 * animations get the game's names and views; damaged files and FBX are refused with a plain reason.
 */
import { expect, test, type Page } from '@playwright/test';
import { cubeGLB, stripGLB } from '../../src/model3d/test-helpers';
import { collectErrors, openTab } from './helpers';

async function openWindow(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  await page.getByTestId('lib-import-model').click();
  await expect(page.getByTestId('model-import')).toBeVisible();
}

const file = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });

test('a textured model drawn from one view: its texture shows, and it is added as a sprite sheet', async ({ page }) => {
  const errors = collectErrors(page);
  await openWindow(page, 'Model cube');
  await page.getByTestId('mi-file').setInputFiles([file('crate.glb', cubeGLB())]);
  await expect(page.getByTestId('mi-name')).toHaveText('crate.glb');
  await expect(page.getByTestId('mi-info')).toContainText('12 triangles');
  await expect(page.getByTestId('mi-preview')).toBeVisible();
  await page.getByTestId('mi-purpose').getByText('One view').click();
  await page.getByTestId('mi-size').getByText('32', { exact: true }).click();
  await page.getByTestId('mi-draw').click();
  await expect(page.getByTestId('mi-result-info')).toContainText('1 animation, 1 frames of 32 × 32');
  // The front of the cube is red in its texture (decoded by the browser), lit from the front.
  const px = await page.getByTestId('mi-sheet-preview').evaluate((c: HTMLCanvasElement) => Array.from(c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data));
  expect(px[3]).toBe(255);
  expect(px[0]).toBeGreaterThan(px[1] + 40);
  expect(px[0]).toBeGreaterThan(px[2] + 40);
  await page.getByTestId('mi-add').click();
  await expect(page.getByTestId('mi-added')).toContainText('crate');
  const a = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.gen)!);
  expect(a.kind).toBe('sprite');
  expect(a.sheet!.frameW).toBe(32);
  expect(a.sheet!.animations.map((x) => x.name)).toEqual(['idle']);
  expect(a.gen!.route).toBe('model');
  expect(errors).toEqual([]);
});

test('an animated model as an enemy: five views of each chosen animation under the game names, kept after reopening', async ({ page }) => {
  const errors = collectErrors(page);
  await openWindow(page, 'Model strip');
  await page.getByTestId('mi-file').setInputFiles([file('strip.glb', stripGLB())]);
  await expect(page.getByTestId('mi-info')).toContainText('3 animations');
  // The model at rest stands in for idle; its three animations follow. Keep "Bend", as walk, and draw 4 frames of it.
  const anims = page.getByTestId('mi-anims');
  await expect(anims.locator('li')).toHaveCount(4);
  await page.getByTestId('mi-anim-2').uncheck();
  await page.getByTestId('mi-anim-3').uncheck();
  await anims.getByLabel('Name for Bend').fill('walk');
  await page.getByTestId('mi-frames').fill('4');
  await page.getByTestId('mi-size').getByText('48', { exact: true }).click();
  await page.getByTestId('mi-draw').click();
  await expect(page.getByTestId('mi-result-info')).toContainText('10 animations, 25 frames of 48 × 48');
  await page.getByTestId('mi-asset-name').fill('Strip enemy');
  await page.getByTestId('mi-add').click();
  await expect(page.getByTestId('mi-added')).toContainText('Strip enemy');
  const sheet = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.name === 'Strip enemy')!.sheet!);
  expect(sheet.animations.map((x) => x.name).sort()).toEqual(
    ['idle', 'idle-back', 'idle-back-side', 'idle-front-side', 'idle-side', 'walk', 'walk-back', 'walk-back-side', 'walk-front-side', 'walk-side'].sort(),
  );
  expect(sheet.animations.find((x) => x.name === 'walk-side')!.frames).toHaveLength(4);
  // Saved and opened again: the sheet is there, its picture loads.
  const id = await page.evaluate(async () => {
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await page.reload();
  // The app reopens the last project by itself (Settings: reopenLast, on at first), or shows the home screen.
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate((pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  const back = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.name === 'Strip enemy')!);
  expect(back.sheet!.animations).toHaveLength(10);
  await expect(page.getByTestId(`art-${back.id}`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('files that cannot be read are refused with the reason, and the window keeps working', async ({ page }) => {
  const errors = collectErrors(page);
  await openWindow(page, 'Model refused');
  await page.getByTestId('mi-file').setInputFiles([file('hero.fbx', new Uint8Array([75, 97, 121, 100, 97, 114, 97, 32, 70, 66, 88]))]);
  await expect(page.getByTestId('mi-error')).toContainText('Export the model as GLB/glTF');
  await page.getByTestId('mi-file').setInputFiles([file('broken.glb', new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0, 99, 0, 0, 0]))]);
  await expect(page.getByTestId('mi-error')).toBeVisible();
  await expect(page.getByTestId('mi-draw')).toBeDisabled();
  // A good one after them works.
  await page.getByTestId('mi-file').setInputFiles([file('crate.glb', cubeGLB())]);
  await expect(page.getByTestId('mi-error')).toHaveCount(0);
  await expect(page.getByTestId('mi-draw')).toBeEnabled();
  expect(errors).toEqual([]);
});
