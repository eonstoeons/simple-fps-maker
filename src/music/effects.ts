/**
 * Effects for the whole mix: echo, reverb, and the master bus (DC filter,
 * gentle compressor, loudness, limiter).
 *
 * Seamless loops: with `loop` on, every effect treats the track as a circle.
 * Echo and reverb tails that run past the end are added back onto the start,
 * and the compressor and limiter are "warmed up" on the end of the track
 * before they process the start, so the join sounds like any other moment.
 */

const TAU = Math.PI * 2;

/**
 * Ping-pong echo. Reads the mono `send`, adds echoes into L/R (and a little
 * into `revSend`, so echoes get reverb too).
 */
export function pingPong(
  send: Float32Array,
  L: Float32Array,
  R: Float32Array,
  revSend: Float32Array | null,
  n: number,
  sr: number,
  delaySeconds: number,
  feedback: number,
  mix: number,
  loop: boolean,
): void {
  const D = Math.max(1, Math.round(delaySeconds * sr));
  const fb = Math.min(0.85, Math.max(0, feedback));
  // Run until the echoes have died away (−60 dB), at most 10 s.
  const repeats = fb > 0.001 ? Math.log(0.001) / Math.log(fb) : 1;
  const tail = Math.min(Math.round(10 * sr), Math.round(2 * D * (repeats + 1)));
  const total = n + (loop ? tail : 0);
  const dl = new Float32Array(D);
  const dr = new Float32Array(D);
  const damp = 1 - Math.exp((-TAU * 4500) / sr);
  let lp = 0;
  let idx = 0;
  const fadeFrom = total - Math.round(tail * 0.2);
  for (let i = 0; i < total; i++) {
    const x = i < n ? send[i] : 0;
    const yl = dl[idx];
    const yr = dr[idx];
    lp += damp * (yr - lp);
    dl[idx] = x + fb * lp;
    dr[idx] = yl;
    idx++;
    if (idx === D) idx = 0;
    let g = mix;
    if (loop && i > fadeFrom) g *= (total - i) / (total - fadeFrom);
    const j = i < n ? i : (i - n) % n;
    L[j] += g * yl;
    R[j] += g * yr;
    if (revSend) revSend[j] += 0.3 * g * (yl + yr);
  }
}

/** Base delay-line lengths (samples at 44.1 kHz) for the reverb's 8 lines. */
const FDN_LEN = [1123, 1327, 1523, 1801, 2063, 2333, 2621, 2903];
const DIFFUSE_LEN = [142, 107, 379, 277];

/**
 * Reverb: a feedback delay network (8 lines mixed by a Hadamard matrix) after
 * four diffusing all-passes. Runs at half rate above 30 kHz (the tail is dark
 * anyway), which halves its cost. Process it in chunks with `process`, so a
 * long render can pause between chunks.
 *
 * `size` 0 … 1 (room to hall), `rt60` seconds to fade by 60 dB, `damp` 0 … 1
 * (bright to dark), `mix` output level.
 */
export class Reverb {
  /** Internal samples to process in all (the track plus its tail when looping). */
  readonly total: number;
  private readonly ds: number;
  private readonly lens: number[];
  private readonly lines: Float32Array[];
  private readonly pos = new Int32Array(8);
  private readonly gains: Float32Array;
  private readonly lpState = new Float32Array(8);
  private readonly dampA: number;
  private readonly diff: Float32Array[];
  private readonly dpos = new Int32Array(4);
  private readonly pre: Float32Array;
  private ppos = 0;
  private readonly totalFull: number;
  private readonly fadeFrom: number;
  private readonly outGain: number;
  private readonly v = new Float32Array(8);
  private prevL = 0;
  private prevR = 0;
  private readonly n: number;
  private readonly loop: boolean;

