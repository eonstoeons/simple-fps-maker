import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { GEN_MODES, generateMap, codeFrom } from './index';
import { addGenerated, addRun, contextOf, generateRun } from './project';
import { randomOptions } from './randomize';

describe('generator: projects, runs and the randomizer', () => {
  it('adds a generated map with fresh ids, its notes and its music (a tune only once)', () => {
    const p0 = createProject('Test');
    const r = generateMap({ theme: 'horror', mode: 'campaign', size: 'small', code: 'TEST-0001' }, contextOf(p0));
    expect(r.ok).toBe(true);
    const a = addGenerated(p0, r);
    const b = addGenerated(a.project, r);
    expect(a.levelId).not.toBe(b.levelId);
    const lv = b.project.levels.find((l) => l.id === b.levelId)!;
    expect(lv.environment.music).toBe(b.musicId);
    expect(b.project.assets.some((x) => x.id === b.musicId)).toBe(true);
    // The same tune twice: one asset.
    expect(a.musicId).toBe(b.musicId);
    const ids = b.project.levels.flatMap((l) => [l.id, ...l.floors.flatMap((f) => [f.id, ...f.things.map((t) => t.id)])]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(b.project.story.documents.length).toBe(p0.story.documents.length + 2 * r.documents.length);
  });

  it('music on or off in every mode', () => {
    for (const mode of GEN_MODES) {
      const on = generateMap({ theme: 'military', mode, size: 'small', code: 'MUSC-0001', music: true });
      const off = generateMap({ theme: 'military', mode, size: 'small', code: 'MUSC-0001', music: false });
      expect(on.music, mode).not.toBeNull();
      expect(off.music, mode).toBeNull();
      const p = addGenerated(createProject('T'), off).project;
      expect(p.levels.at(-1)!.environment.music, mode).toBeNull();
    }
  });

  it('a run: an episode in order, harder as it goes, no track twice in a row', () => {
    const maps = generateRun({ theme: 'scifi', size: 'small', code: 'RUNS-0001' }, { count: 5, varyThemes: true, sameMusic: false });
    expect(maps).toHaveLength(5);
    expect(maps.every((m) => m.ok)).toBe(true);
    expect(new Set(maps.map((m) => m.resolved.theme)).size).toBeGreaterThan(1);
    const order = ['easy', 'medium', 'hard', 'insane'];
    for (let k = 1; k < maps.length; k++) {
      expect(order.indexOf(maps[k].options.difficulty)).toBeGreaterThanOrEqual(order.indexOf(maps[k - 1].options.difficulty));
      const a = maps[k - 1].music!;
      const b = maps[k].music!;
      expect(b.track ?? b.name).not.toBe(a.track ?? a.name);
    }
    const same = generateRun({ theme: 'fantasy', size: 'small', code: 'RUNS-0002' }, { count: 3, varyThemes: false, sameMusic: true });
    expect(new Set(same.map((m) => m.music!.genre)).size).toBe(1);
    const added = addRun(createProject('T'), maps, 'Run');
    const ep = added.project.episodes.find((e) => e.id === added.episodeId)!;
    expect(ep.levels).toEqual(added.levelIds);
  });

  it('random maps keep their locks and are always right for the mode', () => {
    for (let k = 0; k < 24; k++) {
      const chaos = (k % 4) * 33;
      const o = randomOptions({ mode: 'horde', theme: 'zombie', code: codeFrom(1000 + k) }, k % 2 ? ['mode', 'theme'] : [], chaos);
      if (k % 2) {
        expect(o.mode).toBe('horde');
        expect(o.theme).toBe('zombie');
      }
      const r = generateMap(o);
      expect(r.ok, JSON.stringify(o)).toBe(true);
    }
    // The same code: the same choices.
    expect(randomOptions({ code: 'SAME-0001' }, [], 50)).toEqual(randomOptions({ code: 'SAME-0001' }, [], 50));
    // (24 maps, each through the strict playability gate: about 5 s on a quiet machine.)
  }, 30000);
});
