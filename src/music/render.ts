/**
 * Rendering: a score becomes stereo samples. Each note is synthesised into a
 * scratch buffer and mixed in (with its echo and reverb sends); then the echo,
 * the reverb and the master bus run over the whole track.
 *
 * For a loop, everything wraps: a note that rings past the end carries on at
 * the start, and so do the echo and reverb tails (see effects.ts). The result
 * is a track whose last sample flows into its first like any other two.
 *
 * Rendering is written as a generator that pauses after every note and every
 * chunk of reverb, so `renderTrackAsync` can give the page time to breathe.
 */
import { compose } from './composer';
import { master, pingPong, Reverb } from './effects';
import { hashString, mixSeed } from './rng';
import { DRUM_PAN, INSTRUMENTS, Voice } from './synth';
import type { MusicLayer, MusicRecipe, MusicTrack, Score } from './types';

export interface RenderOptions {
  /** 22050, 32000 or 44100 (default). Anything from 8000 to 96000 works. */
  sampleRate?: number;
  /** Which adaptive layer: 'full' (default: as the recipe's intensity sets it), 'base', 'tension' or 'combat'. */
  layer?: MusicLayer;
}

/** Loudness (RMS dBFS) of each layer: base is quieter, combat louder. */
const LAYER_DB = [-17.5, -16.5, -15.5];
const LAYER_LEVEL: Record<Exclude<MusicLayer, 'full'>, 0 | 1 | 2> = { base: 0, tension: 1, combat: 2 };

export function pickRate(sr: number | undefined): number {
  if (sr === undefined || !Number.isFinite(sr)) return 44100;
  return Math.round(Math.min(96000, Math.max(8000, sr)));
}

export function* renderGen(recipe: MusicRecipe, opts: RenderOptions = {}): Generator<void, MusicTrack, void> {
  const score = compose(recipe);
  const layer = opts.layer ?? 'full';
  const level = layer === 'full' ? score.fullLevel : (LAYER_LEVEL[layer] ?? score.fullLevel);
  return yield* renderScoreGen(score, { sampleRate: pickRate(opts.sampleRate), level, loop: true, targetDb: LAYER_DB[level] });
}

export interface ScoreRenderOptions {
  sampleRate: number;
  /** Layer to play (0, 1, 2), or -1 for every part. */
  level: number;
  loop: boolean;
  /** Loudness target, RMS dBFS. */
  targetDb: number;
  /** Length in seconds (default: the score's length). */
  seconds?: number;
  /** Seconds of fade at the end (one-shots). */
  fadeOut?: number;
  /** A seed mixed into every note's noise. */
  seed?: number;
}

export function* renderScoreGen(score: Score, o: ScoreRenderOptions): Generator<void, MusicTrack, void> {
  const sr = o.sampleRate;
  const beats = score.bars * score.beatsPerBar;
  const musicSeconds = (beats * 60) / score.bpm;
  const seconds = o.seconds ?? musicSeconds;
  const n = Math.max(1, Math.round(seconds * sr));
  const spb = (60 / score.bpm) * sr;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const rev = new Float32Array(n);
  const dly = new Float32Array(n);
  const voice = new Voice();
  // Each part is made on its own bus first, so it can be set to its level.
  const pL = new Float32Array(n);
  const pR = new Float32Array(n);
  let usesDelay = false;

  for (const part of score.parts) {
    if (o.level >= 0 && !part.layers[o.level]) continue;
    const inst = INSTRUMENTS[part.inst];
    if (!inst || part.notes.length === 0) continue;
    const kit = part.inst.startsWith('kit-');
    const partSeed = mixSeed(hashString(part.id), o.seed ?? 0);
    pL.fill(0);
    pR.fill(0);
    for (let i = 0; i < part.notes.length; i++) {
      const ev = part.notes[i];
      let start = Math.round(ev.t * spb);
      if (o.loop) start = ((start % n) + n) % n;
      else if (start >= n || start < 0) continue;
      // Soft instruments are made at half rate above 30 kHz, then doubled while mixing.
      const step = inst.lowRate && sr > 30000 ? 2 : 1;
      const isr = sr / step;
      const gate = Math.max(1, Math.round((ev.d * spb) / step));
      const ilen = inst.length(ev, gate, isr);
      let len = ilen * step;
      if (!o.loop) len = Math.min(len, n - start);
      if (len <= 0) continue;
      voice.ensure(ilen + 1);
      inst.render(voice, ev, gate, ilen, isr, mixSeed(partSeed, i + 1));
      voice.L[ilen] = 0;
      voice.R[ilen] = 0;
      let pan = part.pan;
      if (kit) pan = Math.max(-1, Math.min(1, pan + 0.8 * (DRUM_PAN[ev.p] ?? 0)));
      let gL: number;
      let gR: number;
      if (inst.stereo) {
        gL = Math.min(1, 1 - pan);
        gR = Math.min(1, 1 + pan);
      } else {
        const th = ((pan + 1) * Math.PI) / 4;
        gL = Math.cos(th) * Math.SQRT2;
        gR = Math.sin(th) * Math.SQRT2;
      }
      mixNote(voice, inst.stereo, step, len, start, n, o.loop, pL, pR, gL, gR);
      yield;
    }
    // Set the part to its level: `gain` is how loud it should be while it plays,
    // relative to the other parts, whatever instrument it uses.
    const loud = activeLoudness(pL, pR, n, sr);
    if (loud < 1e-7) continue;
    const g = (PART_REF * part.gain) / loud;
    const gDly = score.delay ? part.dly : 0;
    if (gDly > 0) usesDelay = true;
    mixPart(pL, pR, L, R, rev, dly, n, g, part.rev, gDly);
    yield;
  }

  if (score.delay && usesDelay) {
    pingPong(dly, L, R, rev, n, sr, (score.delay.beats * 60) / score.bpm, score.delay.feedback, score.delay.mix, o.loop);
    yield;
  }
  const rv = new Reverb(n, sr, score.reverb.size, score.reverb.rt60, score.reverb.damp, score.reverb.mix, o.loop);
  const CHUNK = 16384;
  for (let i = 0; i < rv.total; i += CHUNK) {
    rv.process(rev, L, R, i, i + CHUNK);
    yield;
  }
  master(L, R, n, sr, o.targetDb, 0.93, o.loop, rev, dly);
  if (!o.loop) {
    // A one-shot: fade in over 2 ms and out at the end.
    const fi = Math.min(n, Math.round(0.002 * sr));
    for (let i = 0; i < fi; i++) {
      L[i] *= i / fi;
      R[i] *= i / fi;
    }
    const fo = Math.min(n, Math.round((o.fadeOut ?? 0.3) * sr));
    for (let k = 0; k < fo; k++) {
      const g = k / fo;
      L[n - 1 - k] *= g * g;
      R[n - 1 - k] *= g * g;
    }
  }
  return { sampleRate: sr, left: L, right: R, seconds, bpm: score.bpm, bars: score.bars, beatsPerBar: score.beatsPerBar };
}

