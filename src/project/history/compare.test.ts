import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from '../templates';
import type { Project, Thing } from '../types';
import { compareProjects } from './compare';

const text = (c: ReturnType<typeof compareProjects>) => c.sections.flatMap((s) => [s.title, ...s.lines]).join('\n');

function withThing(p: Project, t: Partial<Thing>): Project {
  const l = p.levels[0];
  const f = l.floors[0];
  const thing = { id: `thg_${Math.random().toString(36).slice(2)}`, type: 'enemy_grunt', x: 2, y: 2, angle: 0, props: {}, ...t } as Thing;
  return { ...p, levels: [{ ...l, floors: [{ ...f, things: [...f.things, thing] }, ...l.floors.slice(1)] }, ...p.levels.slice(1)] };
}

describe('compareProjects', () => {
  it('says two equal projects are the same (save times aside)', () => {
    const p = createProjectFromTemplate('Same', 'two-rooms');
    const c = compareProjects(p, { ...p, updatedAt: p.updatedAt + 5000 });
    expect(c.same).toBe(true);
    expect(c.notCompared.length).toBeGreaterThan(0);
  });

  it('names maps added and removed, renames and object changes', () => {
    const a = createProjectFromTemplate('A', 'two-rooms');
    const extra = { ...a.levels[0], id: 'lvl_extra', name: 'Extra Map' };
    const b = withThing({ ...a, name: 'B', levels: [{ ...a.levels[0], name: 'Renamed' }, ...a.levels.slice(1), extra] }, { type: 'weapon_shotgun' });
    const c = compareProjects(a, b);
    expect(c.same).toBe(false);
    const t = text(c);
    expect(t).toContain('Project renamed from "A" to "B"');
    expect(t).toContain('Maps added: "Extra Map"');
    expect(t).toContain('renamed to "Renamed"');
    expect(t).toMatch(/weapons: 1 added/);
    const back = text(compareProjects(b, a));
    expect(back).toContain('Maps removed: "Extra Map"');
  });

  it('reports checkpoint renumbering and checkpoint behavior', () => {
    let a = createProjectFromTemplate('C', 'two-rooms');
    a = withThing(a, { id: 'cp1', type: 'checkpoint', props: { order: 1 } });
    const l = a.levels[0];
    const f = l.floors[0];
    const b: Project = {
      ...a,
      settings: { ...a.settings, checkpointRespawn: 'persistent' },
      levels: [{ ...l, floors: [{ ...f, things: f.things.map((t) => (t.id === 'cp1' ? { ...t, props: { order: 2 } } : t)) }] }, ...a.levels.slice(1)],
    };
    const t = text(compareProjects(a, b));
    expect(t).toContain('checkpoints renumbered (1 → 2)');
    expect(t).toContain('Checkpoint behavior: Normal Checkpoints → Persistent World Respawn');
  });

  it('reports geometry, story, episodes and pictures', () => {
    const a = createProjectFromTemplate('G', 'two-rooms');
    const l = a.levels[0];
    const f = l.floors[0];
    const cells = f.cells.slice();
    const i = cells.findIndex((c) => c.kind === 'floor');
    cells[i] = { ...cells[i], kind: 'wall' };
    const b: Project = {
      ...a,
      levels: [{ ...l, floors: [{ ...f, cells }] }, ...a.levels.slice(1)],
      episodes: [...a.episodes, { id: 'ep_new', name: 'Episode X', description: '', levels: [l.id] } as unknown as Project['episodes'][number]],
      assets: [...a.assets, { id: 'tex_n', name: 'New Pic', kind: 'texture', file: 'tex_n.1' } as unknown as Project['assets'][number]],
      story: { ...a.story, documents: [...a.story.documents, { id: 'doc_1', name: 'Diary' } as unknown as Project['story']['documents'][number]] },
    };
    const t = text(compareProjects(a, b));
    expect(t).toMatch(/1 square of walls, floors or heights changed/);
    expect(t).toContain('Episodes added: "Episode X"');
    expect(t).toContain('Added: "New Pic"');
    expect(t).toContain('Documents added: "Diary"');
  });

  it('never calls different projects the same, even for parts it does not itemise', () => {
    const a = createProjectFromTemplate('U', 'starter-room');
    const b = { ...a, somethingNew: { x: 1 } } as unknown as Project;
    const c = compareProjects(a, b);
    expect(c.same).toBe(false);
    expect(text(c)).toContain('somethingNew');
  });
});
