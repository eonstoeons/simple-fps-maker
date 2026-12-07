/** ACC-4: an objective's object list holds only objects an objective can be about, suited to its goal, documents by title. */
import { describe, expect, it } from 'vitest';
import { createProject } from './defaults';
import { newDocument } from './story';
import { matchesSearch, objectiveTargets, targetGroup } from './objective-targets';
import { buildTemplateLevel } from './templates';
import type { Thing } from './types';

const thing = (id: string, type: string, x: number, y: number, props: Thing['props'] = {}): Thing => ({
  id,
  type: type as Thing['type'],
  x,
  y,
  angle: 0,
  props,
});

function map() {
  const p = createProject('Targets', buildTemplateLevel('two-rooms', 'Reception'));
  const l = p.levels[0];
  const journal = { ...newDocument('Doc 1'), title: 'Personal journal' };
  p.story.documents.push(journal);
  l.floors[0].things.push(
    thing('t-chair', 'deco_chair', 3.5, 3.5),
    thing('t-lamp', 'deco_lamp', 4.5, 3.5),
    thing('t-zombie', 'enemy_zombie', 5.5, 5.5),
    thing('t-boss', 'enemy_zombie', 6.5, 5.5, { name: 'THE SOURCE', boss: true }),
    thing('t-red', 'key_red', 7.5, 5.5),
    thing('t-gun', 'weapon_shotgun', 8.5, 5.5),
    thing('t-switch', 'switch', 9.5, 5.5),
    thing('t-journal', 'document', 24.5, 14.5, { doc: journal.id }),
    thing('t-iris', 'npc', 10.5, 5.5, { name: 'Dr. Iris' }),
  );
  return { p, l };
}

describe('objective objects (ACC-4)', () => {
  it('leaves out furniture and lights; each goal lists what suits it', () => {
    const { p, l } = map();
    const ids = (goal: Parameters<typeof objectiveTargets>[2]) => objectiveTargets(l, p.story, goal).map((t) => t.id);
    const all = ids('reach');
    expect(all).not.toContain('t-chair');
    expect(all).not.toContain('t-lamp');
    expect(all.sort()).toEqual(['t-boss', 't-gun', 't-iris', 't-journal', 't-red', 't-switch', 't-zombie'].sort());
    expect(ids('kill').sort()).toEqual(['t-boss', 't-zombie']);
    expect(ids('take').sort()).toEqual(['t-gun', 't-red']);
    expect(ids('read')).toEqual(['t-journal']);
    expect(targetGroup({ type: 'npc', props: {} })).toBe('person');
    expect(targetGroup({ type: 'enemy_zombie', props: { friendly: true } })).toBe('person');
  });

  it('names a document by its title and keeps the floor and cell at the end; the object chosen before stays listed', () => {
    const { p, l } = map();
    const read = objectiveTargets(l, p.story, 'read');
    expect(read[0].label).toBe('Personal journal (document) · 24,14');
    expect(objectiveTargets(l, p.story, 'kill').find((t) => t.id === 't-boss')!.label).toMatch(/^THE SOURCE \(/);
    const kept = objectiveTargets(l, p.story, 'read', 't-chair');
    expect(kept.find((t) => t.id === 't-chair')?.group).toBeNull();
  });

  it('search matches every word in any order', () => {
    expect(matchesSearch('Personal journal (document) · 24,14', 'journal pers')).toBe(true);
    expect(matchesSearch('Personal journal (document) · 24,14', 'journal key')).toBe(false);
    expect(matchesSearch('Red key · 7,5', '')).toBe(true);
  });
});
