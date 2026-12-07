/**
 * QSV (QA, area H): damaged input. A truncated or damaged backup file, wrong JSON, an empty file, and a project that
 * names pictures and sounds it does not have: each gives a plain message, nothing crashes, and what can be recovered
 * is (the app goes on working; a project with missing files opens and plays).
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { backupBytes, representativeGame } from '../fixtures/release-project';
import { createZip } from '../../src/project/zip';
import { collectErrors, openTab } from './helpers';
import { toHome } from './qa-save-helpers';

/** Words a non-coder should never see in a message. */
const JARGON = /undefined|null|TypeError|SyntaxError|JSON|Unexpected token|stack|exception|\bat \w+ \(|NaN|\[object/;

async function chooseImport(page: Page, path: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(path);
}

/** The notice shown for a file that cannot be read: its words, then closed. */
async function refused(page: Page): Promise<string> {
  const notice = page.getByTestId('notice-dialog');
  await expect(notice).toBeVisible();
  const text = (await notice.innerText()).trim();
  await notice.getByRole('button').last().click();
  await expect(notice).toBeHidden();
  return text;
}

test('damaged, truncated, empty and wrong files are refused with a plain message, and the app goes on working', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const good = await backupBytes(representativeGame());
  const enc = new TextEncoder();
  const cases: [string, Uint8Array | string][] = [
    ['Truncated.sfm', good.subarray(0, Math.floor(good.length / 2))],
    ['Cut at the start.sfm', good.subarray(0, 40)],
    ['Empty.sfm', new Uint8Array(0)],
    ['Garbage.sfm', new Uint8Array(Array.from({ length: 3000 }, (_, i) => (i * 97 + 13) % 256))],
    ['Wrong.json', '{"format":"simple-fps-maker/project","version":2,"levels":[{"id":"lvl_a","name":"A",'],
    ['Not a project.json', '{"hello":"world"}'],
    ['Plain text.sfm', 'this is not a project'],
    [
      'Bad inside.sfm',
      await createZip([
        { name: 'manifest.json', data: enc.encode('{"kind":"simple-fps-maker/package"}') },
        { name: 'project.json', data: enc.encode('{"format":"simple-fps-maker/project","levels":[{') },
      ]),
    ],
    ['No project inside.sfm', await createZip([{ name: 'readme.txt', data: enc.encode('hello') }])],
    ['Not a game.html', '<!doctype html><html><body>Just a page</body></html>'],
  ];
  const said: Record<string, string> = {};
  for (const [name, data] of cases) {
    const path = info.outputPath(name);
    writeFileSync(path, data);
    await chooseImport(page, path);
    said[name] = await refused(page);
    expect(said[name], name).not.toMatch(JARGON);
    expect(said[name].length, name).toBeGreaterThan(20);
    // Still on the projects list, nothing added.
    await expect(page.getByTestId('home')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.listProjects().length), name).toBe(0);
  }
  writeFileSync(info.outputPath('messages.json'), JSON.stringify(said, null, 2));
  // The app still works: a good file imports and opens.
  const goodPath = info.outputPath('Good.sfm');
  writeFileSync(goodPath, good);
  await chooseImport(page, goodPath);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(6);

  // Inside the editor: Maps → Import from another project → a damaged file. Plain words; the project is unchanged.
  const before = await page.evaluate(() => window.sfm.getProject()!);
  await openTab(page, 'maps');
  await page.getByTestId('import-maps-file').setInputFiles(info.outputPath('Truncated.sfm'));
  const inEditor = await refused(page);
  expect(inEditor).not.toMatch(JARGON);
  await expect(page.getByTestId('import-parts-dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.getProject()!)).toEqual(before);
  // The API says it plainly too, and changes nothing.
  expect(await page.evaluate((b) => window.sfm.importBackup(b), Buffer.from(good.subarray(0, 500)).toString('base64'))).toBeNull();
  const err = await page.evaluate(() => window.sfm.lastError());
  expect(err?.code).toBe('import_failed');
  expect(err?.message).not.toMatch(JARGON);
  expect(await page.evaluate((b) => window.sfm.importPreview(b), Buffer.from(good.subarray(0, 500)).toString('base64'))).toBeNull();
  expect(await page.evaluate(() => window.sfm.getProject()!)).toEqual(before);
  expect(errors).toEqual([]);
});

test('a project naming pictures and sounds it does not have opens with plain repairs, plays, and saves', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const g = representativeGame();
  // The Yard wall picture's file is gone; a wall names a picture that never existed; the map music and an intro slide
  // name sounds and pictures that are not there; an event plays a sound that is not there.
  g.files.delete('tex_rep_yard.f');
  const levels = g.raw.levels as { floors: { cells: Record<string, unknown>[] }[]; environment: Record<string, unknown>; story: { events: unknown[] } }[];
  const wallCell = levels[0].floors[0].cells.findIndex((c) => c.kind === 'wall');
  levels[0].floors[0].cells[wallCell] = { ...levels[0].floors[0].cells[wallCell], wall: 'tex_never_was' };
  levels[0].environment = { music: 'snd_gone' };
  levels[2].story.events.push({ id: 'evt_rep_sound', name: 'Noise', trigger: { kind: 'start' }, actions: [{ do: 'sound', sound: 'snd_gone' }], once: true });
  const story = g.raw.story as { sequences: { slides: Record<string, unknown>[] }[] };
  story.sequences[1].slides[0].image = 'spr_missing';
  const path = info.outputPath('Missing files.sfm');
  writeFileSync(path, await backupBytes(g));

  await page.goto('/');
  await chooseImport(page, path);
  await expect(page.getByTestId('editor')).toBeVisible();
  const notice = page.getByTestId('notice-dialog');
  await expect(notice).toBeVisible();
  const text = await notice.innerText();
  await notice.screenshot({ path: info.outputPath('repairs.png') });
  expect(text).toMatch(/Imported with repairs/i);
  expect(text).not.toMatch(JARGON);
  await notice.getByRole('button').last().click();
  writeFileSync(info.outputPath('repairs.txt'), text);

  const p = await page.evaluate(() => window.sfm.getProject()!);
  // Sounds and pictures the story or music name that are not there are taken out.
  const json = JSON.stringify(p);
  for (const gone of ['snd_gone', 'spr_missing']) expect(json, gone).not.toContain(gone);
  // A wall picture that is not there is kept by name and the checker says so plainly (the game shows a plain wall).
  await page.evaluate((x) => window.sfm.switchMap(x), p.levels[0].id);
  const gate = await page.evaluate(() => window.sfm.problems().map((x) => [x.id, x.severity, x.message, x.hint]));
  expect(gate.find((x) => x[0] === 'missing-texture:tex_never_was')?.[1]).toBe('warning');
  await page.evaluate((x) => window.sfm.switchMap(x), p.levels[1].id);
  const yard = await page.evaluate(() => window.sfm.problems().map((x) => [x.id, x.severity, x.message, x.hint]));
  expect(yard.find((x) => x[0] === 'missing-texture:tex_rep_yard')?.[1]).toBe('warning');
  writeFileSync(info.outputPath('problems.json'), JSON.stringify({ gate, yard }, null, 2));
  // Every map and its objects are kept.
  expect(p.levels.map((l) => l.name)).toEqual(['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two']);
  // The picture whose file is gone: kept (its name in the library) or left out, but the Yard map still plays.
  for (const id of [p.levels[0].id, p.levels[1].id, p.levels[2].id]) {
    await page.evaluate((x) => window.sfm.switchMap(x), id);
    await page.evaluate(() => window.sfm.play.start());
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
    await page.evaluate(() => window.sfm.play.stop());
  }
  // It saves and reopens.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await toHome(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open Release Test' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(6);
  // The checker finds nothing broken beyond the missing pictures (no errors).
  for (const l of p.levels) {
    await page.evaluate((x) => window.sfm.switchMap(x), l.id);
    const problems = await page.evaluate(() =>
      window.sfm
        .problems()
        .filter((x) => x.severity === 'error')
        .map((x) => x.message),
    );
    expect(problems, l.name).toEqual([]);
  }
  expect(errors).toEqual([]);
});
