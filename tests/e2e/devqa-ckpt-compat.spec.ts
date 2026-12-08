/**
 * DEVQA (checkpoint spec, Agent 10: regression guard). CKGEN's numbering by path (Block 7) must not disturb an existing
 * project: an older project whose checkpoints are numbered in placement order opens with the same checkpoint objects
 * (ids, places) and is not marked unsaved, and no undo step is made for the renumbering. Undo straight after placing a
 * checkpoint takes it away in one step.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Project } from '../../src/project/types';
import { createZip, readZip } from '../../src/project/zip';
import { collectErrors } from './helpers';
import { toHome } from './qa-save-helpers';

type Cp = { id: string; floor: string; x: number; y: number; order: unknown };
const checkpointsOf = (p: Project): Cp[] =>
  p.levels.flatMap((l) =>
    l.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint').map((t) => ({ id: t.id, floor: f.id, x: t.x, y: t.y, order: t.props.order }))),
  );

test('an older project with checkpoints numbered in placement order opens unchanged in its objects, not unsaved, with no undo step', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => window.sfm.newProject('DEVQA checkpoints old', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  const made = await page.evaluate(() =>
    window.sfm.generateMap({ theme: 'horror', size: 'medium', complexity: 3, code: 'DQCK-0001', mode: 'campaign', checkpoints: 'many', music: false }),
  );
  expect(made?.ok, JSON.stringify(await page.evaluate(() => window.sfm.lastError?.() ?? null))).toBe(true);
  // Make sure the map has at least 3 checkpoints, spread over open floor (the generator may place some itself).
  const have = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'checkpoint').length);
  if (have < 3) {
    const spots = await page.evaluate(() => {
      const l = window.sfm.getLevel()!;
      const f = l.floors[0];
      const used = new Set(f.things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
      const open: [number, number][] = [];
      f.cells.forEach((c, i) => {
        const x = i % l.width;
        const y = Math.floor(i / l.width);
        if (c.kind === 'floor' && !c.door && !c.lift && !used.has(`${x},${y}`)) open.push([x, y]);
      });
      return [open[Math.floor(open.length * 0.2)], open[Math.floor(open.length * 0.5)], open[Math.floor(open.length * 0.8)]];
    });
    for (const [x, y] of spots.slice(0, 3 - have)) await page.evaluate(([x, y]) => window.sfm.placeThing(x, y, 'checkpoint'), [x, y]);
  }
  await page.waitForTimeout(1000);
  const b = await page.evaluate(() => window.sfm.backupFile());
  // The "older" file: checkpoint numbers reversed (placement order, not path order), no checkpointNumbers field.
  const zip = await readZip(new Uint8Array(Buffer.from(b.base64, 'base64')));
  const project = JSON.parse(new TextDecoder().decode(zip.get('project.json')!)) as Project & {
    levels: (Project['levels'][number] & { checkpointNumbers?: string })[];
  };
  // (Another project, made elsewhere with an older version: its own id, so Import does not ask to replace this one.)
  project.id = 'prj_dqaoldckpt';
  project.name = 'DEVQA older checkpoints';
  for (const l of project.levels) {
    delete l.checkpointNumbers;
    for (const f of l.floors) {
      const cps = f.things.filter((t) => t.type === 'checkpoint');
      cps.forEach((t, i) => (t.props = { ...t.props, order: cps.length - i }));
    }
  }
  const before = checkpointsOf(project);
  expect(before.length, 'checkpoints in the older file').toBeGreaterThanOrEqual(3);
  const entries = [...zip].map(([name, data]) => ({ name, data: name === 'project.json' ? new TextEncoder().encode(JSON.stringify(project)) : data }));
  const dir = info.outputPath();
  mkdirSync(dir, { recursive: true });
  const path = resolve(dir, 'older-checkpoints.sfm');
  writeFileSync(path, await createZip(entries));

  // Open it as the owner would: save this one, Home (Open another project), Import project.
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await toHome(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(path);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.waitForTimeout(1500); // the numbering by path runs about 0.4 s after a change
  const after = checkpointsOf(await page.evaluate(() => window.sfm.getProject()!));
  const state = await page.evaluate(() => ({ dirty: window.sfm.isDirty(), history: window.sfm.history() }));
  console.log(
    `[DQA] checkpoints before ${JSON.stringify(before.map((c) => c.order))} after ${JSON.stringify(after.map((c) => c.order))}; ${JSON.stringify(state)}`,
  );
  // The same checkpoint objects, in the same places.
  expect(after.map((c) => [c.id, c.floor, c.x, c.y])).toEqual(before.map((c) => [c.id, c.floor, c.x, c.y]));
  // Numbers are a clean 1..N on each map (by path now, Block 7).
  for (const l of await page.evaluate(() =>
    window.sfm.getProject()!.levels.map((l) => l.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint').map((t) => Number(t.props.order)))),
  )) {
    expect([...l].sort((a, b) => a - b)).toEqual(l.map((_, i) => i + 1));
  }
  expect(state.dirty, 'opening an older project does not mark it unsaved').toBe(false);
  expect(state.history.undo, 'no undo step for the renumbering').toEqual([]);

  // Undo straight after placing a checkpoint takes it away in one step.
  const count = () =>
    page.evaluate(
      () =>
        window.sfm
          .getLevel()!
          .floors.flatMap((f) => f.things)
          .filter((t) => t.type === 'checkpoint').length,
    );
  const n0 = await count();
  const spot = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const f = l.floors[0];
    const used = new Set(f.things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
    const i = f.cells.findIndex((c, i) => c.kind === 'floor' && !c.door && !c.lift && !used.has(`${i % l.width},${Math.floor(i / l.width)}`));
    return [i % l.width, Math.floor(i / l.width)] as [number, number];
  });
  expect(await page.evaluate(([x, y]) => window.sfm.placeThing(x, y, 'checkpoint'), spot)).toBeTruthy();
  await page.waitForTimeout(1000);
  expect(await count()).toBe(n0 + 1);
  const steps = await page.evaluate(() => window.sfm.history().undo.length);
  await page.evaluate(() => window.sfm.undo());
  await page.waitForTimeout(800);
  expect(await count(), 'one undo takes the new checkpoint away').toBe(n0);
  expect(await page.evaluate(() => window.sfm.history().undo.length)).toBe(steps - 1);
  expect(errors).toEqual([]);
});
