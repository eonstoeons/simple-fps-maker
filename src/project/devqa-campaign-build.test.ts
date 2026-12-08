/**
 * DEVQA: campaigns built into a project (CAMP's buildCampaign, through LVL's generator).
 * - Two campaigns in one project: the second must not change the first one's story (its documents, dialogues, speakers,
 *   intro cards, events).
 * - Time and saved size per map, to judge a 100-map campaign built in one go (the window builds it in one step).
 * - Saved and reopened: the same text.
 */
import { describe, expect, it } from 'vitest';
import { planCampaign } from './campaigngen/bible';
import { buildCampaign } from './campaigngen/build';
import { normalizeProject, serializeProject } from './normalize';
import { createProjectFromTemplate } from './templates';
import type { Project } from './types';

/** Everything story-like a map of the project points at, as text, by map name order. */
function storyOf(p: Project, levelIds: string[]): string {
  const ids = new Set<string>();
  const levels = p.levels.filter((l) => levelIds.includes(l.id));
  const text = JSON.stringify(levels.map((l) => ({ story: l.story, things: l.floors.map((f) => f.things.map((t) => t.props)) })));
  for (const m of text.matchAll(/"((?:doc|dlg|spk|seq|sld|evt|chc|lin)_[a-z0-9_]+)"/g)) ids.add(m[1]);
  const pick = <T extends { id: string }>(list: readonly T[]) => list.filter((x) => ids.has(x.id));
  return JSON.stringify({
    documents: pick(p.story.documents),
    dialogues: pick(p.story.dialogues),
    speakers: pick(p.story.speakers),
    sequences: pick(p.story.sequences),
    levelStory: levels.map((l) => l.story),
  });
}

