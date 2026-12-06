/**
 * The instruments, all synthesised in code: no samples. Each one writes a
 * single note into scratch buffers; render.ts mixes it into the track.
 *
 * Building blocks: band-limited saw and pulse waves (polyBLEP, so high notes
 * don't alias), a sine table, a state-variable filter, Karplus-Strong plucked
 * strings, FM (bells, brass, electric piano), formant filters (choir) and
 * noise (drums, wind). Every sound has an envelope, so nothing clicks.
 */
import { midiToFreq } from './theory';
import type { InstrumentId, NoteEvent } from './types';

// ---------------------------------------------------------------------------
// Scratch space

/** Reusable buffers for one note. */
export class Voice {
  L = new Float32Array(1 << 16);
  R = new Float32Array(1 << 16);
  env = new Float32Array(1 << 16);
  a = new Float32Array(1 << 16);
  b = new Float32Array(1 << 16);

  ensure(n: number): void {
    if (this.L.length >= n) return;
    let size = this.L.length;
    while (size < n) size *= 2;
    this.L = new Float32Array(size);
    this.R = new Float32Array(size);
    this.env = new Float32Array(size);
    this.a = new Float32Array(size);
    this.b = new Float32Array(size);
  }
}

export interface Instrument {
  stereo: boolean;
  /**
   * Soft, filtered sounds that don't need full bandwidth: above 30 kHz they are
   * made at half the sample rate and smoothly doubled (about half the work).
   */
  lowRate?: boolean;
  /** How many samples the note sounds for, from its start, when held for `gate` samples. */
  length(ev: NoteEvent, gate: number, sr: number): number;
  /** Write the note into v.L (and v.R when stereo), samples [0, n). */
  render(v: Voice, ev: NoteEvent, gate: number, n: number, sr: number, seed: number): void;
}

// ---------------------------------------------------------------------------
// Building blocks

const TAU = Math.PI * 2;
const SIN_N = 4096;
const SIN = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin((TAU * i) / SIN_N);

/** Control rate: modulation is worked out once every BLOCK samples. */
const BLOCK = 32;

const SAW = 0;
const PULSE = 1;
const SINE = 2;
const TRI = 3;

/** Pitch movement: vibrato (semitones) and a bend that settles (semitones, time constant). */
interface PitchMod {
  vib?: number;
  vibRate?: number;
  vibDelay?: number;
  bend?: number;
  bendTime?: number;
}

/** Add an oscillator into buf[0, n). Returns nothing; `phase` is 0 … 1. */
function addOsc(buf: Float32Array, n: number, sr: number, wave: number, freq: number, amp: number, phase: number, pm?: PitchMod, pw = 0.5): void {
  let ph = phase - Math.floor(phase);
  const vib = pm?.vib ?? 0;
  const vibRate = pm?.vibRate ?? 5;
  const vibDelay = pm?.vibDelay ?? 0;
  const bend = pm?.bend ?? 0;
  const bendTime = pm?.bendTime ?? 0.05;
  const moving = vib !== 0 || bend !== 0;
  let dt = freq / sr;
  for (let b0 = 0; b0 < n; b0 += BLOCK) {
    const b1 = b0 + BLOCK < n ? b0 + BLOCK : n;
    if (moving) {
      const t = b0 / sr;
      let st = 0;
      if (bend !== 0) st += bend * Math.exp(-t / bendTime);
      if (vib !== 0 && t > vibDelay) st += vib * Math.min(1, (t - vibDelay) * 2.5) * Math.sin(TAU * vibRate * t);
      dt = (freq * Math.pow(2, st / 12)) / sr;
    }
    if (dt > 0.48) dt = 0.48;
    if (wave === SAW) {
      for (let i = b0; i < b1; i++) {
        let v = 2 * ph - 1;
        if (ph < dt) {
          const x = ph / dt;
          v -= x + x - x * x - 1;
        } else if (ph > 1 - dt) {
          const x = (ph - 1) / dt;
          v -= x * x + x + x + 1;
        }
        buf[i] += amp * v;
        ph += dt;
        if (ph >= 1) ph -= 1;
      }
    } else if (wave === PULSE) {
      for (let i = b0; i < b1; i++) {
        let v = ph < pw ? 1 : -1;
        if (ph < dt) {
          const x = ph / dt;
          v += x + x - x * x - 1;
        } else if (ph > 1 - dt) {
          const x = (ph - 1) / dt;
          v += x * x + x + x + 1;
        }
        let q = ph - pw;
        if (q < 0) q += 1;
        if (q < dt) {
          const x = q / dt;
          v -= x + x - x * x - 1;
        } else if (q > 1 - dt) {
          const x = (q - 1) / dt;
          v -= x * x + x + x + 1;
        }
        buf[i] += amp * v;
        ph += dt;
        if (ph >= 1) ph -= 1;
      }
    } else if (wave === SINE) {
      for (let i = b0; i < b1; i++) {
        const idx = ph * SIN_N;
        const j = idx | 0;
        buf[i] += amp * (SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j));
        ph += dt;
        if (ph >= 1) ph -= 1;
      }
    } else {
      for (let i = b0; i < b1; i++) {
        buf[i] += amp * (ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph);
        ph += dt;
        if (ph >= 1) ph -= 1;
      }
    }
  }
}

/** Filter movement: an envelope (octaves, decaying), an LFO (octaves), or a sweep to another cutoff. */
interface FilterMod {
  f: number;
  env?: number;
  envT?: number;
  lfo?: number;
  lfoRate?: number;
  lfoPhase?: number;
  to?: number;
  toT?: number;
}

const LP = 0;
const BP = 1;
const HP = 2;

/**
 * State-variable filter (topology-preserving, stable while it moves). Reads
 * src, writes (or adds `gain` ×) into dst. Band-pass has unity gain at its peak.
 */
function svf(src: Float32Array, dst: Float32Array, n: number, sr: number, mode: number, q: number, fm: FilterMod, add = false, gain = 1): void {
  let ic1 = 0;
  let ic2 = 0;
  const k = 1 / q;
  const ny = sr * 0.45;
  const env = fm.env ?? 0;
  const envT = fm.envT ?? 0.2;
  const lfo = fm.lfo ?? 0;
  const lfoRate = fm.lfoRate ?? 0.1;
  const lfoPhase = fm.lfoPhase ?? 0;
  const to = fm.to ?? 0;
  const toT = fm.toT ?? 1;
  for (let b0 = 0; b0 < n; b0 += BLOCK) {
    const b1 = b0 + BLOCK < n ? b0 + BLOCK : n;
    const t = b0 / sr;
    let fc = fm.f;
    if (to > 0) fc *= Math.pow(to / fm.f, Math.min(1, t / toT));
    let oct = 0;
    if (env !== 0) oct += env * Math.exp(-t / envT);
    if (lfo !== 0) oct += lfo * Math.sin(TAU * (lfoRate * t + lfoPhase));
    if (oct !== 0) fc *= Math.pow(2, oct);
    if (fc > ny) fc = ny;
    if (fc < 15) fc = 15;
    const g = Math.tan((Math.PI * fc) / sr);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    for (let i = b0; i < b1; i++) {
      const v0 = src[i];
      const v3 = v0 - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      const y = mode === LP ? v2 : mode === BP ? k * v1 : v0 - k * v1 - v2;
      if (add) dst[i] += gain * y;
      else dst[i] = y;
    }
  }
}

/** One-pole low-pass in place (cheap tone control). */
function onePole(buf: Float32Array, n: number, sr: number, fc: number): void {
  const a = 1 - Math.exp((-TAU * Math.min(fc, sr * 0.45)) / sr);
  let y = 0;
  for (let i = 0; i < n; i++) {
    y += a * (buf[i] - y);
    buf[i] = y;
  }
}

/** One-pole high-pass in place. */
function onePoleHp(buf: Float32Array, n: number, sr: number, fc: number): void {
  const a = 1 - Math.exp((-TAU * Math.min(fc, sr * 0.45)) / sr);
  let y = 0;
  for (let i = 0; i < n; i++) {
    y += a * (buf[i] - y);
    buf[i] -= y;
  }
}

/** Soft saturation: drive the signal into a smooth curve (tanh-like). */
function drive(buf: Float32Array, n: number, gain: number, out = 1): void {
  for (let i = 0; i < n; i++) {
    let x = buf[i] * gain;
    if (x > 3) x = 3;
    else if (x < -3) x = -3;
    buf[i] = (out * (x * (27 + x * x))) / (27 + 9 * x * x);
  }
}

