/**
 * QSV (QA, spec 1 §8.6–8.8): Import from Another Project with the mouse. Pick one map, then a campaign: names that
 * clash become "(Imported)", the own art and music the map depends on come along (a picture already here byte for byte
 * is shared, a same-named different picture is not merged), checkpoints, stairs, floors, events and dialogue stay
 * intact, nothing here changes, one undo takes it out, and it saves, reopens and exports with its files.
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import type { Project } from '../../src/project/types';
import { collectErrors, newProject, openTab } from './helpers';
import { buildRich, inside, toHome } from './qa-save-helpers';

const project = (page: Page) => page.evaluate(() => window.sfm.getProject()!);

/** Maps → Import from another project → a project here → tick → preview → Import. */
async function importParts(page: Page, fromId: string, tick: string[], shot?: string): Promise<string> {
  await openTab(page, 'maps');
  await page.getByTestId('import-maps').click();
  await expect(page.getByTestId('import-source-dialog')).toBeVisible();
  await page.getByTestId(`import-source-project-${fromId}`).click();
  await expect(page.getByTestId('import-parts-dialog')).toBeVisible();
  await expect(page.getByTestId('import-parts-go')).toBeDisabled();
  for (const id of tick) await page.getByTestId(`import-part-${id}`).check();
  await expect(page.getByTestId('import-preview')).toBeVisible();
  const text = await page.getByTestId('import-preview').innerText();
  if (shot) await page.getByTestId('import-parts-dialog').screenshot({ path: shot });
  await page.getByTestId('import-parts-go').click();
  await expect(page.getByTestId('import-parts-dialog')).toBeHidden();
  return text;
}

test('import one map, then a campaign, from another project: clashes renamed, its art and music come along, nothing here changes', async ({ page }, info) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Source', 'starter-room');
  const rich = await buildRich(page);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const src = await project(page);
  const srcId = src.id;

  // The project here: a "Map 1" too, a different picture also called "QSV Moss", and the same "QSV Tiles" picture.
  await toHome(page);
  await newProject(page, 'QSV Target', 'starter-room');
  const mine = await page.evaluate(async () => {
    const sfm = window.sfm;
    const pattern = (a: string, b: string) => Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 3 ? a : b)));
    const moss = (await sfm.addArt('QSV Moss', 'texture', pattern('#ff00ff', '#000000'), 'wall'))!;
    const tiles = (await sfm.addArt('QSV Tiles', 'texture', pattern('#a0a0c0', '#404060'), 'floor'))!;
    sfm.paint([{ x: 17, y: 20 }], 'wall', moss);
    sfm.paint([{ x: 20, y: 20 }], 'floor', tiles);
    return { moss, tiles };
  });
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const before = await project(page);
  const targetId = before.id;

  // 1. One map: Map 1 (it uses QSV Moss, QSV Tiles, QSV Lamp, the tune, a dialogue, two checkpoints, stairs, two floors).
  const preview1 = await importParts(page, srcId, [rich.maps.c1], info.outputPath('import-one-map.png'));
  writeFileSync(info.outputPath('preview-1.txt'), preview1);
  expect(preview1).toContain('Map "Map 1" becomes "Map 1 (Imported)"');
  expect(preview1).toContain('Picture "QSV Moss" becomes "QSV Moss (Imported)"');
  expect(preview1).toMatch(/1 (is|are) already in this project/);
  const p1 = await project(page);
  // Nothing here changed.
  expect(p1.levels[0]).toEqual(before.levels[0]);
  expect(p1.assets.slice(0, before.assets.length)).toEqual(before.assets);
  expect(p1.levels.map((l) => l.name)).toEqual(['Map 1', 'Map 1 (Imported)']);
  const imp = p1.levels[1];
  const srcMap = src.levels.find((l) => l.id === rich.maps.c1)!;
  const assetName = (p: Project, id: string | null | undefined) => p.assets.find((a) => a.id === id)?.name;
  // Its walls: the imported moss (a new picture, not the one here with the same name); its floor: the tiles here.
  const own = (id: string | null | undefined): id is string => (!!id && src.assets.some((a) => a.id === id)) || p1.assets.some((a) => a.id === id);
  const wallIds = new Set(imp.floors.flatMap((f) => f.cells.map((c) => c.wall)).filter(own));
  expect([...wallIds].map((id) => assetName(p1, id)).sort()).toEqual(['QSV Moss (Imported)']);
  const floorIds = new Set(imp.floors.flatMap((f) => f.cells.map((c) => c.floor)).filter(own));
  expect([...floorIds]).toEqual([mine.tiles]);
  expect(p1.assets.filter((a) => a.name.startsWith('QSV Tiles')).length).toBe(1);
  // The decoration's own sprite, the music, the dialogue and its event came along.
  const deco = imp.floors[0].things.find((t) => t.type === 'decoration')!;
  expect(assetName(p1, deco.props.art as string)).toBe('QSV Lamp');
  expect(assetName(p1, imp.environment.music)).toBe('QSV Tune');
  expect(p1.story.dialogues.map((d) => d.name)).toEqual(['QSV guard']);
  const talk = imp.story.events.find((e) => e.actions.some((a) => a.do === 'dialogue'))!;
  expect((talk.actions[0] as { id: string }).id).toBe(p1.story.dialogues[0].id);
  expect(imp.story.events.map((e) => e.name)).toEqual(srcMap.story.events.map((e) => e.name));
  // Checkpoints, stairs and floors as they were (ids of objects may change, their places and numbers not).
  const shape = (l: Project['levels'][number]) => ({
    floors: l.floors.map((f) => ({ elevation: f.elevation, cells: f.cells.map((c) => [c.kind, c.floorHeight, c.ceilingHeight, c.stairs ?? null]) })),
    things: l.floors.flatMap((f) => f.things.map((t) => [t.type, t.x, t.y, t.props.order ?? null])),
  });
  expect(shape(imp)).toEqual(shape(srcMap));
  // Every own picture or sound the map names is in this project now.
  for (const id of [...wallIds, ...floorIds, deco.props.art as string, imp.environment.music!])
    expect(
      p1.assets.some((a) => a.id === id),
      id,
    ).toBe(true);

  // 2. A campaign: Campaign A (two episodes, three maps). Map 1 clashes again; the imported moss is shared now.
  const preview2 = await importParts(page, srcId, [rich.campaigns[0]]);
  writeFileSync(info.outputPath('preview-2.txt'), preview2);
  expect(preview2).toContain('Map "Map 1" becomes "Map 1 (Imported 2)"');
  const p2 = await project(page);
  expect(p2.levels.map((l) => l.name)).toEqual(['Map 1', 'Map 1 (Imported)', 'Map 1 (Imported 2)', 'Courtyard', 'Tower']);
  expect(p2.campaigns.map((c) => c.name)).toEqual(['Campaign A']);
  expect(p2.episodes.map((e) => [e.name, e.levels.map((id) => p2.levels.find((l) => l.id === id)!.name)])).toEqual([
    ['Episode A1', ['Map 1 (Imported 2)', 'Courtyard']],
    ['Episode A2', ['Tower']],
  ]);
  // No picture twice: the moss and lamp of the second import are the first import's (byte for byte the same).
  expect(p2.assets.map((a) => a.name).sort()).toEqual(['QSV Lamp', 'QSV Moss', 'QSV Moss (Imported)', 'QSV Tiles', 'QSV Tune']);
  // The campaign's title music is the imported tune.
  expect(assetName(p2, p2.campaigns[0].titleMusic)).toBe('QSV Tune');
  // Game settings of the other project are not imported (multiplayer rules stay this project's own).
  expect(p2.settings.multiplayer).toEqual(before.settings.multiplayer);

  // One undo takes the campaign import out, a second the map import.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect((await project(page)).levels.length).toBe(2);
  await page.keyboard.press('Control+z');
  expect((await project(page)).levels.length).toBe(1);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  expect((await project(page)).levels.length).toBe(5);

  // Save with the mouse, close, reopen: the same; the other project is unchanged.
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  const saved = await project(page);
  await toHome(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open QSV Source' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await project(page)).toEqual(src);
  await toHome(page);
  await page.getByRole('button', { name: 'Open QSV Target' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await project(page)).toEqual(saved);
  expect(saved.id).toBe(targetId);
  // It exports, with the imported art's files inside.
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out).toBeTruthy();
  const g = await inside(new Uint8Array(Buffer.from(out!.base64, 'base64')));
  for (const a of saved.assets.filter((x) => x.kind !== 'music')) expect(g.files.has(a.file!), a.name).toBe(true);
  expect(errors).toEqual([]);
});

