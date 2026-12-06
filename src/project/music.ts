/**
 * Music made in the app: a project's music can be a sound file the creator
 * imported, or a tune from the music generator (src/music). A made tune is a
 * music asset with a `recipe` and no file: a few hundred bytes in the project,
 * rendered to sound when a game or the editor plays it.
 */
import { MUSIC_LIBRARY, cleanRecipe, type LibraryTrack, type MusicRecipe } from '../music';
import { makeId } from './ids';
import type { AssetMeta, Project } from './types';

/** The mime type of a made tune (it has no file). */
export const MUSIC_RECIPE_MIME = 'application/x-sfm-music';

/** Is this asset a tune made in the app (a recipe, no file)? */
export function isMadeMusic(a: AssetMeta | undefined | null): a is AssetMeta & { recipe: MusicRecipe } {
  return !!a && a.kind === 'music' && !!a.recipe;
}

/** Does this asset have a stored file? Made tunes do not. */
export function hasStoredFile(a: AssetMeta): boolean {
  return !isMadeMusic(a);
}

/** A checked recipe, or null when it cannot be read. */
export function readRecipe(raw: unknown): MusicRecipe | null {
  if (!raw || typeof raw !== 'object') return null;
  try {
    return cleanRecipe(raw as MusicRecipe);
  } catch {
    return null;
  }
}

/** A new music asset for a recipe. */
export function musicAsset(recipe: MusicRecipe, name?: string): AssetMeta {
  const r = cleanRecipe(recipe);
  return { id: makeId('mus'), name: (name ?? r.name).slice(0, 80) || 'Tune', kind: 'music', mime: MUSIC_RECIPE_MIME, size: 0, recipe: r };
}

const same = (a: MusicRecipe, b: MusicRecipe) => JSON.stringify(cleanRecipe(a)) === JSON.stringify(cleanRecipe(b));

/** The project's made tune with exactly this recipe, if it has one. */
export function findMadeMusic(project: Project, recipe: MusicRecipe): AssetMeta | undefined {
  return project.assets.find((a) => isMadeMusic(a) && same(a.recipe, recipe));
}

/** A track of the built-in music library by its id ("hospital-ward"). */
export function libraryTrack(id: string): LibraryTrack | undefined {
  return MUSIC_LIBRARY.find((t) => t.id === id);
}

/** The project's made tunes by asset id (what the game renders). */
export function tuneRecipes(project: Project): Map<string, MusicRecipe> {
  return new Map(project.assets.filter(isMadeMusic).map((a) => [a.id, a.recipe]));
}
