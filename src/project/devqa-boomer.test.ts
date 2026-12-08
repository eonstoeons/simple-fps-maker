/**
 * DEVQA: Pure Boomer Shooter maps in a project over many Regenerates: the project must not grow with leftovers of the
 * maps it replaced (music made for them, story items), the map keeps its id and place, the history stays capped, and the
 * result still saves and reopens the same with its lock.
 */
import { describe, expect, test } from 'vitest';
import { boomerIntoProject, generateBoomer } from './boomer/generate';
import { lockReason } from './boomer/lock';
import { normalizeProject, serializeProject } from './normalize';
import { createProjectFromTemplate } from './templates';

const counts = (p: ReturnType<typeof createProjectFromTemplate>) => ({
  levels: p.levels.length,
  assets: p.assets.length,
  music: p.assets.filter((a) => a.kind === 'music').length,
  documents: p.story.documents.length,
  dialogues: p.story.dialogues.length,
  speakers: p.story.speakers.length,
  sequences: p.story.sequences.length,
  history: p.generationHistory?.length ?? 0,
});

describe('DEVQA: Regenerate a Pure Boomer Shooter map again and again', () => {
  test('12 Regenerates: same map id and place, no leftovers piling up, history capped, saves and reopens locked', () => {
    let p = createProjectFromTemplate('DQA boomer', 'starter-room');
    const first = boomerIntoProject(p, generateBoomer({ seed: 'DQA1-0001', theme: 'random' }));
    p = first.project;
    const id = first.levelId;
    const at = p.levels.findIndex((l) => l.id === id);
    const after1 = counts(p);
    const seen: ReturnType<typeof counts>[] = [after1];
    for (let i = 2; i <= 13; i++) {
      const r = generateBoomer({ seed: `DQA${i}-${String(i).padStart(4, '0')}`, theme: 'random' }, undefined, p.generationHistory ?? []);
      p = boomerIntoProject(p, r, { replaceId: id }).project;
      seen.push(counts(p));
    }
    console.log('[DQA] boomer regenerate counts', JSON.stringify(seen.map((c) => [c.levels, c.music, c.documents, c.dialogues, c.history])));
    const last = counts(p);
    expect(last.levels, 'Regenerate replaces, never adds a map').toBe(after1.levels);
    expect(
      p.levels.findIndex((l) => l.id === id),
      'same place in the list',
    ).toBe(at);
    // At most one made tune (and its story items) per map: those of replaced maps go with them.
    expect.soft(last.music, 'music assets after 12 Regenerates (DQA-3)').toBeLessThanOrEqual(after1.music + 1);
    expect(last.documents).toBeLessThanOrEqual(after1.documents);
    expect(last.dialogues).toBeLessThanOrEqual(after1.dialogues);
    expect(last.history).toBeLessThanOrEqual(50);
    // Saved and reopened: the same text, still locked, and the lock still refuses an edit.
    const text = serializeProject(p);
    const back = normalizeProject(JSON.parse(text)).project;
    const again = serializeProject(back);
    if (again !== text) {
      // Where they differ (for the report): paths whose values change, then whether only key order differs.
      const diffs: string[] = [];
      const walk = (x: unknown, y: unknown, path: string) => {
        if (diffs.length >= 10) return;
        if (typeof x !== typeof y || x === null || y === null || typeof x !== 'object') {
          if (x !== y) diffs.push(`${path}: ${JSON.stringify(x)?.slice(0, 80)} -> ${JSON.stringify(y)?.slice(0, 80)}`);
          return;
        }
        const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)]);
        for (const k of keys) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
      };
      walk(JSON.parse(text), JSON.parse(again), '');
      let at = 0;
      while (at < text.length && text[at] === again[at]) at++;
      console.log(
        `[DQA] reopen differs: ${diffs.length ? diffs.join(' | ') : 'same values, other key order'}; first change at ${at}: ${JSON.stringify(text.slice(at - 60, at + 60))} vs ${JSON.stringify(again.slice(at - 60, at + 60))}`,
      );
    }
    expect.soft(again, 'save -> reopen -> save writes the same text').toBe(text);
    expect(serializeProject(normalizeProject(JSON.parse(again)).project), 'and stays so').toBe(again);
    const lv = back.levels.find((l) => l.id === id)!;
    expect(lv.generated?.locked).toBe(true);
    const edited = {
      ...back,
      levels: back.levels.map((l) => (l.id === id ? { ...l, floors: l.floors.map((f, k) => (k ? f : { ...f, things: f.things.slice(1) })) } : l)),
    };
    expect(lockReason(back, edited, id), 'an edit of the reopened locked map is refused').toBeTruthy();
    const renamed = { ...back, levels: back.levels.map((l) => (l.id === id ? { ...l, name: 'Renamed' } : l)) };
    expect(lockReason(back, renamed, id), 'a rename is fine').toBeNull();
  }, 240_000);
});
