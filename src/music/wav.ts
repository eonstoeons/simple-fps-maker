/**
 * WAV files and measurements: write a track as a 16-bit stereo WAV, and
 * measure loudness, peaks and how smooth the loop join is.
 */
import type { MusicTrack } from './types';

/** A 16-bit PCM stereo WAV file. */
export function encodeWav(track: Pick<MusicTrack, 'sampleRate' | 'left' | 'right'>): Uint8Array {
  const n = track.left.length;
  const out = new Uint8Array(44 + n * 4);
  const dv = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  dv.setUint32(4, 36 + n * 4, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 2, true);
  dv.setUint32(24, track.sampleRate, true);
  dv.setUint32(28, track.sampleRate * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  text(36, 'data');
  dv.setUint32(40, n * 4, true);
  const toInt = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
  for (let i = 0; i < n; i++) {
    dv.setInt16(44 + i * 4, toInt(track.left[i]), true);
    dv.setInt16(46 + i * 4, toInt(track.right[i]), true);
  }
  return out;
}

export interface TrackAnalysis {
  /** RMS of both channels, 0 … 1. */
  rms: number;
  /** RMS in dBFS. */
  rmsDb: number;
  /** Largest sample, 0 … 1. */
  peak: number;
  /** Average sample value (should be ~0: no DC offset). */
  dc: number;
  /**
   * The jump between the last and first samples, compared with typical jumps
   * between neighbouring samples around the join. About 1 or less: seamless.
   * Much bigger: a click when the track loops.
   */
  loopJump: number;
  /** True if any sample is NaN or infinite. */
  bad: boolean;
}

export function analyse(track: Pick<MusicTrack, 'left' | 'right'>): TrackAnalysis {
  const { left: L, right: R } = track;
  const n = L.length;
  let s2 = 0;
  let s1 = 0;
  let peak = 0;
  let bad = false;
  for (let i = 0; i < n; i++) {
    const a = L[i];
    const b = R[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      bad = true;
      continue;
    }
    s2 += a * a + b * b;
    s1 += a + b;
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > peak) peak = m;
  }
  const rms = Math.sqrt(s2 / Math.max(1, 2 * n));
  let loopJump = 0;
  if (n > 16) {
    const W = Math.min(512, Math.floor(n / 4));
    for (const x of [L, R]) {
      let sum = 0;
      let count = 0;
      for (let i = n - W; i < n - 1; i++) {
        const d = x[i + 1] - x[i];
        sum += d * d;
        count++;
      }
      for (let i = 0; i < W - 1; i++) {
        const d = x[i + 1] - x[i];
        sum += d * d;
        count++;
      }
      const typical = Math.sqrt(sum / count);
      const jump = Math.abs(x[0] - x[n - 1]);
      loopJump = Math.max(loopJump, jump / Math.max(typical, 1e-4));
    }
  }
  return { rms, rmsDb: 20 * Math.log10(Math.max(1e-9, rms)), peak, dc: s1 / Math.max(1, 2 * n), loopJump, bad };
}
