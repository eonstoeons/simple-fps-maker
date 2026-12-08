/**
 * QA2-9: checkpoints look like part of the map's place (owner checkpoint spec 5.7 and 11.6). Which look a map gets:
 * from the Pure Boomer Shooter generator's theme, else from its textures' theme packs; a plain post when unsure.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { createRoom } from '../project/ops';
import type { Level } from '../project/types';
import { CHECKPOINT_STYLES, checkpointStyleOf, styleOfTheme } from './checkpointStyle';

/** A map of one room in these textures (ceiling: open sky when none is given). */
function room(wall: string, floor: string, ceiling = 'sky'): Level {
  const base = createLevel('look', 20, 12);
  const f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 18, h: 10 }, { wall, floor, ceiling });
  return { ...base, floors: [f] };
}

describe('QA2-9: the look of checkpoints follows the map', () => {
  it('each texture theme gets its own look', () => {
    expect(checkpointStyleOf(room('wall_bunker', 'floor_metal', 'ceil_bunker'))).toBe('military');
    expect(checkpointStyleOf(room('wall_castle', 'floor_sandstone', 'ceil_temple'))).toBe('fantasy');
    expect(checkpointStyleOf(room('wall_scifi', 'floor_scifi', 'ceil_scifi'))).toBe('scifi');
    expect(checkpointStyleOf(room('wall_hospital', 'floor_tile', 'ceil_blood'))).toBe('horror');
    expect(checkpointStyleOf(room('wall_logs', 'floor_grass'))).toBe('wild');
    expect(checkpointStyleOf(room('wall_brick', 'floor_wood'))).toBe('default');
  });

  it('a mixed map goes by most of it; no clear theme, own pixel-art textures or an empty map: the plain post', () => {
    // Mostly sci-fi walls and floor, an outdoor-looking sky above: sci-fi.
    expect(checkpointStyleOf(room('wall_scifi', 'floor_scifi'))).toBe('scifi');
    // Textures the game does not know (the project's own pixel art): plain.
    expect(checkpointStyleOf(room('my_wall', 'my_floor', 'my_ceiling'))).toBe('default');
    expect(checkpointStyleOf({ ...createLevel('empty', 8, 8), floors: [] })).toBe('default');
  });

  it('a generated map says its theme, whatever its textures', () => {
    const level = room('wall_brick', 'floor_wood');
    const gen = (theme: string) => ({ ...level, generated: { world: { theme } } }) as unknown as Level;
    expect(checkpointStyleOf(gen('horror'))).toBe('horror');
    expect(checkpointStyleOf(gen('military'))).toBe('military');
    expect(checkpointStyleOf(gen('fantasy'))).toBe('fantasy');
    expect(checkpointStyleOf(gen('wilderness'))).toBe('wild');
    // An unknown theme: back to the textures.
    expect(checkpointStyleOf(gen('nothing-like-it'))).toBe('default');
  });

  it('every generator theme has a look, and every look is one the game can draw', () => {
    const themes = [
      'horror',
      'zombie',
      'military',
      'scifi',
      'fantasy',
      'ancient',
      'prehistoric',
      'industrial',
      'postapoc',
      'urban',
      'western',
      'hell',
      'wilderness',
    ];
    for (const t of themes) expect(CHECKPOINT_STYLES).toContain(styleOfTheme(t));
    expect(styleOfTheme('')).toBeNull();
    expect(styleOfTheme(undefined)).toBeNull();
  });
});
