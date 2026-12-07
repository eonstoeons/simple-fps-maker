/**
 * QA (QGN): checks of the generator found by the QA pass, kept as tests.
 * QGN-1: "My game's weapons" are the weapons the game uses (start weapons, weapons on its maps, pack weapons set up
 * in Game settings), not every one of the game's own 28 (an ancient map got the plasma gun and rockets).
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import type { Project } from '../types';
import { generateMap } from './index';
import { contextOf } from './project';

/** A project whose player starts with exactly these weapons. */
function arsenal(ids: string[]): Project {
  const p = createProject('QGN arsenal');
  const ws = Object.fromEntries(Object.entries(p.settings.weapons).map(([id, w]) => [id, { ...w!, start: ids.includes(id) }]));
  return { ...p, settings: { ...p.settings, weapons: ws as Project['settings']['weapons'] } };
}

describe('QGN: My game’s weapons', () => {
  it('a new game: its original six, not all its own weapons', () => {
    const ctx = contextOf(createProject('QGN new'));
    expect([...ctx.gameArms].sort()).toEqual(['knife', 'minigun', 'pistol', 'rifle', 'rocket', 'shotgun']);
  });

  it('a fixed arsenal: only those weapons are placed', () => {
    const p = arsenal(['knife', 'axe', 'magnum', 'double', 'crossbow', 'sniper']);
    const ctx = contextOf(p);
    expect([...ctx.gameArms].sort()).toEqual(['axe', 'crossbow', 'double', 'knife', 'magnum', 'sniper']);
    for (const [theme, code] of [
      ['ancient', 'QGNW-0001'],
      ['scifi', 'QGNW-0002'],
      ['military', 'QGNW-0003'],
    ]) {
      const r = generateMap({ theme, code, size: 'small', weapons: 'game' }, ctx);
      expect(r.ok, theme).toBe(true);
      const placed = r.level.floors[0].things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7));
      for (const w of placed) expect(ctx.gameArms, `${theme}: ${w}`).toContain(w);
    }
  });
});
