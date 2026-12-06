/**
 * Weapon pictures for the editor (Game settings → Looks and Hands) with the hands
 * coloured as the project's hand settings ask, made once per picture and look.
 */
import { useEffect, useState } from 'react';
import { handColors, paintHands, type HandSettings } from '../project/hands';
import { loadImage } from '../runtime/textures';

const made = new Map<string, Promise<string>>();

/** A data URL of the picture at `url` with its hands coloured (the picture itself when it has no hands). */
export function handPicture(url: string, hands: HandSettings): Promise<string> {
  const key = `${url}|${JSON.stringify(hands)}`;
  let p = made.get(key);
  if (!p) {
    p = loadImage(url).then((img) => {
      if (!img) return url;
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g || !c.width) return url;
      g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, c.width, c.height);
      if (!paintHands(data.data, handColors(hands))) return url;
      g.putImageData(data, 0, 0);
      return c.toDataURL();
    });
    if (made.size > 200) made.clear();
    made.set(key, p);
  }
  return p;
}

/** handPicture as a React hook: the plain picture until the coloured one is ready. */
export function useHandPicture(url: string, hands: HandSettings): string {
  const [out, setOut] = useState(url);
  const key = JSON.stringify(hands);
  useEffect(() => {
    let live = true;
    handPicture(url, hands).then((u) => live && setOut(u));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key]);
  return out;
}
