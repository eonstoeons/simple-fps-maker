/**
 * Small pictures of library creatures and props for the editor's cards, made
 * when a card first comes into view: the creature's front standing picture
 * (or the prop's front view) cut from its sheet and trimmed to what is drawn.
 * Each sheet is only decoded when one of its cards is seen.
 */
import { getSprite } from './builtin';

const done = new Map<string, string>();
const jobs = new Map<string, Promise<string>>();

/** The picture already made for this sprite id, if any. */
export const readyThumb = (id: string): string => done.get(id) ?? '';

/** A data: URL of the visible part of sprite `id` (a creature as enemy_<id>, or a prop), made once. '' when it cannot be made. */
export function libraryThumb(id: string): Promise<string> {
  const have = done.get(id);
  if (have !== undefined) return Promise.resolve(have);
  let job = jobs.get(id);
  if (!job) {
    job = makeThumb(id).then((url) => {
      done.set(id, url);
      jobs.delete(id);
      return url;
    });
    jobs.set(id, job);
  }
  return job;
}

function makeThumb(id: string): Promise<string> {
  const s = getSprite(id);
  if (!s?.url) return Promise.resolve('');
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve('');
    img.onload = () => {
      const [bx, by, bw, bh] = s.box;
      const cut = document.createElement('canvas');
      cut.width = bw;
      cut.height = bh;
      const g = cut.getContext('2d', { willReadFrequently: true });
      if (!g) return resolve(s.url);
      g.drawImage(img, bx, by, bw, bh, 0, 0, bw, bh);
      // Trim the empty edges, keeping it square and standing on its bottom edge.
      const data = g.getImageData(0, 0, bw, bh).data;
      let x0 = bw;
      let y0 = bh;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++)
          if (data[(y * bw + x) * 4 + 3] > 8) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
      if (x1 < 0) return resolve(cut.toDataURL());
      const side = Math.max(x1 - x0 + 1, y1 - y0 + 1);
      const out = document.createElement('canvas');
      out.width = side;
      out.height = side;
      const o = out.getContext('2d')!;
      o.imageSmoothingEnabled = false;
      o.drawImage(cut, x0, y0, x1 - x0 + 1, y1 - y0 + 1, Math.floor((side - (x1 - x0 + 1)) / 2), side - (y1 - y0 + 1), x1 - x0 + 1, y1 - y0 + 1);
      resolve(out.toDataURL());
    };
    img.src = s.url;
  });
}
