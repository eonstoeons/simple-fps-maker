import { test } from 'vitest';
import { writeFileSync } from 'fs';
import { MUSIC_LIBRARY } from '../../music/library';
import { DEFAULT_WEAPONS } from '../rules';
import { getProp } from '../../assets/library';
test('explore', () => {
  const out: string[] = [];
  out.push(MUSIC_LIBRARY.map((t) => `${t.id}|${t.recipe.genre}|${t.recipe.mood}|${t.recipe.intensity}|${t.tags.slice(2).join(',')}`).join('\n'));
  out.push(
    Object.entries(DEFAULT_WEAPONS)
      .filter(([, w]) => w.start)
      .map(([k]) => k)
      .join(','),
  );
  out.push(JSON.stringify(getProp('campfire')));
  writeFileSync('.agents/generator/music.txt', out.join('\n'));
});