test('import a map back from a duplicate of the same project (every id the same): no repairs, it plays, saves and reopens the same', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Twin', 'starter-room');
  const rich = await buildRich(page);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const srcId = (await project(page)).id;
  await toHome(page);
  await page.locator('.project-card', { hasText: 'QSV Twin' }).locator('[data-tip="Duplicate"]').click();
  await page.getByRole('button', { name: 'Open QSV Twin (copy)' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  const before = await project(page);
  const text = await importParts(page, srcId, [rich.maps.c1, rich.maps.horde], info.outputPath('import-twin.png'));
  writeFileSync(info.outputPath('preview-twin.txt'), text);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('notice-dialog')).toHaveCount(0);
  const p = await project(page);
  expect(p.levels.slice(0, before.levels.length)).toEqual(before.levels);
  expect(p.levels.map((l) => l.name).slice(-2)).toEqual(['Map 1 (Imported)', 'The Pit (Imported)']);
  // No picture or sound twice (they are the same files).
  expect(p.assets.map((a) => a.id)).toEqual(before.assets.map((a) => a.id));
  const imp = p.levels[p.levels.length - 2];
  expect(imp.story.events.map((e) => e.name)).toEqual(before.levels[0].story.events.map((e) => e.name));
  // Every id in the project is used once (maps, floors, objects, events).
  const all = p.levels.flatMap((l) => [
    l.id,
    ...l.floors.flatMap((f) => [f.id, ...f.things.map((t) => t.id)]),
    ...l.story.events.map((e) => `evt:${l.id}:${e.id}`),
  ]);
  expect(new Set(all).size).toBe(all.length);
  // Plays: its dialogue and its checkpoints work.
  await page.evaluate((id) => window.sfm.switchMap(id), imp.id);
  await page.evaluate(() => window.sfm.play.start());
  await expect.poll(() => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null)).toBe('Halt, who goes there?');
  expect(await page.evaluate(() => window.sfm.play.state()!.checkpoints.length)).toBe(2);
  await page.evaluate(() => window.sfm.play.stop());
  // Saves and reopens the same.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const saved = await project(page);
  await toHome(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open QSV Twin (copy)' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await project(page)).toEqual(saved);
  expect(errors).toEqual([]);
});