/** Fewer bits, like an old 8-bit sample. */
function crush(buf: Float32Array, n: number, bits: number): void {
  const q = Math.pow(2, bits - 1);
  for (let i = 0; i < n; i++) buf[i] = Math.round(buf[i] * q) / q;
}

/** White noise into buf (adds amp × noise). Deterministic from the seed. */
function addNoise(buf: Float32Array, n: number, amp: number, seed: number): void {
  let s = seed | 0 || 1;
  const k = (2 * amp) / 4294967296;
  for (let i = 0; i < n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    buf[i] += s * k;
  }
}

function zero(buf: Float32Array, n: number): void {
  buf.fill(0, 0, n);
}

/**
 * Attack (linear, seconds), decay (time constant, seconds) to sustain, then a
 * release after the gate that reaches silence by `n`. The last few
 * milliseconds always fade to exactly zero.
 */
function adsr(env: Float32Array, n: number, gate: number, sr: number, a: number, d: number, s: number, r: number): void {
  const na = Math.max(1, Math.round(a * sr));
  const kd = Math.exp(-1 / Math.max(1, d * sr));
  const relN = Math.max(1, n - gate);
  const kr = Math.exp(-5 / Math.max(1, Math.min(r * sr, relN)));
  let lvl = 0;
  const g = Math.min(gate, n);
  for (let i = 0; i < g; i++) {
    if (i < na) lvl = i / na;
    else lvl = s + (lvl - s) * kd;
    env[i] = lvl;
  }
  for (let i = g; i < n; i++) {
    lvl *= kr;
    env[i] = lvl;
  }
  const m = Math.min(n, Math.round(0.004 * sr));
  for (let j = 0; j < m; j++) env[n - 1 - j] *= j / m;
}

/** A plain fade: attack and release only. */
function fades(env: Float32Array, n: number, sr: number, a: number, r: number): void {
  const na = Math.max(1, Math.min(n >> 1, Math.round(a * sr)));
  const nr = Math.max(1, Math.min(n >> 1, Math.round(r * sr)));
  for (let i = 0; i < n; i++) {
    let e = 1;
    if (i < na) e = i / na;
    const k = n - 1 - i;
    if (k < nr) e *= k / nr;
    env[i] = e;
  }
}

function applyEnv(buf: Float32Array, env: Float32Array, n: number, amp = 1): void {
  for (let i = 0; i < n; i++) buf[i] *= env[i] * amp;
}

/** Small per-note randomness from the seed (0 … 1). */
function rand(seed: number, k: number): number {
  let h = Math.imul(seed ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const cents = (c: number) => Math.pow(2, c / 1200);

/** Karplus-Strong plucked string into buf (adds). `stretch` 0.5 = dark, 0.1 = bright. */
function pluckString(buf: Float32Array, n: number, sr: number, f: number, amp: number, t60: number, bright: number, seed: number): void {
  const S = 0.5 - 0.4 * bright;
  const period = sr / Math.max(20, f);
  let D = Math.floor(period - S);
  let frac = period - S - D;
  if (frac < 0.1 && D > 2) {
    D -= 1;
    frac += 1;
  }
  if (D < 2) D = 2;
  const C = (1 - frac) / (1 + frac);
  const line = new Float32Array(D);
  let s = seed | 0 || 7;
  let lp = 0;
  const a = 0.15 + 0.8 * bright;
  let mean = 0;
  for (let i = 0; i < D; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    lp += a * (s / 2147483648 - lp);
    line[i] = lp;
    mean += lp;
  }
  mean /= D;
  for (let i = 0; i < D; i++) line[i] -= mean;
  const rho = Math.pow(0.001, 1 / (t60 * f));
  let idx = 0;
  let prev = 0;
  let apx = 0;
  let apy = 0;
  for (let i = 0; i < n; i++) {
    const x = line[idx];
    const avg = rho * ((1 - S) * x + S * prev);
    prev = x;
    const ap = C * avg + apx - C * apy;
    apx = avg;
    apy = ap;
    line[idx] = ap;
    idx++;
    if (idx === D) idx = 0;
    buf[i] += amp * x;
  }
}

/** Two-operator FM into buf (adds): carrier `fc`, modulator `fc × ratio`, index decaying from i0 to i1. */
function addFm(buf: Float32Array, n: number, sr: number, fc: number, ratio: number, amp: number, i0: number, i1: number, iT: number, pm?: PitchMod): void {
  let pc = 0;
  let pmod = 0;
  const vib = pm?.vib ?? 0;
  const vibRate = pm?.vibRate ?? 5;
  const vibDelay = pm?.vibDelay ?? 0;
  for (let b0 = 0; b0 < n; b0 += BLOCK) {
    const b1 = b0 + BLOCK < n ? b0 + BLOCK : n;
    const t = b0 / sr;
    let f = fc;
    if (vib !== 0 && t > vibDelay) f *= Math.pow(2, (vib * Math.min(1, (t - vibDelay) * 2.5) * Math.sin(TAU * vibRate * t)) / 12);
    const dc = f / sr;
    const dm = (f * ratio) / sr;
    const index = i1 + (i0 - i1) * Math.exp(-t / iT);
    for (let i = b0; i < b1; i++) {
      let idx = pmod * SIN_N;
      let j = idx | 0;
      const m = SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j);
      let p = pc + index * m;
      p -= Math.floor(p);
      idx = p * SIN_N;
      j = idx | 0;
      buf[i] += amp * (SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j));
      pc += dc;
      if (pc >= 1) pc -= 1;
      pmod += dm;
      if (pmod >= 1) pmod -= 1;
    }
  }
}

/** FM where the index follows an envelope that rises (brass: brighter as it opens). */
function addFmRise(
  buf: Float32Array,
  n: number,
  sr: number,
  fc: number,
  amp: number,
  iLow: number,
  iHigh: number,
  riseT: number,
  gate: number,
  pm?: PitchMod,
): void {
  let pc = 0;
  let pmod = 0;
  const vib = pm?.vib ?? 0;
  const vibRate = pm?.vibRate ?? 5;
  const vibDelay = pm?.vibDelay ?? 0;
  for (let b0 = 0; b0 < n; b0 += BLOCK) {
    const b1 = b0 + BLOCK < n ? b0 + BLOCK : n;
    const t = b0 / sr;
    let f = fc;
    if (vib !== 0 && t > vibDelay) f *= Math.pow(2, (vib * Math.min(1, (t - vibDelay) * 2.5) * Math.sin(TAU * vibRate * t)) / 12);
    const d = f / sr;
    const rise = 1 - Math.exp(-t / riseT);
    const fall = b0 > gate ? Math.exp(-(b0 - gate) / (0.08 * sr)) : 1;
    const index = iLow + (iHigh - iLow) * rise * fall * (b0 > riseT * 4 * sr ? 0.85 : 1);
    for (let i = b0; i < b1; i++) {
      let idx = pmod * SIN_N;
      let j = idx | 0;
      const m = SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j);
      let p = pc + index * m;
      p -= Math.floor(p);
      idx = p * SIN_N;
      j = idx | 0;
      buf[i] += amp * (SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j));
      pc += d;
      if (pc >= 1) pc -= 1;
      pmod += d;
      if (pmod >= 1) pmod -= 1;
    }
  }
}

// ---------------------------------------------------------------------------
// Pitched instruments

const sec = (s: number, sr: number) => Math.round(s * sr);

/** A sustained instrument: length is gate + release. */
function held(release: number) {
  return (_ev: NoteEvent, gate: number, sr: number) => gate + sec(release, sr);
}

/** A decaying instrument: rings at most `ring` seconds, and stops `release` after the key is let go. */
function ringing(ring: number, release: number) {
  return (_ev: NoteEvent, gate: number, sr: number) => Math.min(gate + sec(release, sr), sec(ring, sr));
}

interface PadOpts {
  wave: number;
  detune: number;
  cutoff: number;
  q: number;
  a: number;
  r: number;
  lfo: number;
  pw?: number;
  sub?: number;
  level: number;
}

