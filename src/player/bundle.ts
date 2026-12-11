/**
 * Everything a game needs to run: the project and its own pictures and
 * sounds, ready to use. The editor makes one from what it has loaded (for a
 * playtest); an exported game makes one from the project package inside it.
 */
import { cutFrame } from '../editor/adjust';
import { decodeImage } from '../editor/art';
import { frameId, pickAnimation, type SpriteSheet } from '../project/media';
import type { AssetMeta, Project } from '../project/types';
import type { GameImage } from '../runtime/textures';
import { registerProjectWeapons } from '../weaponstudio/engine';
import { weaponArtSource } from '../weaponstudio/browser';

export interface GameBundle {
  project: Project;
  /** Own pictures for the game's texture array (sprite sheets: every frame as "id#n"). */
  images: GameImage[];
  /** Own pictures by asset id, for story screens and documents (a sprite sheet: its first frame). */
  pictures: Map<string, HTMLCanvasElement>;
  /** Own sound files by asset id. */
  audio: Map<string, Uint8Array>;
  textureScales: Record<string, number>;
  /** Texture names by asset id: the environmental audio guesses what an own texture is made of from its name. */
  textureNames?: Record<string, string>;
  sheets: Record<string, SpriteSheet>;
  /** The sky pictures the maps use (Environment.skyPicture), by asset id; not in the texture array. */
  skies: GameImage[];
}

const firstFrame = (sheet: SpriteSheet) => pickAnimation(sheet, ['idle'])?.frames[0] ?? 0;

/**
 * A bundle from decoded pictures and sound bytes. `frame` cuts a frame of a
 * sprite sheet (the editor keeps its own cache of them).
 */
export function makeBundle(
  project: Project,
  picture: (a: AssetMeta) => HTMLCanvasElement | null,
  sound: (a: AssetMeta) => Uint8Array | null,
  frame: (a: AssetMeta, img: HTMLCanvasElement, n: number) => HTMLCanvasElement = (a, img, n) => cutFrame(img, a.sheet!, n),
): GameBundle {
  // The project's Weapon Studio weapons become the game's before it starts (an exported game, an online guest).
  registerProjectWeapons(project, weaponArtSource(picture));
  const images: GameImage[] = [];
  const pictures = new Map<string, HTMLCanvasElement>();
  const audio = new Map<string, Uint8Array>();
  const textureScales: Record<string, number> = {};
  const textureNames: Record<string, string> = {};
  const sheets: Record<string, SpriteSheet> = {};
  for (const a of project.assets) {
    if (a.kind === 'texture' && a.scale && a.scale !== 1) textureScales[a.id] = a.scale;
    if (a.kind === 'texture' && a.name) textureNames[a.id] = a.name;
    if (a.sheet) sheets[a.id] = a.sheet;
    if (a.kind === 'sound' || a.kind === 'music') {
      const bytes = sound(a);
      if (bytes) audio.set(a.id, bytes);
      continue;
    }
    if (a.kind !== 'texture' && a.kind !== 'sprite') continue;
    const img = picture(a);
    if (!img) continue;
    if (!a.sheet) {
      images.push({ id: a.id, source: img });
      pictures.set(a.id, img);
      continue;
    }
    // A sprite sheet: its first frame under its own id, and every frame its animations use.
    const first = frame(a, img, firstFrame(a.sheet));
    images.push({ id: a.id, source: first });
    pictures.set(a.id, first);
    for (const n of new Set(a.sheet.animations.flatMap((x) => x.frames))) images.push({ id: frameId(a.id, n), source: frame(a, img, n) });
  }
  // Sky pictures (usually 'sky' assets, made in the Asset Studio): whole, for the sky shader.
  const skies: GameImage[] = [];
  for (const id of new Set(project.levels.map((l) => l.environment.skyPicture).filter((x): x is string => !!x))) {
    const a = project.assets.find((x) => x.id === id && (x.kind === 'sky' || x.kind === 'texture' || x.kind === 'sprite'));
    const img = a ? picture(a) : null;
    if (img) skies.push({ id, source: img });
  }
  return { project, images, pictures, audio, textureScales, textureNames, sheets, skies };
}

/** A bundle from a project and its files (an exported game, or an imported package). */
export async function bundleFromFiles(project: Project, files: Map<string, Uint8Array>): Promise<GameBundle> {
  const decoded = new Map<string, HTMLCanvasElement>();
  await Promise.all(
    project.assets
      .filter((a) => a.kind === 'texture' || a.kind === 'sprite' || a.kind === 'sky')
      .map(async (a) => {
        const bytes = files.get(a.file ?? a.id);
        const img = bytes ? await decodeImage(bytes, a.mime) : null;
        if (img) decoded.set(a.id, img);
      }),
  );
  return makeBundle(
    project,
    (a) => decoded.get(a.id) ?? null,
    (a) => files.get(a.file ?? a.id) ?? null,
  );
}

// ---------------------------------------------------------------- for story screens

const urls = new WeakMap<GameBundle, Map<string, string>>();

function cache(b: GameBundle): Map<string, string> {
  let m = urls.get(b);
  if (!m) {
    m = new Map();
    urls.set(b, m);
  }
  return m;
}

/** A picture's URL for an <img> (made once). */
export function pictureUrl(b: GameBundle, id: string | null | undefined): string | null {
  if (!id) return null;
  const m = cache(b);
  const key = `p:${id}`;
  let url = m.get(key);
  if (url === undefined) {
    const c = b.pictures.get(id);
    url = c ? c.toDataURL('image/png') : '';
    m.set(key, url);
  }
  return url || null;
}

/** Small pictures are pixel art: they are enlarged with hard edges. */
export function isPixelArt(b: GameBundle, id: string | null | undefined): boolean {
  const c = id ? b.pictures.get(id) : null;
  return !!c && Math.max(c.width, c.height) <= 256;
}

/** A sound's URL for an <audio> element (made once). */
export function soundUrl(b: GameBundle, id: string | null | undefined): string | null {
  if (!id) return null;
  const m = cache(b);
  const key = `s:${id}`;
  let url = m.get(key);
  if (url === undefined) {
    const bytes = b.audio.get(id);
    const mime = b.project.assets.find((a) => a.id === id)?.mime || 'audio/mpeg';
    url = bytes ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })) : '';
    m.set(key, url);
  }
  return url || null;
}

/** Free the sound URLs made for a bundle (a playtest is over: the editor makes a new bundle for the next one). */
export function releaseSounds(b: GameBundle): void {
  const m = urls.get(b);
  if (!m) return;
  for (const [key, url] of m)
    if (key.startsWith('s:') && url) {
      URL.revokeObjectURL(url);
      m.delete(key);
    }
}
