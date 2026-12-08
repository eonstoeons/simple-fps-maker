/**
 * PROG: the deep check in the map checker must not cry wolf on what ships: every new-project template and genre game
 * has no playability problems (the Problems panel stays empty), and the check finds each one finishable.
 */
import { describe, expect, it } from 'vitest';
import { TEMPLATES, createProjectFromTemplate } from '../templates';
import { playableProblems } from './problems';
import { checkCampaign } from './project';

describe('PROG: templates and genre games pass the deep check', () => {
  for (const t of TEMPLATES)
    it(`${t.id}: no problems from the deep check`, () => {
      const p = createProjectFromTemplate(`T ${t.id}`, t.id);
      for (const level of p.levels) expect(playableProblems(level, p.story, [], p.settings.allowJump).map((x) => `${x.severity}: ${x.message}`)).toEqual([]);
      // Templates with no exit yet (a start to build on; the empty one has no start either) are told just that.
      const exits = p.levels.every((l) => l.floors.some((f) => f.things.some((x) => x.type === 'exit')));
      const said = checkCampaign(p).problems;
      if (exits) expect(said).toEqual([]);
      else expect(said.every((x) => /has no (exit|player start)/.test(x))).toBe(true);
    }, 60000);
});