/** Detuned oscillators per side, through slowly moving low-pass filters: wide and soft. */
function pad(o: PadOpts): Instrument {
  return {
    stereo: true,
    lowRate: true,
    length: held(o.r),
    render(v, ev, gate, n, sr, seed) {
      const f = midiToFreq(ev.p);
      const key = Math.pow(f / 261.6, 0.3);
      const amp = o.level * (0.35 + 0.65 * ev.v);
      adsr(v.env, n, gate, sr, o.a, 1, 1, o.r);
      for (let c = 0; c < 2; c++) {
        const out = c === 0 ? v.L : v.R;
        zero(v.a, n);
        const side = c === 0 ? -1 : 1;
        addOsc(v.a, n, sr, o.wave, f * cents(side * o.detune * 60), 0.5, rand(seed, c), { vib: 0.03, vibRate: 0.3 + rand(seed, 9 + c) * 0.4 }, o.pw);
        addOsc(v.a, n, sr, o.wave, f * cents(-side * o.detune * 25), 0.5, rand(seed, c + 2), undefined, o.pw);
        if (o.sub) addOsc(v.a, n, sr, SINE, f * 0.5, o.sub, 0);
        svf(v.a, out, n, sr, LP, o.q, { f: o.cutoff * key * (0.7 + 0.5 * ev.v), lfo: 0.6, lfoRate: o.lfo, lfoPhase: rand(seed, 4) + c * 0.25 });
        applyEnv(out, v.env, n, amp);
      }
    },
  };
}

const strings: Instrument = {
  stereo: true,
  lowRate: true,
  length: (ev, gate, sr) => gate + sec(ev.a === 1 ? 0.12 : 0.45, sr),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    const stacc = ev.a === 1;
    if (stacc) adsr(v.env, n, gate, sr, 0.008, 0.12, 0.45, 0.12);
    else adsr(v.env, n, gate, sr, 0.22, 1, 1, 0.45);
    const amp = 0.42 * (0.3 + 0.7 * ev.v);
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      const side = c === 0 ? -1 : 1;
      for (let k = 0; k < 3; k++) {
        const det = (k - 1) * 9 + side * 4;
        addOsc(v.a, n, sr, SAW, f * cents(det), 0.4, rand(seed, k + c * 3), { vib: 0.11, vibRate: 5 + rand(seed, k + 10 + c) * 1.2, vibDelay: 0.2 });
      }
      svf(v.a, out, n, sr, LP, 0.7, { f: Math.min(5200, 1300 + f * 3) * (0.6 + 0.6 * ev.v), env: stacc ? 1 : 0.3, envT: 0.15 });
      onePoleHp(out, n, sr, 90);
      applyEnv(out, v.env, n, amp);
    }
  },
};

/** Vowel formants (Hz) for the choir: ah, oh, oo, eh. */
const VOWELS = [
  [730, 1090, 2440],
  [570, 840, 2410],
  [300, 870, 2240],
  [530, 1840, 2480],
];

/**
 * Three band-pass filters in parallel (the vowel's formants), in one pass:
 * reads src, writes the sum into dst. The formants drift slightly.
 */
function formants(src: Float32Array, dst: Float32Array, n: number, sr: number, f: number[], phase: number): void {
  const Q = [7, 9, 11];
  const G = [1, 0.55, 0.22];
  const DEPTH = [0.05, 0.06, 0.04];
  const RATE = [0.2, 0.17, 0.23];
  let s1a = 0;
  let s2a = 0;
  let s1b = 0;
  let s2b = 0;
  let s1c = 0;
  let s2c = 0;
  const co = new Float64Array(9);
  for (let b0 = 0; b0 < n; b0 += BLOCK) {
    const b1 = b0 + BLOCK < n ? b0 + BLOCK : n;
    const t = b0 / sr;
    for (let k = 0; k < 3; k++) {
      const fc = Math.min(sr * 0.45, f[k] * Math.pow(2, DEPTH[k] * Math.sin(TAU * (RATE[k] * t + phase + k * 0.3))));
      const g = Math.tan((Math.PI * fc) / sr);
      const kk = 1 / Q[k];
      const a1 = 1 / (1 + g * (g + kk));
      co[k * 3] = a1;
      co[k * 3 + 1] = g * a1;
      co[k * 3 + 2] = G[k] * kk;
    }
    const a1a = co[0];
    const a2a = co[1];
    const ga = co[2];
    const a1b = co[3];
    const a2b = co[4];
    const gb = co[5];
    const a1c = co[6];
    const a2c = co[7];
    const gc = co[8];
    for (let i = b0; i < b1; i++) {
      const x = src[i];
      // Each: the band-pass output of a TPT state-variable filter (v1), scaled.
      let v3 = x - s2a;
      let v1 = a1a * s1a + a2a * v3;
      let v2 = s2a + a2a * v1;
      s1a = 2 * v1 - s1a;
      s2a = 2 * v2 - s2a;
      let y = ga * v1;
      v3 = x - s2b;
      v1 = a1b * s1b + a2b * v3;
      v2 = s2b + a2b * v1;
      s1b = 2 * v1 - s1b;
      s2b = 2 * v2 - s2b;
      y += gb * v1;
      v3 = x - s2c;
      v1 = a1c * s1c + a2c * v3;
      v2 = s2c + a2c * v1;
      s1c = 2 * v1 - s1c;
      s2c = 2 * v2 - s2c;
      dst[i] = y + gc * v1;
    }
  }
}

const choir: Instrument = {
  stereo: true,
  lowRate: true,
  length: held(1.3),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    const vowel = VOWELS[Math.floor(rand(seed, 1) * 3)];
    adsr(v.env, n, gate, sr, 0.7, 1, 1, 1.3);
    const amp = 0.9 * (0.4 + 0.6 * ev.v);
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      const side = c === 0 ? -1 : 1;
      addOsc(v.a, n, sr, SAW, f * cents(side * 7), 0.5, rand(seed, c), { vib: 0.14, vibRate: 4.6 + rand(seed, 5 + c), vibDelay: 0.3 });
      addOsc(v.a, n, sr, SAW, f * cents(-side * 11), 0.5, rand(seed, c + 2), { vib: 0.1, vibRate: 5.1 + rand(seed, 7 + c) });
      addNoise(v.a, n, 0.04, seed + c * 77);
      formants(v.a, out, n, sr, vowel, c * 0.37);
      applyEnv(out, v.env, n, amp);
    }
  },
};

const drone: Instrument = {
  stereo: true,
  lowRate: true,
  length: held(3),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    adsr(v.env, n, gate, sr, Math.min(2.5, gate / sr / 2), 1, 1, 3);
    const amp = 0.75 * (0.4 + 0.6 * ev.v);
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      const side = c === 0 ? -1 : 1;
      addOsc(v.a, n, sr, SAW, f * cents(side * 4), 0.5, rand(seed, c));
      addOsc(v.a, n, sr, SAW, f * 1.5 * cents(-side * 3), 0.22, rand(seed, c + 2));
      addOsc(v.a, n, sr, SINE, f * 0.5, 0.45, 0);
      svf(v.a, out, n, sr, LP, 1.3, { f: 260 + f * 1.2, lfo: 0.9, lfoRate: 0.045 + rand(seed, 6) * 0.04, lfoPhase: rand(seed, 3) + c * 0.3 });
      applyEnv(out, v.env, n, amp);
    }
  },
};

const ORGAN_RATIOS = [0.5, 1, 2, 3, 4];
const ORGAN_AMPS = [0.45, 1, 0.55, 0.3, 0.22];

const organ: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(0.18),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    for (let k = 0; k < ORGAN_RATIOS.length; k++) {
      if (f * ORGAN_RATIOS[k] > sr * 0.42) continue;
      addOsc(v.L, n, sr, SINE, f * ORGAN_RATIOS[k], ORGAN_AMPS[k] * 0.3, rand(seed, k), { vib: 0.04, vibRate: 6.2 });
    }
    adsr(v.env, n, gate, sr, 0.02, 1, 1, 0.18);
    applyEnv(v.L, v.env, n, 0.55 * (0.4 + 0.6 * ev.v));
  },
};