describe('DEVQA: campaigns built into a project', () => {
  it('a second campaign in the same project leaves the first one’s story as it was', () => {
    const p0 = createProjectFromTemplate('DQA two campaigns', 'starter-room');
    const a = planCampaign({ length: 3, genre: 'horror', seed: 'DQA-A', mapSize: 'small' }).bible;
    const b = planCampaign({ length: 3, genre: 'scifi', seed: 'DQA-B', mapSize: 'small' }).bible;
    const ra = buildCampaign(p0, a);
    const aMaps = ra.record.built.map((x) => x.levelId);
    const beforeB = storyOf(ra.project, aMaps);
    const rb = buildCampaign(ra.project, b);
    const afterB = storyOf(rb.project, aMaps);
    const changed: string[] = [];
    const A = JSON.parse(beforeB) as Record<string, { id: string }[]>;
    const B = JSON.parse(afterB) as Record<string, { id: string }[]>;
    for (const k of ['documents', 'dialogues', 'speakers', 'sequences'])
      for (const x of A[k]) {
        const y = B[k].find((z) => z.id === x.id);
        if (!y) changed.push(`${k} ${x.id} gone`);
        else if (JSON.stringify(y) !== JSON.stringify(x)) changed.push(`${k} ${x.id} rewritten`);
      }
    console.log(`[DQA] campaign A story items changed by building campaign B: ${changed.length} (${changed.slice(0, 6).join('; ')})`);
    expect(rb.project.levels.length).toBe(ra.project.levels.length + b.outline.length);
    expect(changed, 'campaign A’s story after campaign B was built').toEqual([]);
  }, 240_000);

  it('every story id in a built campaign is used once (a repeated id is renamed on reopen, cutting what points at it)', () => {
    const dups: string[] = [];
    let built = 0;
    const settings: Record<string, unknown>[] = [{ length: 4, seed: 'DQA-CAMP-1' }];
    for (const genre of ['zombie', 'horror', 'military', 'scifi', 'fantasy', 'western'] as const)
      for (const seed of ['D1', 'D2']) settings.push({ length: 6, genre, seed, mapSize: 'small' });
    for (const s of settings) {
      const p0 = createProjectFromTemplate('DQA ids', 'starter-room');
      const r = buildCampaign(p0, planCampaign(s).bible);
      built++;
      const p = r.project;
      const lists: [string, { id: string }[]][] = [
        ['document', p.story.documents],
        ['dialogue', p.story.dialogues],
        ['line', p.story.dialogues.flatMap((d) => (d as unknown as { lines: { id: string }[] }).lines ?? [])],
        ['speaker', p.story.speakers],
        ['sequence', p.story.sequences],
        ['event', p.levels.flatMap((l) => (l.story?.events ?? []) as { id: string }[])],
      ];
      for (const [kind, list] of lists) {
        const seen = new Set<string>();
        for (const x of list) {
          if (seen.has(x.id)) dups.push(`${JSON.stringify(s)} ${kind} ${x.id}`);
          seen.add(x.id);
        }
      }
    }
    console.log(`[DQA] repeated story ids in ${built} built campaigns: ${dups.length} (${dups.slice(0, 5).join('; ')})`);
    expect(dups).toEqual([]);
  }, 300_000);

  it('a 100-map campaign: its story fits what a saved file keeps (reading caps dialogues at 500, speakers at 200)', () => {
    const p0 = createProjectFromTemplate('DQA 100', 'starter-room');
    const bible = planCampaign({ length: 100, genre: 'horror', seed: 'DQA-100', mapSize: 'small' }).bible;
    const t0 = performance.now();
    const r = buildCampaign(p0, bible);
    const ms = performance.now() - t0;
    const p = r.project;
    const text = serializeProject(p);
    const back = normalizeProject(JSON.parse(text)).project;
    const n = (q: typeof p) => ({
      levels: q.levels.length,
      dialogues: q.story.dialogues.length,
      speakers: q.story.speakers.length,
      documents: q.story.documents.length,
      sequences: q.story.sequences.length,
      episodes: q.episodes.length,
    });
    console.log(
      `[DQA] 100-map campaign: built in ${(ms / 1000).toFixed(1)} s, ${(text.length / 1048576).toFixed(1)} MB; in memory ${JSON.stringify(n(p))}; after reopening ${JSON.stringify(n(back))}`,
    );
    expect(n(back), 'nothing cut when the saved file is read back').toEqual(n(p));
  }, 300_000);

  it('time and saved size per map; save -> reopen is the same', () => {
    const p0 = createProjectFromTemplate('DQA size', 'starter-room');
    const bible = planCampaign({ length: 6, genre: 'zombie', seed: 'DQA-SIZE', mapSize: 'medium' }).bible;
    const base = serializeProject(p0).length;
    const t0 = performance.now();
    const r = buildCampaign(p0, bible);
    const ms = performance.now() - t0;
    const text = serializeProject(r.project);
    const perMap = (text.length - base) / bible.outline.length;
    const msPerMap = ms / bible.outline.length;
    console.log(
      `[DQA] campaign build: ${bible.outline.length} medium maps in ${Math.round(ms)} ms (${Math.round(msPerMap)} ms a map), saved ${(perMap / 1024).toFixed(0)} KB a map; 100 maps would take about ${Math.round((msPerMap * 100) / 1000)} s in one step and save about ${((perMap * 100) / 1048576).toFixed(1)} MB`,
    );
    const again = serializeProject(normalizeProject(JSON.parse(text)).project);
    if (again !== text) {
      const diffs: string[] = [];
      const walk = (x: unknown, y: unknown, path: string) => {
        if (diffs.length >= 8) return;
        if (typeof x !== typeof y || x === null || y === null || typeof x !== 'object') {
          if (x !== y) diffs.push(`${path}: ${JSON.stringify(x)?.slice(0, 60)} -> ${JSON.stringify(y)?.slice(0, 60)}`);
          return;
        }
        for (const k of new Set([...Object.keys(x as object), ...Object.keys(y as object)]))
          walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
      };
      walk(JSON.parse(text), JSON.parse(again), '');
      let at = 0;
      while (at < text.length && text[at] === again[at]) at++;
      console.log(
        `[DQA] campaign reopen differs: ${diffs.length ? diffs.join(' | ') : 'same values, other key order'}; at ${at}: ${JSON.stringify(text.slice(at - 50, at + 50))}`,
      );
    }
    expect.soft(again === text, 'save -> reopen -> save writes the same text').toBe(true);
    expect(serializeProject(normalizeProject(JSON.parse(again)).project)).toBe(again);
  }, 300_000);
});
