/**
 * Checking and reading the creator's own sound files in the editor.
 */
import { AUDIO_TYPES } from '../project/media';

/** The audio type of a file from its type or its name's ending, or null if it is not a sound we accept. */
export function audioMime(file: Blob, fileName: string): string | null {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (file.type.startsWith('audio/') || file.type === 'video/webm' || file.type === 'application/ogg') return file.type.replace('video/', 'audio/');
  return AUDIO_TYPES[ext] ?? null;
}

/** Length of a sound in seconds, or null if the browser cannot decode it. */
export async function audioDuration(bytes: Uint8Array): Promise<number | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const buf = await ctx.decodeAudioData(bytes.slice().buffer);
    return buf.duration;
  } catch {
    return null;
  }
}

/** "0:04", "1:30" */
export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined) return '';
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