  constructor(n: number, sr: number, size: number, rt60: number, damp: number, mix: number, loop: boolean) {
    this.n = n;
    this.loop = loop;
    const ds = (this.ds = sr > 30000 ? 2 : 1);
    const rate = sr / ds;
    const scale = (rate / 44100) * (0.45 + 0.9 * size);
    this.lens = FDN_LEN.map((l) => Math.max(8, Math.round(l * scale)));
    this.lines = this.lens.map((l) => new Float32Array(l));
    this.gains = new Float32Array(this.lens.map((l) => Math.pow(10, (-3 * l) / (rt60 * rate))));
    this.dampA = 1 - Math.exp((-TAU * (9500 - 7500 * damp)) / rate);
    this.diff = DIFFUSE_LEN.map((l) => new Float32Array(Math.max(4, Math.round((l * rate) / 44100))));
    this.pre = new Float32Array(Math.max(1, Math.round(0.018 * rate)));
    const tailFull = Math.min(Math.round(rt60 * 1.1 * sr), Math.round(12 * sr));
    this.totalFull = n + (loop ? tailFull : 0);
    this.total = Math.ceil(this.totalFull / ds);
    this.fadeFrom = this.total - Math.round((tailFull / ds) * 0.15);
    this.outGain = mix * 0.35;
  }

  /** Process internal samples [from, to): read `send`, add the reverb into L/R. */
  process(send: Float32Array, L: Float32Array, R: Float32Array, from: number, to: number): void {
    const { ds, n, lines, lens, pos, gains, lpState, dampA, diff, dpos, pre, v, loop, total, fadeFrom, outGain, totalFull } = this;
    let { ppos, prevL, prevR } = this;
    const end = Math.min(to, total);
    for (let i = from; i < end; i++) {
      // Input (averaged down to the internal rate).
      let x = 0;
      for (let k = 0; k < ds; k++) {
        const j = i * ds + k;
        if (j < n) x += send[j];
      }
      x /= ds;
      // Pre-delay.
      const xd = pre[ppos];
      pre[ppos] = x;
      if (++ppos === pre.length) ppos = 0;
      // Diffusion.
      let d = xd;
      for (let k = 0; k < 4; k++) {
        const buf = diff[k];
        const p = dpos[k];
        const z = buf[p];
        const w = d + 0.62 * z;
        buf[p] = w;
        d = z - 0.62 * w;
        dpos[k] = p + 1 === buf.length ? 0 : p + 1;
      }
      // Read the lines, damp them.
      for (let k = 0; k < 8; k++) {
        const y = lines[k][pos[k]];
        lpState[k] += dampA * (y - lpState[k]);
        v[k] = lpState[k] * gains[k];
      }
      const outL = v[0] - v[2] + v[4] - v[6];
      const outR = v[1] - v[3] + v[5] - v[7];
      // Hadamard mix (fast Walsh-Hadamard, scaled to keep energy), fed back with the input.
      const a0 = v[0] + v[1];
      const a1 = v[0] - v[1];
      const a2 = v[2] + v[3];
      const a3 = v[2] - v[3];
      const a4 = v[4] + v[5];
      const a5 = v[4] - v[5];
      const a6 = v[6] + v[7];
      const a7 = v[6] - v[7];
      const b0 = a0 + a2;
      const b2 = a0 - a2;
      const b1 = a1 + a3;
      const b3 = a1 - a3;
      const b4 = a4 + a6;
      const b6 = a4 - a6;
      const b5 = a5 + a7;
      const b7 = a5 - a7;
      const s = 0.35355339;
      v[0] = (b0 + b4) * s + d;
      v[4] = (b0 - b4) * s + d;
      v[1] = (b1 + b5) * s - d;
      v[5] = (b1 - b5) * s - d;
      v[2] = (b2 + b6) * s + d;
      v[6] = (b2 - b6) * s + d;
      v[3] = (b3 + b7) * s - d;
      v[7] = (b3 - b7) * s - d;
      for (let k = 0; k < 8; k++) {
        const p = pos[k];
        lines[k][p] = v[k];
        pos[k] = p + 1 === lens[k] ? 0 : p + 1;
      }
      let g = outGain;
      if (loop && i > fadeFrom) g *= (total - i) / (total - fadeFrom);
      const yl = outL * g;
      const yr = outR * g;
      // Back up to the full rate (linear in-between for half rate).
      for (let k = 0; k < ds; k++) {
        const j = i * ds + k;
        if (j >= totalFull) break;
        const t = (k + 1) / ds;
        const ol = prevL + (yl - prevL) * t;
        const or = prevR + (yr - prevR) * t;
        if (j < n) {
          L[j] += ol;
          R[j] += or;
        } else if (loop) {
          const w = (j - n) % n;
          L[w] += ol;
          R[w] += or;
        }
      }
      prevL = yl;
      prevR = yr;
    }
    this.ppos = ppos;
    this.prevL = prevL;
    this.prevR = prevR;
  }
}

