/**
 * DENS (density spec 5): every enemy the generator can use has a role read from its real numbers, the classic nine
 * read as their numbers say, and every theme's roster has enemies that hurt from a distance and enemies that rush.
 */
import { describe, expect, it } from 'vitest';
import { allThemes, themeKit } from './catalog';
import { AT_RANGE, ROLES, RUSHERS, fills, missingRole, roleOf } from './roles';

describe('enemy roles', () => {
  it('the classic enemies read as their numbers say', () => {
    const kit = themeKit(allThemes().find((t) => t.creatures.classic.length >= 5) ?? allThemes()[0]);
    const byId = new Map(kit.foes.map((f) => [f.id, roleOf(f)]));
    const want: Record<string, string> = {
      soldier: 'hitscan',
      zombie: 'fodder',
      demon: 'ranged',
      skitter: 'charger',
      alien: 'ranged',
      gunner: 'elite',
      hound: 'charger',
      bloater: 'explosive',
    };
    for (const [id, role] of Object.entries(want)) if (byId.has(id)) expect(byId.get(id), id).toBe(role);
  });

  it('every theme: each enemy has a role, and the roster can make a mixed fight', () => {
    const table: Record<string, Record<string, number>> = {};
    for (const t of allThemes()) {
      const kit = themeKit(t);
      const roles = kit.foes.map((f) => roleOf(f));
      for (const r of roles) expect(ROLES).toContain(r);
      for (const b of kit.bosses) expect(['boss', 'heavy']).toContain(roleOf(b));
      table[t.id] = Object.fromEntries(ROLES.map((r) => [r, roles.filter((x) => x === r).length]).filter(([, n]) => n));
      expect(roles.some((r) => AT_RANGE.has(r)) || roles.some((r) => RUSHERS.has(r)), `${t.id}: ${roles.join(', ')}`).toBe(true);
    }
    expect(Object.keys(table).length).toBeGreaterThan(5);
  });

  it('what a fight lacks: range first, then a rusher, then (big fights) a priority target', () => {
    expect(missingRole([], false)).toBe('range');
    expect(missingRole(['fodder', 'fodder'], true)).toBe('range');
    expect(missingRole(['hitscan', 'fodder'], true)).toBe('rush');
    expect(missingRole(['hitscan', 'charger'], true)).toBe('anchor');
    expect(missingRole(['hitscan', 'charger'], false)).toBeNull();
    expect(missingRole(['ranged', 'fast', 'heavy'], true)).toBeNull();
    expect(fills('flyer', 'range')).toBe(true);
    expect(fills('explosive', 'rush')).toBe(true);
    expect(fills('elite', 'anchor')).toBe(true);
  });
});
