/**
 * STYLE LOCK: take the look of one or more existing assets and hold the next generations to it.
 *
 * From the reference pictures it reads a palette (median cut), how light or dark they are, the main light direction,
 * and whether they have a dark outline. The built-in generators then use exactly that palette, light and outline. An
 * image provider gets the same as words, plus the first reference as a starting picture where it can take one. A
 * provider cannot promise the same look: the window says so.
 */
import { paletteOf, rgbToHex, type RGBAImage } from './image';
import type { GenSettings, Lighting } from './settings';

export interface StyleLock {
  name: string;
  /** The reference assets (ids in the project), for showing and for the provider's starting picture. */
  refs: { id: string; name: string }[];
  palette: string[];
  /** -1 … 1, from the references' mean lightness. */
  brightness: number;
  lighting: Lighting;
  /** The references have a dark outline round their shapes. */
  outline: boolean;
  /** Words for an image provider's prompt. */
  words: string;
}

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Read a style from reference pictures. */
export function styleFromImages(images: RGBAImage[], refs: { id: string; name: string }[] = [], name = 'Locked style'): StyleLock {
  const palette = paletteOf(images, 16).map(rgbToHex);
  let sum = 0;
  let n = 0;
  let edgeDark = 0;
  let edge = 0;
  let tl = 0;
  let br = 0;
  let tlN = 0;
  let brN = 0;
  for (const img of images) {
    const { width: w, height: h, data } = img;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] < 128) continue;
        const l = lum(data, i);
        sum += l;
        n++;
        // Shape edge: an opaque pixel next to a see-through one.
        const clear = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= w || yy >= h || data[(yy * w + xx) * 4 + 3] < 128;
        if (clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1)) {
          edge++;
          if (l < 48) edgeDark++;
        }
        if (x + y < (w + h) / 2) {
          tl += l;
          tlN++;
        } else {
          br += l;
          brN++;
        }
      }
  }
  const mean = n ? sum / n : 128;
  const brightness = Math.max(-1, Math.min(1, +((mean - 118) / 118).toFixed(2)));
  const contrast = tlN && brN ? Math.abs(tl / tlN - br / brN) : 0;
  const lighting: Lighting = mean < 60 ? 'dark' : contrast > 40 ? 'dramatic' : 'neutral';
  const outline = edge > 20 && edgeDark / edge > 0.55;
  const words = [
    `colour palette ${palette.slice(0, 8).join(' ')}`,
    lighting === 'dark' ? 'dark, low-key lighting' : lighting === 'dramatic' ? 'strong directional light from the top left' : 'even lighting',
    outline ? 'dark outlines round the shapes' : 'no outlines',
  ].join(', ');
  return { name, refs, palette, brightness, lighting, outline, words };
}

/** The settings with a style lock applied (the lock's palette, light and brightness). */
export function withLock(s: GenSettings, lock: StyleLock | null): GenSettings {
  if (!lock) return s;
  return { ...s, palette: 'locked', paletteColors: lock.palette, lighting: lock.lighting, brightness: s.brightness || lock.brightness };
}

/** Keep only a valid lock (kept on this computer, or in a collection). */
export function normalizeLock(raw: unknown): StyleLock | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<StyleLock>;
  if (!Array.isArray(r.palette)) return null;
  const palette = r.palette.filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 64);
  if (!palette.length) return null;
  return {
    name: typeof r.name === 'string' ? r.name.slice(0, 60) : 'Locked style',
    refs: Array.isArray(r.refs) ? r.refs.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string').slice(0, 8) : [],
    palette,
    brightness: typeof r.brightness === 'number' && Number.isFinite(r.brightness) ? Math.max(-1, Math.min(1, r.brightness)) : 0,
    lighting: (['neutral', 'dramatic', 'dark', 'ambient', 'emissive'] as const).includes(r.lighting as Lighting) ? (r.lighting as Lighting) : 'neutral',
    outline: !!r.outline,
    words: typeof r.words === 'string' ? r.words.slice(0, 400) : '',
  };
}
