import { describe, expect, it } from 'vitest';
import { MUSIC_LIBRARY } from '../music';
import { exportProblems } from './exporting';
import { findMadeMusic, hasStoredFile, isMadeMusic, libraryTrack, musicAsset, tuneRecipes, MUSIC_RECIPE_MIME } from './music';
import { normalizeProject } from './normalize';
import { buildPackage, readPackage } from './package';
import { createProjectFromTemplate } from './templates';

const ward = () => libraryTrack('hospital-ward')!;

function withTune() {
  const p = createProjectFromTemplate('Tunes', 'starter-room');
  const tune = musicAsset(ward().recipe, 'Ward music');
  p.assets.push(tune);
  p.levels[0].environment.music = tune.id;
  p.settings.titleMusic = tune.id;
  return { p, tune };
}

describe('tunes made in the app, in projects', () => {
  it('a made tune is a music asset with a recipe and no file', () => {
    const a = musicAsset(ward().recipe);
    expect(a).toMatchObject({ kind: 'music', mime: MUSIC_RECIPE_MIME, size: 0, name: ward().name });
    expect(a.file).toBeUndefined();
    expect(isMadeMusic(a)).toBe(true);
    expect(hasStoredFile(a)).toBe(false);
    expect(hasStoredFile({ ...a, recipe: undefined })).toBe(true);
    expect(MUSIC_LIBRARY.length).toBeGreaterThanOrEqual(30);
  });

  it('opening a saved project keeps tunes, the map music and the title music', () => {
    const { p, tune } = withTune();
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project;
    const kept = back.assets.find((a) => a.id === tune.id)!;
    expect(isMadeMusic(kept)).toBe(true);
    expect(kept.recipe).toEqual(tune.recipe);
    expect(back.levels[0].environment.music).toBe(tune.id);
    expect(back.settings.titleMusic).toBe(tune.id);
    expect(findMadeMusic(back, ward().recipe)?.id).toBe(tune.id);
    expect(tuneRecipes(back).get(tune.id)).toEqual(tune.recipe);
  });

  it('a tune whose recipe cannot be read is dropped, and title music that is gone is forgotten', () => {
    const { p, tune } = withTune();
    const raw = JSON.parse(JSON.stringify(p));
    raw.assets.find((a: { id: string }) => a.id === tune.id).recipe = 'not a recipe';
    const { project } = normalizeProject(raw);
    expect(project.assets.some((a) => a.id === tune.id)).toBe(false);
    expect(project.settings.titleMusic).toBeUndefined();
  });

  it('a package keeps a tune without a file, with nothing reported missing', async () => {
    const { p, tune } = withTune();
    const read = await readPackage(await buildPackage(p, new Map()));
    expect(read.repairs.join(' ')).not.toMatch(/missing/i);
    expect(read.project.assets.find((a) => a.id === tune.id)?.recipe).toEqual(tune.recipe);
    expect(read.files.size).toBe(0);
  });

  it('exporting does not ask for a file for a tune', () => {
    const { p } = withTune();
    const problems = exportProblems(
      p,
      { kind: 'map', id: p.levels[0].id },
      'html',
      () => [],
      () => false,
    );
    expect(problems.map((x) => x.message).join(' ')).not.toMatch(/missing/i);
  });
});
