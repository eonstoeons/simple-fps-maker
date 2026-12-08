import { describe, expect, it } from 'vitest';
import { exportProblems } from './exporting';
import { createProjectFromTemplate } from './templates';
import { NO_TYPES } from './mapTypes';
import type { Project } from './types';

const none = () => [];
const has = () => true;
const noExit = (p: Project, target: Parameters<typeof exportProblems>[1]) =>
  exportProblems(p, target, 'html', none, has).filter((x) => /can never finish the game/.test(x.message));

// RR-3: multiplayer is on in every new game, and that alone hid the warning for a campaign's last map with no exit.
describe('export: the last map with no exit', () => {
  it('is a warning for a Campaign map, with multiplayer on or off', () => {
    const p = createProjectFromTemplate('No exit', 'empty');
    expect(p.settings.multiplayer.enabled).toBe(true);
    expect(p.levels[0].floors.some((f) => f.things.some((t) => t.type === 'exit'))).toBe(false);
    expect(noExit(p, { kind: 'maps' })).toHaveLength(1);
    expect(noExit(p, { kind: 'maps' })[0].severity).toBe('warning');
    const off = { ...p, settings: { ...p.settings, multiplayer: { ...p.settings.multiplayer, enabled: false } } };
    expect(noExit(off, { kind: 'maps' })).toHaveLength(1);
  });

  it('is not needed on a multiplayer-only map (a Horde or Arena map played alone)', () => {
    const p = createProjectFromTemplate('Arena', 'empty');
    const arena = { ...p, levels: p.levels.map((l) => ({ ...l, modes: { ...NO_TYPES, deathmatch: true, horde: true } })) };
    expect(noExit(arena, { kind: 'map', id: arena.levels[0].id })).toEqual([]);
  });
});
