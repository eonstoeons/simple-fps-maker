import { describe, expect, it } from 'vitest';
import { BUILTIN_DECORATIONS, getTexture } from '../assets/builtin';
import { GENRES, buildGenreLevel, genreThingCount } from './genres';
import { findPlayerStart } from './maps';
import { createProjectFromTemplate, TEMPLATES } from './templates';
import { validateLevel } from './validate';
import { OPEN, SKY } from './types';

const textureExists = (id: string) => id === OPEN || id === SKY || !!getTexture(id);

describe('genre templates', () => {
  it('are offered as templates, after the places to begin', () => {
    expect(GENRES.map((g) => g.id)).toEqual(['horror', 'classic', 'military', 'scifi', 'fantasy', 'survival']);
    expect(TEMPLATES.filter((t) => t.group === 'game').map((t) => t.id)).toEqual(GENRES.map((g) => g.id));
  });

  for (const g of GENRES) {
    it(`${g.id}: a finished little map the checker is happy with`, () => {
      const level = buildGenreLevel(g.id);
      const problems = validateLevel(level, textureExists);
      expect(problems.map((p) => `${p.severity}: ${p.message}`)).toEqual([]);
      expect(findPlayerStart(level)).toBeTruthy();
      const things = level.floors[0].things;
      const types = things.map((t) => t.type);
      expect(types).toContain('exit');
      expect(types).toContain('key_red');
      expect(types.filter((t) => t.startsWith('enemy_')).length).toBeGreaterThanOrEqual(4);
      expect(types.filter((t) => t.startsWith('weapon_')).length).toBeGreaterThanOrEqual(2);
      // Every decoration is a real built-in picture, and every thing landed (none were dropped on a wall).
      for (const t of things.filter((t) => t.type === 'decoration')) expect(BUILTIN_DECORATIONS.some((d) => d.id === t.props.art)).toBe(true);
      const cells = level.floors[0].cells;
      const used = new Set(cells.flatMap((c) => [c.wall, c.floor, c.ceiling, c.door?.texture ?? OPEN]));
      for (const id of used) expect(textureExists(id), id).toBe(true);
      // One door needs the red key.
      expect(cells.filter((c) => c.door?.key === 'red')).toHaveLength(1);
    });
  }

  it('every planned object is placed (none fell on a wall)', () => {
    for (const g of GENRES) {
      const level = buildGenreLevel(g.id);
      const placed = level.floors[0].things.filter((t) => t.type !== 'player_start').length;
      expect(placed, g.id).toBe(genreThingCount(g.id));
    }
  });

  it('a project from a genre template gets its hands and flashlight', () => {
    const horror = createProjectFromTemplate('Spooky', 'horror');
    expect(horror.settings.flashlight.enabled).toBe(true);
    expect(horror.settings.hands.sleeve).toBe('white');
    const mil = createProjectFromTemplate('Bunker', 'military');
    expect(mil.settings.hands.gloves).toBe('tactical');
    const plain = createProjectFromTemplate('Plain', 'starter-room');
    expect(plain.settings.hands.gloves).toBe('none');
  });
});
