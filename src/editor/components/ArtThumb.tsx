/** One of the project's own pictures (pixel art), shown crisp at any size. */
import { useEffect, useRef, useState } from 'react';
import { propFrontView } from '../../assets/library';
import { textureCache } from '../map/textureCache';

export function ArtThumb({ id, size, tile = false }: { id: string; size: number; tile?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => textureCache().onChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, c.width, c.height);
    const img = id ? textureCache().get(id) : null;
    if (!img) return;
    if (tile) {
      // Textures: 2 × 2 copies, so seams show.
      const h = c.width / 2;
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) g.drawImage(img, x * h, y * h, h, h);
    } else {
      // A library prop: its sheet holds every view side by side; show the front view only (one prop, not a row of them).
      const front = propFrontView(id, img.width, img.height);
      if (front) g.drawImage(img, front[0], front[1], front[2], front[3], 0, 0, c.width, c.height);
      else g.drawImage(img, 0, 0, c.width, c.height);
    }
  }, [id, tile, tick]);
  return <canvas ref={ref} className="art-thumb" width={size * 2} height={size * 2} style={{ width: size, height: size }} />;
}
