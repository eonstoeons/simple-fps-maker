/**
 * A URL to play a project's music with an <audio> element: its file, or, for a
 * tune made in the app, the tune made into a WAV first (a moment; then kept).
 */
import { useEffect, useState } from 'react';
import { encodeWav } from '../music';
import { tuneRecipes } from '../project/music';
import { renderLayer } from '../runtime/tunes';
import { soundUrl, type GameBundle } from './bundle';

/**
 * WAVs made from tunes (about 4 MB each), by recipe, and how many screens play each now. The last one let go
 * is kept (back on the title screen, its music is ready at once); older ones are freed.
 */
const made = new Map<string, { job: Promise<string>; users: number }>();

function letGo(keep: string): void {
  for (const [key, m] of made)
    if (m.users <= 0 && key !== keep) {
      made.delete(key);
      void m.job.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    }
}

/** The music's URL now (a file), or once it is made (a tune); null while it is made, or when there is none. */
export function useMusicUrl(bundle: GameBundle, id: string | null | undefined): string | null {
  const tune = id ? tuneRecipes(bundle.project).get(id) : undefined;
  const key = tune ? JSON.stringify(tune) : '';
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!tune) return;
    let live = true;
    let m = made.get(key);
    if (!m) {
      const job = renderLayer(tune, 'full').then((t) => URL.createObjectURL(new Blob([encodeWav(t) as BlobPart], { type: 'audio/wav' })));
      const entry = { job, users: 0 };
      made.set(key, entry);
      job.catch(() => made.get(key) === entry && made.delete(key));
      m = entry;
    }
    const mine = m;
    mine.users++;
    void mine.job.then((u) => live && setUrl(u)).catch(() => {});
    return () => {
      live = false;
      mine.users--;
      if (mine.users <= 0) letGo(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return tune ? url : soundUrl(bundle, id) || null;
}
