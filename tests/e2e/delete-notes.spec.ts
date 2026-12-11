/**
 * NOTES (owner, 2026-12-11): a generated map's notes. Deleting one of its documents in the Story tab (the bin button)
 * deletes the note on the map that showed it, says so, and one Undo brings both back.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.setTimeout(180_000);

test("deleting a generated map's document in the Story tab deletes its note on the map; Undo brings it back", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Delete notes', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  // A generated map with notes (codes tried in order until one has two or more).
  const made = await page.evaluate(() => {
    const sfm = window.sfm;
    for (let k = 0; k < 40; k++) {
      const id = sfm.generateMap({ code: `NOTES${k}`, theme: 'horror', size: 'small', mode: 'campaign' } as never) as unknown as string | { mapId: string } | null;
      const mapId = typeof id === 'string' ? id : id?.mapId;
      if (!mapId) continue;
      const p = sfm.getProject()!;
      const l = p.levels.find((x) => x.id === mapId)!;
      const notes = l.floors.flatMap((f) => f.things).filter((t) => t.type === 'document');
      if (notes.length >= 2) {
        sfm.switchMap(mapId);
        const doc = p.story.documents.find((d) => d.id === notes[0].props.doc)!;
        return { mapId, notes: notes.length, docId: doc.id, docName: doc.name, noteId: notes[0].id };
      }
    }
    return null;
  });
  expect(made).not.toBeNull();
  console.log(JSON.stringify(made));
  await openTab(page, 'story');
  await page.getByTestId('story-docs').getByRole('button', { name: `Delete ${made!.docName}`, exact: true }).first().click();
  const after = await page.evaluate((m) => {
    const p = window.sfm.getProject()!;
    const l = p.levels.find((x) => x.id === m!.mapId)!;
    const notes = l.floors.flatMap((f) => f.things).filter((t) => t.type === 'document');
    return { doc: p.story.documents.some((d) => d.id === m!.docId), note: notes.some((t) => t.id === m!.noteId), notes: notes.length };
  }, made);
  expect(after.doc).toBe(false);
  expect(after.note).toBe(false);
  expect(after.notes).toBeLessThan(made!.notes);
  await expect(page.getByText(/Also deleted the (note|\d+ notes) on the maps that showed it/).first()).toBeVisible();
  // The map check has nothing to say about a note with no document.
  const problems = await page.evaluate(() => window.sfm.problems().map((p) => p.message).filter((m) => /document was deleted/.test(m)));
  expect(problems).toEqual([]);
  await page.evaluate(() => window.sfm.undo());
  const back = await page.evaluate((m) => {
    const p = window.sfm.getProject()!;
    const l = p.levels.find((x) => x.id === m!.mapId)!;
    return { doc: p.story.documents.some((d) => d.id === m!.docId), note: l.floors.some((f) => f.things.some((t) => t.id === m!.noteId)) };
  }, made);
  expect(back).toEqual({ doc: true, note: true });
  expect(errors).toEqual([]);
});