/** FM electric piano: a soft bell-like attack that mellows. */
const keys: Instrument = {
  stereo: false,
  length: ringing(4, 0.3),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addFm(v.L, n, sr, f, 1, 0.5, 0.6 + 1.4 * ev.v, 0.12, 0.5);
    if (f * 14 < sr * 0.45) addFm(v.L, n, sr, f * 14, 1, 0.05 * ev.v, 0.3, 0, 0.02);
    addOsc(v.L, n, sr, SINE, f * cents((rand(seed, 2) - 0.5) * 6), 0.18, 0);
    const decay = 1.4 * Math.pow(261.6 / f, 0.35);
    adsr(v.env, n, gate, sr, 0.003, decay, 0, 0.3);
    applyEnv(v.L, v.env, n, 0.85 * (0.35 + 0.65 * ev.v));
  },
};

const bell: Instrument = {
  stereo: false,
  length: ringing(6, 1.2),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addFm(v.L, n, sr, f, 3.5, 0.45, 1.6 + 2.4 * ev.v, 0.25, 0.9);
    if (f * 2.76 < sr * 0.45) addFm(v.L, n, sr, f * 2.76, 1, 0.12, 0.6, 0, 0.3);
    adsr(v.env, n, gate, sr, 0.002, 2.2 * Math.pow(523 / f, 0.3), 0, 1.2);
    applyEnv(v.L, v.env, n, 0.8 * (0.35 + 0.65 * ev.v));
  },
};

/** A music box: thin metal tines, short ring. */
const musicBox: Instrument = {
  stereo: false,
  length: ringing(3, 0.8),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addOsc(v.L, n, sr, SINE, f, 0.5, 0);
    if (f * 5.4 < sr * 0.45) addFm(v.L, n, sr, f * 5.4, 1, 0.1, 0.8, 0, 0.05);
    if (f * 2 < sr * 0.45) addOsc(v.L, n, sr, SINE, f * 2.01, 0.12, 0.3);
    adsr(v.env, n, gate, sr, 0.001, 0.9 * Math.pow(800 / f, 0.3), 0, 0.8);
    applyEnv(v.L, v.env, n, 0.9 * (0.35 + 0.65 * ev.v));
  },
};

function plucked(t60: number, bright: number, level: number, body: number): Instrument {
  return {
    stereo: false,
    length: (_ev, gate, sr) => Math.min(gate + sec(0.25, sr), sec(t60, sr)),
    render(v, ev, gate, n, sr, seed) {
      const f = midiToFreq(ev.p);
      zero(v.L, n);
      pluckString(v.L, n, sr, f, 1, t60 * Math.pow(220 / f, 0.25), bright * (0.6 + 0.5 * ev.v), seed);
      if (body > 0) {
        // A wooden body: a soft resonance around 250 Hz.
        v.a.set(v.L.subarray(0, n));
        svf(v.a, v.L, n, sr, BP, 1.6, { f: 260 }, true, body);
      }
      onePoleHp(v.L, n, sr, 60);
      adsr(v.env, n, gate, sr, 0.0005, 100, 1, 0.2);
      applyEnv(v.L, v.env, n, level * (0.3 + 0.7 * ev.v));
    },
  };
}

const flute: Instrument = {
  stereo: false,
  length: held(0.14),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    zero(v.a, n);
    const pm = { vib: 0.16, vibRate: 5 + rand(seed, 1) * 0.6, vibDelay: 0.22 };
    addOsc(v.L, n, sr, SINE, f, 0.5, 0, pm);
    if (f * 2 < sr * 0.45) addOsc(v.L, n, sr, SINE, f * 2, 0.07, 0.25, pm);
    if (f * 3 < sr * 0.45) addOsc(v.L, n, sr, SINE, f * 3, 0.03, 0.5, pm);
    // Breath: noise around the second harmonic, with a little chiff at the start.
    addNoise(v.a, n, 1, seed);
    for (let i = 0, m = Math.min(n, sec(0.05, sr)); i < m; i++) v.a[i] *= 1 + 3 * (1 - i / m);
    svf(v.a, v.L, n, sr, BP, 2.5, { f: Math.min(f * 2, sr * 0.4) }, true, 0.05);
    adsr(v.env, n, gate, sr, 0.06, 0.3, 0.85, 0.14);
    applyEnv(v.L, v.env, n, 0.9 * (0.35 + 0.65 * ev.v));
  },
};

/** FM brass, two players a few cents apart (one per side). */
const brass: Instrument = {
  stereo: true,
  lowRate: true,
  length: (ev, gate, sr) => gate + sec(ev.a === 1 ? 0.1 : 0.2, sr),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    const stab = ev.a === 1;
    if (stab) adsr(v.env, n, gate, sr, 0.02, 0.15, 0.5, 0.1);
    else adsr(v.env, n, gate, sr, 0.055, 0.35, 0.8, 0.2);
    const amp = 0.5 * (0.3 + 0.7 * ev.v);
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(out, n);
      addFmRise(out, n, sr, f * cents((c ? 1 : -1) * 5), 0.5, 0.3, 1.2 + 2.6 * ev.v, 0.05 + rand(seed, c) * 0.02, gate, {
        vib: 0.08,
        vibRate: 5.3 + c * 0.4,
        vibDelay: 0.35,
      });
      onePole(out, n, sr, 3600);
      applyEnv(out, v.env, n, amp);
    }
  },
};

const leadSaw: Instrument = {
  stereo: false,
  length: held(0.14),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    const pm = { vib: 0.17, vibRate: 5.6, vibDelay: 0.28, bend: ev.a === 2 ? -1 : 0, bendTime: 0.05 };
    addOsc(v.a, n, sr, SAW, f * cents(-6), 0.4, rand(seed, 1), pm);
    addOsc(v.a, n, sr, SAW, f * cents(6), 0.4, rand(seed, 2), pm);
    addOsc(v.a, n, sr, PULSE, f * 0.5, 0.15, 0, pm, 0.5);
    svf(v.a, v.L, n, sr, LP, 1.4, { f: 900 + f * 1.5, env: 1.8 * ev.v, envT: 0.18 });
    drive(v.L, n, 1.6, 0.8);
    adsr(v.env, n, gate, sr, 0.006, 0.3, 0.8, 0.14);
    applyEnv(v.L, v.env, n, 0.55 * (0.4 + 0.6 * ev.v));
  },
};

const leadSquare: Instrument = {
  stereo: false,
  length: held(0.06),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addOsc(v.L, n, sr, PULSE, f, 0.4, 0, { vib: 0.22, vibRate: 6.2, vibDelay: 0.18 }, ev.a === 2 ? 0.5 : 0.25);
    onePole(v.L, n, sr, 7000);
    adsr(v.env, n, gate, sr, 0.002, 0.15, 0.7, 0.06);
    applyEnv(v.L, v.env, n, 0.5 * (0.4 + 0.6 * ev.v));
  },
};

/**
 * Synth "guitar": saws for a power chord (root, fifth, octave) driven hard into
 * a soft clipper, then a speaker-like low-pass. a = 1 is palm-muted (a chug).
 */
const guitar: Instrument = {
  stereo: false,
  length: (ev, gate, sr) => gate + sec(ev.a === 1 ? 0.04 : 0.15, sr),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    const muted = ev.a === 1;
    zero(v.a, n);
    const ivs = [0, ...(ev.x ?? [7, 12])];
    for (let k = 0; k < ivs.length; k++) {
      const fk = f * Math.pow(2, ivs[k] / 12);
      addOsc(v.a, n, sr, SAW, fk * cents(-4), 0.3, rand(seed, k));
      addOsc(v.a, n, sr, SAW, fk * cents(5), 0.3, rand(seed, k + 5));
    }
    svf(v.a, v.L, n, sr, LP, 0.9, muted ? { f: 380, env: 2, envT: 0.04 } : { f: 2800, env: 0.6, envT: 0.2 });
    onePoleHp(v.L, n, sr, 110);
    drive(v.L, n, muted ? 7 : 9);
    v.a.set(v.L.subarray(0, n));
    svf(v.a, v.L, n, sr, LP, 1.1, { f: 3300 });
    // A little presence bump, like a speaker cabinet.
    svf(v.a, v.L, n, sr, BP, 2, { f: 1800 }, true, 0.25);
    if (muted) adsr(v.env, n, gate, sr, 0.002, 0.09, 0.15, 0.04);
    else adsr(v.env, n, gate, sr, 0.003, 0.9, 0.75, 0.15);
    applyEnv(v.L, v.env, n, 0.32 * (0.5 + 0.5 * ev.v));
  },
};

