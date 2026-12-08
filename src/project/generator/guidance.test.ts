// LVL (owner spec Part 7, guidance): signs by the way on (Straightforward) and the Breadcrumbs option.
import { describe, expect, it } from 'vitest';
import { wallSides } from '../ops';
import { generateMap, type GenOptions } from './index';

const map = (o: Partial<GenOptions>) => generateMap({ mode: 'campaign', size: 'large', complexity: 2, music: false, ...o });

describe('guidance on campaign maps', () => {
  it('Straightforward maps get a few signs beside the way on, each hung on a wall; Complex maps none', () => {
    let signs = 0;
    for (const theme of ['scifi', 'military', 'urban']) {
      const r = map({ theme, code: `GUIDE-${theme.slice(0, 3).toUpperCase()}1` });
      expect(r.ok).toBe(true);
      for (const f of r.level.floors)
        for (const t of f.things.filter((x) => x.type === 'sign')) {
          signs++;
          expect(wallSides(f, { x: Math.floor(t.x), y: Math.floor(t.y) })).toContain(t.angle);
          expect(String(t.props.icon)).toMatch(/^arrow_(left|right)$/);
        }
      const c = map({ theme, code: `GUIDE-${theme.slice(0, 3).toUpperCase()}1`, route: 'complex' });
      expect(c.level.floors.flatMap((f) => f.things).filter((x) => x.type === 'sign')).toHaveLength(0);
    }
    expect(signs).toBeGreaterThan(0);
  }, 60000);

  it('no signs in the wild, only trail stones on a long way to the next goal', () => {
    const r = map({ theme: 'wilderness', code: 'GUIDE-WILD' });
    for (const t of r.level.floors.flatMap((f) => f.things).filter((x) => x.type === 'sign')) expect([t.props.template, t.props.text]).toEqual(['stone', 'TRAIL']);
  }, 30000);

  it('Straightforward maps say what to do: the objective names the goal, with its marker on the exit', () => {
    const r = map({ theme: 'scifi', code: 'GUIDE-SCI1' });
    const o = r.level.story.objectives ?? [];
    expect(o).toHaveLength(1);
    expect(o[0].text).toMatch(/exit/);
    expect(o[0].marker).toBe(true);
    expect(r.level.floors[0].things.find((t) => t.id === o[0].thing)?.type).toBe('exit');
  }, 30000);

  it('Breadcrumbs adds health vials along the way and changes nothing else', () => {
    // (Checkpoints off: they are placed round what is already there, so a vial can move one.)
    const o = { theme: 'zombie', size: 'medium' as const, code: 'GUIDE-CRUMB', checkpoints: 'off' as const };
    const plain = map(o);
    const crumbs = map({ ...o, breadcrumbs: true });
    expect(crumbs.ok).toBe(true);
    const cells = (r: typeof plain) => JSON.stringify(r.level.floors.map((f) => f.cells.map((c) => [c.kind, c.floorHeight, c.ceilingHeight, !!c.door])));
    expect(cells(crumbs)).toBe(cells(plain));
    const things = (r: typeof plain) => r.level.floors.flatMap((f) => f.things.map((t) => `${t.type}@${t.x},${t.y}`));
    const before = things(plain);
    const after = things(crumbs);
    const added = after.filter((t) => !before.includes(t));
    expect(before.every((t) => after.includes(t))).toBe(true);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((t) => t.startsWith('pickup_vial@'))).toBe(true);
  }, 60000);
});
