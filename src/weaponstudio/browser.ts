/**
 * The Weapon Studio's pictures in a browser: frames cut from the project's sprite sheets, as URLs the game's weapon
 * loaders take (src/runtime/textures.ts loadWeaponImages, loadPackWeaponSprites), made once per picture.
 */
import { cutFrame } from '../editor/adjust';
import type { AssetMeta } from '../project/types';
import type { WeaponArtSource } from './engine';

const serial = new WeakMap<object, number>();
let nextSerial = 1;
/** A number for this picture object (a new picture, a new number): how the registration notices a redrawn sheet. */
export function pictureVersion(c: object | null | undefined): string {
  if (!c) return '';
  let v = serial.get(c);
  if (!v) {
    v = nextSerial++;
    serial.set(c, v);
  }
  return String(v);
}

const urls = new WeakMap<HTMLCanvasElement, Map<string, string>>();

/**
 * A copy fitted into `fit` × `fit` (feet on the bottom edge, as pickups stand), and with hand pixels made plain unless
 * `keepHands`: a picture not drawn for the game's hands could have edge pixels that happen to carry their codes.
 */
function prepare(src: HTMLCanvasElement, keepHands: boolean, fit: number | undefined): HTMLCanvasElement {
  const k = fit ? Math.min(fit / src.width, fit / src.height) : 1;
  const w = fit ? fit : src.width;
  const h = fit ? fit : src.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return src;
  g.imageSmoothingEnabled = false;
  const dw = Math.max(1, Math.round(src.width * k));
  const dh = Math.max(1, Math.round(src.height * k));
  g.drawImage(src, 0, 0, src.width, src.height, Math.round((w - dw) / 2), h - dh, dw, dh);
  if (!keepHands) {
    const d = g.getImageData(0, 0, w, h);
    let changed = false;
    for (let i = 3; i < d.data.length; i += 4)
      if (d.data[i] >= 250 && d.data[i] <= 254) {
        d.data[i] = 255;
        changed = true;
      }
    if (changed) g.putImageData(d, 0, 0);
  }
  return c;
}

/** The art source for registerProjectWeapons, from a lookup of each asset's whole picture (a sheet: the whole sheet). */
export function weaponArtSource(pictureOf: (a: AssetMeta) => HTMLCanvasElement | null | undefined): WeaponArtSource {
  return {
    version: (a) => pictureVersion(pictureOf(a)),
    frame(a, n, keepHands, fit) {
      const img = pictureOf(a);
      if (!img) return null;
      const key = `${n}|${keepHands ? 1 : 0}|${fit ?? 0}|${a.sheet ? `${a.sheet.frameW}x${a.sheet.frameH}` : ''}`;
      let m = urls.get(img);
      if (!m) {
        m = new Map();
        urls.set(img, m);
      }
      const known = m.get(key);
      if (known !== undefined) return known || null;
      let c: HTMLCanvasElement = n !== null && a.sheet ? cutFrame(img, a.sheet, n) : img;
      if (!keepHands || fit) c = prepare(c, keepHands, fit);
      let url = '';
      try {
        url = c.toDataURL('image/png');
      } catch {
        url = '';
      }
      m.set(key, url);
      return url || null;
    },
  };
}