/** A part's loudness (RMS) when 0 … 1 says how loud it should be relative to the others. */
const PART_REF = 0.1;

/**
 * Mix one rendered note into a part's bus, wrapping round the loop when needed.
 * `step` 2: the note was made at half rate; read it with linear interpolation.
 */
function mixNote(
  v: Voice,
  stereo: boolean,
  step: number,
  len: number,
  start: number,
  n: number,
  loop: boolean,
  L: Float32Array,
  R: Float32Array,
  gL: number,
  gR: number,
): void {
  const vl = v.L;
  const vr = stereo ? v.R : v.L;
  let src = 0;
  let pos = start;
  while (src < len) {
    const chunk = Math.min(len - src, n - pos);
    if (step === 1) {
      for (let k = 0; k < chunk; k++) {
        L[pos + k] += vl[src + k] * gL;
        R[pos + k] += vr[src + k] * gR;
      }
    } else {
      for (let k = 0; k < chunk; k++) {
        const s = src + k;
        const i = s >> 1;
        let l = vl[i];
        let r = vr[i];
        if (s & 1) {
          l = 0.5 * (l + vl[i + 1]);
          r = 0.5 * (r + vr[i + 1]);
        }
        L[pos + k] += l * gL;
        R[pos + k] += r * gR;
      }
    }
    src += chunk;
    pos = 0;
    if (!loop) break;
  }
}

/** Add a finished part bus into the mix, with its reverb and echo sends. */
function mixPart(
  pL: Float32Array,
  pR: Float32Array,
  L: Float32Array,
  R: Float32Array,
  rev: Float32Array,
  dly: Float32Array,
  n: number,
  g: number,
  rs: number,
  ds: number,
): void {
  const r = 0.5 * g * rs;
  const d = 0.5 * g * ds;
  for (let i = 0; i < n; i++) {
    const l = pL[i];
    const q = pR[i];
    L[i] += l * g;
    R[i] += q * g;
    rev[i] += (l + q) * r;
    if (d !== 0) dly[i] += (l + q) * d;
  }
}

/**
 * How loud a part is while it plays: RMS of 50 ms blocks, roughly weighted
 * like hearing (less deep bass, a little more presence), ignoring blocks more
 * than 30 dB below the loudest (silence between notes). Measured on every few
 * samples, which is plenty for a level.
 */
export function activeLoudness(L: Float32Array, R: Float32Array, n: number, sr: number): number {
  const stride = Math.max(1, Math.round(sr / 11025));
  const fs = sr / stride;
  const aHp = Math.exp((-2 * Math.PI * 60) / fs);
  const aLp = 1 - Math.exp((-2 * Math.PI * 1500) / fs);
  const block = Math.max(1, Math.round(0.05 * fs));
  const energies: number[] = [];
  let x1 = 0;
  let h1 = 0;
  let h2 = 0;
  let y1 = 0;
  let lp = 0;
  let acc = 0;
  let count = 0;
  for (let i = 0; i < n; i += stride) {
    const x = 0.5 * (L[i] + R[i]);
    // Two one-pole high-passes at 60 Hz.
    h1 = aHp * (h1 + x - x1);
    x1 = x;
    h2 = aHp * (h2 + h1 - y1);
    y1 = h1;
    // A presence lift above about 1.5 kHz.
    lp += aLp * (h2 - lp);
    const w = h2 + 0.6 * (h2 - lp);
    acc += w * w;
    if (++count === block) {
      energies.push(acc / count);
      acc = 0;
      count = 0;
    }
  }
  if (count > 0) energies.push(acc / count);
  let max = 0;
  for (const e of energies) if (e > max) max = e;
  if (max <= 0) return 0;
  const gate = max * 0.001;
  let sum = 0;
  let k = 0;
  for (const e of energies) {
    if (e >= gate) {
      sum += e;
      k++;
    }
  }
  return Math.sqrt(sum / Math.max(1, k));
}

/** Run a render to the end, all at once. */
export function runSync<T>(gen: Generator<void, T, void>): T {
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Run a render, handing the thread back every `yieldMs` milliseconds. */
export async function runAsync<T>(gen: Generator<void, T, void>, yieldMs = 12): Promise<T> {
  let t0 = now();
  let r = gen.next();
  while (!r.done) {
    if (now() - t0 > yieldMs) {
      await new Promise<void>((res) => setTimeout(res, 0));
      t0 = now();
    }
    r = gen.next();
  }
  return r.value;
}
