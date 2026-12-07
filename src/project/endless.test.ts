import { describe, expect, it } from 'vitest';
import { createProject } from './defaults';
import { normalizeProject } from './normalize';
import { endlessMap, endlessOf, endlessStep, ENDLESS_DEFAULTS } from './endless';
import { usedBuiltins } from '../export/builtins';
import { themeKit, themeById } from './generator/catalog';

describe('Endless mode', () => {
  it('old projects load unchanged (no Endless settings: off), and the settings survive a save', () => {
    const p = createProject('Old');
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project;
    expect(back.settings.endless).toBeUndefined();
    expect(endlessOf(back.settings)).toEqual(ENDLESS_DEFAULTS);
    const on = {
      ...p,
      settings: { ...p.settings, endless: { ...ENDLESS_DEFAULTS, on: true, randomMap: true, themes: ['zombie', 'nope'], size: 'medium' as const, climb: 2 } },
    };
    const again = normalizeProject(JSON.parse(JSON.stringify(on))).project;
    expect(again.settings.endless).toEqual({ ...ENDLESS_DEFAULTS, on: true, randomMap: true, themes: ['zombie', 'nope'], size: 'medium', climb: 2 });
    // Damaged values are tidied.
    const bad = normalizeProject({
      ...JSON.parse(JSON.stringify(p)),
      settings: { ...p.settings, endless: { on: 'yes', complexity: 99, size: 'giant' } },
    }).project;
    expect(bad.settings.endless).toMatchObject({ on: false, complexity: 5, size: 'small' });
  });

  it('a run climbs, from a code, the same every time', () => {
    const e = { ...ENDLESS_DEFAULTS, on: true, themes: ['military', 'scifi'] };
    const steps = Array.from({ length: 12 }, (_, n) => endlessStep(e, 'RUNX-0001', n));
    expect(steps.every((s) => ['military', 'scifi'].includes(s.theme))).toBe(true);
    expect(steps.at(-1)!.complexity).toBeGreaterThanOrEqual(steps[0].complexity);
    expect(['hard', 'insane']).toContain(steps.at(-1)!.difficulty);
    expect(new Set(steps.map((s) => s.code)).size).toBe(12);
    const p = { ...createProject('E'), settings: { ...createProject('E').settings, endless: e } };
    const a = endlessMap(p, 'RUNX-0001', 3);
    const b = endlessMap(p, 'RUNX-0001', 3);
    expect(a.ok).toBe(true);
    expect(JSON.stringify(a.level)).toBe(JSON.stringify(b.level));
    const next = endlessMap(p, 'RUNX-0001', 4, a.music?.track ?? a.music?.name ?? null);
    expect(next.music?.track ?? next.music?.name).not.toBe(a.music?.track ?? a.music?.name);
  });

  it('an exported game keeps the pictures its Endless themes use', () => {
    const p = createProject('E');
    const off = usedBuiltins(p);
    const on = usedBuiltins({ ...p, settings: { ...p.settings, endless: { ...ENDLESS_DEFAULTS, on: true, themes: ['hell'] } } });
    const wall = themeKit(themeById('hell')!).presets.rooms[0].wall;
    expect(off.textures.has(wall)).toBe(false);
    expect(on.textures.has(wall)).toBe(true);
    expect(on.creatures.size).toBeGreaterThan(off.creatures.size);
  });
});