const guitarLead: Instrument = {
  stereo: false,
  length: held(0.18),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    const pm = { vib: 0.28, vibRate: 5.8, vibDelay: 0.25, bend: ev.a === 2 ? -2 : 0, bendTime: 0.07 };
    addOsc(v.a, n, sr, SAW, f, 0.4, rand(seed, 1), pm);
    addOsc(v.a, n, sr, PULSE, f * cents(4), 0.25, rand(seed, 2), pm, 0.4);
    svf(v.a, v.L, n, sr, LP, 0.8, { f: 2400 });
    drive(v.L, n, 5);
    onePole(v.L, n, sr, 3200);
    adsr(v.env, n, gate, sr, 0.004, 1.2, 0.8, 0.18);
    applyEnv(v.L, v.env, n, 0.38 * (0.5 + 0.5 * ev.v));
  },
};

const bassSub: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(0.08),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addOsc(v.L, n, sr, SINE, f, 0.7, 0);
    addOsc(v.L, n, sr, SINE, f * 2, 0.12, 0);
    drive(v.L, n, 1.4);
    adsr(v.env, n, gate, sr, 0.005, 0.5, 0.85, 0.08);
    applyEnv(v.L, v.env, n, 0.8 * (0.4 + 0.6 * ev.v));
  },
};

const bassSynth: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(0.07),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    addOsc(v.a, n, sr, SAW, f, 0.45, 0);
    addOsc(v.a, n, sr, PULSE, f * cents(-5), 0.3, 0.3);
    addOsc(v.a, n, sr, SINE, f, 0.35, 0);
    svf(v.a, v.L, n, sr, LP, 1.5, { f: 180 + f * 1.3, env: 2.4 * (0.5 + 0.5 * ev.v), envT: 0.1 });
    adsr(v.env, n, gate, sr, 0.003, 0.4, 0.7, 0.07);
    applyEnv(v.L, v.env, n, 0.75 * (0.4 + 0.6 * ev.v));
  },
};

const bassPulse: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(0.05),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addOsc(v.L, n, sr, PULSE, f, 0.35, 0, undefined, 0.5);
    addOsc(v.L, n, sr, TRI, f, 0.35, 0);
    onePole(v.L, n, sr, 1800);
    adsr(v.env, n, gate, sr, 0.002, 0.2, 0.7, 0.05);
    applyEnv(v.L, v.env, n, 0.8 * (0.4 + 0.6 * ev.v));
  },
};

const bassDist: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(0.07),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    addOsc(v.a, n, sr, SAW, f * cents(-8), 0.4, rand(seed, 1));
    addOsc(v.a, n, sr, SAW, f * cents(8), 0.4, rand(seed, 2));
    svf(v.a, v.L, n, sr, LP, 1.2, { f: 500, env: 1.2, envT: 0.1 });
    drive(v.L, n, 4);
    onePole(v.L, n, sr, 1500);
    addOsc(v.L, n, sr, SINE, f, 0.45, 0);
    adsr(v.env, n, gate, sr, 0.003, 0.4, 0.8, 0.07);
    applyEnv(v.L, v.env, n, 0.6 * (0.4 + 0.6 * ev.v));
  },
};

const bassPluck: Instrument = {
  stereo: false,
  lowRate: true,
  length: (_ev, gate, sr) => Math.min(gate + sec(0.1, sr), sec(2.5, sr)),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    pluckString(v.L, n, sr, f, 0.8, 2.2, 0.35 * ev.v + 0.1, seed);
    zero(v.a, n);
    addOsc(v.a, n, sr, SINE, f, 0.45, 0);
    adsr(v.env, n, gate, sr, 0.004, 0.8, 0.5, 0.1);
    for (let i = 0; i < n; i++) v.L[i] += v.a[i] * v.env[i];
    onePole(v.L, n, sr, 2200);
    adsr(v.env, n, gate, sr, 0.001, 100, 1, 0.1);
    applyEnv(v.L, v.env, n, 0.8 * (0.4 + 0.6 * ev.v));
  },
};

const arpPluck: Instrument = {
  stereo: false,
  length: ringing(1.2, 0.06),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    addOsc(v.a, n, sr, SAW, f, 0.45, rand(seed, 1));
    addOsc(v.a, n, sr, SAW, f * cents(9), 0.3, rand(seed, 2));
    svf(v.a, v.L, n, sr, LP, 2.2, { f: 350 + f * 0.5, env: 3.2 * (0.5 + 0.5 * ev.v), envT: 0.08 });
    adsr(v.env, n, gate, sr, 0.002, 0.25, 0.0, 0.06);
    applyEnv(v.L, v.env, n, 0.7 * (0.4 + 0.6 * ev.v));
  },
};

const arpSquare: Instrument = {
  stereo: false,
  length: ringing(0.8, 0.04),
  render(v, ev, gate, n, sr) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    addOsc(v.L, n, sr, PULSE, f, 0.35, 0, undefined, ev.a === 2 ? 0.5 : 0.125);
    onePole(v.L, n, sr, 6000);
    adsr(v.env, n, gate, sr, 0.001, 0.12, 0.3, 0.04);
    applyEnv(v.L, v.env, n, 0.5 * (0.4 + 0.6 * ev.v));
  },
};

const TIMP_RATIOS = [1, 1.504, 1.742, 2.0, 2.245];
const TIMP_AMPS = [1, 0.45, 0.22, 0.2, 0.08];
const TIMP_DECAY = [1.3, 0.8, 0.45, 0.55, 0.3];

const timpani: Instrument = {
  stereo: false,
  lowRate: true,
  length: (_ev, _gate, sr) => sec(2.6, sr),
  render(v, ev, _gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.L, n);
    for (let k = 0; k < TIMP_RATIOS.length; k++) {
      zero(v.a, n);
      addOsc(v.a, n, sr, SINE, f * TIMP_RATIOS[k], TIMP_AMPS[k], 0, { bend: 0.35, bendTime: 0.09 });
      const kd = Math.exp(-1 / (TIMP_DECAY[k] * sr));
      let e = 1;
      for (let i = 0; i < n; i++) {
        v.L[i] += v.a[i] * e;
        e *= kd;
      }
    }
    // The mallet strike: a short burst of dull noise.
    const m = Math.min(n, sec(0.12, sr));
    zero(v.a, m);
    addNoise(v.a, m, 0.5, seed);
    const kn = Math.exp(-1 / (0.025 * sr));
    let e = 1;
    for (let i = 0; i < m; i++) {
      v.a[i] *= e;
      e *= kn;
    }
    svf(v.a, v.L, m, sr, LP, 0.8, { f: 900 }, true, 1);
    fades(v.env, n, sr, 0.002, 0.3);
    applyEnv(v.L, v.env, n, 0.5 * (0.3 + 0.7 * ev.v));
  },
};

// ---------------------------------------------------------------------------
// Drums

/** Drum numbers (GM-style), used as the note pitch in drum parts. */
export const DRUM = {
  heartbeat: 33,
  boom: 35,
  kick: 36,
  rim: 37,
  snare: 38,
  clap: 39,
  tomLow: 41,
  hat: 42,
  pedalHat: 44,
  tomMid: 45,
  openHat: 46,
  tomHigh: 48,
  crash: 49,
  ride: 51,
  tambourine: 54,
  metal: 56,
  shaker: 70,
} as const;

/** Where each drum sits, −1 left … 1 right. */
export const DRUM_PAN: Record<number, number> = {
  33: 0,
  35: 0,
  36: 0,
  37: 0.2,
  38: 0.04,
  39: -0.05,
  41: -0.3,
  42: 0.32,
  44: 0.3,
  45: 0,
  46: 0.32,
  48: 0.3,
  49: -0.35,
  51: 0.4,
  54: -0.35,
  56: -0.25,
  70: 0.38,
};

interface KickP {
  f0: number;
  f1: number;
  pT: number;
  aT: number;
  click: number;
  drive: number;
  len: number;
}
interface SnareP {
  tone: number;
  toneAmt: number;
  toneT: number;
  noiseAmt: number;
  noiseT: number;
  hp: number;
  lp: number;
  len: number;
}