// ---------------------------------------------------------------------------
// Master bus

/** RMS of both channels together (linear). */
export function rmsOf(L: Float32Array, R: Float32Array, n = L.length): number {
  let s = 0;
  for (let i = 0; i < n; i++) s += L[i] * L[i] + R[i] * R[i];
  return Math.sqrt(s / Math.max(1, 2 * n));
}

export function peakOf(L: Float32Array, R: Float32Array, n = L.length): number {
  let p = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(L[i]);
    const b = Math.abs(R[i]);
    if (a > p) p = a;
    if (b > p) p = b;
  }
  return p;
}

export const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
export const fromDb = (db: number) => Math.pow(10, db / 20);

/** Remove DC (a 1-pole high-pass around 15 Hz). Warmed up on the end of the track when looping. */
export function dcBlock(buf: Float32Array, n: number, sr: number, loop: boolean): void {
  const a = Math.exp((-TAU * 15) / sr);
  let x1 = 0;
  let y1 = 0;
  if (loop) {
    for (let i = Math.max(0, n - Math.round(sr)); i < n; i++) {
      const x = buf[i];
      y1 = x - x1 + a * y1;
      x1 = x;
    }
  }
  for (let i = 0; i < n; i++) {
    const x = buf[i];
    y1 = x - x1 + a * y1;
    x1 = x;
    buf[i] = y1;
  }
}

/** A gentle stereo-linked compressor (soft knee), working on blocks of 64 samples. */
export function compress(L: Float32Array, R: Float32Array, n: number, sr: number, thresholdDb: number, ratio: number, loop: boolean): void {
  const B = 64;
  const nb = Math.ceil(n / B);
  const gains = new Float32Array(nb + 1);
  const att = Math.exp(-B / (0.012 * sr));
  const rel = Math.exp(-B / (0.25 * sr));
  const knee = 6;
  const slope = 1 - 1 / ratio;
  let env = thresholdDb - 20;
  const level = (b: number) => {
    const i0 = b * B;
    const i1 = Math.min(n, i0 + B);
    let p = 0;
    for (let i = i0; i < i1; i++) p += L[i] * L[i] + R[i] * R[i];
    return 10 * Math.log10(p / (2 * (i1 - i0)) + 1e-12);
  };
  if (loop) {
    for (let b = Math.max(0, nb - Math.ceil(sr / B)); b < nb; b++) {
      const lvl = level(b);
      env = lvl + (env - lvl) * (lvl > env ? att : rel);
    }
  }
  for (let b = 0; b < nb; b++) {
    const lvl = level(b);
    env = lvl + (env - lvl) * (lvl > env ? att : rel);
    const over = env - thresholdDb;
    let gr = 0;
    if (over >= knee / 2) gr = over * slope;
    else if (over > -knee / 2) gr = ((over + knee / 2) * (over + knee / 2) * slope) / (2 * knee);
    gains[b] = fromDb(-gr);
  }
  gains[nb] = loop ? gains[0] : gains[nb - 1];
  for (let b = 0; b < nb; b++) {
    const i0 = b * B;
    const i1 = Math.min(n, i0 + B);
    const g0 = gains[b];
    const dg = (gains[b + 1] - g0) / B;
    for (let i = i0; i < i1; i++) {
      const g = g0 + dg * (i - i0);
      L[i] *= g;
      R[i] *= g;
    }
  }
}

