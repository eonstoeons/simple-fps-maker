/**
 * DENS (density spec 15; S9): a denser map and the density settings survive what the owner does with them. A Heavy map
 * added to a project, saved to text and read back, keeps every enemy (type, place, settings) and every event (the
 * reinforcement steps too) with nothing repaired; Endless at Heavy is still Heavy after a save; an exported game keeps
 * the pictures of every creature a Heavy map, or a Heavy Endless run, puts on screen.
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { parseProjectJson, serializeProject } from '../normalize';
import { endlessMap } from '../endless';
import { isFoe } from '../rules';
import type { EndlessSettings, Level, Project } from '../types';
import { unusedPictures, usedBuiltins } from '../../export/builtins';
import { generateMap } from './index';
import { addGenerated } from './project';

const foes = (l: Level) =>
  l.floors.flatMap((f) => f.things.filter((t) => isFoe(t)).map((t) => JSON.stringify([f.id, t.id, t.type, t.x, t.y, t.angle, t.props])));

describe('denser maps survive save, reload and export', () => {
  for (const d of ['sparse', 'increased', 'heavy'] as const)
    it(`${d}: a generated map saved and read back keeps its enemies and events, nothing repaired`, () => {
      const r = generateMap({ mode: 'campaign', theme: 'scifi', size: 'large', code: 'DENS-SAVE', complexity: 3, music: false, enemyDensity: d });
      expect(r.ok, r.check.failures.join(' | ')).toBe(true);
      const { project, levelId } = addGenerated(createProject('DENS save'), r);
      const before = project.levels.find((l) => l.id === levelId)!;
      const back = parseProjectJson(serializeProject(project));
      expect(back.repairs).toEqual([]);
      const after = back.project.levels.find((l) => l.id === levelId)!;
      expect(foes(after)).toEqual(foes(before));
      expect(foes(after).length).toBeGreaterThan(0);
      expect(JSON.stringify(after.story?.events ?? [])).toBe(JSON.stringify(before.story?.events ?? []));
      // The export keeps every creature this map puts on screen.
      const creatures = usedBuiltins(project).creatures;
      const types = new Set(before.floors.flatMap((f) => f.things.filter((x) => isFoe(x)).map((x) => x.type.replace(/^enemy_/, ''))));
      for (const id of types) expect(creatures.has(id), `${id} kept for the export`).toBe(true);
    }, 120000);

  it('Endless at Heavy: still Heavy after a save, and its maps’ pictures are in the exported game', () => {
    const p0 = createProject('DENS endless');
    const endless: EndlessSettings = {
      on: true,
      randomMap: true,
      themes: ['horror', 'scifi'],
      size: 'small',
      complexity: 2,
      climb: 1,
      keepWeapons: true,
      music: false,
      enemyDensity: 'heavy',
    };
    const p: Project = { ...p0, settings: { ...p0.settings, endless } };
    const back = parseProjectJson(serializeProject(p)).project;
    expect(back.settings.endless?.enemyDensity).toBe('heavy');
    const left = unusedPictures(p);
    for (let n = 0; n < 4; n++) {
      const r = endlessMap(p, 'DENS-ENDL', n);
      const stillLeft = unusedPictures(addGenerated(p, r).project);
      const missing = [...left.entries()].filter(([url]) => !stillLeft.has(url)).map(([, key]) => key);
      expect(missing, `map ${n + 1}: ${r.summary.line}`).toEqual([]);
    }
  }, 240000);
});