function kick(v: Voice, n: number, sr: number, p: KickP, vel: number, seed: number): void {
  const out = v.L;
  let ph = 0;
  const kp = Math.exp(-1 / (p.pT * sr));
  const ka = Math.exp(-1 / (p.aT * sr));
  let pe = 1;
  let ae = 1;
  for (let i = 0; i < n; i++) {
    const f = p.f1 + (p.f0 - p.f1) * pe;
    ph += f / sr;
    if (ph >= 1) ph -= 1;
    const idx = ph * SIN_N;
    const j = idx | 0;
    out[i] = ae * (SIN[j] + (SIN[j + 1] - SIN[j]) * (idx - j));
    pe *= kp;
    ae *= ka;
  }
  if (p.click > 0) {
    zero(v.a, n);
    const m = Math.min(n, sec(0.006, sr));
    addNoise(v.a, m, p.click, seed);
    for (let i = 0; i < m; i++) v.a[i] *= 1 - i / m;
    svf(v.a, out, m, sr, BP, 0.8, { f: 3000 }, true, 1);
  }
  if (p.drive > 1) drive(out, n, p.drive, 0.9);
  fades(v.env, n, sr, 0.0005, 0.01);
  applyEnv(out, v.env, n, vel);
}

function snare(v: Voice, n: number, sr: number, p: SnareP, vel: number, seed: number): void {
  const out = v.L;
  zero(out, n);
  if (p.toneAmt > 0) {
    zero(v.a, n);
    addOsc(v.a, n, sr, SINE, p.tone, p.toneAmt, 0.25, { bend: 3, bendTime: 0.01 });
    addOsc(v.a, n, sr, SINE, p.tone * 1.73, p.toneAmt * 0.5, 0.1);
    const k = Math.exp(-1 / (p.toneT * sr));
    let e = 1;
    for (let i = 0; i < n; i++) {
      out[i] += v.a[i] * e;
      e *= k;
    }
  }
  zero(v.a, n);
  addNoise(v.a, n, p.noiseAmt, seed);
  const k = Math.exp(-1 / (p.noiseT * sr));
  let e = 1;
  for (let i = 0; i < n; i++) {
    v.a[i] *= e;
    e *= k;
  }
  onePoleHp(v.a, n, sr, p.hp);
  onePole(v.a, n, sr, p.lp);
  for (let i = 0; i < n; i++) out[i] += v.a[i];
  fades(v.env, n, sr, 0.0005, 0.01);
  applyEnv(out, v.env, n, vel);
}

/** Hats and cymbals: noise plus clangy square partials, high-passed. */
function metallic(v: Voice, n: number, sr: number, decay: number, hp: number, metal: number, vel: number, seed: number): void {
  const out = v.L;
  zero(v.a, n);
  addNoise(v.a, n, 0.6, seed);
  if (metal > 0) {
    // Six clangy square waves (plain, not band-limited: it is noise-like anyway).
    const fs = [205, 296, 365, 522, 540, 800];
    const ph = fs.map((f) => rand(seed, f));
    const dt = fs.map((f) => (f * 1.7) / sr);
    const amp = metal * 0.12;
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (let k = 0; k < 6; k++) {
        let p = ph[k] + dt[k];
        if (p >= 1) p -= 1;
        ph[k] = p;
        x += p < 0.5 ? amp : -amp;
      }
      v.a[i] += x;
    }
  }
  svf(v.a, out, n, sr, HP, 0.8, { f: Math.min(hp, sr * 0.4) });
  const k = Math.exp(-1 / (decay * sr));
  let e = 1;
  for (let i = 0; i < n; i++) {
    out[i] *= e;
    e *= k;
  }
  fades(v.env, n, sr, 0.0008, 0.01);
  applyEnv(out, v.env, n, vel);
}

function tom(v: Voice, n: number, sr: number, f0: number, decay: number, vel: number, seed: number, noise = 0.15): void {
  kick(v, n, sr, { f0: f0 * 1.6, f1: f0, pT: 0.05, aT: decay, click: 0.15, drive: 1, len: 0 }, vel, seed);
  zero(v.a, n);
  addNoise(v.a, n, noise, seed + 3);
  const k = Math.exp(-1 / (0.05 * sr));
  let e = vel;
  for (let i = 0; i < n; i++) {
    v.L[i] += v.a[i] * e;
    e *= k;
  }
  onePole(v.L, n, sr, 3000);
}

function clap(v: Voice, n: number, sr: number, decay: number, vel: number, seed: number): void {
  const out = v.L;
  zero(v.a, n);
  addNoise(v.a, n, 0.8, seed);
  const gap = sec(0.011, sr);
  const k = Math.exp(-1 / (decay * sr));
  const kb = Math.exp(-1 / (0.004 * sr));
  let e = 1;
  for (let i = 0; i < n; i++) {
    const burst = i < gap * 3 ? Math.pow(kb, i % gap) : 0;
    v.a[i] *= Math.max(burst, i >= gap * 3 ? e : 0);
    if (i >= gap * 3) e *= k;
  }
  zero(out, n);
  svf(v.a, out, n, sr, BP, 1.4, { f: 1300 });
  fades(v.env, n, sr, 0.0005, 0.01);
  applyEnv(out, v.env, n, vel * 1.3);
}

/** A struck metal pipe: inharmonic partials and grit (industrial). */
function metalHit(v: Voice, n: number, sr: number, f: number, decay: number, vel: number, seed: number): void {
  const out = v.L;
  zero(out, n);
  const ratios = [1, 2.32, 3.86, 5.1, 6.9];
  for (let k = 0; k < ratios.length; k++) {
    if (f * ratios[k] > sr * 0.45) continue;
    zero(v.a, n);
    addOsc(v.a, n, sr, SINE, f * ratios[k], 0.3 / (1 + k * 0.4), rand(seed, k));
    const kd = Math.exp(-1 / ((decay / (1 + k * 0.5)) * sr));
    let e = 1;
    for (let i = 0; i < n; i++) {
      out[i] += v.a[i] * e;
      e *= kd;
    }
  }
  zero(v.a, n);
  addNoise(v.a, sec(0.03, sr), 0.5, seed);
  svf(v.a, out, n, sr, HP, 0.7, { f: 1500 }, true, 1);
  drive(out, n, 2.2, 0.8);
  fades(v.env, n, sr, 0.0005, 0.02);
  applyEnv(out, v.env, n, vel);
}

function shaker(v: Voice, n: number, sr: number, decay: number, vel: number, seed: number): void {
  const out = v.L;
  zero(v.a, n);
  addNoise(v.a, n, 0.5, seed);
  const na = sec(0.012, sr);
  const k = Math.exp(-1 / (decay * sr));
  let e = 1;
  for (let i = 0; i < n; i++) {
    v.a[i] *= i < na ? i / na : e;
    if (i >= na) e *= k;
  }
  zero(out, n);
  svf(v.a, out, n, sr, BP, 1.2, { f: Math.min(6500, sr * 0.38) });
  fades(v.env, n, sr, 0.0005, 0.01);
  applyEnv(out, v.env, n, vel * 1.2);
}

function tambourine(v: Voice, n: number, sr: number, vel: number, seed: number): void {
  metallic(v, n, sr, 0.12, 5000, 0.8, vel * 0.8, seed);
  // A second jingle a moment later.
  const off = sec(0.018, sr);
  for (let i = n - 1; i >= off; i--) v.L[i] += 0.5 * v.L[i - off];
}

function tick(v: Voice, n: number, sr: number, f: number, vel: number, seed: number): void {
  zero(v.L, n);
  addOsc(v.L, n, sr, SINE, f, 0.5, 0);
  addNoise(v.L, n, 0.2, seed);
  const k = Math.exp(-1 / (0.012 * sr));
  let e = vel;
  for (let i = 0; i < n; i++) {
    v.L[i] *= e;
    e *= k;
  }
  onePoleHp(v.L, n, sr, 400);
  fades(v.env, n, sr, 0.0003, 0.005);
  applyEnv(v.L, v.env, n, 1);
}

function heartbeat(v: Voice, n: number, sr: number, vel: number, seed: number): void {
  const p: KickP = { f0: 75, f1: 42, pT: 0.04, aT: 0.11, click: 0, drive: 1, len: 0 };
  kick(v, n, sr, p, vel, seed);
  v.b.set(v.L.subarray(0, n));
  const off = sec(0.24, sr);
  for (let i = off; i < n; i++) v.L[i] += 0.7 * v.b[i - off];
  onePole(v.L, n, sr, 300);
  fades(v.env, n, sr, 0.001, 0.02);
  applyEnv(v.L, v.env, n, 1.6);
}