/**
 * Look-ahead peak limiter: the gain starts falling a few milliseconds before a
 * peak, so peaks never pass `ceiling` and nothing clicks. `a`, `b` are
 * scratch arrays at least n long.
 */
export function limit(L: Float32Array, R: Float32Array, n: number, sr: number, ceiling: number, loop: boolean, a: Float32Array, b: Float32Array): void {
  const w = Math.max(2, Math.round(0.004 * sr));
  // The gain each sample needs on its own.
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    a[i] = p > ceiling ? ceiling / p : 1;
  }
  // b[i] = the smallest need over [i, i + w): a sliding minimum (monotonic queue).
  let cap = 4;
  while (cap < w + 2) cap *= 2;
  const mask = cap - 1;
  const q = new Int32Array(cap);
  const qv = new Float32Array(cap);
  let head = 0;
  let size = 0;
  for (let j = 0; j < n + w - 1; j++) {
    const val = j < n ? a[j] : loop ? a[j % n] : 1;
    while (size > 0 && qv[(head + size - 1) & mask] >= val) size--;
    const slot = (head + size) & mask;
    q[slot] = j;
    qv[slot] = val;
    size++;
    const start = j - w + 1;
    if (start >= 0) {
      while (q[head] < start) {
        head = (head + 1) & mask;
        size--;
      }
      b[start] = qv[head];
    }
  }
  // Smooth it: average over the w samples before, so the gain glides down in time.
  let sum = 0;
  for (let k = 0; k < w; k++) {
    const j = -k;
    sum += j >= 0 ? b[j] : loop ? b[n + j] : 1;
  }
  for (let i = 0; i < n; i++) {
    a[i] = sum / w;
    const out = i - w + 1;
    sum -= out >= 0 ? b[out] : loop ? b[n + out] : 1;
    sum += i + 1 < n ? b[i + 1] : loop ? b[(i + 1) % n] : 1;
  }
  // Release: the gain climbs back slowly.
  const rel = 1 - Math.exp(-1 / (0.12 * sr));
  let g = 1;
  if (loop) for (let i = Math.max(0, n - Math.round(sr)); i < n; i++) g = Math.min(a[i], g + (1 - g) * rel);
  for (let i = 0; i < n; i++) {
    g = Math.min(a[i], g + (1 - g) * rel);
    L[i] *= g;
    R[i] *= g;
  }
}

/**
 * The master bus: remove DC, compress gently, set the loudness to `targetDb`
 * (RMS, dBFS), then limit peaks to `ceiling`.
 */
export function master(
  L: Float32Array,
  R: Float32Array,
  n: number,
  sr: number,
  targetDb: number,
  ceiling: number,
  loop: boolean,
  a: Float32Array,
  b: Float32Array,
): void {
  dcBlock(L, n, sr, loop);
  dcBlock(R, n, sr, loop);
  const before = rmsOf(L, R, n);
  if (before < 1e-7) return;
  compress(L, R, n, sr, toDb(before) + 4, 2.2, loop);
  for (let pass = 0; pass < 3; pass++) {
    const rms = rmsOf(L, R, n);
    const diff = targetDb - toDb(rms);
    if (pass > 0 && Math.abs(diff) < 0.4) break;
    const g = fromDb(pass === 0 ? diff : Math.min(diff, 4));
    for (let i = 0; i < n; i++) {
      L[i] *= g;
      R[i] *= g;
    }
    limit(L, R, n, sr, ceiling, loop, a, b);
  }
  // Safety: never past ±0.95.
  for (let i = 0; i < n; i++) {
    if (L[i] > 0.95) L[i] = 0.95;
    else if (L[i] < -0.95) L[i] = -0.95;
    if (R[i] > 0.95) R[i] = 0.95;
    else if (R[i] < -0.95) R[i] = -0.95;
  }
}
