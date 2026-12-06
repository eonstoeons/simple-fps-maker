/**
 * A URL to play a project's music with an <audio> element: its file, or, for a
 * tune made in the app, the tune made into a WAV first (a moment; then kept).
 */
import { useEffect, useState } from 'react';
import { encodeWav } from '../music';
import { tuneRecipes } from '../project/music';
import { renderLayer } from '../runtime/tunes';
import { soundUrl, type GameBundle } from './bundle';

const made = new Map<string, Promise<string>>();

/** The music's URL now (a file), or once it is made (a tune); null while it is made, or when there is none. */
export function useMusicUrl(bundle: GameBundle, id: string | null | undefined): string | null {
  const tune = id ? tuneRecipes(bundle.project).get(id) : undefined;
  const key = tune ? JSON.stringify(tune) : '';
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!tune) return;
    let live = true;
    let job = made.get(key);
    if (!job) {
      job = renderLayer(tune, 'full').then((t) => URL.createObjectURL(new Blob([encodeWav(t) as BlobPart], { type: 'audio/wav' })));
      made.set(key, job);
      job.catch(() => made.delete(key));
    }
    void job.then((u) => live && setUrl(u)).catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return tune ? url : soundUrl(bundle, id) || null;
}