type KitName = 'rock' | 'electro' | 'tracker' | 'industrial' | 'orchestral' | 'horror' | 'folk';

interface KitDef {
  kick: KickP;
  snare: SnareP;
  hatT: number;
  hatHp: number;
  hatMetal: number;
  tom: number;
  crashT: number;
  crush?: number;
}

const KITS: Record<KitName, KitDef> = {
  rock: {
    kick: { f0: 170, f1: 52, pT: 0.032, aT: 0.26, click: 0.5, drive: 1.6, len: 0.6 },
    snare: { tone: 190, toneAmt: 0.5, toneT: 0.06, noiseAmt: 0.7, noiseT: 0.16, hp: 1100, lp: 9000, len: 0.45 },
    hatT: 0.045,
    hatHp: 7000,
    hatMetal: 0.6,
    tom: 1,
    crashT: 1.3,
  },
  electro: {
    kick: { f0: 130, f1: 46, pT: 0.06, aT: 0.42, click: 0.2, drive: 1.2, len: 0.9 },
    snare: { tone: 220, toneAmt: 0.35, toneT: 0.04, noiseAmt: 0.75, noiseT: 0.12, hp: 1800, lp: 11000, len: 0.35 },
    hatT: 0.032,
    hatHp: 8500,
    hatMetal: 0.9,
    tom: 1.2,
    crashT: 1.1,
  },
  tracker: {
    kick: { f0: 210, f1: 50, pT: 0.022, aT: 0.17, click: 0.8, drive: 2.4, len: 0.4 },
    snare: { tone: 230, toneAmt: 0.45, toneT: 0.05, noiseAmt: 0.85, noiseT: 0.11, hp: 900, lp: 7000, len: 0.3 },
    hatT: 0.03,
    hatHp: 6000,
    hatMetal: 0.3,
    tom: 1.1,
    crashT: 0.9,
    crush: 6,
  },
  industrial: {
    kick: { f0: 150, f1: 44, pT: 0.04, aT: 0.3, click: 0.6, drive: 5, len: 0.6 },
    snare: { tone: 180, toneAmt: 0.3, toneT: 0.05, noiseAmt: 0.9, noiseT: 0.2, hp: 700, lp: 6000, len: 0.5 },
    hatT: 0.05,
    hatHp: 5000,
    hatMetal: 1,
    tom: 0.8,
    crashT: 1.5,
    crush: 8,
  },
  orchestral: {
    kick: { f0: 80, f1: 46, pT: 0.05, aT: 0.55, click: 0.25, drive: 1, len: 1.4 },
    snare: { tone: 300, toneAmt: 0.25, toneT: 0.03, noiseAmt: 0.8, noiseT: 0.09, hp: 2200, lp: 9000, len: 0.3 },
    hatT: 0.06,
    hatHp: 7000,
    hatMetal: 0.3,
    tom: 0.7,
    crashT: 2.2,
  },
  horror: {
    kick: { f0: 70, f1: 30, pT: 0.09, aT: 0.7, click: 0.15, drive: 1.5, len: 2 },
    snare: { tone: 140, toneAmt: 0.3, toneT: 0.1, noiseAmt: 0.6, noiseT: 0.25, hp: 500, lp: 3500, len: 0.8 },
    hatT: 0.04,
    hatHp: 4500,
    hatMetal: 0.5,
    tom: 0.6,
    crashT: 2.5,
  },
  folk: {
    kick: { f0: 120, f1: 78, pT: 0.03, aT: 0.25, click: 0.4, drive: 1, len: 0.6 },
    snare: { tone: 320, toneAmt: 0.5, toneT: 0.05, noiseAmt: 0.5, noiseT: 0.07, hp: 1500, lp: 6000, len: 0.3 },
    hatT: 0.05,
    hatHp: 6000,
    hatMetal: 0.2,
    tom: 1,
    crashT: 1.2,
  },
};

/** How long each drum rings, in seconds. */
function drumLen(kit: KitDef, code: number): number {
  switch (code) {
    case DRUM.kick:
      return kit.kick.len;
    case DRUM.boom:
      return 2.2;
    case DRUM.snare:
      return kit.snare.len;
    case DRUM.clap:
      return 0.45;
    case DRUM.hat:
    case DRUM.pedalHat:
      return kit.hatT * 6;
    case DRUM.openHat:
      return 0.6;
    case DRUM.crash:
      return kit.crashT * 3.2;
    case DRUM.ride:
      return 1.2;
    case DRUM.tomLow:
    case DRUM.tomMid:
    case DRUM.tomHigh:
      return 0.9;
    case DRUM.metal:
      return 1.6;
    case DRUM.shaker:
      return 0.15;
    case DRUM.tambourine:
      return 0.4;
    case DRUM.rim:
      return 0.08;
    case DRUM.heartbeat:
      return 0.8;
    default:
      return 0.3;
  }
}

function drumKit(name: KitName): Instrument {
  const kit = KITS[name];
  return {
    stereo: false,
    length: (ev, _gate, sr) => sec(drumLen(kit, ev.p), sr),
    render(v, ev, _gate, n, sr, seed) {
      const vel = 0.25 + 0.75 * ev.v;
      switch (ev.p) {
        case DRUM.kick:
          kick(v, n, sr, kit.kick, vel, seed);
          break;
        case DRUM.boom:
          kick(v, n, sr, { f0: 95, f1: 32, pT: 0.12, aT: 0.65, click: 0.35, drive: 1.8, len: 0 }, vel, seed);
          {
            const m = Math.min(n, sec(0.6, sr));
            zero(v.a, m);
            addNoise(v.a, m, 0.3, seed + 1);
            for (let i = 0, k = Math.exp(-1 / (0.15 * sr)), e = 1; i < m; i++, e *= k) v.a[i] *= e;
            svf(v.a, v.L, m, sr, LP, 0.7, { f: 500, to: 80, toT: 0.4 }, true, vel);
          }
          fades(v.env, n, sr, 0.001, 0.4);
          applyEnv(v.L, v.env, n);
          break;
        case DRUM.snare:
          snare(v, n, sr, kit.snare, vel, seed);
          break;
        case DRUM.clap:
          clap(v, n, sr, 0.12, vel, seed);
          break;
        case DRUM.hat:
        case DRUM.pedalHat:
          metallic(v, n, sr, kit.hatT, kit.hatHp, kit.hatMetal, vel * (ev.p === DRUM.pedalHat ? 0.6 : 0.8), seed);
          break;
        case DRUM.openHat:
          metallic(v, n, sr, 0.18, kit.hatHp, kit.hatMetal, vel * 0.7, seed);
          break;
        case DRUM.crash:
          metallic(v, n, sr, kit.crashT, 3500, 1, vel * 0.75, seed);
          break;
        case DRUM.ride:
          metallic(v, n, sr, 0.45, 6000, 1.4, vel * 0.5, seed);
          break;
        case DRUM.tomLow:
          tom(v, n, sr, 85 * kit.tom, 0.35, vel, seed);
          break;
        case DRUM.tomMid:
          tom(v, n, sr, 118 * kit.tom, 0.3, vel, seed);
          break;
        case DRUM.tomHigh:
          tom(v, n, sr, 160 * kit.tom, 0.25, vel, seed);
          break;
        case DRUM.metal:
          metalHit(v, n, sr, 180 + rand(seed, 1) * 220, 0.5, vel * 0.8, seed);
          break;
        case DRUM.shaker:
          shaker(v, n, sr, 0.035, vel * 0.8, seed);
          break;
        case DRUM.tambourine:
          tambourine(v, n, sr, vel, seed);
          break;
        case DRUM.rim:
          tick(v, n, sr, 1700, vel, seed);
          break;
        case DRUM.heartbeat:
          heartbeat(v, n, sr, vel, seed);
          break;
        default:
          zero(v.L, n);
      }
      if (kit.crush) crush(v.L, n, kit.crush);
    },
  };
}

// ---------------------------------------------------------------------------
// Effects as instruments: risers, impacts, swells and textures

/** Noise swept upward through a band-pass over the held length (a build-up). */
const riser: Instrument = {
  stereo: true,
  lowRate: true,
  length: held(0.08),
  render(v, ev, gate, n, sr, seed) {
    const T = gate / sr;
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      addNoise(v.a, n, 0.8, seed + c * 101);
      zero(out, n);
      svf(v.a, out, n, sr, BP, 2.5, { f: 250, to: Math.min(7000, sr * 0.4), toT: T });
      for (let i = 0; i < n; i++) {
        const x = Math.min(1, i / gate);
        out[i] *= x * x;
      }
    }
    adsr(v.env, n, gate, sr, 0.01, 100, 1, 0.08);
    applyEnv(v.L, v.env, n, 0.9 * ev.v);
    applyEnv(v.R, v.env, n, 0.9 * ev.v);
  },
};

/** A deep hit: a falling sine and a burst of noise (section starts, bosses). */
const impact: Instrument = {
  stereo: false,
  lowRate: true,
  length: (_ev, _gate, sr) => sec(2.8, sr),
  render(v, ev, _gate, n, sr, seed) {
    kick(v, n, sr, { f0: 90, f1: 26, pT: 0.25, aT: 0.9, click: 0.3, drive: 1.6, len: 0 }, 1, seed);
    zero(v.a, n);
    addNoise(v.a, n, 0.5, seed + 9);
    const k = Math.exp(-1 / (0.35 * sr));
    let e = 1;
    for (let i = 0; i < n; i++) {
      v.a[i] *= e;
      e *= k;
    }
    svf(v.a, v.L, n, sr, LP, 0.7, { f: 1200, to: 150, toT: 0.8 }, true, 0.8);
    fades(v.env, n, sr, 0.001, 0.6);
    applyEnv(v.L, v.env, n, 0.8 * ev.v);
  },
};

/** A backwards-sounding swell of filtered noise that ends sharply on the next beat. */
const swell: Instrument = {
  stereo: true,
  lowRate: true,
  length: held(0.03),
  render(v, ev, gate, n, sr, seed) {
    const T = gate / sr;
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      addNoise(v.a, n, 0.7, seed + c * 31);
      if (ev.p > 0) {
        const f = midiToFreq(ev.p);
        addOsc(v.a, n, sr, SAW, f * cents(c ? 7 : -7), 0.25, 0);
        addOsc(v.a, n, sr, SAW, f * 1.06, 0.12, 0.5);
      }
      zero(out, n);
      svf(v.a, out, n, sr, LP, 1.2, { f: 200, to: 4500, toT: T });
      for (let i = 0; i < n; i++) {
        const x = Math.min(1, i / gate);
        out[i] *= x * x * x;
      }
    }
    adsr(v.env, n, gate, sr, 0.01, 100, 1, 0.03);
    applyEnv(v.L, v.env, n, 0.8 * ev.v);
    applyEnv(v.R, v.env, n, 0.8 * ev.v);
  },
};

/** Wind: noise through slowly wandering band-pass filters. */
const wind: Instrument = {
  stereo: true,
  lowRate: true,
  length: held(2.5),
  render(v, ev, gate, n, sr, seed) {
    adsr(v.env, n, gate, sr, Math.min(2.5, gate / sr / 2), 1, 1, 2.5);
    const centre = ev.p > 0 ? midiToFreq(ev.p) : 500;
    for (let c = 0; c < 2; c++) {
      const out = c === 0 ? v.L : v.R;
      zero(v.a, n);
      addNoise(v.a, n, 1, seed + c * 13);
      zero(out, n);
      svf(v.a, out, n, sr, BP, 3, { f: centre, lfo: 1.1, lfoRate: 0.07 + rand(seed, c) * 0.05, lfoPhase: rand(seed, c + 3) }, true, 0.7);
      svf(v.a, out, n, sr, BP, 5, { f: centre * 2.3, lfo: 0.8, lfoRate: 0.11 + rand(seed, c + 6) * 0.05, lfoPhase: rand(seed, c + 8) }, true, 0.3);
      applyEnv(out, v.env, n, 0.8 * ev.v);
    }
  },
};

/** Noise fed into a tuned feedback comb: a metallic, singing howl. */
const resonator: Instrument = {
  stereo: false,
  lowRate: true,
  length: held(2.5),
  render(v, ev, gate, n, sr, seed) {
    const f = midiToFreq(ev.p);
    zero(v.a, n);
    addNoise(v.a, n, 0.08, seed);
    onePole(v.a, n, sr, 1800);
    const D = Math.max(2, Math.round(sr / f));
    const line = new Float32Array(D);
    let idx = 0;
    let lp = 0;
    const fb = 0.985;
    const out = v.L;
    for (let i = 0; i < n; i++) {
      const y = line[idx];
      lp += 0.45 * (y - lp);
      const w = v.a[i] + fb * lp;
      line[idx] = w;
      idx++;
      if (idx === D) idx = 0;
      out[i] = y;
    }
    onePoleHp(out, n, sr, 120);
    adsr(v.env, n, gate, sr, Math.min(1.5, gate / sr / 2), 1, 1, 2.5);
    applyEnv(out, v.env, n, 0.5 * ev.v);
  },
};

// ---------------------------------------------------------------------------

export const INSTRUMENTS: Record<InstrumentId, Instrument> = {
  'pad-warm': pad({ wave: SAW, detune: 0.12, cutoff: 1300, q: 0.8, a: 0.8, r: 1.6, lfo: 0.09, level: 0.5 }),
  'pad-dark': pad({ wave: SAW, detune: 0.09, cutoff: 520, q: 1.2, a: 1.4, r: 2.2, lfo: 0.06, sub: 0.25, level: 0.62 }),
  'pad-glass': pad({ wave: PULSE, pw: 0.3, detune: 0.1, cutoff: 2600, q: 0.9, a: 0.45, r: 1.8, lfo: 0.12, level: 0.4 }),
  strings,
  choir,
  drone,
  organ,
  keys,
  bell,
  'music-box': musicBox,
  harp: plucked(3.2, 0.75, 0.75, 0),
  lute: plucked(1.6, 0.45, 0.85, 0.5),
  flute,
  brass,
  'lead-saw': leadSaw,
  'lead-square': leadSquare,
  guitar,
  'guitar-lead': guitarLead,
  'bass-sub': bassSub,
  'bass-synth': bassSynth,
  'bass-pulse': bassPulse,
  'bass-dist': bassDist,
  'bass-pluck': bassPluck,
  'arp-pluck': arpPluck,
  'arp-square': arpSquare,
  timpani,
  'kit-rock': drumKit('rock'),
  'kit-electro': drumKit('electro'),
  'kit-tracker': drumKit('tracker'),
  'kit-industrial': drumKit('industrial'),
  'kit-orchestral': drumKit('orchestral'),
  'kit-horror': drumKit('horror'),
  'kit-folk': drumKit('folk'),
  riser,
  impact,
  swell,
  wind,
  resonator,
};

export const INSTRUMENT_NAMES: Record<InstrumentId, string> = {
  'pad-warm': 'Warm pad',
  'pad-dark': 'Dark pad',
  'pad-glass': 'Glass pad',
  strings: 'Synth strings',
  choir: 'Synth choir',
  drone: 'Drone',
  organ: 'Organ',
  keys: 'Electric piano',
  bell: 'Bell',
  'music-box': 'Music box',
  harp: 'Harp',
  lute: 'Lute',
  flute: 'Flute',
  brass: 'Synth brass',
  'lead-saw': 'Saw lead',
  'lead-square': 'Square lead (chiptune)',
  guitar: 'Synth guitar (power chords)',
  'guitar-lead': 'Synth guitar lead',
  'bass-sub': 'Sub bass',
  'bass-synth': 'Synth bass',
  'bass-pulse': 'Pulse bass (chiptune)',
  'bass-dist': 'Distorted bass',
  'bass-pluck': 'Plucked bass',
  'arp-pluck': 'Pluck synth',
  'arp-square': 'Square arpeggio (chiptune)',
  timpani: 'Timpani',
  'kit-rock': 'Rock drums',
  'kit-electro': 'Electronic drums',
  'kit-tracker': 'Tracker drums (8-bit)',
  'kit-industrial': 'Industrial drums',
  'kit-orchestral': 'Orchestral percussion',
  'kit-horror': 'Horror percussion',
  'kit-folk': 'Folk percussion',
  riser: 'Riser',
  impact: 'Impact',
  swell: 'Reverse swell',
  wind: 'Wind',
  resonator: 'Metal resonator',
};
