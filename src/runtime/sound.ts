/**
 * Sound effects, made in code with the browser's audio engine (no recorded
 * files): filtered noise for shots and blasts, short tones for pickups. Every
 * sound here is original to this project.
 *
 * Two layers:
 * - `Sounds`: the game's own sounds (`SoundId`, which creators can replace
 *   with recordings), exactly as they always were.
 * - The sound library: weapon families for weapon packs (`playWeapon`,
 *   `WEAPON_SOUNDS`), and presets for footsteps by surface, weapon handling,
 *   doors and objects, the player, horror and the environment (`playSound`,
 *   `SOUND_PRESETS`). Creature voices are in voices.ts, ambience loops in
 *   ambience.ts. Every sound varies a little each time it plays.
 *
 * All of it plays on any BaseAudioContext, so tests render it offline.
 */
import { isSoundId, type SoundId } from '../project/media';
import LEVELS from './sound-levels.json';
import { soundPresetId } from '../assets/renamed';

export type { EnemySound, SoundId } from '../project/media';

/** Where a sound comes from: quieter further away, and to the left or right. */
export interface SoundPlace {
  /** 0 … 1. */
  vol: number;
  /** −1 (left) … 1 (right). */
  pan: number;
  /** How the place around the listener colours it (envaudio.ts). Absent: dry, exactly as before. */
  env?: PlaceEnv;
}

/** One of a sound's own reflections: seconds after it, level (of the sound's input), side, damping (Hz). */
export interface EnvTap {
  delay: number;
  gain: number;
  pan: number;
  hz: number;
}

/** A sound's share of the environment: its kind, how muffled, and how much goes to the room's reverb, reflections and echoes. */
export interface PlaceEnv {
  /** Its kind (SoundCategory), for voice limits. */
  category: string;
  /** The player's own sound: the dry sound goes straight out, unpanned, as before. */
  near?: boolean;
  /** Low-pass on the dry sound (Hz): air over distance, walls, behind the listener. */
  lowpass?: number;
  /** Send levels (of the sound's input) to the shared reverb, the listener's early reflections, the echoes. */
  reverb: number;
  early: number;
  echo: number;
  /** Its own reflections (a sound elsewhere in the room). */
  taps?: readonly EnvTap[];
  /** Playback rate (Doppler, the creator's pitch variation), where the sound can take it. */
  rate?: number;
}

/** The shared environment chain a Sounds sends into (envaudio.ts EnvChain). */
export interface EnvSink {
  readonly reverbIn: AudioNode;
  readonly earlyIn: AudioNode;
  readonly echoIn: AudioNode;
  readonly tapsIn: AudioNode;
  /** A sound started: its input (faded when too many of its kind ring at once) and how long it lasts. */
  voice(category: string, input: GainNode, seconds: number): void;
}

// ------------------------------------------------------------ building blocks

/** A source of random numbers 0 … 1 (Math.random, or `seeded` for repeatable renders). */
export type Rand = () => number;

/** Repeatable random numbers from a seed (mulberry32). */
export function seeded(seed: number): Rand {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type NoiseColor = 'white' | 'pink' | 'brown';

/** Seconds of each noise buffer: long enough that a loop is never heard repeating. */
const NOISE_SECONDS = 4;
const noiseCache = new WeakMap<BaseAudioContext, Record<NoiseColor, AudioBuffer>>();

/** White, pink and brown noise for a context (made once, seamless when looped). */
export function noiseBuffers(ctx: BaseAudioContext): Record<NoiseColor, AudioBuffer> {
  const had = noiseCache.get(ctx);
  if (had) return had;
  const sr = ctx.sampleRate;
  const n = Math.round(sr * NOISE_SECONDS);
  const fade = Math.round(sr * 0.05);
  const make = (gen: () => number, rms: number): AudioBuffer => {
    const raw = new Float32Array(n + fade);
    for (let i = 0; i < raw.length; i++) raw[i] = gen();
    // Crossfade the extra tail into the start, so the loop join is seamless.
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      raw[i] = raw[i] * Math.sqrt(w) + raw[n + i] * Math.sqrt(1 - w);
    }
    let s = 0;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += raw[i];
    mean /= n;
    for (let i = 0; i < n; i++) s += (raw[i] - mean) ** 2;
    const k = rms / Math.sqrt(s / n || 1);
    const b = ctx.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.max(-1, Math.min(1, (raw[i] - mean) * k));
    return b;
  };
  const r = seeded(0x5f3759df);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  const out = {
    white: make(() => r() * 2 - 1, 0.577),
    pink: make(() => {
      const w = r() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      return b0 + b1 + b2 + w * 0.1848;
    }, 0.3),
    brown: make(() => {
      brown = (brown + 0.02 * (r() * 2 - 1)) / 1.02;
      return brown;
    }, 0.3),
  };
  noiseCache.set(ctx, out);
  return out;
}

const shaperCache = new WeakMap<BaseAudioContext, Map<number, Float32Array<ArrayBuffer>>>();

/** A soft-clipping curve (tanh), scaled so a full-scale input stays full scale. */
function softClip(ctx: BaseAudioContext, drive: number): Float32Array<ArrayBuffer> {
  let m = shaperCache.get(ctx);
  if (!m) shaperCache.set(ctx, (m = new Map()));
  const k = Math.round(drive * 10) / 10;
  let c = m.get(k);
  if (!c) {
    c = new Float32Array(1025);
    const norm = Math.tanh(k);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / norm;
    }
    m.set(k, c);
  }
  return c;
}

const limitCache = new WeakMap<BaseAudioContext, Float32Array<ArrayBuffer>>();
/** The safety limiter's curve, for input scaled by 1/4: straight up to 1.2, then a soft knee that never passes 1.9. */
function limitCurve(ctx: BaseAudioContext): Float32Array<ArrayBuffer> {
  let c = limitCache.get(ctx);
  if (!c) {
    c = new Float32Array(4097);
    for (let i = 0; i < c.length; i++) {
      const u = ((i / (c.length - 1)) * 2 - 1) * 4;
      const a = Math.abs(u);
      c[i] = Math.sign(u) * (a <= 1.2 ? a : 1.2 + 0.7 * Math.tanh((a - 1.2) / 0.7));
    }
    limitCache.set(ctx, c);
  }
  return c;
}

/** Set a frequency (or any positive value) to glide through `points`, spread evenly over `len`. */
function glide(p: AudioParam, at: number, len: number, points: readonly number[], lin = false): void {
  p.setValueAtTime(points[0], at);
  for (let i = 1; i < points.length; i++) {
    const t = at + (len * i) / (points.length - 1);
    if (lin) p.linearRampToValueAtTime(points[i], t);
    else p.exponentialRampToValueAtTime(Math.max(1e-4, points[i]), t);
  }
}

export interface NoiseOpts {
  len: number;
  vol: number;
  /** Filter frequency, or several to glide through. Left out: no filter. */
  f?: number | readonly number[];
  type?: BiquadFilterType;
  q?: number;
  /** Attack and hold, seconds (then it decays to silence by `len`). */
  a?: number;
  hold?: number;
  /** A straight fade-out instead of a natural (exponential) decay. */
  lin?: boolean;
  color?: NoiseColor;
  /** Playback speed of the noise (lower is darker and grainier). */
  rate?: number;
  pan?: number;
  /** Tremble: amplitude wobble [rate Hz, depth 0 … 1]. */
  am?: readonly [number, number];
  to?: AudioNode;
}

export interface ToneOpts {
  len: number;
  vol: number;
  /** Frequency, or several to glide through. */
  f: number | readonly number[];
  wave?: OscillatorType;
  a?: number;
  hold?: number;
  lin?: boolean;
  /** Vibrato [rate Hz, depth as a fraction of the pitch]. */
  vib?: readonly [number, number];
  /** Tremble: amplitude wobble [rate Hz, depth 0 … 1]. */
  am?: readonly [number, number];
  pan?: number;
  to?: AudioNode;
}

/** A formant: [frequency, gain, Q]. */
export type Formant = readonly [number, number, number?];

export interface VoxOpts {
  len: number;
  vol: number;
  /** The pitch, or several to glide through (Hz). */
  f: number | readonly number[];
  /** The mouth: formant filters the buzz goes through. */
  form: readonly Formant[];
  /** Where the formants have moved to by the end (same order), for a changing vowel. */
  form2?: readonly number[];
  wave?: OscillatorType;
  a?: number;
  /** Seconds held at full before the decay. Default: 60% of the length. */
  hold?: number;
  vib?: readonly [number, number];
  /** Roughness: a fast amplitude flutter [rate Hz, depth 0 … 1] (growls, croaks, fry). */
  rough?: readonly [number, number];
  /** Breath noise through the same mouth, 0 … 1+. */
  breath?: number;
  /** Distortion (tanh drive), for harsh roars. */
  drive?: number;
  /** A sine one octave down, for weight. */
  sub?: number;
  /** A random slow pitch wander, as a fraction (a living voice is never steady). */
  wander?: number;
  pan?: number;
  to?: AudioNode;
}

/**
 * Building blocks for made-in-code sounds on any audio context: filtered
 * noise, tones, formant voices, metal rings, thumps and clicks. `pitch`
 * multiplies every frequency and `stretch` every length (creature size, a
 * weapon variant); `rng` drives every random choice (seed it to repeat).
 */
export class Fx {
  pitch = 1;
  stretch = 1;
  readonly noiseBuf: Record<NoiseColor, AudioBuffer>;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly dest: AudioNode,
    readonly rng: Rand = Math.random,
  ) {
    this.noiseBuf = noiseBuffers(ctx);
  }

  /** The same, but into another destination. */
  into(dest: AudioNode): Fx {
    const f = new Fx(this.ctx, dest, this.rng);
    f.pitch = this.pitch;
    f.stretch = this.stretch;
    return f;
  }

  /** A random number a … b. */
  r(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  /** `x`, varied by up to ± `amt` (a fraction). */
  v(x: number, amt = 0.06): number {
    return x * (1 + (this.rng() * 2 - 1) * amt);
  }

  pick<T>(xs: readonly T[]): T {
    return xs[Math.min(xs.length - 1, Math.floor(this.rng() * xs.length))];
  }

  chance(p: number): boolean {
    return this.rng() < p;
  }

  /** A frequency at this pitch (kept below Nyquist). */
  hz(f: number): number {
    return Math.max(1, Math.min(f * this.pitch, this.ctx.sampleRate * 0.45));
  }

  /** A length at this stretch. */
  s(t: number): number {
    return t * this.stretch;
  }

  /** A bus that soft-clips (`drive`) and scales (`vol`) everything sent into it. */
  bus(drive = 0, vol = 1, pan = 0): Fx {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    let head: AudioNode = g;
    if (drive > 0) {
      const sh = this.ctx.createWaveShaper();
      sh.curve = softClip(this.ctx, drive);
      g.connect(sh);
      head = sh;
    }
    this.exit(head, pan);
    return this.into(g);
  }

  /**
   * A safety limiter on the way out: it leaves everything below 1.2 alone and
   * rounds off the rare peaks above, so a sound never passes 1.9 (0.95 after
   * the effects output halves it).
   */
  limit(): Fx {
    const g = this.ctx.createGain();
    g.gain.value = 0.25;
    const sh = this.ctx.createWaveShaper();
    sh.curve = limitCurve(this.ctx);
    g.connect(sh).connect(this.dest);
    return this.into(g);
  }

  /** Send a node out (panned if asked). */
  exit(node: AudioNode, pan = 0, to: AudioNode = this.dest): void {
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p).connect(to);
    } else node.connect(to);
  }

  /** A gain shaped as an envelope: up to `vol` over `a`, held for `hold`, then down to silence by `len`. */
  env(at: number, len: number, vol: number, a = 0.003, hold = 0, lin = false): GainNode {
    const g = this.ctx.createGain();
    const p = g.gain;
    const A = Math.max(0.0005, Math.min(a, len * 0.9));
    const H = Math.max(0, Math.min(hold, len - A - 0.005));
    p.setValueAtTime(0, at);
    p.linearRampToValueAtTime(vol, at + A);
    if (H > 0) p.setValueAtTime(vol, at + A + H);
    if (lin) p.linearRampToValueAtTime(0, at + len);
    else {
      p.exponentialRampToValueAtTime(vol * 0.001, at + len);
      p.setValueAtTime(0, at + len + 0.001);
    }
    return g;
  }

  /** A tremble before a gain: returns the node to feed (it wobbles by `depth` 0 … 1 at `rate` Hz). */
  private trem(g: GainNode, at: number, end: number, rate: number, depth: number): GainNode {
    const am = this.ctx.createGain();
    am.gain.value = 1 - depth / 2;
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = rate;
    const d = this.ctx.createGain();
    d.gain.value = depth / 2;
    lfo.connect(d).connect(am.gain);
    lfo.start(at);
    lfo.stop(end);
    am.connect(g);
    return am;
  }

  /** Filtered noise: hiss, whoosh, rumble, crack. */
  noise(at: number, o: NoiseOpts): void {
    if (o.vol <= 0 || o.len <= 0) return;
    const { ctx } = this;
    const L = this.s(o.len);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf[o.color ?? 'white'];
    src.loop = true;
    src.playbackRate.value = (o.rate ?? 1) * this.r(0.94, 1.06);
    let node: AudioNode = src;
    if (o.f !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = o.type ?? 'bandpass';
      f.Q.value = o.q ?? 0.8;
      const pts = (typeof o.f === 'number' ? [o.f] : o.f).map((x) => this.hz(x));
      glide(f.frequency, at, L, pts);
      src.connect(f);
      node = f;
    }
    const g = this.env(at, L, o.vol, this.s(o.a ?? 0.002), this.s(o.hold ?? 0), o.lin);
    node.connect(o.am ? this.trem(g, at, at + L + 0.03, o.am[0], o.am[1]) : g);
    this.exit(g, o.pan, o.to);
    src.start(at, this.r(0, NOISE_SECONDS - 0.1));
    src.stop(at + L + 0.03);
  }

  /** An oscillator: beeps, thumps, whines, chirps. */
  tone(at: number, o: ToneOpts): void {
    if (o.vol <= 0 || o.len <= 0) return;
    const { ctx } = this;
    const L = this.s(o.len);
    const osc = ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    const pts = (typeof o.f === 'number' ? [o.f] : o.f).map((x) => this.hz(x));
    glide(osc.frequency, at, L, pts);
    const end = at + L + 0.03;
    if (o.vib) this.vibrato(osc, at, end, o.vib[0], pts[0] * o.vib[1]);
    const g = this.env(at, L, o.vol, this.s(o.a ?? 0.002), this.s(o.hold ?? 0), o.lin);
    osc.connect(o.am ? this.trem(g, at, end, o.am[0], o.am[1]) : g);
    this.exit(g, o.pan, o.to);
    osc.start(at);
    osc.stop(end);
  }

  private vibrato(osc: OscillatorNode, at: number, end: number, rate: number, depthHz: number, wave: OscillatorType = 'sine'): void {
    const lfo = this.ctx.createOscillator();
    lfo.type = wave;
    lfo.frequency.value = rate;
    const d = this.ctx.createGain();
    d.gain.value = depthHz;
    lfo.connect(d).connect(osc.frequency);
    lfo.start(at);
    lfo.stop(end);
  }

  /** A voice: a buzz through formant filters (a mouth), with breath, roughness and wobble. */
  vox(at: number, o: VoxOpts): void {
    if (o.vol <= 0 || o.len <= 0) return;
    const { ctx } = this;
    const L = this.s(o.len);
    const end = at + L + 0.04;
    const pts = (typeof o.f === 'number' ? [o.f] : o.f).map((x) => this.hz(x));
    const osc = ctx.createOscillator();
    osc.type = o.wave ?? 'sawtooth';
    glide(osc.frequency, at, L, pts);
    if (o.vib) this.vibrato(osc, at, end, o.vib[0], pts[0] * o.vib[1]);
    const wander = o.wander ?? 0.02;
    if (wander > 0) this.vibrato(osc, at, end, this.r(2.5, 6), pts[0] * wander, 'triangle');
    // The source bus: the buzz (roughened, driven) and the breath.
    const src = ctx.createGain();
    let head: AudioNode = osc;
    if (o.rough) {
      const am = ctx.createGain();
      am.gain.value = 1 - o.rough[1] / 2;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = o.rough[0] * this.r(0.9, 1.1);
      const d = ctx.createGain();
      d.gain.value = o.rough[1] / 2;
      lfo.connect(d).connect(am.gain);
      lfo.start(at);
      lfo.stop(end);
      head.connect(am);
      head = am;
    }
    if (o.drive) {
      const sh = ctx.createWaveShaper();
      sh.curve = softClip(ctx, o.drive);
      const pre = ctx.createGain();
      pre.gain.value = 1;
      head.connect(pre).connect(sh);
      head = sh;
    }
    head.connect(src);
    if (o.breath) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf.white;
      n.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = o.breath;
      n.connect(ng).connect(src);
      n.start(at, this.r(0, NOISE_SECONDS - 0.1));
      n.stop(end);
    }
    const g = this.env(at, L, o.vol, this.s(o.a ?? 0.02), this.s(o.hold ?? o.len * 0.6));
    o.form.forEach(([ff, gain, q], i) => {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q ?? 5;
      const to = o.form2?.[i];
      glide(bp.frequency, at, L, to ? [this.hz(ff), this.hz(to)] : [this.hz(ff)]);
      const fg = ctx.createGain();
      // Narrow formants pass less of the buzz; make up for it so the gains mean what they say.
      fg.gain.value = gain * Math.sqrt(q ?? 5) * 0.9;
      src.connect(bp).connect(fg).connect(g);
    });
    if (o.sub) {
      const s = ctx.createOscillator();
      s.type = 'sine';
      glide(
        s.frequency,
        at,
        L,
        pts.map((x) => x / 2),
      );
      const sg = ctx.createGain();
      sg.gain.value = o.sub;
      s.connect(sg).connect(g);
      s.start(at);
      s.stop(end);
    }
    this.exit(g, o.pan, o.to);
    osc.start(at);
    osc.stop(end);
  }

  /** A struck metal or glass ring: decaying partials [ratio, gain, length factor]. */
  ring(at: number, f: number, len: number, vol: number, partials: readonly (readonly [number, number, number?])[] = METAL, pan = 0): void {
    for (const [ratio, g, lf] of partials) this.tone(at, { len: len * (lf ?? 1), f: f * ratio * this.r(0.99, 1.01), vol: vol * g, pan });
  }

  /** A thump: a falling sine. */
  thud(at: number, f: number, f2: number, len: number, vol: number, pan = 0): void {
    this.tone(at, { len, f: [f, f2], vol, pan });
  }

  /** A tiny click (mechanisms, ticks, grains). */
  click(at: number, f: number, vol: number, len = 0.008, q = 2, pan = 0): void {
    this.noise(at, { len, f, q, vol, a: 0.0005, pan });
  }

  /** Several clicks spread over `len` (gravel, chitter, ratchets). */
  grains(at: number, n: number, len: number, f: readonly [number, number], vol: number, q = 3, pan = 0): void {
    for (let i = 0; i < n; i++) this.click(at + this.s(this.r(0, len)), this.r(f[0], f[1]), vol * this.r(0.4, 1), this.r(0.003, 0.012), q, pan);
  }
}

/** Partials of a struck steel bar (inharmonic, so it rings like metal). */
export const METAL: readonly (readonly [number, number, number?])[] = [
  [1, 1, 1],
  [2.76, 0.6, 0.7],
  [5.4, 0.35, 0.45],
  [8.93, 0.2, 0.3],
];
/** Partials of a glass or crystal chime. */
export const GLASS: readonly (readonly [number, number, number?])[] = [
  [1, 1, 1],
  [2.32, 0.5, 0.8],
  [4.25, 0.3, 0.6],
  [6.63, 0.18, 0.4],
];
/** Partials of a bell. */
export const BELL: readonly (readonly [number, number, number?])[] = [
  [0.5, 0.5, 1.4],
  [1, 1, 1],
  [1.19, 0.5, 0.8],
  [1.5, 0.35, 0.7],
  [2, 0.4, 0.6],
  [2.66, 0.2, 0.4],
];

// ------------------------------------------------------------ the game's own sounds

/**
 * Bows and crossbows share one recipe, tuned per weapon: how high the string
 * sings, how hard the stock thumps, and a shimmer (fantasy) or rattle (scrap).
 */
const ARCHERY_SOUNDS: Record<string, { pitch: number; thump: number; crossbow: boolean; magic?: boolean; crude?: boolean }> = {
  shortbow: { pitch: 1.25, thump: 0.3, crossbow: false },
  longbow: { pitch: 0.75, thump: 0.5, crossbow: false },
  recurve: { pitch: 1, thump: 0.45, crossbow: false },
  compound: { pitch: 1.4, thump: 0.5, crossbow: false },
  huntbow: { pitch: 0.95, thump: 0.4, crossbow: false },
  fantasybow: { pitch: 1.15, thump: 0.35, crossbow: false, magic: true },
  crudebow: { pitch: 0.85, thump: 0.3, crossbow: false, crude: true },
  crossbow: { pitch: 1, thump: 0.8, crossbow: true },
  heavyxbow: { pitch: 0.7, thump: 1.1, crossbow: true },
  repeater: { pitch: 1.3, thump: 0.55, crossbow: true },
  handxbow: { pitch: 1.5, thump: 0.45, crossbow: true },
  medievalxbow: { pitch: 0.85, thump: 0.95, crossbow: true },
  huntxbow: { pitch: 1.2, thump: 0.85, crossbow: true },
  fantasyxbow: { pitch: 1.1, thump: 0.7, crossbow: true, magic: true },
  crudexbow: { pitch: 0.8, thump: 0.8, crossbow: true, crude: true },
};

/**
 * The original recipes' building blocks (a burst of filtered noise, a falling
 * tone, a creature's voice). `pitch` raises or lowers every frequency (1 = as
 * designed), for weapon variants that use a built-in weapon's sound.
 */
class Classic {
  pitch = 1;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly noise: AudioBuffer,
    public dest: AudioNode,
    private readonly rnd: Rand = Math.random,
  ) {}

  /** Little bubbles: quick rising blips. */
  blips(t: number, n: number, vol: number): void {
    for (let i = 0; i < n; i++) {
      const at = t + i * (0.05 + this.rnd() * 0.06);
      const f = 380 + this.rnd() * 700;
      this.tone(at, { len: 0.05 + this.rnd() * 0.04, type: 'sine', from: f, to: f * 2.2, vol });
    }
  }

  /** A burst of filtered noise. */
  burst(at: number, { len, type, freq, to, q = 0.8, vol }: { len: number; type: BiquadFilterType; freq: number; to?: number; q?: number; vol: number }): void {
    const { ctx } = this;
    const p = this.pitch;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + this.rnd() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.min(freq * p, ctx.sampleRate * 0.45), at);
    if (to) f.frequency.exponentialRampToValueAtTime(Math.min(to * p, ctx.sampleRate * 0.45), at + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    src.connect(f).connect(g).connect(this.dest);
    src.start(at, this.rnd() * 0.5);
    src.stop(at + len + 0.02);
  }

  /** A falling or rising tone. */
  tone(at: number, { len, type, from, to, vol }: { len: number; type: OscillatorType; from: number; to: number; vol: number }): void {
    const { ctx } = this;
    const p = this.pitch;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from * p, at);
    o.frequency.exponentialRampToValueAtTime(to * p, at + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.dest);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  /**
   * A creature's voice: a buzzing tone through a mouth-like filter, with a
   * wobble. `rough` mixes in breath noise.
   */
  voice(
    at: number,
    {
      len,
      from,
      to,
      vol,
      formant,
      wobble = 7,
      depth = 0.06,
      rough = 0.3,
      type = 'sawtooth',
    }: { len: number; from: number; to: number; vol: number; formant: number; wobble?: number; depth?: number; rough?: number; type?: OscillatorType },
  ): void {
    const { ctx } = this;
    const p = this.pitch;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from * p, at);
    o.frequency.exponentialRampToValueAtTime(to * p, at + len);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = wobble;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = from * p * depth;
    lfo.connect(lfoGain).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = Math.min(formant * p, ctx.sampleRate * 0.45);
    f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.05, len * 0.2));
    g.gain.setValueAtTime(vol, at + len * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(f).connect(g).connect(this.dest);
    o.start(at);
    lfo.start(at);
    o.stop(at + len + 0.02);
    lfo.stop(at + len + 0.02);
    if (rough > 0) this.burst(at, { len, type: 'bandpass', freq: formant * 1.4, to: formant * 0.8, q: 1.5, vol: vol * rough });
  }

  /** A bow's string, or a crossbow's thump and string. */
  archery(t: number, a: { pitch: number; thump: number; crossbow: boolean; magic?: boolean; crude?: boolean }): void {
    if (a.crossbow) {
      this.burst(t, { len: 0.12, type: 'lowpass', freq: 900, to: 200, vol: 0.8 * a.thump });
      this.tone(t, { len: 0.1, type: 'sine', from: 130, to: 50, vol: 0.5 * a.thump });
      this.tone(t, { len: 0.09, type: 'square', from: 320 * a.pitch, to: 190 * a.pitch, vol: 0.1 });
    } else {
      this.tone(t, { len: 0.2, type: 'triangle', from: 230 * a.pitch, to: 140 * a.pitch, vol: 0.35 });
      this.burst(t, { len: 0.03, type: 'highpass', freq: 2500, vol: 0.3 * a.thump + 0.1 });
    }
    // The arrow or bolt hissing away.
    this.burst(t + 0.02, { len: 0.25, type: 'bandpass', freq: 1900, to: 600, q: 1.2, vol: 0.22 });
    if (a.magic) {
      this.tone(t, { len: 0.35, type: 'sine', from: 1250, to: 1900, vol: 0.08 });
      this.tone(t + 0.05, { len: 0.3, type: 'sine', from: 1870, to: 2500, vol: 0.05 });
    }
    if (a.crude) this.burst(t + 0.03, { len: 0.15, type: 'bandpass', freq: 650, q: 6, vol: 0.3 });
  }

  /** One of the game's own sounds, starting at `t`. */
  make(id: SoundId, t: number): void {
    const arch = ARCHERY_SOUNDS[id];
    if (arch) {
      this.archery(t, arch);
      return;
    }
    switch (id) {
      case 'knife':
        this.burst(t, { len: 0.16, type: 'bandpass', freq: 3400, to: 900, q: 1.2, vol: 0.35 });
        break;
      case 'pistol':
        this.burst(t, { len: 0.14, type: 'bandpass', freq: 1900, to: 700, vol: 0.9 });
        this.tone(t, { len: 0.09, type: 'sine', from: 150, to: 55, vol: 0.7 });
        break;
      case 'shotgun':
        this.burst(t, { len: 0.42, type: 'lowpass', freq: 2600, to: 300, q: 0.5, vol: 1 });
        this.tone(t, { len: 0.18, type: 'sine', from: 110, to: 38, vol: 0.9 });
        this.burst(t + 0.38, { len: 0.05, type: 'highpass', freq: 2500, vol: 0.35 }); // pump
        this.burst(t + 0.56, { len: 0.05, type: 'highpass', freq: 2000, vol: 0.35 });
        break;
      case 'rifle':
        this.burst(t, { len: 0.09, type: 'bandpass', freq: 2400, to: 900, vol: 0.8 });
        this.tone(t, { len: 0.06, type: 'sine', from: 170, to: 70, vol: 0.5 });
        break;
      case 'minigun':
        this.burst(t, { len: 0.06, type: 'bandpass', freq: 2100, to: 1100, vol: 0.55 });
        this.tone(t, { len: 0.04, type: 'sine', from: 140, to: 80, vol: 0.35 });
        break;
      case 'rocket':
        this.burst(t, { len: 0.55, type: 'bandpass', freq: 500, to: 1600, q: 1.5, vol: 0.9 });
        this.tone(t, { len: 0.3, type: 'sawtooth', from: 90, to: 50, vol: 0.25 });
        break;
      case 'explosion':
        this.burst(t, { len: 1.3, type: 'lowpass', freq: 1400, to: 120, q: 0.4, vol: 1.2 });
        this.tone(t, { len: 0.6, type: 'sine', from: 80, to: 28, vol: 1 });
        break;
      case 'spin':
        this.tone(t, { len: 0.35, type: 'sawtooth', from: 60, to: 240, vol: 0.12 });
        break;
      case 'pickup':
        this.tone(t, { len: 0.09, type: 'square', from: 660, to: 660, vol: 0.12 });
        this.tone(t + 0.08, { len: 0.12, type: 'square', from: 990, to: 990, vol: 0.12 });
        break;
      case 'health':
        this.tone(t, { len: 0.25, type: 'triangle', from: 440, to: 880, vol: 0.3 });
        break;
      case 'armor':
        this.tone(t, { len: 0.12, type: 'square', from: 330, to: 330, vol: 0.12 });
        this.tone(t + 0.1, { len: 0.2, type: 'square', from: 495, to: 495, vol: 0.12 });
        break;
      case 'reload':
        this.burst(t, { len: 0.04, type: 'highpass', freq: 3000, vol: 0.4 });
        this.burst(t + 0.3, { len: 0.05, type: 'highpass', freq: 2200, vol: 0.45 });
        break;
      case 'empty':
        this.burst(t, { len: 0.03, type: 'highpass', freq: 4000, vol: 0.35 });
        break;
      case 'switch':
        this.burst(t, { len: 0.05, type: 'bandpass', freq: 1500, q: 2, vol: 0.3 });
        break;
      case 'hurt':
        this.tone(t, { len: 0.22, type: 'sawtooth', from: 210, to: 80, vol: 0.3 });
        break;
      case 'death':
        this.voice(t, { len: 0.9, from: 220, to: 70, vol: 0.5, formant: 700, wobble: 5, rough: 0.4 });
        break;
      case 'ammo':
        this.burst(t, { len: 0.05, type: 'highpass', freq: 2600, vol: 0.4 });
        this.burst(t + 0.07, { len: 0.06, type: 'highpass', freq: 1800, vol: 0.4 });
        break;
      case 'key':
        this.tone(t, { len: 0.1, type: 'triangle', from: 784, to: 784, vol: 0.3 });
        this.tone(t + 0.09, { len: 0.1, type: 'triangle', from: 988, to: 988, vol: 0.3 });
        this.tone(t + 0.18, { len: 0.25, type: 'triangle', from: 1319, to: 1319, vol: 0.3 });
        break;
      case 'lever':
        this.burst(t, { len: 0.06, type: 'bandpass', freq: 900, q: 3, vol: 0.6 });
        this.burst(t + 0.05, { len: 0.12, type: 'lowpass', freq: 500, vol: 0.5 });
        break;
      case 'button':
        this.burst(t, { len: 0.04, type: 'bandpass', freq: 2200, q: 4, vol: 0.5 });
        this.tone(t + 0.02, { len: 0.12, type: 'square', from: 880, to: 880, vol: 0.08 });
        break;
      case 'locked':
        this.tone(t, { len: 0.18, type: 'square', from: 140, to: 120, vol: 0.18 });
        this.tone(t + 0.2, { len: 0.18, type: 'square', from: 140, to: 120, vol: 0.18 });
        break;
      case 'fireball_hit':
        this.burst(t, { len: 0.6, type: 'lowpass', freq: 1800, to: 200, q: 0.5, vol: 0.8 });
        this.tone(t, { len: 0.3, type: 'sine', from: 120, to: 40, vol: 0.5 });
        break;
      case 'exit':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.12, { len: 0.3, type: 'triangle', from: f, to: f, vol: 0.28 }));
        break;
      // Soldier: a gas-masked voice and a radio crackle; a quick rifle burst.
      case 'soldier_sight':
        this.burst(t, { len: 0.08, type: 'highpass', freq: 3000, vol: 0.25 });
        this.voice(t + 0.06, { len: 0.18, from: 190, to: 150, vol: 0.45, formant: 1100, wobble: 20, depth: 0.05, type: 'square' });
        this.voice(t + 0.28, { len: 0.22, from: 170, to: 120, vol: 0.45, formant: 900, wobble: 20, depth: 0.05, type: 'square' });
        break;
      case 'soldier_attack':
        this.burst(t, { len: 0.1, type: 'bandpass', freq: 2000, to: 800, vol: 0.75 });
        this.tone(t, { len: 0.07, type: 'sine', from: 160, to: 60, vol: 0.45 });
        break;
      case 'soldier_pain':
        this.voice(t, { len: 0.2, from: 230, to: 150, vol: 0.5, formant: 900, type: 'square', rough: 0.2 });
        break;
      case 'soldier_death':
        this.voice(t, { len: 0.7, from: 240, to: 80, vol: 0.5, formant: 800, type: 'square', wobble: 9 });
        this.burst(t + 0.5, { len: 0.25, type: 'lowpass', freq: 600, vol: 0.4 }); // falls
        break;
      case 'soldier_idle':
        this.burst(t, { len: 0.25, type: 'bandpass', freq: 2500, q: 3, vol: 0.12 }); // radio hiss
        break;
      // Zombie: wet moans and groans.
      case 'zombie_sight':
        this.voice(t, { len: 1.0, from: 120, to: 95, vol: 0.55, formant: 550, wobble: 4, depth: 0.08, rough: 0.5 });
        break;
      case 'zombie_attack':
        this.voice(t, { len: 0.35, from: 150, to: 100, vol: 0.5, formant: 650, rough: 0.6 });
        this.burst(t + 0.1, { len: 0.12, type: 'bandpass', freq: 1200, to: 500, vol: 0.5 }); // swipe
        break;
      case 'zombie_pain':
        this.voice(t, { len: 0.3, from: 140, to: 110, vol: 0.5, formant: 500, wobble: 12, rough: 0.6 });
        break;
      case 'zombie_death':
        this.voice(t, { len: 1.2, from: 130, to: 55, vol: 0.55, formant: 450, wobble: 3, depth: 0.1, rough: 0.6 });
        break;
      case 'zombie_idle':
        this.voice(t, { len: 0.9, from: 100, to: 88, vol: 0.35, formant: 480, wobble: 3, depth: 0.07, rough: 0.5 });
        break;
      // Fire demon: a deep roar; the fireball whooshes away.
      case 'demon_sight':
        this.voice(t, { len: 0.9, from: 85, to: 60, vol: 0.7, formant: 380, wobble: 14, depth: 0.12, rough: 0.8 });
        this.tone(t, { len: 0.8, type: 'sine', from: 55, to: 40, vol: 0.4 });
        break;
      case 'demon_attack':
        this.burst(t, { len: 0.5, type: 'bandpass', freq: 400, to: 1400, q: 1.2, vol: 0.7 });
        this.voice(t, { len: 0.3, from: 90, to: 70, vol: 0.4, formant: 400, rough: 0.6 });
        break;
      case 'demon_pain':
        this.voice(t, { len: 0.35, from: 110, to: 80, vol: 0.6, formant: 420, wobble: 16, rough: 0.7 });
        break;
      case 'demon_death':
        this.voice(t, { len: 1.4, from: 100, to: 35, vol: 0.7, formant: 360, wobble: 6, depth: 0.15, rough: 0.9 });
        this.burst(t, { len: 1.2, type: 'lowpass', freq: 900, to: 150, vol: 0.5 });
        break;
      case 'demon_idle':
        this.voice(t, { len: 0.7, from: 70, to: 62, vol: 0.35, formant: 320, wobble: 9, rough: 0.7 });
        break;
      // Skitter: clicking and hissing.
      case 'skitter_sight':
        for (let i = 0; i < 6; i++) this.burst(t + i * 0.045, { len: 0.025, type: 'bandpass', freq: 3500 + i * 150, q: 6, vol: 0.45 });
        this.burst(t + 0.3, { len: 0.3, type: 'highpass', freq: 3500, vol: 0.35 });
        break;
      case 'skitter_attack':
        this.burst(t, { len: 0.35, type: 'highpass', freq: 2800, to: 5000, vol: 0.5 });
        break;
      case 'skitter_pain':
        this.voice(t, { len: 0.18, from: 900, to: 1300, vol: 0.35, formant: 2400, wobble: 30, type: 'square', rough: 0.4 });
        break;
      case 'skitter_death':
        this.voice(t, { len: 0.6, from: 1400, to: 300, vol: 0.4, formant: 2000, wobble: 25, type: 'square', rough: 0.5 });
        for (let i = 0; i < 4; i++) this.burst(t + 0.3 + i * 0.07, { len: 0.03, type: 'bandpass', freq: 3000, q: 5, vol: 0.3 });
        break;
      case 'skitter_idle':
        for (let i = 0; i < 4; i++) this.burst(t + i * 0.06, { len: 0.02, type: 'bandpass', freq: 4000, q: 8, vol: 0.25 });
        break;
      // The Warlord: a huge, slow roar and the boom of its cannon.
      case 'boss_sight':
        this.voice(t, { len: 1.6, from: 70, to: 42, vol: 0.85, formant: 300, wobble: 8, depth: 0.14, rough: 0.9 });
        this.tone(t, { len: 1.5, type: 'sine', from: 48, to: 30, vol: 0.6 });
        break;
      case 'boss_attack':
        this.burst(t, { len: 0.7, type: 'lowpass', freq: 900, to: 140, q: 0.6, vol: 0.9 });
        this.tone(t, { len: 0.35, type: 'sawtooth', from: 120, to: 45, vol: 0.35 });
        break;
      case 'boss_pain':
        this.voice(t, { len: 0.4, from: 90, to: 65, vol: 0.7, formant: 340, wobble: 18, rough: 0.8 });
        break;
      case 'boss_death':
        this.voice(t, { len: 2.4, from: 85, to: 25, vol: 0.9, formant: 300, wobble: 5, depth: 0.18, rough: 1 });
        this.burst(t + 0.3, { len: 2, type: 'lowpass', freq: 700, to: 90, vol: 0.7 });
        this.tone(t + 1.6, { len: 0.8, type: 'sine', from: 60, to: 24, vol: 0.9 }); // falls
        break;
      case 'boss_idle':
        this.voice(t, { len: 1.1, from: 55, to: 48, vol: 0.4, formant: 260, wobble: 6, rough: 0.8 });
        break;
      // Power-ups, teleporters, secrets, lifts and floors that hurt.
      case 'powerup':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.05, { len: 0.22, type: 'square', from: f, to: f * 1.01, vol: 0.09 }));
        this.tone(t, { len: 0.5, type: 'triangle', from: 220, to: 880, vol: 0.18 });
        break;
      case 'teleport':
        this.tone(t, { len: 0.6, type: 'sawtooth', from: 120, to: 1400, vol: 0.16 });
        this.burst(t, { len: 0.7, type: 'bandpass', freq: 600, to: 4000, q: 3, vol: 0.4 });
        this.tone(t + 0.25, { len: 0.5, type: 'sine', from: 1800, to: 300, vol: 0.2 });
        break;
      case 'secret':
        [523, 784, 659, 1047].forEach((f, i) => this.tone(t + i * 0.1, { len: 0.35, type: 'triangle', from: f, to: f, vol: 0.25 }));
        break;
      case 'lift':
        this.burst(t, { len: 0.12, type: 'bandpass', freq: 700, q: 4, vol: 0.5 });
        this.tone(t + 0.05, { len: 0.9, type: 'sawtooth', from: 60, to: 64, vol: 0.12 });
        this.burst(t + 0.05, { len: 0.9, type: 'lowpass', freq: 300, vol: 0.25 });
        break;
      case 'splash':
        this.burst(t, { len: 0.25, type: 'bandpass', freq: 900, to: 300, q: 1.5, vol: 0.45 });
        this.tone(t, { len: 0.2, type: 'sawtooth', from: 180, to: 90, vol: 0.2 });
        break;
      // Water.
      case 'water_in':
        this.burst(t, { len: 0.5, type: 'lowpass', freq: 1700, to: 260, vol: 0.62 });
        this.burst(t, { len: 0.3, type: 'bandpass', freq: 2600, to: 900, q: 0.9, vol: 0.3 });
        this.tone(t, { len: 0.3, type: 'sine', from: 210, to: 60, vol: 0.3 });
        this.blips(t + 0.18, 5, 0.07);
        break;
      case 'water_out':
        this.burst(t, { len: 0.32, type: 'bandpass', freq: 1500, to: 480, q: 1.1, vol: 0.34 });
        this.tone(t + 0.12, { len: 0.06, type: 'sine', from: 900, to: 1700, vol: 0.08 });
        this.tone(t + 0.27, { len: 0.06, type: 'sine', from: 1100, to: 2000, vol: 0.06 });
        break;
      case 'wade':
        this.burst(t, { len: 0.2, type: 'bandpass', freq: 950 + this.rnd() * 300, to: 340, q: 1.3, vol: 0.3 });
        this.burst(t + 0.02, { len: 0.09, type: 'highpass', freq: 3200, vol: 0.09 });
        break;
      case 'swim':
        this.burst(t, { len: 0.42, type: 'lowpass', freq: 800, to: 180, vol: 0.3 });
        this.burst(t + 0.05, { len: 0.28, type: 'bandpass', freq: 1500, to: 620, q: 1.2, vol: 0.1 });
        break;
      case 'bubbles':
        this.blips(t, 6, 0.1);
        break;
      case 'gasp':
        this.burst(t, { len: 0.34, type: 'bandpass', freq: 1500, to: 2300, q: 0.8, vol: 0.34 });
        this.burst(t + 0.42, { len: 0.45, type: 'bandpass', freq: 1300, to: 650, q: 0.8, vol: 0.2 });
        break;
      case 'drown':
        this.voice(t, { len: 0.5, from: 170, to: 95, vol: 0.32, formant: 420, wobble: 11, depth: 0.1, rough: 0.6 });
        this.blips(t + 0.1, 7, 0.09);
        break;
      // The flashlight's switch: a short, dry click.
      case 'flashlight':
        this.burst(t, { len: 0.025, type: 'highpass', freq: 3800, vol: 0.32 });
        this.tone(t, { len: 0.03, type: 'square', from: 1700, to: 1200, vol: 0.05 });
        break;
      // A recharge station: a rising electric hum.
      case 'charge':
        this.tone(t, { len: 0.9, type: 'sawtooth', from: 110, to: 220, vol: 0.1 });
        this.tone(t, { len: 0.9, type: 'sine', from: 440, to: 880, vol: 0.08 });
        this.burst(t, { len: 0.5, type: 'bandpass', freq: 2400, q: 6, vol: 0.12 });
        break;
      // The new weapons of 0.9.
      case 'axe':
        this.burst(t, { len: 0.22, type: 'bandpass', freq: 900, to: 380, q: 1.4, vol: 0.4 });
        this.burst(t + 0.12, { len: 0.08, type: 'lowpass', freq: 700, to: 200, vol: 0.45 });
        break;
      case 'magnum':
        this.burst(t, { len: 0.3, type: 'bandpass', freq: 1500, to: 400, vol: 1.1 });
        this.tone(t, { len: 0.2, type: 'sine', from: 120, to: 35, vol: 1 });
        break;
      case 'double':
        this.burst(t, { len: 0.55, type: 'lowpass', freq: 2400, to: 200, q: 0.5, vol: 1.2 });
        this.tone(t, { len: 0.25, type: 'sine', from: 95, to: 30, vol: 1 });
        this.burst(t + 0.02, { len: 0.3, type: 'lowpass', freq: 1800, to: 250, q: 0.5, vol: 0.6 });
        break;
      case 'smg':
        this.burst(t, { len: 0.05, type: 'bandpass', freq: 2800, to: 1400, vol: 0.5 });
        this.tone(t, { len: 0.03, type: 'sine', from: 200, to: 100, vol: 0.3 });
        break;
      case 'grenade':
        this.tone(t, { len: 0.13, type: 'sine', from: 300, to: 110, vol: 0.6 });
        this.burst(t, { len: 0.15, type: 'lowpass', freq: 600, vol: 0.5 });
        break;
      case 'sniper':
        this.burst(t, { len: 0.45, type: 'bandpass', freq: 3000, to: 500, vol: 1.1 });
        this.tone(t, { len: 0.3, type: 'sine', from: 140, to: 30, vol: 0.9 });
        this.burst(t + 0.15, { len: 0.8, type: 'lowpass', freq: 800, to: 150, q: 0.5, vol: 0.3 }); // the echo
        break;
      case 'plasma':
        this.tone(t, { len: 0.12, type: 'sawtooth', from: 900, to: 260, vol: 0.18 });
        this.tone(t, { len: 0.1, type: 'sine', from: 1800, to: 600, vol: 0.12 });
        this.burst(t, { len: 0.06, type: 'highpass', freq: 4000, vol: 0.15 });
        break;
      // Drawing a bow: the wood creaks and the string strains.
      case 'bow_draw':
        this.tone(t, { len: 0.5, type: 'sawtooth', from: 70, to: 95, vol: 0.05 });
        this.burst(t, { len: 0.45, type: 'bandpass', freq: 1200, to: 1500, q: 8, vol: 0.12 });
        break;
      // Winding a crossbow: a ratchet, then the bolt clicks into place.
      case 'crossbow_reload':
        for (let i = 0; i < 6; i++) this.burst(t + i * 0.09, { len: 0.025, type: 'highpass', freq: 2600, vol: 0.32 });
        this.burst(t + 0.62, { len: 0.06, type: 'bandpass', freq: 1300, q: 3, vol: 0.5 });
        this.burst(t + 0.75, { len: 0.04, type: 'highpass', freq: 3200, vol: 0.35 });
        break;
      // An arrow or bolt hitting something: a dull thunk and a wooden click.
      case 'arrow_hit':
        this.burst(t, { len: 0.08, type: 'lowpass', freq: 1200, to: 300, vol: 0.6 });
        this.tone(t, { len: 0.06, type: 'sine', from: 200, to: 90, vol: 0.35 });
        this.burst(t + 0.01, { len: 0.02, type: 'highpass', freq: 3500, vol: 0.25 });
        break;
      // An energy bolt or plasma shot hitting: an electric crackle.
      case 'zap':
        this.tone(t, { len: 0.18, type: 'square', from: 1400, to: 300, vol: 0.15 });
        this.burst(t, { len: 0.15, type: 'highpass', freq: 3000, vol: 0.25 });
        break;
      // Stalker: a high, warbling alien voice; its bolt charges with a rising whine.
      case 'alien_sight':
        this.voice(t, { len: 0.5, from: 520, to: 780, vol: 0.4, formant: 1800, wobble: 28, depth: 0.12, type: 'triangle' });
        this.voice(t + 0.35, { len: 0.4, from: 760, to: 420, vol: 0.32, formant: 2200, wobble: 32, depth: 0.1, type: 'triangle' });
        break;
      case 'alien_attack':
        this.tone(t, { len: 0.22, type: 'sine', from: 500, to: 1600, vol: 0.2 });
        this.tone(t + 0.15, { len: 0.12, type: 'sawtooth', from: 1200, to: 400, vol: 0.14 });
        break;
      case 'alien_pain':
        this.voice(t, { len: 0.2, from: 900, to: 1300, vol: 0.35, formant: 2000, wobble: 40, type: 'triangle', rough: 0.2 });
        break;
      case 'alien_death':
        this.voice(t, { len: 1.1, from: 820, to: 140, vol: 0.45, formant: 1600, wobble: 18, depth: 0.15, type: 'triangle', rough: 0.3 });
        break;
      case 'alien_idle': // a soft warbling chirp
        this.voice(t, { len: 0.35, from: 600, to: 680, vol: 0.18, formant: 1900, wobble: 30, depth: 0.1, type: 'triangle' });
        this.voice(t + 0.3, { len: 0.25, from: 700, to: 560, vol: 0.14, formant: 2100, wobble: 26, depth: 0.08, type: 'triangle' });
        break;
      // Heavy gunner: a deep voice and a heavy machine gun.
      case 'gunner_sight':
        this.burst(t, { len: 0.06, type: 'highpass', freq: 3000, vol: 0.2 });
        this.voice(t + 0.05, { len: 0.4, from: 110, to: 85, vol: 0.55, formant: 600, wobble: 8, depth: 0.05, type: 'sawtooth', rough: 0.3 });
        break;
      case 'gunner_attack':
        this.burst(t, { len: 0.09, type: 'bandpass', freq: 1500, to: 600, vol: 0.85 });
        this.tone(t, { len: 0.07, type: 'sine', from: 120, to: 45, vol: 0.6 });
        break;
      case 'gunner_pain':
        this.voice(t, { len: 0.25, from: 140, to: 95, vol: 0.5, formant: 650, wobble: 10, type: 'sawtooth', rough: 0.4 });
        break;
      case 'gunner_death':
        this.voice(t, { len: 1, from: 150, to: 55, vol: 0.55, formant: 550, wobble: 6, type: 'sawtooth', rough: 0.5 });
        this.burst(t + 0.6, { len: 0.3, type: 'lowpass', freq: 500, vol: 0.5 }); // falls with a thud
        break;
      case 'gunner_idle': // a heavy breath and the rattle of the ammo belt
        this.burst(t, { len: 0.5, type: 'bandpass', freq: 700, to: 450, q: 1.5, vol: 0.12 });
        for (let i = 0; i < 3; i++) this.burst(t + 0.45 + i * 0.05, { len: 0.03, type: 'bandpass', freq: 2600, q: 5, vol: 0.12 });
        break;
      // Hellhound: a growl, a snapping bite, a yelp.
      case 'hound_sight':
        this.voice(t, { len: 0.7, from: 90, to: 70, vol: 0.55, formant: 420, wobble: 22, depth: 0.15, type: 'sawtooth', rough: 0.8 });
        break;
      case 'hound_attack':
        this.voice(t, { len: 0.14, from: 260, to: 160, vol: 0.5, formant: 900, wobble: 12, type: 'sawtooth', rough: 0.6 });
        this.burst(t + 0.1, { len: 0.04, type: 'bandpass', freq: 1800, q: 3, vol: 0.5 });
        break;
      case 'hound_pain':
        this.voice(t, { len: 0.18, from: 700, to: 980, vol: 0.4, formant: 1500, wobble: 14, type: 'triangle', rough: 0.3 });
        break;
      case 'hound_death':
        this.voice(t, { len: 0.9, from: 620, to: 180, vol: 0.4, formant: 1200, wobble: 10, type: 'triangle', rough: 0.4 });
        break;
      case 'hound_idle': // a low, rumbling growl and a sniff
        this.voice(t, { len: 0.8, from: 75, to: 68, vol: 0.32, formant: 380, wobble: 24, depth: 0.12, type: 'sawtooth', rough: 0.8 });
        this.burst(t + 0.85, { len: 0.08, type: 'highpass', freq: 2200, vol: 0.12 });
        break;
      // Bloater: wet gurgles, and a big burst when it dies.
      case 'bloater_sight':
        this.voice(t, { len: 0.8, from: 80, to: 65, vol: 0.5, formant: 320, wobble: 9, depth: 0.2, type: 'sawtooth', rough: 0.7 });
        break;
      case 'bloater_attack':
        this.voice(t, { len: 0.3, from: 110, to: 70, vol: 0.5, formant: 380, wobble: 6, type: 'sawtooth', rough: 0.6 });
        this.burst(t + 0.25, { len: 0.12, type: 'lowpass', freq: 600, vol: 0.6 });
        break;
      case 'bloater_pain':
        this.burst(t, { len: 0.2, type: 'bandpass', freq: 500, to: 250, q: 2, vol: 0.5 });
        this.voice(t, { len: 0.2, from: 140, to: 100, vol: 0.4, formant: 350, wobble: 7, type: 'sawtooth', rough: 0.5 });
        break;
      case 'bloater_death':
        this.burst(t, { len: 0.7, type: 'lowpass', freq: 900, to: 150, q: 0.6, vol: 1 });
        this.burst(t + 0.05, { len: 0.4, type: 'bandpass', freq: 700, to: 300, q: 2, vol: 0.6 });
        break;
      case 'bloater_idle': // a wet gurgle
        this.voice(t, { len: 0.6, from: 70, to: 62, vol: 0.28, formant: 300, wobble: 11, depth: 0.22, type: 'sawtooth', rough: 0.7 });
        this.burst(t + 0.2, { len: 0.25, type: 'bandpass', freq: 450, to: 300, q: 3, vol: 0.18 });
        break;
      // A health station: a soft two-note chime and a hiss.
      case 'medic':
        this.tone(t, { len: 0.3, type: 'triangle', from: 660, to: 660, vol: 0.22 });
        this.tone(t + 0.14, { len: 0.45, type: 'triangle', from: 990, to: 990, vol: 0.2 });
        this.burst(t, { len: 0.35, type: 'highpass', freq: 3000, vol: 0.12 });
        break;
    }
  }
}

/** A game sound id (each has a built-in recipe). */
const isClassic = (id: string): id is SoundId => isSoundId(id);

export class Sounds {
  private noise: AudioBuffer;
  readonly out: GainNode;
  /** The creator's own recordings, played instead of the made-in-code sounds. */
  readonly custom = new Map<SoundId, AudioBuffer>();
  /** The last sound played, and whether it was the creator's own (for tests and the debug panel). */
  last: { id: SoundId; custom: boolean } | null = null;
  played = 0;
  /** The last few sounds played, oldest first (for tests). */
  readonly recent: SoundId[] = [];
  private readonly k: Classic;

  /** `dest`: where the sounds go (the game passes its underwater filter). */
  constructor(
    private ctx: AudioContext,
    dest: AudioNode = ctx.destination,
  ) {
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(dest);
    this.k = new Classic(ctx, this.noise, this.out);
  }

  /** The audio context the sounds play on. */
  get context(): BaseAudioContext {
    return this.ctx;
  }

  /** Where the next sounds go (set by play()). */
  private dest: AudioNode | null = null;

  private get target(): AudioNode {
    return this.dest ?? this.out;
  }

  /** The environment's shared chain (reverb, reflections, echoes), when the game has one. */
  env: EnvSink | null = null;
  /** Sounds routed through the environment, and their nodes let go of (for tests). */
  envRouted = 0;
  envFreed = 0;

  /**
   * A sound with an environment (place.env): its input (gain 1) goes dry (level, muffling, side) to the output and
   * into the shared chain's reverb, reflections and echoes, plus its own reflections. Every node is let go of after
   * `keep` seconds (or by the returned free(), for recordings).
   */
  private routed(place: SoundPlace & { env: PlaceEnv }, keep: number): { input: GainNode; free: () => void } {
    const ctx = this.ctx;
    const e = place.env;
    const sink = this.env;
    const nodes: AudioNode[] = [];
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      nodes.push(g);
      return g;
    };
    const input = gain(1);
    let dry: AudioNode = gain(place.vol);
    input.connect(dry);
    if (e.lowpass && e.lowpass < 19000) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.max(80, e.lowpass);
      lp.Q.value = 0.6;
      nodes.push(lp);
      dry = dry.connect(lp);
    }
    if (!e.near) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, place.pan));
      nodes.push(pan);
      dry = dry.connect(pan);
    }
    dry.connect(this.out);
    let tail = 0;
    if (sink) {
      const send = (v: number, to: AudioNode) => {
        if (!(v > 0.0005)) return;
        input.connect(gain(Math.min(4, v))).connect(to);
      };
      send(e.reverb, sink.reverbIn);
      send(e.early, sink.earlyIn);
      send(e.echo, sink.echoIn);
      for (const t of e.taps ?? []) {
        if (!(t.gain > 0.001)) continue;
        const d = ctx.createDelay(Math.max(0.05, t.delay + 0.01));
        d.delayTime.value = t.delay;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = Math.max(200, Math.min(20000, t.hz));
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, t.pan));
        nodes.push(d, lp, p);
        input
          .connect(d)
          .connect(lp)
          .connect(gain(Math.min(1, t.gain)))
          .connect(p)
          .connect(sink.tapsIn);
        tail = Math.max(tail, t.delay);
      }
      sink.voice(e.category, input, keep);
    }
    this.envRouted++;
    let done = false;
    const free = () => {
      if (done) return;
      done = true;
      this.envFreed++;
      for (const n of nodes) n.disconnect();
    };
    if (keep > 0 && Number.isFinite(keep)) setTimeout(free, (keep + tail) * 1000);
    return { input, free };
  }

  /**
   * Where a sound from a place in the world should go: a gain and panner into
   * the effects output (let go of after a while). No place: the output itself.
   * Pass it to playVoice, playSound or playWeapon.
   */
  placed(place?: SoundPlace, keep = 4): AudioNode {
    if (!place) return this.out;
    if (place.env) return this.routed(place as SoundPlace & { env: PlaceEnv }, keep).input;
    const g = this.ctx.createGain();
    g.gain.value = place.vol;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, place.pan));
    g.connect(pan).connect(this.out);
    // Loops and ambience pass keep = 0: they stay connected (stop them with their handle).
    if (keep > 0 && Number.isFinite(keep)) setTimeout(() => g.disconnect(), keep * 1000);
    return g;
  }

  /** Play a sound; `place` makes it come from somewhere in the world. */
  play(id: SoundId, delay = 0, place?: SoundPlace): void {
    const own = this.custom.get(id);
    this.last = { id, custom: !!own };
    this.played++;
    this.recent.push(id);
    if (this.recent.length > 16) this.recent.shift();
    if (own) {
      this.recording(own, delay, place);
      return;
    }
    if (!place) {
      this.dest = null;
      this.make(id, delay);
      return;
    }
    if (place.env) {
      this.dest = this.routed(place as SoundPlace & { env: PlaceEnv }, 3).input;
      this.make(id, delay, place.env.rate);
      this.dest = null;
      return;
    }
    const g = this.ctx.createGain();
    g.gain.value = place.vol;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, place.pan));
    g.connect(pan).connect(this.out);
    this.dest = g;
    this.make(id, delay);
    this.dest = null;
    // Let the nodes go once the longest sound is over.
    setTimeout(() => g.disconnect(), 3000);
  }

  /** Play a decoded recording once, straight to the speakers (event sounds). */
  playBuffer(buffer: AudioBuffer): void {
    this.played++;
    this.recording(buffer, 0);
  }

  /** One of the creator's recordings, from a place in the world or straight to the speakers. */
  private recording(buffer: AudioBuffer, delay: number, place?: SoundPlace): void {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    let end: AudioNode = this.out;
    if (place?.env) {
      const r = this.routed(place as SoundPlace & { env: PlaceEnv }, 0);
      const rate = place.env.rate ?? 1;
      if (rate !== 1) src.playbackRate.value = rate;
      end = r.input;
      // Let go once it has played, its reflections and echoes too.
      src.onended = () => setTimeout(r.free, 600);
    } else if (place) {
      const g = this.ctx.createGain();
      g.gain.value = place.vol;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, place.pan));
      g.connect(pan).connect(this.out);
      end = g;
      src.onended = () => g.disconnect();
    }
    src.connect(end);
    src.start(this.ctx.currentTime + delay);
  }

  private make(id: SoundId, delay: number, rate = 1): void {
    this.k.dest = this.target;
    this.k.pitch = rate > 0 ? rate : 1;
    this.k.make(id, this.ctx.currentTime + delay);
  }

  /**
   * A weapon's shot by its sound preset (a weapon pack's `sound.preset`), at a
   * pitch (1 = as designed). `alt`: its second fire mode. A built-in weapon's
   * id plays that weapon's own sound (or the creator's recording of it).
   */
  weapon(preset: string, opts: { pitch?: number; alt?: boolean; place?: SoundPlace; gain?: number } = {}): void {
    if (isClassic(preset) && !opts.alt && this.custom.has(preset)) {
      this.play(preset, 0, opts.place);
      return;
    }
    const rate = opts.place?.env?.rate;
    const pitch = rate && rate !== 1 ? (opts.pitch ?? 1) * rate : opts.pitch;
    playWeapon(this.ctx, this.placed(opts.place), preset, { pitch, alt: opts.alt, gain: opts.gain, classic: this.k });
  }

  /** One of the library's sound presets (SOUND_PRESETS): footsteps, handling, doors, objects, horror, weather. */
  preset(id: string, opts: { pitch?: number; gain?: number; place?: SoundPlace; delay?: number } = {}): void {
    const rate = opts.place?.env?.rate;
    const pitch = rate && rate !== 1 ? (opts.pitch ?? 1) * rate : opts.pitch;
    playSound(this.ctx, this.placed(opts.place, opts.place?.env ? 8 + (opts.delay ?? 0) : 8), id, { pitch, gain: opts.gain, delay: opts.delay });
  }

  /** A footstep on a surface (SURFACES); `run` is quicker and harder, `land` is a landing after a jump or fall. */
  step(surface: string, opts: { run?: boolean; land?: boolean; place?: SoundPlace; gain?: number } = {}): void {
    playStep(this.ctx, this.placed(opts.place), surface, opts);
  }
}

// ------------------------------------------------------------ the sound library

type Make = (fx: Fx, t: number) => void;

/**
 * How loud each kind of sound is meant to be: active loudness in dBFS as the
 * game plays it (through the effects output). The levels in
 * sound-levels.json trim every preset to its class (tests check them).
 */
export const LOUDNESS = {
  gun: -24,
  heavy: -21,
  energy: -27,
  magic: -27,
  melee: -34,
  hit: -29,
  handling: -35,
  step: -38,
  player: -33,
  ui: -31,
  object: -31,
  horror: -31,
  env: -27,
  distant: -34,
} as const;
export type LoudnessClass = keyof typeof LOUDNESS;

/** Presets meant to sit above or below their class (dB): soft surfaces, whispers, the faint, the slammed. */
export const LOUDNESS_OFFSET: Readonly<Record<string, number>> = {
  'step-carpet': -5,
  'step-grass': -3,
  'step-snow': -3,
  'step-sand': -2,
  'step-mud': -1,
  'step-metal': 1,
  'step-grate': 1,
  'shell-eject': -4,
  'shotgun-shell-drop': -3,
  'cylinder-spin': -3,
  'arrow-nock': -3,
  'scope-in': -3,
  'scope-out': -3,
  draw: -1,
  holster: -2,
  inspect: -3,
  'blowgun-load': -3,
  'blowdart-hit-flesh': -2,
  'blowdart-hit-wood': -2,
  whisper: -4,
  whispers: -4,
  'creak-floor': -3,
  scratch: -3,
  chains: -2,
  'drone-swell': -2,
  'music-box': -3,
  breathing: -3,
  shriek: 4,
  stinger: 4,
  bang: 3,
  'door-slam': 4,
  'door-creak': -2,
  'gate-close': 3,
  'door-metal-close': 3,
  'metal-impact': 3,
  'glass-break': 2,
  'switch-toggle': -3,
  'button-press': -3,
  'terminal-beep': -3,
  'terminal-type': -4,
  'computer-chatter': -4,
  'breath-heavy': -3,
  'breath-scared': -4,
  'flashlight-flicker': -4,
  jump: -3,
  land: 2,
  thunder: 6,
  'explosion-distant': 3,
  'impact-distant': 2,
  drip: -6,
  'fire-crackle': -5,
  'lava-bubble': -4,
  'flies-buzz': -6,
  'heal-chime': -3,
  'birds-flutter': -3,
  'tree-creak': -3,
  'wind-gust': -3,
  'arrow-flight': -3,
  'shell-whiz': -3,
  'star-whirr': -3,
  'blade-clash': 2,
  'rock-hit-flesh': -1,
  'pickup-rock': -2,
  'pickup-javelin': -2,
};

const dbToGain = (db: number) => Math.pow(10, db / 20);
const LEVEL = LEVELS as {
  presets: Record<string, number>;
  weapons: Record<string, number>;
  /** Per kind: one trim, or one per variation. */
  voices: Record<string, (number | number[])[]>;
  loops: Record<string, number>;
  ambience: Record<string, number>;
};

// Little recipes shared by many presets.

/** Air moving past: a band of noise sweeping up and back down. */
export function whoosh(fx: Fx, t: number, f0: number, f1: number, len: number, vol: number, q = 1.2, pan = 0): void {
  fx.noise(t, { len, f: [f0, f1, f0 * 0.8], q, vol, a: len * 0.4, pan });
}

/** A hard mechanical click-clack (metal parts meeting). */
export function clack(fx: Fx, t: number, f: number, vol: number): void {
  fx.click(t, f, vol, 0.012, 3);
  fx.click(t + 0.004, f * 1.6, vol * 0.6, 0.008, 4);
  fx.thud(t, 340, 170, 0.03, vol * 0.35);
}

/** Metal sliding on metal. */
function slide(fx: Fx, t: number, f0: number, f1: number, len: number, vol: number): void {
  fx.noise(t, { len, f: [f0, f1], q: 2.5, vol, a: len * 0.3, hold: len * 0.3 });
}

/** A creak: stick-slip friction (doors, floorboards, ropes, hulls). */
export function creak(fx: Fx, t: number, len: number, f: number, vol: number, rough = 0.95): void {
  fx.vox(t, {
    len,
    f: [f, f * fx.r(1.1, 1.4), f * fx.r(0.8, 1), f * fx.r(1, 1.3)],
    wave: 'sawtooth',
    form: [
      [f * 6, 1, 8],
      [f * 13, 0.6, 10],
      [f * 24, 0.3, 10],
    ],
    rough: [fx.r(25, 55), rough],
    breath: 0.05,
    wander: 0.08,
    a: len * 0.15,
    hold: len * 0.6,
    vol,
  });
}

/** A breath in or out. */
export function breath(fx: Fx, t: number, len: number, vol: number, inhale: boolean, f = 1): void {
  fx.noise(t, { len, f: inhale ? [800 * f, 1500 * f] : [1400 * f, 700 * f], q: 0.9, vol, a: len * 0.45, hold: len * 0.1, color: 'pink' });
}

/** A beep. */
export function beep(fx: Fx, t: number, f: number, len: number, vol: number, wave: OscillatorType = 'square'): void {
  fx.tone(t, { len, f, vol, wave, a: 0.003, hold: len * 0.75 });
}

/** Fire crackling. */
export function crackle(fx: Fx, t: number, len: number, vol: number, n = 18): void {
  fx.grains(t, n, len, [1500, 6000], vol, 1.5);
}

/** A low rumble (thunder, collapse, machinery). */
export function rumble(fx: Fx, t: number, len: number, vol: number, f = 140, a = 0.15): void {
  fx.noise(t, { len, f: [f * 2, f], type: 'lowpass', q: 0.5, vol, a: len * a, color: 'brown', am: [fx.r(2, 5), 0.5] });
}

/** Glass shattering. */
function shatter(fx: Fx, t: number, vol: number): void {
  fx.noise(t, { len: 0.3, f: 3500, type: 'highpass', q: 0.7, vol: vol * 0.7 });
  fx.thud(t, 220, 120, 0.05, vol * 0.4);
  for (let i = 0; i < 9; i++) fx.ring(t + fx.r(0, 0.06) * i, fx.r(2500, 7000), fx.r(0.08, 0.25), vol * fx.r(0.04, 0.12), GLASS, fx.r(-0.5, 0.5));
  fx.grains(t + 0.05, 30, 0.7, [3000, 9000], vol * 0.35, 3);
}

/** Thunder: a crack (near) and a long rolling rumble. */
export function thunder(fx: Fx, t: number, vol: number, near: boolean): void {
  if (near) {
    fx.noise(t, { len: 0.18, f: 2200, type: 'highpass', q: 0.5, vol: vol * 0.9, a: 0.003 });
    fx.noise(t + 0.02, { len: 0.5, f: [3000, 600], type: 'lowpass', q: 0.6, vol: vol * 0.8 });
  }
  const d = near ? 0.05 : 0.1;
  rumble(fx, t + d, fx.r(2.5, 3.8), vol * (near ? 1 : 0.8), near ? 160 : 90, near ? 0.06 : 0.25);
  rumble(fx, t + d + fx.r(0.4, 0.9), fx.r(1.5, 2.5), vol * 0.6, near ? 110 : 70, 0.3);
  fx.tone(t + d, { len: 1.8, f: [55, 30], vol: vol * 0.5, a: 0.1, am: [3, 0.6] });
}

/** Water drops: quick rising blips. */
export function drops(fx: Fx, t: number, n: number, vol: number, spread = 0.3): void {
  for (let i = 0; i < n; i++) {
    const f = fx.r(500, 1400);
    fx.tone(t + fx.r(0, spread), { len: fx.r(0.03, 0.07), f: [f, f * fx.r(1.6, 2.4)], vol: vol * fx.r(0.5, 1) });
  }
}

/** Electric arcing: crackle and a mains buzz. */
export function arc(fx: Fx, t: number, len: number, vol: number): void {
  fx.grains(t, Math.round(len * 90), len, [1800, 7500], vol, 1.4);
  fx.tone(t, { len, f: fx.r(95, 125), wave: 'sawtooth', vol: vol * 0.25, am: [fx.r(60, 120), 1], hold: len * 0.5 });
  fx.noise(t, { len, f: 4000, type: 'highpass', vol: vol * 0.35, am: [fx.r(40, 90), 0.9], hold: len * 0.4 });
}

/** A garbled voice (no words): formant syllables; through a radio if `radio`. */
export function babble(fx: Fx, t: number, len: number, vol: number, f0 = 120, radio = true): void {
  const vowels: readonly (readonly [number, number])[] = [
    [700, 1200],
    [400, 2000],
    [300, 900],
    [600, 1700],
    [500, 1000],
  ];
  let at = t;
  while (at < t + len - 0.1) {
    const syl = fx.r(0.08, 0.2);
    const [a, b] = fx.pick(vowels);
    const [c, d] = fx.pick(vowels);
    fx.vox(at, {
      len: syl,
      f: [f0 * fx.r(0.9, 1.2), f0 * fx.r(0.8, 1.1)],
      form: [
        [a, 1, 6],
        [b, 0.6, 8],
        [2600, 0.2, 6],
      ],
      form2: [c, d, 2600],
      breath: 0.15,
      a: 0.02,
      hold: syl * 0.5,
      vol,
    });
    if (radio && fx.chance(0.35)) fx.noise(at, { len: 0.04, f: 4500, type: 'highpass', vol: vol * 0.3 });
    at += syl + (fx.chance(0.2) ? fx.r(0.08, 0.2) : fx.r(0, 0.03));
  }
  if (radio) fx.noise(t, { len, f: 2500, q: 0.7, vol: vol * 0.18, a: 0.01, hold: len * 0.8, am: [fx.r(7, 13), 0.6] });
}

// ------------------------------------------------------------ weapons

interface Gun {
  /** The same as its key (the asset catalog reads it). */
  id?: string;
  name: string;
  group: string;
  about: string;
  /** The crack: a bright snap [Hz, seconds, volume]. */
  crack?: readonly [number, number, number];
  /** The blast: low-passed noise [Hz from, Hz to, seconds, volume]. */
  body?: readonly [number, number, number, number];
  /** The kick: a falling sine [Hz from, Hz to, seconds, volume]. */
  kick?: readonly [number, number, number, number];
  /** The echo of the shot [seconds, Hz, volume]. */
  tail?: readonly [number, number, number];
  /** A metal ring [Hz, seconds, volume]. */
  ring?: readonly [number, number, number];
  /** The action working after the shot. */
  mech?: 'click' | 'bolt' | 'pump' | 'lever' | 'belt';
  /** Soft-clip drive, for punch. */
  drive?: number;
  /** A made-to-order shot (energy, magic, melee and oddities). */
  make?: Make;
  /** The second fire mode. */
  alt?: 'double' | 'burst' | 'grenade' | 'charged' | 'heavy' | 'slug';
  /** One of the game's own weapon sounds, played as it always was. */
  classic?: SoundId;
  cls?: LoudnessClass;
}

/** The action of a gun working after a shot. */
function mechanism(fx: Fx, t: number, kind: NonNullable<Gun['mech']>): void {
  switch (kind) {
    case 'click':
      fx.click(t + fx.v(0.05), 3200, 0.1);
      fx.click(t + fx.v(0.068), 2100, 0.08);
      break;
    case 'belt':
      fx.grains(t + 0.02, 3, 0.05, [3000, 5500], 0.08);
      break;
    case 'bolt':
      clack(fx, t + 0.36, 1800, 0.25);
      slide(fx, t + 0.4, 1500, 2600, 0.08, 0.2);
      slide(fx, t + 0.56, 2600, 1500, 0.07, 0.2);
      clack(fx, t + 0.64, 2300, 0.3);
      fx.ring(t + 0.5, 5200, 0.12, 0.03, GLASS); // the case ejected
      break;
    case 'pump':
      fx.noise(t + 0.36, { len: 0.06, f: 2000, type: 'highpass', vol: 0.3 });
      clack(fx, t + 0.4, 1200, 0.3);
      fx.noise(t + 0.54, { len: 0.06, f: 1800, type: 'highpass', vol: 0.3 });
      clack(fx, t + 0.58, 1500, 0.35);
      break;
    case 'lever':
      clack(fx, t + 0.32, 2500, 0.25);
      slide(fx, t + 0.34, 2000, 1400, 0.06, 0.15);
      clack(fx, t + 0.46, 1700, 0.3);
      break;
  }
}

/** A firearm shot from its parts, varied a little every time. */
function gunshot(fx: Fx, t: number, g: Gun, loud = 1): void {
  // Into a soft clipper (punch without hard clipping), then at the level asked for.
  const bus = fx.bus(0, loud).bus(g.drive ?? 1.2, 0.6);
  const v = (x: number, a = 0.07) => fx.v(x, a);
  if (g.crack) bus.noise(t, { len: v(g.crack[1]), f: v(g.crack[0]), q: 0.7, vol: v(g.crack[2], 0.1), a: 0.0005 });
  if (g.body) bus.noise(t, { len: v(g.body[2]), f: [v(g.body[0]), v(g.body[1])], type: 'lowpass', q: 0.5, vol: v(g.body[3], 0.1), a: 0.001 });
  if (g.kick) bus.tone(t, { len: v(g.kick[2]), f: [v(g.kick[0], 0.05), g.kick[1]], vol: v(g.kick[3], 0.08), a: 0.001 });
  if (g.ring) bus.ring(t + 0.003, v(g.ring[0], 0.03), g.ring[1], g.ring[2]);
  if (g.tail) bus.noise(t + 0.012, { len: v(g.tail[0], 0.15), f: v(g.tail[1], 0.1), type: 'lowpass', q: 0.4, vol: v(g.tail[2], 0.15), a: 0.03, color: 'pink' });
  if (g.make) g.make(bus, t);
  if (g.mech) mechanism(fx, t, g.mech);
}

const laser: Make = (fx, t) => {
  fx.tone(t, { len: 0.16, f: [2600, 1500, 500], wave: 'square', vol: 0.22 });
  fx.tone(t, { len: 0.12, f: [5200, 1100], vol: 0.12 });
  fx.noise(t, { len: 0.03, f: 6000, type: 'highpass', vol: 0.25 });
  fx.tone(t, { len: 0.1, f: [300, 140], wave: 'triangle', vol: 0.25 });
};

const archeryGroup = (id: string) => (id.endsWith('xbow') || id === 'crossbow' || id === 'repeater' ? 'Crossbows' : 'Bows');

/** Every weapon sound preset: the built-in weapons' own sounds and a family for every other kind of weapon. */
const GUNS: Record<string, Gun> = {
  // The game's own weapons (their classic sounds; a pitch makes a variant).
  knife: { id: 'knife', name: 'Knife', group: 'Melee', about: 'A quick blade swish.', classic: 'knife', alt: 'heavy' },
  axe: { id: 'axe', name: 'Fire axe', group: 'Melee', about: 'A heavy swing and chop.', classic: 'axe', alt: 'heavy' },
  pistol: { id: 'pistol', name: 'Pistol', group: 'Pistols', about: 'A sharp handgun shot.', classic: 'pistol', alt: 'double' },
  magnum: { id: 'magnum', name: 'Magnum', group: 'Pistols', about: 'A big-bore handgun boom.', classic: 'magnum', alt: 'double' },
  shotgun: { id: 'shotgun', name: 'Pump shotgun', group: 'Shotguns', about: 'A wide blast and a pump.', classic: 'shotgun', alt: 'slug' },
  double: { id: 'double', name: 'Double-barrel', group: 'Shotguns', about: 'Both barrels at once.', classic: 'double', alt: 'double' },
  rifle: { id: 'rifle', name: 'Assault rifle', group: 'Rifles', about: 'A short, cracking rifle shot.', classic: 'rifle', alt: 'grenade' },
  smg: { id: 'smg', name: 'Submachine gun', group: 'SMGs', about: 'A light, fast pop.', classic: 'smg', alt: 'burst' },
  minigun: { id: 'minigun', name: 'Minigun', group: 'Heavy', about: 'One round of a rotary gun.', classic: 'minigun', alt: 'burst' },
  rocket: { id: 'rocket', name: 'Rocket launcher', group: 'Heavy', about: 'A rocket roaring away.', classic: 'rocket', alt: 'charged' },
  grenade: { id: 'grenade', name: 'Grenade launcher', group: 'Heavy', about: 'A hollow thoomp.', classic: 'grenade', alt: 'double' },
  sniper: { id: 'sniper', name: 'Sniper rifle', group: 'Precision', about: 'A huge crack and its echo.', classic: 'sniper', alt: 'slug' },
  plasma: { id: 'plasma', name: 'Plasma gun', group: 'Energy', about: 'A zapping plasma bolt.', classic: 'plasma', alt: 'charged' },
  ...Object.fromEntries(
    Object.keys(ARCHERY_SOUNDS).map((id) => [
      id,
      { name: id, group: archeryGroup(id), about: 'Its own string and thump.', classic: id as SoundId, alt: 'heavy' } satisfies Gun,
    ]),
  ),

  // Firearm families.
  'heavy-pistol': {
    id: 'heavy-pistol',
    name: 'Heavy pistol',
    group: 'Pistols',
    about: 'A deeper handgun with more body.',
    crack: [1700, 0.04, 0.8],
    body: [2600, 350, 0.22, 1],
    kick: [130, 40, 0.14, 0.9],
    tail: [0.5, 700, 0.18],
    mech: 'click',
    drive: 1.5,
    alt: 'double',
  },
  revolver: {
    id: 'revolver',
    name: 'Revolver',
    group: 'Pistols',
    about: 'A ringing boom with a long tail.',
    crack: [1500, 0.05, 0.9],
    body: [2200, 300, 0.3, 1],
    kick: [115, 35, 0.2, 1],
    tail: [0.7, 600, 0.22],
    ring: [2900, 0.25, 0.04],
    drive: 1.6,
    alt: 'double',
  },
  'machine-pistol': {
    id: 'machine-pistol',
    name: 'Machine pistol',
    group: 'Pistols',
    about: 'A thin, very fast snap.',
    crack: [3200, 0.025, 0.7],
    body: [3400, 900, 0.07, 0.6],
    kick: [210, 110, 0.04, 0.4],
    tail: [0.25, 1100, 0.08],
    alt: 'burst',
  },
  suppressed: {
    id: 'suppressed',
    name: 'Suppressed',
    group: 'Pistols',
    about: 'A muffled thup; the action is louder than the shot.',
    crack: [4500, 0.012, 0.25],
    body: [900, 250, 0.08, 0.7],
    kick: [180, 80, 0.05, 0.4],
    mech: 'click',
    drive: 1,
    alt: 'double',
    cls: 'melee',
  },
  carbine: {
    id: 'carbine',
    name: 'Carbine',
    group: 'Rifles',
    about: 'A lighter rifle crack.',
    crack: [2800, 0.03, 0.85],
    body: [3000, 700, 0.11, 0.8],
    kick: [175, 65, 0.07, 0.55],
    tail: [0.4, 900, 0.12],
    alt: 'burst',
  },
  'battle-rifle': {
    id: 'battle-rifle',
    name: 'Battle rifle',
    group: 'Rifles',
    about: 'A heavy full-power rifle round.',
    crack: [2300, 0.04, 0.9],
    body: [2600, 450, 0.18, 1],
    kick: [140, 45, 0.11, 0.85],
    tail: [0.7, 700, 0.2],
    drive: 1.6,
    alt: 'grenade',
    cls: 'heavy',
  },
  lmg: {
    id: 'lmg',
    name: 'Machine gun',
    group: 'Heavy',
    about: 'A belt-fed machine gun round, with a belt rattle.',
    crack: [2200, 0.035, 0.85],
    body: [2500, 500, 0.12, 0.9],
    kick: [130, 50, 0.09, 0.8],
    tail: [0.5, 650, 0.16],
    mech: 'belt',
    drive: 1.4,
    alt: 'burst',
  },
  hmg: {
    id: 'hmg',
    name: 'Heavy machine gun',
    group: 'Heavy',
    about: 'A deep, booming heavy round (mounted guns; rotary cannons at a lower pitch).',
    crack: [1600, 0.05, 0.9],
    body: [1900, 250, 0.25, 1.1],
    kick: [95, 32, 0.18, 1],
    tail: [0.9, 500, 0.25],
    drive: 2,
    alt: 'burst',
    cls: 'heavy',
  },
  'auto-shotgun': {
    id: 'auto-shotgun',
    name: 'Automatic shotgun',
    group: 'Shotguns',
    about: 'A shotgun blast with a quick action instead of a pump.',
    crack: [1800, 0.03, 0.6],
    body: [2800, 320, 0.32, 1],
    kick: [105, 38, 0.15, 0.9],
    tail: [0.6, 600, 0.2],
    mech: 'click',
    drive: 1.6,
    alt: 'burst',
    cls: 'heavy',
  },
  'sawed-off': {
    id: 'sawed-off',
    name: 'Sawed-off shotgun',
    group: 'Shotguns',
    about: 'A brutal, bright, short-barrelled blast.',
    crack: [2200, 0.04, 0.9],
    body: [3200, 350, 0.35, 1.1],
    kick: [100, 34, 0.18, 1],
    tail: [0.5, 800, 0.22],
    drive: 2,
    alt: 'double',
    cls: 'heavy',
  },
  'bolt-rifle': {
    id: 'bolt-rifle',
    name: 'Bolt-action rifle',
    group: 'Precision',
    about: 'A rolling rifle shot, then the bolt worked.',
    crack: [2600, 0.05, 1],
    body: [2800, 450, 0.25, 1],
    kick: [130, 32, 0.2, 0.9],
    tail: [1.1, 650, 0.25],
    mech: 'bolt',
    drive: 1.6,
    alt: 'slug',
    cls: 'heavy',
  },
  'lever-rifle': {
    id: 'lever-rifle',
    name: 'Lever-action rifle',
    group: 'Precision',
    about: 'An old-time rifle shot and the lever worked.',
    crack: [2300, 0.045, 0.9],
    body: [2400, 400, 0.22, 0.95],
    kick: [125, 38, 0.16, 0.85],
    tail: [0.9, 700, 0.22],
    mech: 'lever',
    alt: 'double',
  },
  'anti-materiel': {
    id: 'anti-materiel',
    name: 'Anti-materiel rifle',
    group: 'Precision',
    about: 'An enormous boom with a metal ring and a long echo.',
    crack: [1900, 0.07, 1],
    body: [2000, 180, 0.45, 1.2],
    kick: [80, 24, 0.35, 1.1],
    tail: [1.6, 450, 0.3],
    ring: [1800, 0.3, 0.04],
    drive: 2.2,
    alt: 'slug',
    cls: 'heavy',
  },
  musket: {
    id: 'musket',
    name: 'Flintlock',
    group: 'Historical',
    about: 'Flint snap, a fizz in the pan, then the boom (flintlock pistols at a higher pitch).',
    make: (fx, t) => {
      clack(fx, t, 3500, 0.35);
      fx.noise(t + 0.01, { len: 0.07, f: [900, 2600], q: 1.2, vol: 0.35 });
      const b = t + 0.09;
      fx.noise(b, { len: 0.5, f: [1800, 200], type: 'lowpass', vol: 1.1 });
      fx.tone(b, { len: 0.3, f: [85, 28], vol: 1 });
      fx.noise(b + 0.02, { len: 1.4, f: 500, type: 'lowpass', q: 0.4, vol: 0.3, a: 0.05, color: 'pink' });
    },
    alt: 'double',
    cls: 'heavy',
  },
  flare: {
    id: 'flare',
    name: 'Flare gun',
    group: 'Oddities',
    about: 'A pop and a fizzing flare (flare and signal pistols).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.06, f: [300, 120], vol: 0.6 });
      fx.noise(t, { len: 0.02, f: 2500, vol: 0.5 });
      fx.noise(t + 0.03, { len: 1, f: 3000, type: 'highpass', vol: 0.3, a: 0.1, hold: 0.4, am: [40, 0.6] });
    },
    alt: 'double',
  },
  nailgun: {
    id: 'nailgun',
    name: 'Nail gun',
    group: 'Oddities',
    about: 'A pneumatic hiss and a metal clack.',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: 2500, type: 'highpass', vol: 0.5 });
      clack(fx, t + 0.005, 3200, 0.5);
      fx.ring(t + 0.01, 3200, 0.05, 0.06);
      fx.thud(t, 160, 90, 0.04, 0.4);
    },
    alt: 'burst',
    cls: 'energy',
  },
  dart: {
    id: 'dart',
    name: 'Dart gun',
    group: 'Oddities',
    about: 'A soft puff (tranquilliser and dart pistols).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.07, f: 800, q: 1, vol: 0.7 });
      fx.tone(t + 0.01, { len: 0.1, f: [2500, 1800], vol: 0.04 });
      fx.click(t, 2600, 0.2);
    },
    alt: 'double',
    cls: 'melee',
  },
  harpoon: {
    id: 'harpoon',
    name: 'Harpoon gun',
    group: 'Oddities',
    about: 'A heavy thunk and the cable whirring out (harpoons, tether guns).',
    make: (fx, t) => {
      fx.thud(t, 180, 70, 0.08, 0.8);
      fx.noise(t, { len: 0.1, f: 900, type: 'lowpass', vol: 0.6 });
      fx.tone(t + 0.02, { len: 0.5, f: [600, 300], wave: 'sawtooth', vol: 0.05, am: [70, 0.8] });
      fx.noise(t + 0.02, { len: 0.5, f: 2000, q: 2, vol: 0.12, am: [70, 0.8] });
    },
    alt: 'charged',
  },
  mortar: {
    id: 'mortar',
    name: 'Mortar',
    group: 'Heavy',
    about: 'A deep tube thoomp (mortars, portable artillery).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.35, f: [70, 30], vol: 1 });
      fx.noise(t, { len: 0.4, f: [900, 150], type: 'lowpass', vol: 0.8 });
      fx.tone(t, { len: 0.3, f: [220, 200], wave: 'triangle', vol: 0.12 });
    },
    alt: 'double',
    cls: 'heavy',
  },
  flak: {
    id: 'flak',
    name: 'Flak cannon',
    group: 'Heavy',
    about: 'A blast and a spray of rattling shrapnel.',
    crack: [2000, 0.04, 0.8],
    body: [2200, 300, 0.35, 1],
    kick: [90, 35, 0.2, 1],
    make: (fx, t) => fx.grains(t + 0.05, 24, 0.3, [2500, 6500], 0.25, 4),
    drive: 1.8,
    alt: 'charged',
    cls: 'heavy',
  },
  missile: {
    id: 'missile',
    name: 'Guided missile',
    group: 'Heavy',
    about: 'A lock-on beep and a missile roaring off (guided and multi-rocket launchers).',
    make: (fx, t) => {
      beep(fx, t, 1800, 0.05, 0.08);
      fx.noise(t + 0.05, { len: 0.7, f: [500, 1800], q: 1.5, vol: 0.9, a: 0.02 });
      fx.tone(t + 0.05, { len: 0.35, f: [90, 50], wave: 'sawtooth', vol: 0.2 });
      fx.thud(t + 0.05, 120, 40, 0.2, 0.7);
    },
    alt: 'double',
    cls: 'heavy',
  },

  // Energy weapons.
  laser: { id: 'laser', name: 'Laser', group: 'Energy', about: 'A clean zapping pew.', make: laser, alt: 'charged' },
  pulse: {
    id: 'pulse',
    name: 'Pulse rifle',
    group: 'Energy',
    about: 'Three tight energy blips per shot.',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) fx.tone(t + i * 0.028, { len: 0.05, f: [1300 - i * 160, 480], wave: 'sawtooth', vol: 0.18 });
      fx.noise(t, { len: 0.06, f: 3000, q: 2, vol: 0.3 });
      fx.thud(t, 220, 90, 0.06, 0.5);
    },
    alt: 'charged',
  },
  railgun: {
    id: 'railgun',
    name: 'Railgun',
    group: 'Energy',
    about: 'A whip-crack, a falling metallic ring and an electric sizzle (gauss and coil guns).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: 2000, type: 'highpass', vol: 1 });
      fx.tone(t, { len: 0.5, f: [6000, 380], vol: 0.25 });
      fx.tone(t, { len: 0.35, f: [180, 60], wave: 'sawtooth', vol: 0.22, am: [110, 0.8] });
      fx.noise(t, { len: 0.6, f: 7000, q: 1.5, vol: 0.25, am: [60, 0.9] });
      fx.thud(t, 90, 30, 0.25, 0.9);
      fx.noise(t + 0.02, { len: 1, f: 500, type: 'lowpass', vol: 0.15, a: 0.03, color: 'pink' });
    },
    alt: 'charged',
    cls: 'heavy',
  },
  tesla: {
    id: 'tesla',
    name: 'Tesla / shock gun',
    group: 'Energy',
    about: 'A crackling electric arc.',
    make: (fx, t) => arc(fx, t, 0.4, 0.6),
    alt: 'charged',
  },
  freeze: {
    id: 'freeze',
    name: 'Freeze gun',
    group: 'Energy',
    about: 'A cold hiss and crystal chimes (cryo weapons).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.5, f: 4000, type: 'highpass', vol: 0.35, a: 0.03, hold: 0.15 });
      fx.ring(t + 0.05, 2600, 0.6, 0.1, GLASS);
      fx.ring(t + 0.12, 3700, 0.5, 0.07, GLASS);
      fx.click(t, 5000, 0.3);
    },
    alt: 'charged',
  },
  sonic: {
    id: 'sonic',
    name: 'Sonic cannon',
    group: 'Energy',
    about: 'A throbbing low whomp.',
    make: (fx, t) => {
      fx.tone(t, { len: 0.55, f: [95, 60], vol: 0.8, am: [14, 1] });
      fx.tone(t, { len: 0.5, f: [190, 120], wave: 'triangle', vol: 0.25, am: [14, 1] });
      fx.noise(t, { len: 0.3, f: 600, type: 'lowpass', vol: 0.4 });
    },
    alt: 'charged',
  },
  implosion: {
    id: 'implosion',
    name: 'Implosion',
    group: 'Energy',
    about: 'A sucked-in swell and a deep falling wub (gravity, black-hole and portal weapons).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.3, f: [200, 2000], q: 1.5, vol: 0.4, a: 0.27 });
      fx.tone(t + 0.25, { len: 0.7, f: [140, 28], vol: 0.9 });
      fx.tone(t + 0.25, { len: 0.6, f: 55, wave: 'triangle', vol: 0.3, am: [7, 0.8] });
    },
    alt: 'charged',
  },
  particle: {
    id: 'particle',
    name: 'Particle beam',
    group: 'Energy',
    about: 'A buzzing beam with crackle (particle, disintegration and fusion cannons).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.3, f: [440, 220], wave: 'sawtooth', vol: 0.16, vib: [30, 0.05] });
      fx.tone(t, { len: 0.3, f: [661, 330], wave: 'square', vol: 0.08 });
      fx.noise(t, { len: 0.3, f: [5000, 1500], q: 2, vol: 0.3 });
      fx.grains(t, 12, 0.25, [3000, 8000], 0.2);
    },
    alt: 'charged',
  },
  bio: {
    id: 'bio',
    name: 'Bio weapon',
    group: 'Energy',
    about: 'A wet organic spit and bubbles (alien bio-guns, poison launchers).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.25, f: [400, 2400, 300], q: 4, vol: 0.8 });
      fx.vox(t, {
        len: 0.25,
        f: [120, 80],
        form: [
          [400, 1],
          [900, 0.5],
        ],
        rough: [25, 0.8],
        breath: 0.3,
        vol: 0.4,
      });
      drops(fx, t + 0.05, 4, 0.12, 0.2);
    },
    alt: 'double',
  },
  flamethrower: {
    id: 'flamethrower',
    name: 'Flamethrower',
    group: 'Heavy',
    about: 'A roaring gust of flame with crackle.',
    make: (fx, t) => {
      fx.noise(t, { len: 0.6, f: [400, 1400, 900], type: 'lowpass', q: 1, vol: 1, a: 0.06, hold: 0.3, color: 'brown' });
      fx.noise(t, { len: 0.55, f: 2500, vol: 0.2, am: [18, 0.7], a: 0.05 });
      crackle(fx, t + 0.1, 0.5, 0.25);
    },
    alt: 'charged',
    cls: 'energy',
  },
  acid: {
    id: 'acid',
    name: 'Acid sprayer',
    group: 'Heavy',
    about: 'A hissing spray and fizz (acid and chemical sprayers).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.4, f: [2600, 3400], q: 0.8, vol: 0.5, a: 0.02, hold: 0.2 });
      drops(fx, t + 0.15, 6, 0.08, 0.3);
      fx.noise(t + 0.2, { len: 0.4, f: 6000, type: 'highpass', vol: 0.15, am: [30, 0.8] });
    },
    alt: 'charged',
    cls: 'energy',
  },
  'energy-bow': {
    id: 'energy-bow',
    name: 'Energy bow',
    group: 'Bows',
    about: 'A humming string and a shimmering bolt.',
    make: (fx, t) => {
      fx.tone(t, { len: 0.2, f: [300, 190], wave: 'triangle', vol: 0.35 });
      fx.tone(t, { len: 0.35, f: [1500, 2200], vol: 0.1, vib: [12, 0.02] });
      fx.noise(t + 0.02, { len: 0.25, f: [1900, 600], q: 1.2, vol: 0.2 });
    },
    alt: 'charged',
    cls: 'energy',
  },

  // Magic.
  'spell-fire': {
    id: 'spell-fire',
    name: 'Fire spell',
    group: 'Magic',
    about: 'A rushing whoosh into a fireball roar (fire staffs, fire wands).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.6, f: [300, 1500, 600], q: 1.2, vol: 0.8, a: 0.12 });
      fx.noise(t + 0.08, { len: 0.6, f: 700, type: 'lowpass', vol: 0.6, color: 'brown', a: 0.05 });
      crackle(fx, t + 0.1, 0.5, 0.2);
    },
    alt: 'charged',
  },
  'spell-ice': {
    id: 'spell-ice',
    name: 'Ice spell',
    group: 'Magic',
    about: 'Shimmering chimes, a cold hiss and a crack (ice staffs).',
    make: (fx, t) => {
      [1800, 2700, 3600].forEach((f, i) => fx.ring(t + i * 0.05, f, 0.7, 0.07, GLASS));
      fx.noise(t, { len: 0.5, f: 6000, type: 'highpass', vol: 0.25, a: 0.05 });
      fx.click(t + 0.2, 4200, 0.3);
    },
    alt: 'charged',
  },
  'spell-lightning': {
    id: 'spell-lightning',
    name: 'Lightning spell',
    group: 'Magic',
    about: 'A thunder-crack and an electric buzz (lightning staffs, storm weapons).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.08, f: 1500, type: 'highpass', vol: 1 });
      fx.noise(t + 0.02, { len: 0.9, f: [800, 150], type: 'lowpass', vol: 0.6, color: 'brown' });
      arc(fx, t, 0.3, 0.4);
    },
    alt: 'charged',
  },
  'spell-arcane': {
    id: 'spell-arcane',
    name: 'Arcane spell',
    group: 'Magic',
    about: 'A rising shimmering chord and a whoosh (staffs, wands, runes, relics).',
    make: (fx, t) => {
      [523, 659, 784, 1047].forEach((f, i) => fx.tone(t + i * 0.02, { len: 0.45, f: [f, f * 1.5], vol: 0.09, vib: [6, 0.01] }));
      fx.noise(t, { len: 0.4, f: [800, 3000], q: 2, vol: 0.3 });
    },
    alt: 'charged',
  },
  'spell-dark': {
    id: 'spell-dark',
    name: 'Dark spell',
    group: 'Magic',
    about: 'A reversed swell, a groaning drone and a thump (blood, soul and cursed weapons).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.4, f: 1200, q: 1, vol: 0.4, a: 0.35 });
      fx.vox(t + 0.3, {
        len: 0.6,
        f: [110, 55],
        form: [
          [300, 1],
          [800, 0.5],
        ],
        breath: 0.5,
        rough: [9, 0.4],
        vol: 0.6,
      });
      fx.thud(t + 0.35, 90, 35, 0.3, 0.6);
    },
    alt: 'charged',
  },

  // Melee.
  sword: {
    id: 'sword',
    name: 'Sword',
    group: 'Melee',
    about: 'A keen whoosh with a faint ring of steel (swords, katanas, sabres, daggers higher).',
    make: (fx, t) => {
      whoosh(fx, t, 700, 2600, 0.28, 0.5, 1.5);
      fx.ring(t + 0.02, 3200, 0.25, 0.025);
    },
    alt: 'heavy',
  },
  blunt: {
    id: 'blunt',
    name: 'Blunt weapon',
    group: 'Melee',
    about: 'A low swish (bats, pipes, crowbars, wrenches, clubs, maces).',
    make: (fx, t) => whoosh(fx, t, 350, 1100, 0.3, 0.55),
    alt: 'heavy',
  },
  'heavy-blunt': {
    id: 'heavy-blunt',
    name: 'Heavy swing',
    group: 'Melee',
    about: 'A slow, deep swing (sledgehammers, warhammers, greatswords, battle axes).',
    make: (fx, t) => whoosh(fx, t, 250, 800, 0.45, 0.6, 1.1),
    alt: 'heavy',
  },
  chainsaw: {
    id: 'chainsaw',
    name: 'Chainsaw',
    group: 'Melee',
    about: 'An engine revving and the chain screaming (circular saws at a higher pitch).',
    make: (fx, t) => {
      fx.vox(t, {
        len: 0.7,
        f: [55, 95, 80],
        form: [
          [400, 1, 2],
          [1200, 0.6, 3],
          [2600, 0.3, 3],
        ],
        rough: [28, 0.9],
        drive: 2,
        a: 0.03,
        vol: 0.7,
      });
      fx.noise(t, { len: 0.7, f: 3000, q: 1, vol: 0.25, am: [55, 0.8], a: 0.05 });
    },
    alt: 'heavy',
    cls: 'gun',
  },
  'energy-blade': {
    id: 'energy-blade',
    name: 'Energy blade',
    group: 'Melee',
    about: 'A humming blade swept through the air (plasma blades, energy swords).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.4, f: [110, 150, 100], wave: 'sawtooth', vol: 0.14, vib: [9, 0.02], a: 0.03 });
      fx.tone(t, { len: 0.4, f: [111.5, 152, 101], wave: 'sawtooth', vol: 0.1, a: 0.03 });
      whoosh(fx, t, 1200, 3000, 0.35, 0.3, 3);
      fx.grains(t, 5, 0.3, [3000, 7000], 0.08);
    },
    alt: 'heavy',
  },
  spear: {
    id: 'spear',
    name: 'Spear thrust',
    group: 'Melee',
    about: 'A short, sharp thrust (spears, tridents, polearms, staffs).',
    make: (fx, t) => {
      whoosh(fx, t, 900, 2000, 0.18, 0.45, 1.5);
      fx.click(t + 0.01, 1400, 0.1, 0.02);
    },
    alt: 'heavy',
  },
  fist: {
    id: 'fist',
    name: 'Power fist',
    group: 'Melee',
    about: 'A servo whine and a pneumatic punch (power fists, mechanical weapons).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.12, f: [400, 900], wave: 'sawtooth', vol: 0.07 });
      whoosh(fx, t + 0.03, 500, 1400, 0.2, 0.4);
      fx.noise(t + 0.1, { len: 0.1, f: 3000, type: 'highpass', vol: 0.2 });
    },
    alt: 'heavy',
  },
  'shock-baton': {
    id: 'shock-baton',
    name: 'Shock baton',
    group: 'Melee',
    about: 'A swish and a crackle (electrified batons, stun weapons).',
    make: (fx, t) => {
      whoosh(fx, t, 400, 1200, 0.25, 0.45);
      arc(fx, t + 0.05, 0.2, 0.3);
    },
    alt: 'heavy',
  },
  claw: {
    id: 'claw',
    name: 'Claw',
    group: 'Melee',
    about: 'Three quick slashing swishes (claw weapons, bone blades).',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) whoosh(fx, t + i * 0.06, 900, 2800, 0.12, 0.35, 2);
    },
    alt: 'heavy',
  },
  throw: {
    id: 'throw',
    name: 'Throw',
    group: 'Melee',
    about: 'An arm throwing something (grenades, knives, axes).',
    make: (fx, t) => {
      whoosh(fx, t, 500, 1600, 0.3, 0.4, 1);
      fx.noise(t, { len: 0.1, f: 3000, type: 'highpass', vol: 0.06 });
    },
    alt: 'heavy',
  },
  'throw-rock': {
    id: 'throw-rock',
    name: 'Rock throw (light)',
    group: 'Melee',
    about: 'A quick arm swing and a tumbling rock (throwing stones, slings at a higher pitch).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.12, f: 2600, q: 0.8, vol: 0.08, a: 0.04, color: 'pink' });
      whoosh(fx, t + 0.04, 600, 1800, 0.22, 0.4, 1.3);
      fx.noise(t + 0.1, { len: 0.25, f: [1400, 900], q: 2, vol: 0.12, a: 0.05, am: [fx.r(14, 22), 0.9] });
    },
    alt: 'heavy',
  },
  'throw-javelin': {
    id: 'throw-javelin',
    name: 'Javelin throw (heavy)',
    group: 'Melee',
    about: 'A full-body throw and a long shaft hissing away, flexing as it flies (javelins, spears).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.2, f: 2200, q: 0.8, vol: 0.1, a: 0.08, color: 'pink' });
      whoosh(fx, t + 0.08, 400, 1300, 0.45, 0.55, 1.1);
      fx.noise(t + 0.15, { len: 0.5, f: [1600, 700], q: 3, vol: 0.12, a: 0.1 });
      fx.tone(t + 0.15, { len: 0.45, f: [190, 160], wave: 'triangle', vol: 0.03, am: [fx.r(9, 13), 0.8], a: 0.05 });
    },
    alt: 'heavy',
  },
  'throw-flick': {
    id: 'throw-flick',
    name: 'Throw flick (light)',
    group: 'Melee',
    about: 'A quick wrist flick (throwing stars, throwing knives, darts).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.05, f: 2800, q: 0.8, vol: 0.06, color: 'pink' });
      whoosh(fx, t + 0.02, 1400, 3800, 0.12, 0.35, 2);
    },
    alt: 'double',
  },
  'throw-star': {
    id: 'throw-star',
    name: 'Throwing star (flick and whirr)',
    group: 'Melee',
    about: 'A flick and a spinning star whirring away.',
    make: (fx, t) => {
      whoosh(fx, t, 1400, 3800, 0.1, 0.3, 2);
      starWhirr(fx, t + 0.04, 0.4, 0.5);
    },
    alt: 'double',
  },
  blowgun: {
    id: 'blowgun',
    name: 'Blowgun',
    group: 'Oddities',
    about: 'A short, soft puff of breath and a hiss down the tube (a silent weapon).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: [900, 1500], q: 1.2, vol: 0.5, a: 0.01, color: 'pink' });
      fx.noise(t + 0.01, { len: 0.09, f: [2600, 1800], q: 2, vol: 0.25, a: 0.01 });
      fx.thud(t + 0.005, 180, 120, 0.03, 0.12);
    },
    alt: 'double',
    cls: 'handling',
  },
  'swing-knife': {
    id: 'swing-knife',
    name: 'Knife swing (light)',
    group: 'Melee',
    about: 'A quick, thin slash of air (knives, daggers, karambits, machetes a little lower).',
    make: (fx, t) => {
      whoosh(fx, t, fx.r(1800, 2400), fx.r(4200, 5200), fx.r(0.1, 0.14), 0.4, 2.5);
      fx.noise(t, { len: 0.04, f: 3000, q: 0.8, vol: 0.05, color: 'pink' });
    },
    alt: 'double',
  },
  'swing-sword': {
    id: 'swing-sword',
    name: 'Sword swing',
    group: 'Melee',
    about: 'A clean, keen sweep with a whisper of steel (swords, sabres, katanas, hatchets, axes).',
    make: (fx, t) => {
      const len = fx.r(0.24, 0.32);
      whoosh(fx, t, fx.r(650, 800), fx.r(2400, 3000), len, 0.5, 1.6);
      fx.noise(t + len * 0.3, { len: len * 0.6, f: [5000, 7000], q: 4, vol: 0.05, a: len * 0.2 });
      if (fx.chance(0.5)) fx.ring(t + 0.02, fx.r(3000, 3600), 0.3, 0.02, GLASS);
    },
    alt: 'heavy',
  },
  'swing-heavy': {
    id: 'swing-heavy',
    name: 'Heavy two-handed swing',
    group: 'Melee',
    about: 'A slow, deep, wide whoosh with effort (greatswords, battle axes, war hammers, giant weapons).',
    make: (fx, t) => {
      const len = fx.r(0.5, 0.65);
      fx.noise(t, { len: 0.15, f: 2000, q: 0.7, vol: 0.06, a: 0.05, color: 'pink' });
      whoosh(fx, t + 0.05, fx.r(180, 240), fx.r(650, 850), len, 0.65, 1);
      fx.noise(t + 0.05, { len, f: [90, 220, 80], type: 'lowpass', vol: 0.3, a: len * 0.45, color: 'brown' });
    },
    alt: 'heavy',
  },
  'swing-polearm': {
    id: 'swing-polearm',
    name: 'Polearm sweep',
    group: 'Melee',
    about: 'A long, wide arc passing from one side to the other (halberds, glaives, scythes, quarterstaffs).',
    make: (fx, t) => {
      const len = fx.r(0.55, 0.7);
      fx.noise(t, { len, f: [400, 1800, 900, 350], q: 1.3, vol: 0.5, a: len * 0.45, pan: -0.35 });
      fx.noise(t + len * 0.3, { len: len * 0.6, f: [2500, 1200], q: 2, vol: 0.15, a: len * 0.2, pan: 0.35 });
    },
    alt: 'heavy',
  },
  'electric-saw': {
    id: 'electric-saw',
    name: 'Electric saw',
    group: 'Melee',
    about: 'A high electric motor whine and the blade biting (circular saws, electric chainsaws, buzzsaws).',
    make: (fx, t) => {
      electricWhine(fx, t, 0.7, [1, 1.25, 1.1], 0.5);
      fx.grains(t + 0.1, 12, 0.5, [2500, 6000], 0.2);
    },
    alt: 'heavy',
    cls: 'gun',
  },
  'power-hammer': {
    id: 'power-hammer',
    name: 'Powered hammer',
    group: 'Melee',
    about: 'A servo wind-up, a heavy swing and a piston thump (powered hammers, gravity mauls, pneumatic weapons).',
    make: (fx, t) => {
      fx.tone(t, { len: 0.25, f: [150, 450], wave: 'sawtooth', vol: 0.07, a: 0.2 });
      whoosh(fx, t + 0.15, 220, 700, 0.4, 0.55, 1);
      fx.noise(t + 0.45, { len: 0.15, f: 3000, type: 'highpass', vol: 0.3 });
      fx.thud(t + 0.45, 90, 40, 0.2, 0.7);
    },
    alt: 'charged',
  },
  slingshot: {
    id: 'slingshot',
    name: 'Slingshot',
    group: 'Oddities',
    about: 'The rubber band snapping forward (slingshots, catapults, wrist rockets).',
    make: (fx, t) => {
      fx.noise(t, { len: 0.05, f: fx.r(1000, 1400), q: 2, vol: 0.7 });
      fx.tone(t, { len: 0.08, f: [fx.r(380, 450), 140], wave: 'triangle', vol: 0.2 });
      fx.click(t + 0.005, 2200, 0.3, 0.008, 3);
      fx.noise(t + 0.03, { len: 0.25, f: [3000, 1800], q: 3, vol: 0.12, a: 0.05 });
    },
    alt: 'double',
    cls: 'melee',
  },
  sling: {
    id: 'sling',
    name: 'Sling',
    group: 'Oddities',
    about: 'Two quick whirls overhead and the release (slings, bolas).',
    make: (fx, t) => {
      for (let i = 0; i < 2; i++) whoosh(fx, t + i * 0.22, 500, 1500, 0.2, 0.35, 1.5, i ? 0.3 : -0.3);
      whoosh(fx, t + 0.44, 700, 2600, 0.18, 0.5, 2);
      fx.click(t + 0.5, 2000, 0.15, 0.01, 2);
    },
    alt: 'double',
  },
  'harpoon-underwater': {
    id: 'harpoon-underwater',
    name: 'Harpoon gun (underwater)',
    group: 'Oddities',
    about: 'A muffled thunk, a rush of bubbles and the line paying out (spearguns fired under water).',
    make: (fx, t) => {
      fx.thud(t, 140, 55, 0.12, 0.9);
      fx.noise(t, { len: 0.25, f: [500, 200], type: 'lowpass', vol: 0.7, color: 'pink' });
      fx.tone(t + 0.02, { len: 0.5, f: [300, 150], wave: 'triangle', vol: 0.04, am: [50, 0.8] });
      for (let i = 0; i < 12; i++) {
        const f = fx.r(250, 600);
        fx.tone(t + 0.03 + fx.r(0, 0.5), { len: fx.r(0.04, 0.1), f: [f, f * fx.r(1.6, 2.2)], vol: fx.r(0.04, 0.09) });
      }
    },
    alt: 'charged',
  },
};

/** A two-stroke engine: a rough, driven buzz at the firing rate (Hz points over `len`). */
function chainsawEngine(fx: Fx, t: number, len: number, f: readonly number[], vol: number): void {
  fx.vox(t, {
    len,
    f,
    form: [
      [420, 1, 2],
      [1150, 0.6, 3],
      [2600, 0.3, 3],
    ],
    rough: [f[0] * 0.5, 0.9],
    drive: 2,
    a: 0.04,
    hold: len * 0.7,
    vol,
    wander: 0.03,
  });
  fx.noise(t, { len, f: f.map((x) => x * 30), q: 1.2, vol: vol * 0.35, a: 0.04, hold: len * 0.7, am: [f[0], 0.8] });
}

/** An electric motor's whine: a pure high tone with its harmonics and a fizz, at multiples `k` of 220 Hz. */
function electricWhine(fx: Fx, t: number, len: number, k: readonly number[], vol: number): void {
  fx.tone(t, { len, f: k.map((x) => 220 * x), wave: 'sawtooth', vol: vol * 0.08, a: 0.05, hold: len * 0.6 });
  fx.tone(t, { len, f: k.map((x) => 660 * x), vol: vol * 0.1, a: 0.05, hold: len * 0.6, vib: [7, 0.004] });
  fx.noise(t, { len, f: k.map((x) => 3200 * x), q: 3, vol: vol * 0.4, a: 0.05, hold: len * 0.6, am: [220, 0.5] });
}

/** A spinning blade whirring through the air: noise pulsed at the spin rate, Doppler falling. */
function starWhirr(fx: Fx, t: number, len: number, vol: number): void {
  fx.noise(t, { len, f: [3800, 2600], q: 4, vol, a: len * 0.15, am: [fx.r(28, 36), 1] });
  fx.tone(t, { len: len * 0.9, f: [2900, 2300], vol: vol * 0.05, am: [fx.r(28, 36), 1], a: len * 0.1 });
}

/** The weapon sound presets, for a weapon pack's `"sound": { "preset": … }`. */
export const WEAPON_SOUNDS: readonly { id: string; name: string; group: string; about: string; alt: string; classic: boolean }[] = Object.entries(GUNS).map(
  ([id, g]) => ({
    id,
    name: g.name,
    group: g.group,
    about: g.about,
    alt: g.alt ?? 'double',
    /** One of the game's own weapon sounds, kept exactly as it was. */
    classic: !!g.classic,
  }),
);

/** Is this a weapon sound preset? (A renamed preset's old id counts: src/assets/renamed.ts.) */
export const isWeaponSound = (id: string): boolean => soundPresetId(id) in GUNS;

/** Loudness class of a weapon preset. */
export function weaponClass(id: string): LoudnessClass {
  const g = GUNS[soundPresetId(id)];
  if (!g) return 'gun';
  return g.cls ?? (g.group === 'Melee' ? 'melee' : g.group === 'Energy' ? 'energy' : g.group === 'Magic' ? 'magic' : 'gun');
}

/** One shot of a gun preset (no alt, no trims). */
function shot(fx: Fx, t: number, g: Gun, k: Classic | null, loud = 1): void {
  if (g.classic) {
    const c = k ?? new Classic(fx.ctx, fx.noiseBuf.white, fx.dest, fx.rng);
    const was = c.dest;
    c.dest = loud !== 1 ? fx.bus(0, loud).dest : fx.dest;
    c.pitch = fx.pitch;
    c.make(g.classic, t);
    c.dest = was;
    c.pitch = 1;
    return;
  }
  gunshot(fx, t, g, loud);
}

/**
 * Play a weapon sound preset (WEAPON_SOUNDS) into `dest`. `pitch` makes a
 * variant (1 = as designed; 1.15 a smaller gun, 0.85 a bigger one); `alt`
 * plays its second fire mode. Every shot varies a little. Unknown presets
 * play the pistol. Returns about how long it lasts, in seconds.
 */
export function playWeapon(
  ctx: BaseAudioContext,
  dest: AudioNode,
  preset: string,
  opts: { pitch?: number; alt?: boolean; gain?: number; delay?: number; rng?: Rand; classic?: Classic } = {},
): number {
  const id = GUNS[soundPresetId(preset)] ? soundPresetId(preset) : 'pistol';
  const g = GUNS[id];
  const fx = new Fx(ctx, dest, opts.rng);
  const pitch = Math.max(0.25, Math.min(4, opts.pitch ?? 1)) * fx.v(1, 0.025);
  fx.pitch = pitch;
  fx.stretch = Math.pow(pitch, -0.3);
  const trim = g.classic ? 0 : (LEVEL.weapons[id] ?? 0);
  const main = (g.classic ? fx : fx.limit()).bus(0, dbToGain(trim) * (opts.gain ?? 1));
  const t = ctx.currentTime + (opts.delay ?? 0);
  const k = opts.classic ?? null;
  const heavier = (p: number, s: number) => {
    const b = main.into(main.dest);
    b.pitch = pitch * p;
    b.stretch = fx.stretch * s;
    return b;
  };
  if (!opts.alt) {
    shot(main, t, g, k);
    return 1.2;
  }
  switch (g.alt ?? 'double') {
    case 'double':
      shot(main, t, g, k);
      shot(main, t + 0.09, g, k, 0.8);
      return 1.3;
    case 'burst':
      for (let i = 0; i < 3; i++) shot(main, t + i * 0.07, g, k, 1 - i * 0.08);
      return 1.4;
    case 'grenade':
      main.thud(t, 120, 45, 0.15, 0.8);
      main.noise(t, { len: 0.18, f: [700, 150], type: 'lowpass', vol: 0.7 });
      main.tone(t, { len: 0.12, f: [260, 180], wave: 'triangle', vol: 0.15 });
      clack(main, t + 0.03, 2400, 0.2);
      return 0.5;
    case 'slug':
      shot(heavier(0.85, 1.2), t, g, k, 1.2);
      return 1.5;
    case 'heavy':
      shot(heavier(0.8, 1.35), t, g, k, 1.1);
      return 1;
    case 'charged': {
      main.tone(t, { len: 0.45, f: [200, 1600], wave: 'sawtooth', vol: 0.06, a: 0.4 });
      main.tone(t, { len: 0.45, f: [400, 3200], vol: 0.05, a: 0.4 });
      const big = heavier(0.8, 1.3);
      shot(big, t + 0.45, g, k, 1.2);
      big.thud(t + 0.45, 110, 35, 0.3, 0.5);
      return 1.8;
    }
  }
}

// ------------------------------------------------------------ footsteps

/** Surfaces with their own footsteps, for `playStep` (also the `step-<surface>` presets). */
export const SURFACES = [
  'concrete',
  'metal',
  'grate',
  'wood',
  'stone',
  'ancient',
  'tile',
  'dirt',
  'grass',
  'leaves',
  'sand',
  'snow',
  'ice',
  'mud',
  'water',
  'gravel',
  'carpet',
] as const;
export type Surface = (typeof SURFACES)[number];

/** The footstep presets, one per surface. */
const STEP_PRESETS: readonly { id: string; surface: Surface; name: string }[] = [
  { id: 'step-concrete', surface: 'concrete', name: 'Footstep on concrete' },
  { id: 'step-metal', surface: 'metal', name: 'Footstep on a metal floor' },
  { id: 'step-grate', surface: 'grate', name: 'Footstep on a metal grate' },
  { id: 'step-wood', surface: 'wood', name: 'Footstep on wooden boards' },
  { id: 'step-stone', surface: 'stone', name: 'Footstep on stone' },
  { id: 'step-ancient', surface: 'ancient', name: 'Footstep on ancient stone (gritty, hollow)' },
  { id: 'step-tile', surface: 'tile', name: 'Footstep on tiles' },
  { id: 'step-dirt', surface: 'dirt', name: 'Footstep on dirt' },
  { id: 'step-grass', surface: 'grass', name: 'Footstep on grass' },
  { id: 'step-leaves', surface: 'leaves', name: 'Footstep on dry leaves' },
  { id: 'step-sand', surface: 'sand', name: 'Footstep on sand' },
  { id: 'step-snow', surface: 'snow', name: 'Footstep on snow' },
  { id: 'step-ice', surface: 'ice', name: 'Footstep on ice' },
  { id: 'step-mud', surface: 'mud', name: 'Footstep on mud' },
  { id: 'step-water', surface: 'water', name: 'Footstep on shallow water' },
  { id: 'step-gravel', surface: 'gravel', name: 'Footstep on gravel' },
  { id: 'step-carpet', surface: 'carpet', name: 'Footstep on carpet' },
];

/** One footfall: the heel, then the toe. `k` scales loudness (running, landing). */
function footfall(fx: Fx, t: number, s: Surface, k: number, land: boolean): void {
  const toe = t + fx.r(0.035, 0.055) * (land ? 0.6 : 1);
  const p = fx.r(-0.15, 0.15);
  if (land) fx.thud(t, 95, 45, 0.12, 0.7 * k, p);
  switch (s) {
    case 'concrete':
    case 'stone':
    case 'ancient': {
      fx.thud(t, 115, 70, 0.05, 0.45 * k, p);
      fx.noise(t, { len: 0.05, f: [900, 500], type: 'lowpass', vol: 0.55 * k, pan: p });
      fx.noise(t, { len: 0.03, f: 3000, type: 'highpass', vol: (s === 'concrete' ? 0.1 : 0.16) * k, pan: p });
      fx.noise(toe, { len: 0.035, f: 1600, q: 1.5, vol: 0.22 * k, pan: p });
      if (s !== 'concrete') fx.noise(t + 0.02, { len: 0.22, f: 650, type: 'lowpass', vol: 0.06 * k, pan: -p });
      if (s === 'ancient') {
        fx.noise(t, { len: 0.12, f: 2600, type: 'highpass', vol: 0.12 * k, a: 0.02, pan: p });
        fx.noise(t, { len: 0.28, f: fx.r(160, 200), q: 8, vol: 0.5 * k, pan: p });
        fx.grains(t, 5, 0.1, [2500, 6000], 0.06 * k);
      }
      break;
    }
    case 'metal':
    case 'grate': {
      const f = fx.r(380, 470);
      fx.thud(t, 125, 80, 0.05, 0.35 * k, p);
      fx.ring(t, f, 0.25, 0.08 * k, METAL, p);
      fx.click(t, 2500, 0.25 * k, 0.01, 2, p);
      fx.ring(toe, f * fx.r(1.2, 1.4), 0.15, 0.04 * k, METAL, p);
      if (s === 'grate') fx.grains(t + 0.01, 5, 0.09, [3000, 6000], 0.14 * k, 4, p);
      break;
    }
    case 'wood': {
      fx.noise(t, { len: 0.07, f: fx.r(280, 360), q: 4, vol: 0.9 * k, pan: p });
      fx.thud(t, 140, 90, 0.06, 0.35 * k, p);
      fx.noise(toe, { len: 0.04, f: 520, q: 3, vol: 0.35 * k, pan: p });
      if (fx.chance(0.25)) creak(fx, t + 0.02, fx.r(0.18, 0.3), fx.r(140, 210), 0.04 * k);
      break;
    }
    case 'tile': {
      fx.click(t, fx.r(2200, 2800), 0.55 * k, 0.015, 3, p);
      fx.thud(t, 180, 110, 0.03, 0.3 * k, p);
      fx.click(toe, fx.r(3000, 3500), 0.3 * k, 0.012, 3, p);
      fx.noise(t + 0.01, { len: 0.15, f: 2200, q: 1, vol: 0.03 * k, pan: -p });
      break;
    }
    case 'dirt': {
      fx.noise(t, { len: 0.08, f: [500, 250], type: 'lowpass', vol: 0.7 * k, color: 'pink', pan: p });
      fx.grains(t, 5, 0.06, [800, 2000], 0.15 * k, 2, p);
      fx.noise(toe, { len: 0.05, f: 700, type: 'lowpass', vol: 0.3 * k, pan: p });
      break;
    }
    case 'grass': {
      fx.noise(t, { len: 0.14, f: [2500, 3500], q: 0.8, vol: 0.28 * k, a: 0.03, pan: p });
      fx.noise(t, { len: 0.06, f: 400, type: 'lowpass', vol: 0.4 * k, pan: p });
      fx.noise(toe, { len: 0.1, f: [3000, 2200], q: 0.8, vol: 0.15 * k, a: 0.02, pan: p });
      break;
    }
    case 'leaves': {
      fx.grains(t, 14, 0.12, [1500, 5000], 0.4 * k, 1.5, p);
      fx.noise(t, { len: 0.12, f: 2000, type: 'highpass', vol: 0.18 * k, a: 0.01, pan: p });
      fx.grains(toe, 8, 0.08, [2000, 5000], 0.25 * k, 1.5, p);
      break;
    }
    case 'sand': {
      fx.noise(t, { len: 0.16, f: 1800, type: 'highpass', vol: 0.22 * k, a: 0.04, pan: p });
      fx.noise(t, { len: 0.07, f: 350, type: 'lowpass', vol: 0.35 * k, pan: p });
      fx.grains(t, 10, 0.12, [3000, 7000], 0.08 * k, 3, p);
      break;
    }
    case 'snow': {
      fx.grains(t, 18, 0.15, [1200, 3000], 0.35 * k, 2, p);
      fx.noise(t, { len: 0.16, f: [1600, 900], q: 1, vol: 0.22 * k, a: 0.03, pan: p });
      if (fx.chance(0.3)) fx.tone(t + 0.05, { len: 0.05, f: [1200, 1500], vol: 0.025 * k });
      break;
    }
    case 'ice': {
      fx.click(t, 3800, 0.45 * k, 0.01, 3, p);
      fx.thud(t, 160, 100, 0.03, 0.3 * k, p);
      fx.click(toe, 4200, 0.25 * k, 0.008, 3, p);
      if (fx.chance(0.2)) {
        fx.noise(t + 0.02, { len: 0.05, f: 2500, type: 'highpass', vol: 0.22 * k });
        fx.ring(t + 0.02, 2100, 0.15, 0.03 * k, GLASS);
      }
      break;
    }
    case 'mud': {
      fx.noise(t, { len: 0.16, f: [300, 1100], type: 'lowpass', q: 3, vol: 0.7 * k, pan: p });
      fx.tone(t + 0.12, { len: 0.04, f: [180, 500], vol: 0.18 * k });
      fx.noise(t + 0.1, { len: 0.1, f: 600, q: 2, vol: 0.2 * k, pan: p });
      break;
    }
    case 'water': {
      fx.noise(t, { len: 0.2, f: [1100, 400], q: 1.3, vol: 0.45 * k, pan: p });
      fx.noise(t + 0.02, { len: 0.08, f: 3500, type: 'highpass', vol: 0.12 * k, pan: p });
      drops(fx, t + 0.06, 3, 0.05 * k, 0.15);
      break;
    }
    case 'gravel': {
      fx.grains(t, 22, 0.14, [900, 4500], 0.5 * k, 2.5, p);
      fx.noise(t, { len: 0.07, f: 600, type: 'lowpass', vol: 0.4 * k, pan: p });
      fx.noise(t, { len: 0.1, f: 2500, type: 'highpass', vol: 0.1 * k, pan: p });
      break;
    }
    case 'carpet': {
      fx.noise(t, { len: 0.07, f: [350, 200], type: 'lowpass', vol: 0.5 * k, pan: p });
      fx.noise(t, { len: 0.05, f: 1500, q: 0.7, vol: 0.06 * k, pan: p });
      break;
    }
  }
}

/** Play a footstep on a surface (SURFACES) into `dest`. Unknown surfaces sound like concrete. */
export function playStep(
  ctx: BaseAudioContext,
  dest: AudioNode,
  surface: string,
  opts: { run?: boolean; land?: boolean; gain?: number; pitch?: number; delay?: number; rng?: Rand } = {},
): void {
  const s = (SURFACES as readonly string[]).includes(surface) ? (surface as Surface) : 'concrete';
  const fx = new Fx(ctx, dest, opts.rng);
  fx.pitch = (opts.pitch ?? 1) * fx.v(1, 0.05);
  const k = opts.land ? 1.6 : opts.run ? 1.3 : 1;
  const bus = fx
    .limit()
    .bus(0, dbToGain(LEVEL.presets[`step-${s}`] ?? 0) * (opts.gain ?? 1))
    .bus(1);
  footfall(bus, ctx.currentTime + (opts.delay ?? 0), s, k * fx.v(1, 0.12), !!opts.land);
}

// ------------------------------------------------------------ presets

interface Preset {
  name: string;
  group: string;
  cls: LoudnessClass;
  make: Make;
}

type Recipes = Record<string, { id?: string; name: string; make: Make; cls?: LoudnessClass }>;

/** Weapon handling: magazines, slides, bolts, pumps, shells, scopes, reloads. */
const HANDLING: Recipes = {
  'mag-out': {
    id: 'mag-out',
    name: 'Magazine out',
    make: (fx, t) => {
      clack(fx, t, 2500, 0.4);
      slide(fx, t + 0.02, 1200, 800, 0.08, 0.3);
      fx.grains(t + 0.05, 2, 0.05, [3000, 5000], 0.15);
    },
  },
  'mag-in': {
    id: 'mag-in',
    name: 'Magazine in',
    make: (fx, t) => {
      slide(fx, t, 800, 1400, 0.06, 0.3);
      clack(fx, t + 0.06, 1800, 0.7);
    },
  },
  'mag-drop': {
    id: 'mag-drop',
    name: 'Empty magazine drops',
    make: (fx, t) => {
      fx.thud(t, 260, 140, 0.04, 0.4);
      fx.ring(t, 900, 0.15, 0.1);
      fx.click(t + 0.12, 2200, 0.2);
      fx.ring(t + 0.12, 1100, 0.08, 0.04);
    },
  },
  'slide-back': {
    id: 'slide-back',
    name: 'Pistol slide pulled back',
    make: (fx, t) => {
      slide(fx, t, 1800, 3000, 0.05, 0.4);
      fx.click(t + 0.05, 3500, 0.4);
    },
  },
  'slide-release': {
    id: 'slide-release',
    name: 'Pistol slide snaps forward',
    make: (fx, t) => {
      clack(fx, t, 2600, 0.8);
      fx.ring(t, 1700, 0.08, 0.05);
    },
  },
  cock: {
    id: 'cock',
    name: 'Charging handle (rifle cocked)',
    make: (fx, t) => {
      slide(fx, t, 1500, 2600, 0.07, 0.35);
      fx.click(t + 0.08, 3000, 0.35);
      slide(fx, t + 0.16, 2600, 1500, 0.06, 0.3);
      clack(fx, t + 0.22, 2200, 0.6);
    },
  },
  'bolt-open': {
    id: 'bolt-open',
    name: 'Bolt lifted and drawn back',
    make: (fx, t) => {
      clack(fx, t, 1800, 0.45);
      slide(fx, t + 0.05, 1500, 2600, 0.09, 0.35);
      fx.ring(t + 0.12, 5200, 0.12, 0.04, GLASS);
    },
  },
  'bolt-close': {
    id: 'bolt-close',
    name: 'Bolt pushed home and locked',
    make: (fx, t) => {
      slide(fx, t, 2600, 1500, 0.07, 0.35);
      clack(fx, t + 0.08, 2300, 0.6);
    },
  },
  pump: {
    id: 'pump',
    name: 'Shotgun pump',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: 2000, type: 'highpass', vol: 0.4 });
      clack(fx, t + 0.04, 1200, 0.5);
      fx.noise(t + 0.18, { len: 0.06, f: 1800, type: 'highpass', vol: 0.4 });
      clack(fx, t + 0.22, 1500, 0.6);
    },
  },
  'shell-insert': {
    id: 'shell-insert',
    name: 'Shell pushed in',
    make: (fx, t) => {
      slide(fx, t, 900, 1300, 0.05, 0.3);
      clack(fx, t + 0.05, 1500, 0.45);
    },
  },
  'shell-eject': {
    id: 'shell-eject',
    name: 'Brass case bouncing',
    cls: 'step',
    make: (fx, t) => {
      let at = t;
      let v = 0.08;
      for (let i = 0; i < 3; i++) {
        fx.ring(at, fx.r(4800, 5600), 0.09, v, GLASS, fx.r(-0.3, 0.3));
        at += 0.12 * Math.pow(0.6, i);
        v *= 0.55;
      }
    },
  },
  'shotgun-shell-drop': {
    id: 'shotgun-shell-drop',
    name: 'Shotgun hull bouncing',
    cls: 'step',
    make: (fx, t) => {
      fx.thud(t, 400, 250, 0.03, 0.3);
      fx.click(t, 1800, 0.25);
      fx.click(t + 0.1, 1500, 0.15);
      fx.click(t + 0.16, 1700, 0.08);
    },
  },
  'cylinder-open': {
    id: 'cylinder-open',
    name: 'Revolver cylinder swung out',
    make: (fx, t) => {
      clack(fx, t, 2000, 0.4);
      fx.grains(t + 0.04, 3, 0.06, [3000, 4500], 0.2, 5);
    },
  },
  'cylinder-spin': {
    id: 'cylinder-spin',
    name: 'Revolver cylinder spun',
    make: (fx, t) => {
      let at = t;
      for (let i = 0; i < 12; i++) {
        fx.click(at, 3800, 0.25 * (1 - i / 14), 0.006, 5);
        at += 0.025 + i * 0.006;
      }
    },
  },
  'cylinder-close': {
    id: 'cylinder-close',
    name: 'Revolver cylinder snapped shut',
    make: (fx, t) => {
      clack(fx, t, 1900, 0.7);
      fx.ring(t, 2400, 0.1, 0.04);
    },
  },
  'belt-feed': {
    id: 'belt-feed',
    name: 'Machine-gun belt loaded',
    make: (fx, t) => {
      clack(fx, t, 1600, 0.5);
      fx.grains(t + 0.15, 14, 0.4, [2500, 6000], 0.25, 4);
      clack(fx, t + 0.7, 1400, 0.7);
    },
  },
  'cell-out': {
    id: 'cell-out',
    name: 'Energy cell ejected',
    make: (fx, t) => {
      fx.noise(t, { len: 0.1, f: 3000, type: 'highpass', vol: 0.35 });
      clack(fx, t + 0.03, 2200, 0.35);
      fx.tone(t, { len: 0.4, f: [900, 200], wave: 'sawtooth', vol: 0.05 });
    },
  },
  'cell-in': {
    id: 'cell-in',
    name: 'Energy cell inserted (charges up)',
    make: (fx, t) => {
      clack(fx, t, 2000, 0.5);
      fx.tone(t + 0.05, { len: 0.45, f: [200, 1100], wave: 'sawtooth', vol: 0.05 });
      beep(fx, t + 0.5, 1760, 0.06, 0.07);
    },
  },
  draw: {
    id: 'draw',
    name: 'Weapon drawn (switch to)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.2, f: 2500, q: 0.8, vol: 0.2, a: 0.06, color: 'pink' });
      fx.click(t + 0.12, 3000, 0.25);
      fx.grains(t + 0.1, 2, 0.06, [2500, 4000], 0.1);
    },
  },
  holster: {
    id: 'holster',
    name: 'Weapon put away',
    make: (fx, t) => {
      fx.click(t, 2600, 0.2);
      fx.noise(t + 0.03, { len: 0.22, f: 2000, q: 0.8, vol: 0.18, a: 0.08, color: 'pink' });
    },
  },
  inspect: {
    id: 'inspect',
    name: 'Weapon inspected (handling)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.3, f: 2200, q: 0.8, vol: 0.15, a: 0.1, color: 'pink' });
      fx.click(t + 0.2, 2800, 0.2);
      slide(fx, t + 0.45, 1600, 2200, 0.05, 0.15);
      fx.click(t + 0.52, 3200, 0.25);
      fx.noise(t + 0.6, { len: 0.25, f: 1800, q: 0.8, vol: 0.12, a: 0.08, color: 'pink' });
    },
  },
  'scope-in': {
    id: 'scope-in',
    name: 'Aiming down the scope',
    make: (fx, t) => {
      fx.noise(t, { len: 0.12, f: 2000, q: 0.8, vol: 0.15, a: 0.04, color: 'pink' });
      fx.tone(t + 0.04, { len: 0.15, f: [800, 1200], vol: 0.02 });
      fx.click(t + 0.12, 3600, 0.2);
    },
  },
  'scope-out': {
    id: 'scope-out',
    name: 'Lowering the scope',
    make: (fx, t) => {
      fx.click(t, 3200, 0.15);
      fx.noise(t + 0.02, { len: 0.12, f: 1800, q: 0.8, vol: 0.12, a: 0.04, color: 'pink' });
    },
  },
  'dry-fire-heavy': {
    id: 'dry-fire-heavy',
    name: 'Empty click (heavy weapon)',
    make: (fx, t) => {
      clack(fx, t, 1500, 0.5);
      fx.thud(t, 200, 120, 0.04, 0.2);
    },
  },
  'dry-fire-energy': {
    id: 'dry-fire-energy',
    name: 'Empty energy weapon (fizzle)',
    make: (fx, t) => {
      fx.tone(t, { len: 0.18, f: [600, 200], wave: 'square', vol: 0.05 });
      fx.noise(t, { len: 0.15, f: 4000, type: 'highpass', vol: 0.15, am: [40, 0.8] });
    },
  },
  overheat: {
    id: 'overheat',
    name: 'Energy weapon overheats (vents)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.9, f: 3500, type: 'highpass', vol: 0.4, a: 0.02, hold: 0.3 });
      fx.tone(t, { len: 0.8, f: [1600, 300], wave: 'sawtooth', vol: 0.05 });
      fx.ring(t + 0.8, 2200, 0.2, 0.04, GLASS);
    },
  },
  'charge-up': {
    id: 'charge-up',
    name: 'Charging up',
    make: (fx, t) => {
      fx.tone(t, { len: 0.9, f: [150, 1500], wave: 'sawtooth', vol: 0.06, a: 0.8, vib: [14, 0.02] });
      fx.tone(t, { len: 0.9, f: [300, 3000], vol: 0.05, a: 0.8 });
    },
  },
  'arrow-nock': {
    id: 'arrow-nock',
    name: 'Arrow nocked on the string',
    make: (fx, t) => {
      fx.noise(t, { len: 0.12, f: [1200, 1800], q: 3, vol: 0.15, a: 0.04 });
      fx.click(t + 0.12, 1800, 0.3, 0.012, 4);
    },
  },
  unsheathe: {
    id: 'unsheathe',
    name: 'Blade drawn from its sheath',
    make: (fx, t) => {
      const len = fx.r(0.35, 0.45);
      fx.noise(t, { len, f: [2500, 5500], q: 3, vol: 0.4, a: len * 0.4 });
      fx.noise(t, { len, f: [6000, 8000], q: 5, vol: 0.12, a: len * 0.5 });
      fx.ring(t + len * 0.85, fx.r(2800, 3300), 0.7, 0.04, GLASS);
      fx.click(t + len * 0.85, 4000, 0.2, 0.006, 3);
    },
  },
  'inspect-shing': {
    id: 'inspect-shing',
    name: 'Inspecting a blade (a bright shing)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.25, f: [4000, 7000], q: 4, vol: 0.25, a: 0.12 });
      fx.ring(t + 0.15, fx.r(3200, 3800), 1.1, 0.05, GLASS);
      fx.ring(t + 0.15, fx.r(5200, 5800), 0.8, 0.02, GLASS);
    },
  },
  'slingshot-stretch': {
    id: 'slingshot-stretch',
    name: 'Slingshot band stretched back',
    make: (fx, t) => {
      const len = fx.r(0.45, 0.6);
      fx.vox(t, {
        len,
        f: [fx.r(160, 200), fx.r(320, 380)],
        form: [
          [900, 1, 4],
          [2200, 0.4, 5],
        ],
        rough: [fx.r(40, 60), 0.9],
        vol: 0.08,
        a: len * 0.4,
        hold: len * 0.5,
        wander: 0.04,
      });
      fx.noise(t, { len, f: [1500, 2500], q: 2, vol: 0.06, a: len * 0.5 });
    },
  },
  'chainsaw-rev': {
    id: 'chainsaw-rev',
    name: 'Chainsaw revving',
    cls: 'gun',
    make: (fx, t) => {
      const top = fx.r(105, 125);
      chainsawEngine(fx, t, fx.r(0.9, 1.2), [42, top, top * 0.95, 48], 0.6);
    },
  },
  'chainsaw-stop': {
    id: 'chainsaw-stop',
    name: 'Chainsaw shut down',
    cls: 'melee',
    make: (fx, t) => {
      chainsawEngine(fx, t, 0.8, [44, 30, 20], 0.5);
      const n = 3 + Math.floor(fx.r(0, 3));
      let at = t + 0.75;
      for (let i = 0; i < n; i++) {
        fx.thud(at, 85, 50, 0.06, 0.45 * (1 - i / (n + 1)));
        fx.noise(at, { len: 0.06, f: 500, q: 2, vol: 0.2 * (1 - i / (n + 1)) });
        at += 0.12 + i * 0.07;
      }
      fx.ring(at, 900, 0.2, 0.02);
    },
  },
  'electric-saw-rev': {
    id: 'electric-saw-rev',
    name: 'Electric saw spinning up and down',
    cls: 'gun',
    make: (fx, t) => electricWhine(fx, t, 1.2, [0.5, 1.3, 1.25, 0.6], 0.55),
  },
  'blowgun-load': {
    id: 'blowgun-load',
    name: 'Blowgun dart slid in (small click)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: [2000, 2800], q: 3, vol: 0.12, a: 0.02 });
      fx.click(t + 0.06, 3200, 0.35, 0.006, 4);
    },
  },
  'bolt-load': {
    id: 'bolt-load',
    name: 'Crossbow bolt laid in the groove',
    make: (fx, t) => {
      fx.noise(t, { len: 0.12, f: [900, 1300], q: 3, vol: 0.2, a: 0.03 });
      clack(fx, t + 0.12, 1600, 0.4);
    },
  },
  'crossbow-cock': {
    id: 'crossbow-cock',
    name: 'Crossbow string drawn and cocked',
    make: (fx, t) => {
      creak(fx, t, 0.35, 120, 0.05);
      clack(fx, t + 0.35, 1300, 0.7);
    },
  },
  'chainsaw-start': {
    id: 'chainsaw-start',
    name: 'Chainsaw pull-cord start: sputters, then catches',
    cls: 'melee',
    make: (fx, t) => {
      // One to three pulls of the cord; the failed ones sputter, the last one catches.
      const pulls = 1 + Math.floor(fx.r(0, 3));
      let at = t;
      for (let p = 0; p < pulls; p++) {
        fx.noise(at, { len: 0.22, f: [700, 2600], q: 1.5, vol: 0.25, a: 0.05 });
        fx.click(at + 0.2, 1800, 0.15);
        const putts = p === pulls - 1 ? 6 : 2 + Math.floor(fx.r(0, 3));
        for (let i = 0; i < putts; i++) {
          const k = p === pulls - 1 ? 1 : 1 - i / putts;
          fx.thud(at + 0.25 + i * fx.r(0.06, 0.1), 90, 55, 0.05, 0.45 * k);
          fx.noise(at + 0.25 + i * fx.r(0.06, 0.1), { len: 0.05, f: 600, q: 1.5, vol: 0.25 * k });
        }
        at += p === pulls - 1 ? 0.6 : fx.r(0.8, 1.1);
      }
      chainsawEngine(fx, at, 1.1, [60, 95, 44, 42], 0.5);
    },
  },
  'chainsaw-cut': {
    id: 'chainsaw-cut',
    name: 'Chainsaw cutting',
    cls: 'gun',
    make: (fx, t) => {
      fx.vox(t, {
        len: 0.8,
        f: [70, 62, 68],
        form: [
          [400, 1, 2],
          [1300, 0.7, 3],
          [2800, 0.4, 3],
        ],
        rough: [24, 0.95],
        drive: 2.5,
        vol: 0.7,
      });
      fx.noise(t, { len: 0.8, f: 2200, q: 1, vol: 0.35, am: [60, 0.9], a: 0.03, hold: 0.4 });
      fx.grains(t, 20, 0.7, [1500, 5000], 0.2);
    },
  },
};

/** Composed reloads, one per weapon family: [seconds, handling preset]. */
const RELOADS: Record<string, { id?: string; name: string; steps: readonly (readonly [number, string])[] }> = {
  'reload-pistol': {
    id: 'reload-pistol',
    name: 'Pistol reload',
    steps: [
      [0, 'mag-out'],
      [0.45, 'mag-in'],
      [0.8, 'slide-release'],
    ],
  },
  'reload-rifle': {
    id: 'reload-rifle',
    name: 'Rifle reload',
    steps: [
      [0, 'mag-out'],
      [0.15, 'mag-drop'],
      [0.65, 'mag-in'],
      [1.0, 'cock'],
    ],
  },
  'reload-smg': {
    id: 'reload-smg',
    name: 'SMG reload',
    steps: [
      [0, 'mag-out'],
      [0.4, 'mag-in'],
      [0.7, 'cock'],
    ],
  },
  'reload-shotgun': {
    id: 'reload-shotgun',
    name: 'Shotgun reload (two shells and a pump)',
    steps: [
      [0, 'shell-insert'],
      [0.32, 'shell-insert'],
      [0.75, 'pump'],
    ],
  },
  'reload-revolver': {
    id: 'reload-revolver',
    name: 'Revolver reload',
    steps: [
      [0, 'cylinder-open'],
      [0.25, 'shell-eject'],
      [0.6, 'shell-insert'],
      [0.8, 'shell-insert'],
      [1.1, 'cylinder-close'],
      [1.25, 'cylinder-spin'],
    ],
  },
  'reload-bolt': {
    id: 'reload-bolt',
    name: 'Bolt-action reload',
    steps: [
      [0, 'bolt-open'],
      [0.35, 'shell-insert'],
      [0.6, 'shell-insert'],
      [0.95, 'bolt-close'],
    ],
  },
  'reload-lmg': {
    id: 'reload-lmg',
    name: 'Machine-gun reload',
    steps: [
      [0, 'mag-out'],
      [0.3, 'belt-feed'],
      [1.3, 'cock'],
    ],
  },
  'reload-energy': {
    id: 'reload-energy',
    name: 'Energy weapon reload',
    steps: [
      [0, 'cell-out'],
      [0.45, 'cell-in'],
    ],
  },
  'reload-rocket': {
    id: 'reload-rocket',
    name: 'Rocket launcher reload',
    steps: [
      [0, 'slide-back'],
      [0.3, 'mag-in'],
      [0.65, 'bolt-close'],
    ],
  },
};
for (const [id, r] of Object.entries(RELOADS)) {
  HANDLING[id] = { name: r.name, make: (fx, t) => r.steps.forEach(([at, part]) => HANDLING[part].make(fx, t + at)) };
}

/** Hits: melee impacts, arrows and bullets striking. */
const HITS: Recipes = {
  'hit-flesh': {
    id: 'hit-flesh',
    name: 'Hit on flesh',
    make: (fx, t) => {
      fx.thud(t, 140, 60, 0.12, 0.9);
      fx.noise(t, { len: 0.12, f: [1500, 300], type: 'lowpass', vol: 0.7 });
      fx.noise(t + 0.01, { len: 0.1, f: 700, q: 2, vol: 0.3 });
    },
  },
  'hit-metal': {
    id: 'hit-metal',
    name: 'Hit on metal (clang)',
    make: (fx, t) => {
      fx.ring(t, fx.r(550, 700), 0.6, 0.2);
      fx.click(t, 3000, 0.6, 0.01, 1.5);
      fx.thud(t, 200, 100, 0.05, 0.4);
    },
  },
  'hit-wood': {
    id: 'hit-wood',
    name: 'Hit on wood (knock)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.09, f: fx.r(350, 450), q: 5, vol: 1.2 });
      fx.thud(t, 180, 100, 0.06, 0.5);
      fx.click(t, 1800, 0.3, 0.01, 2);
    },
  },
  'hit-stone': {
    id: 'hit-stone',
    name: 'Hit on stone',
    make: (fx, t) => {
      fx.noise(t, { len: 0.05, f: 2000, type: 'highpass', vol: 0.6 });
      fx.thud(t, 160, 70, 0.06, 0.6);
      fx.grains(t + 0.02, 10, 0.25, [2000, 6000], 0.25);
    },
  },
  'blade-clash': {
    id: 'blade-clash',
    name: 'Blades clashing (sword hit)',
    make: (fx, t) => {
      fx.ring(t, fx.r(1700, 2000), 0.8, 0.14);
      fx.ring(t, fx.r(2900, 3300), 0.5, 0.06);
      fx.click(t, 4500, 0.6, 0.008, 1);
      fx.noise(t, { len: 0.15, f: 5000, type: 'highpass', vol: 0.25 });
    },
  },
  'knife-stab': {
    id: 'knife-stab',
    name: 'Knife stab',
    make: (fx, t) => {
      fx.noise(t, { len: 0.05, f: 1200, q: 2, vol: 0.6 });
      fx.thud(t + 0.01, 150, 80, 0.06, 0.6);
      fx.noise(t + 0.02, { len: 0.08, f: [900, 400], type: 'lowpass', vol: 0.4 });
    },
  },
  'blunt-hit': {
    id: 'blunt-hit',
    name: 'Blunt hit (bonk)',
    make: (fx, t) => {
      fx.thud(t, 120, 55, 0.12, 1);
      fx.noise(t, { len: 0.08, f: 900, type: 'lowpass', vol: 0.7 });
      fx.click(t, 1200, 0.3, 0.015, 2);
    },
  },
  'arrow-hit-wood': {
    id: 'arrow-hit-wood',
    name: 'Arrow thunks into wood',
    make: (fx, t) => {
      fx.thud(t, 250, 120, 0.06, 0.7);
      fx.noise(t, { len: 0.08, f: 900, q: 2, vol: 0.6 });
      fx.tone(t + 0.01, { len: 0.35, f: 175, wave: 'triangle', vol: 0.08, am: [26, 1] });
    },
  },
  'arrow-hit-flesh': {
    id: 'arrow-hit-flesh',
    name: 'Arrow hits flesh',
    make: (fx, t) => {
      fx.thud(t, 160, 70, 0.08, 0.8);
      fx.noise(t, { len: 0.1, f: [1200, 300], type: 'lowpass', vol: 0.6 });
    },
  },
  'arrow-hit-stone': {
    id: 'arrow-hit-stone',
    name: 'Arrow glances off stone',
    make: (fx, t) => {
      fx.click(t, 3500, 0.6, 0.01, 1.5);
      fx.ring(t, 1900, 0.08, 0.05, GLASS);
      fx.click(t + 0.1, 2500, 0.2);
      fx.click(t + 0.17, 2200, 0.12);
    },
  },
  'arrow-hit-metal': {
    id: 'arrow-hit-metal',
    name: 'Arrow hits metal',
    make: (fx, t) => {
      fx.ring(t, 1300, 0.35, 0.12);
      fx.click(t, 3500, 0.5);
    },
  },
  'arrow-flight': {
    id: 'arrow-flight',
    name: 'Arrow flying past',
    make: (fx, t) => {
      fx.noise(t, { len: 0.5, f: [1800, 2600, 900], q: 2, vol: 0.4, a: 0.2 });
      fx.tone(t, { len: 0.45, f: [3000, 2200], vol: 0.015, a: 0.2 });
    },
  },
  'bullet-ricochet': {
    id: 'bullet-ricochet',
    name: 'Bullet ricochet',
    make: (fx, t) => {
      fx.click(t, 3500, 0.5);
      fx.tone(t, { len: 0.35, f: [3200, 1200], vol: 0.12, vib: [40, 0.03] });
      fx.noise(t, { len: 0.3, f: [4000, 1500], q: 4, vol: 0.2 });
    },
  },
  'bullet-impact': {
    id: 'bullet-impact',
    name: 'Bullet hits a wall',
    make: (fx, t) => {
      fx.noise(t, { len: 0.06, f: 1800, type: 'highpass', vol: 0.5 });
      fx.thud(t, 220, 100, 0.04, 0.4);
      fx.grains(t + 0.01, 6, 0.15, [2000, 6000], 0.2);
    },
  },
  'shell-whiz': {
    id: 'shell-whiz',
    name: 'Bullet whizzing past',
    make: (fx, t) => {
      fx.noise(t, { len: 0.18, f: [5000, 2500], q: 3, vol: 0.35, a: 0.08 });
      fx.tone(t, { len: 0.15, f: [3500, 2000], vol: 0.03, a: 0.07 });
    },
  },
  'rock-hit-stone': {
    id: 'rock-hit-stone',
    name: 'Rock cracks on stone (and bounces)',
    make: (fx, t) => {
      // Two stones knocking: a hard, woody-bright clack, then one to three smaller bounces.
      let at = t;
      let v = 1;
      const bounces = 1 + Math.floor(fx.r(0, 3));
      for (let i = 0; i <= bounces; i++) {
        fx.noise(at, { len: 0.035, f: fx.r(1300, 2300), q: fx.r(4, 7), vol: 1.1 * v });
        fx.noise(at, { len: 0.02, f: fx.r(3500, 5000), q: 3, vol: 0.35 * v });
        fx.thud(at, fx.r(200, 260), 120, 0.03, 0.4 * v);
        at += fx.r(0.1, 0.18) * Math.pow(0.7, i);
        v *= fx.r(0.35, 0.55);
      }
      fx.grains(t + 0.01, 6, 0.15, [2500, 6000], 0.15);
    },
  },
  'rock-hit-ground': {
    id: 'rock-hit-ground',
    name: 'Rock lands on the ground (earth, grass)',
    make: (fx, t) => {
      fx.thud(t, fx.r(130, 170), 60, 0.08, 0.9);
      fx.noise(t, { len: 0.1, f: [700, 300], type: 'lowpass', vol: 0.8, color: 'pink' });
      fx.grains(t, 8, 0.12, [800, 2500], 0.2, 2);
      if (fx.chance(0.6)) {
        const b = t + fx.r(0.12, 0.2);
        fx.thud(b, 150, 70, 0.05, 0.35);
        fx.noise(b, { len: 0.06, f: 500, type: 'lowpass', vol: 0.3 });
      }
    },
  },
  'rock-hit-flesh': {
    id: 'rock-hit-flesh',
    name: 'Rock hits flesh',
    make: (fx, t) => {
      fx.thud(t, fx.r(120, 150), 55, 0.1, 1);
      fx.noise(t, { len: 0.08, f: [1300, 400], type: 'lowpass', vol: 0.8 });
      fx.noise(t, { len: 0.03, f: 1800, q: 2, vol: 0.4 });
    },
  },
  'javelin-hit-wood': {
    id: 'javelin-hit-wood',
    name: 'Javelin thuds into wood (the shaft quivers)',
    make: (fx, t) => {
      fx.thud(t, 220, 90, 0.08, 0.9);
      fx.noise(t, { len: 0.1, f: fx.r(600, 800), q: 3, vol: 0.9 });
      fx.click(t, 1800, 0.3, 0.012, 2);
      fx.tone(t + 0.01, { len: 0.7, f: fx.r(105, 125), wave: 'triangle', vol: 0.1, am: [fx.r(16, 22), 1] });
    },
  },
  'javelin-hit-earth': {
    id: 'javelin-hit-earth',
    name: 'Javelin sticks in the earth',
    make: (fx, t) => {
      fx.thud(t, 140, 55, 0.12, 0.9);
      fx.noise(t, { len: 0.15, f: [600, 250], type: 'lowpass', vol: 0.8, color: 'pink' });
      fx.grains(t + 0.01, 8, 0.15, [700, 2200], 0.2, 2);
      fx.tone(t + 0.02, { len: 0.5, f: fx.r(95, 115), wave: 'triangle', vol: 0.05, am: [fx.r(14, 20), 1] });
    },
  },
  'javelin-hit-flesh': {
    id: 'javelin-hit-flesh',
    name: 'Javelin hits flesh',
    make: (fx, t) => {
      fx.noise(t, { len: 0.04, f: 1400, q: 2, vol: 0.5 });
      fx.thud(t, 150, 55, 0.14, 1);
      fx.noise(t + 0.01, { len: 0.14, f: [1200, 300], type: 'lowpass', vol: 0.7 });
      fx.tone(t + 0.03, { len: 0.3, f: 110, wave: 'triangle', vol: 0.03, am: [18, 1] });
    },
  },
  'star-whirr': { id: 'star-whirr', name: 'Throwing star spinning past', make: (fx, t) => starWhirr(fx, t, 0.45, 0.5) },
  'blade-hit-flesh': {
    id: 'blade-hit-flesh',
    name: 'Blade hits flesh (slice)',
    make: (fx, t) => {
      fx.noise(t, { len: fx.r(0.1, 0.16), f: [fx.r(2600, 3400), 900], q: 2, vol: 0.6, a: 0.005 });
      fx.thud(t + 0.01, 150, 70, 0.08, 0.5);
      fx.noise(t + 0.02, { len: 0.12, f: [1200, 400], type: 'lowpass', vol: 0.45, color: 'pink' });
    },
  },
  'blade-hit-metal': {
    id: 'blade-hit-metal',
    name: 'Blade hits metal (sharp clang and scrape)',
    make: (fx, t) => {
      fx.click(t, 4800, 0.7, 0.006, 1.5);
      fx.ring(t, fx.r(1500, 1900), 0.6, 0.12);
      fx.ring(t, fx.r(3300, 3900), 0.4, 0.05, GLASS);
      fx.noise(t + 0.02, { len: fx.r(0.12, 0.2), f: [5000, 3000], q: 3, vol: 0.2 });
      fx.grains(t, 5, 0.15, [4000, 8000], 0.12, 4);
    },
  },
  'blade-hit-wood': {
    id: 'blade-hit-wood',
    name: 'Blade chops into wood',
    make: (fx, t) => {
      fx.noise(t, { len: 0.08, f: fx.r(450, 600), q: 4, vol: 1 });
      fx.click(t, 2600, 0.4, 0.01, 2);
      fx.thud(t, 200, 110, 0.05, 0.4);
      if (fx.chance(0.5)) fx.noise(t + 0.03, { len: 0.08, f: 1800, q: 3, vol: 0.2 });
    },
  },
  'blunt-hit-flesh': {
    id: 'blunt-hit-flesh',
    name: 'Blunt hit on flesh (meaty thud)',
    make: (fx, t) => {
      fx.thud(t, fx.r(100, 130), 50, 0.14, 1);
      fx.noise(t, { len: 0.1, f: [900, 250], type: 'lowpass', vol: 0.8, color: 'pink' });
      fx.noise(t, { len: 0.04, f: 1500, q: 2, vol: 0.25 });
    },
  },
  'blunt-hit-metal': {
    id: 'blunt-hit-metal',
    name: 'Blunt hit on metal (dull clang)',
    make: (fx, t) => {
      fx.thud(t, 130, 60, 0.1, 0.8);
      fx.ring(t, fx.r(320, 440), 0.9, 0.2);
      fx.click(t, 2000, 0.5, 0.01, 1.5);
    },
  },
  'blunt-hit-wood': {
    id: 'blunt-hit-wood',
    name: 'Blunt hit on wood (deep knock)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.12, f: fx.r(220, 300), q: 4, vol: 1.1 });
      fx.thud(t, 140, 70, 0.1, 0.7);
      fx.click(t, 1400, 0.3, 0.012, 2);
    },
  },
  'sword-block': {
    id: 'sword-block',
    name: 'Sword block (ringing clang)',
    make: (fx, t) => {
      fx.click(t, 4200, 0.8, 0.006, 1.2);
      fx.ring(t, fx.r(1100, 1300), 1.2, 0.15);
      fx.ring(t, fx.r(2300, 2700), 0.9, 0.07, GLASS);
      fx.thud(t, 180, 90, 0.06, 0.4);
      fx.noise(t + 0.03, { len: 0.25, f: [4500, 2500], q: 2.5, vol: 0.15 });
      fx.grains(t, 6, 0.2, [5000, 9000], 0.1, 5);
    },
  },
  'shock-hit': {
    id: 'shock-hit',
    name: 'Shock baton hit (zap on contact)',
    make: (fx, t) => {
      fx.thud(t, 140, 70, 0.08, 0.7);
      arc(fx, t, fx.r(0.3, 0.45), 0.6);
      fx.tone(t, { len: 0.3, f: [1800, 600], wave: 'square', vol: 0.04 });
    },
  },
  'energy-blade-hit': {
    id: 'energy-blade-hit',
    name: 'Energy blade hit (sizzle and flare)',
    make: (fx, t) => {
      fx.thud(t, 160, 80, 0.06, 0.5);
      fx.tone(t, { len: 0.4, f: [180, 90], wave: 'sawtooth', vol: 0.15, vib: [20, 0.05] });
      fx.noise(t, { len: 0.45, f: 4000, type: 'highpass', vol: 0.3, am: [60, 0.7] });
      crackle(fx, t, 0.4, 0.3, 14);
    },
  },
  'power-hammer-hit': {
    id: 'power-hammer-hit',
    name: 'Powered hammer impact (piston slam)',
    cls: 'heavy',
    make: (fx, t) => {
      fx.thud(t, 75, 30, 0.45, 1);
      fx.noise(t, { len: 0.3, f: [1500, 200], type: 'lowpass', vol: 0.8 });
      fx.noise(t + 0.05, { len: 0.5, f: 3500, type: 'highpass', vol: 0.25, a: 0.02 });
      fx.ring(t, fx.r(220, 280), 0.8, 0.08);
      fx.grains(t + 0.02, 10, 0.4, [1500, 5000], 0.2, 2);
    },
  },
  'stone-whizz': {
    id: 'stone-whizz',
    name: 'Stone whizzing past',
    make: (fx, t) => {
      fx.noise(t, { len: 0.3, f: [2200, 3200, 1600], q: 4, vol: 0.4, a: 0.12 });
      fx.tone(t, { len: 0.25, f: [1900, 1400], vol: 0.02, a: 0.1 });
    },
  },
  'harpoon-line': {
    id: 'harpoon-line',
    name: 'Harpoon line whizzing out',
    make: (fx, t) => {
      fx.noise(t, { len: 0.9, f: [2600, 1800], q: 3, vol: 0.3, a: 0.03, hold: 0.4, am: [fx.r(60, 80), 0.8] });
      fx.tone(t, { len: 0.9, f: [700, 450], wave: 'sawtooth', vol: 0.03, a: 0.03, hold: 0.4, am: [fx.r(60, 80), 0.8] });
    },
  },
  'harpoon-hit': {
    id: 'harpoon-hit',
    name: 'Harpoon barbs bite in',
    make: (fx, t) => {
      fx.thud(t, 170, 65, 0.12, 0.9);
      fx.noise(t, { len: 0.12, f: [1400, 400], type: 'lowpass', vol: 0.6 });
      fx.click(t + 0.03, 2200, 0.3, 0.01, 3);
      fx.noise(t + 0.08, { len: 0.2, f: [900, 1600], q: 4, vol: 0.2, am: [35, 0.8] });
      fx.tone(t + 0.02, { len: 0.35, f: 140, wave: 'triangle', vol: 0.04, am: [20, 1] });
    },
  },
  'star-hit-metal': {
    id: 'star-hit-metal',
    name: 'Throwing star hits metal (ting)',
    make: (fx, t) => {
      fx.click(t, 5000, 0.7, 0.006, 1.5);
      fx.ring(t, fx.r(2800, 3400), 0.6, 0.09, GLASS);
      fx.ring(t, fx.r(1300, 1600), 0.3, 0.05);
    },
  },
  'star-hit-wood': {
    id: 'star-hit-wood',
    name: 'Throwing star thunks into wood',
    make: (fx, t) => {
      fx.noise(t, { len: 0.05, f: fx.r(700, 900), q: 4, vol: 0.9 });
      fx.click(t, 3500, 0.35, 0.008, 2);
      fx.ring(t + 0.005, fx.r(2200, 2600), 0.18, 0.025, GLASS);
    },
  },
  'star-hit-flesh': {
    id: 'star-hit-flesh',
    name: 'Throwing star hits flesh',
    make: (fx, t) => {
      fx.noise(t, { len: 0.03, f: 3000, q: 2, vol: 0.4 });
      fx.thud(t, 170, 90, 0.05, 0.5);
      fx.noise(t + 0.005, { len: 0.06, f: [1400, 500], type: 'lowpass', vol: 0.5 });
    },
  },
  'dart-hit-wood': {
    id: 'dart-hit-wood',
    name: 'Dart sticks in wood (thock)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.04, f: fx.r(1000, 1300), q: 5, vol: 0.8 });
      fx.click(t, 2800, 0.3, 0.008, 3);
      fx.tone(t + 0.005, { len: 0.18, f: fx.r(260, 320), wave: 'triangle', vol: 0.03, am: [32, 1] });
    },
  },
  'dart-hit-flesh': {
    id: 'dart-hit-flesh',
    name: 'Dart hits flesh',
    make: (fx, t) => {
      fx.noise(t, { len: 0.03, f: 1800, q: 2, vol: 0.4 });
      fx.thud(t, 190, 110, 0.04, 0.4);
    },
  },
  'blowdart-hit-flesh': {
    id: 'blowdart-hit-flesh',
    name: 'Blowgun dart hits flesh (tiny)',
    cls: 'handling',
    make: (fx, t) => {
      fx.noise(t, { len: 0.02, f: 2600, q: 2, vol: 0.4 });
      fx.thud(t, 260, 160, 0.025, 0.25);
      fx.noise(t + 0.005, { len: 0.07, f: 700, type: 'lowpass', vol: 0.1 });
    },
  },
  'blowdart-hit-wood': {
    id: 'blowdart-hit-wood',
    name: 'Blowgun dart hits wood (tiny tick)',
    cls: 'handling',
    make: (fx, t) => {
      fx.click(t, fx.r(1700, 2100), 0.6, 0.012, 5);
      fx.noise(t, { len: 0.02, f: 3500, q: 3, vol: 0.2 });
      fx.ring(t, fx.r(380, 460), 0.07, 0.05, [
        [1, 1],
        [2.7, 0.4],
      ]);
    },
  },
};

/** Doors, gates, locks and things in the world to use. */
const OBJECTS: Recipes = {
  'portal-hum': {
    id: 'portal-hum',
    name: 'Portal hums and shimmers',
    make: (fx, t) => {
      const f = fx.r(95, 115);
      fx.tone(t, { len: 1.4, f: [f, f * 1.02, f], vol: 0.35, a: 0.4, wave: 'sawtooth', am: [6, 0.4] });
      fx.tone(t, { len: 1.4, f: f * 3.01, vol: 0.15, a: 0.5, vib: [5, 0.01] });
      fx.noise(t, { len: 1.4, f: [1800, 3600, 2200], q: 6, vol: 0.2, a: 0.5, am: [9, 0.6] });
    },
  },
  'door-open': {
    id: 'door-open',
    name: 'Door opens (wooden)',
    make: (fx, t) => {
      clack(fx, t, 1500, 0.4);
      creak(fx, t + 0.08, fx.r(0.4, 0.6), fx.r(150, 220), 0.06);
      whoosh(fx, t + 0.1, 300, 700, 0.5, 0.15, 0.8);
    },
  },
  'door-close': {
    id: 'door-close',
    name: 'Door closes (wooden)',
    make: (fx, t) => {
      whoosh(fx, t, 300, 600, 0.35, 0.12, 0.8);
      fx.thud(t + 0.3, 110, 60, 0.15, 0.8);
      fx.noise(t + 0.3, { len: 0.12, f: 400, q: 3, vol: 0.8 });
      clack(fx, t + 0.33, 1600, 0.4);
    },
  },
  'door-slam': {
    id: 'door-slam',
    name: 'Door slams',
    make: (fx, t) => {
      fx.thud(t, 100, 45, 0.25, 1);
      fx.noise(t, { len: 0.25, f: [1200, 200], type: 'lowpass', vol: 0.9 });
      fx.noise(t, { len: 0.1, f: 350, q: 3, vol: 0.8 });
      fx.grains(t + 0.05, 4, 0.2, [2000, 4000], 0.15);
    },
  },
  'door-creak': {
    id: 'door-creak',
    name: 'Door creaks slowly open',
    make: (fx, t) => {
      creak(fx, t, fx.r(1.2, 1.8), fx.r(110, 170), 0.08);
      creak(fx, t + 0.5, fx.r(0.6, 0.9), fx.r(200, 260), 0.04);
    },
  },
  'door-lock': {
    id: 'door-lock',
    name: 'Door locked (key turns, bolt shoots)',
    make: (fx, t) => {
      fx.grains(t, 3, 0.15, [2500, 4000], 0.3, 4);
      slide(fx, t + 0.2, 1500, 900, 0.08, 0.3);
      clack(fx, t + 0.28, 1200, 0.7);
    },
  },
  'door-unlock': {
    id: 'door-unlock',
    name: 'Door unlocked (bolt drawn back)',
    make: (fx, t) => {
      fx.grains(t, 3, 0.15, [2500, 4000], 0.3, 4);
      clack(fx, t + 0.2, 1400, 0.6);
      slide(fx, t + 0.24, 900, 1500, 0.08, 0.25);
      fx.click(t + 0.34, 2600, 0.3);
    },
  },
  'door-slide-open': {
    id: 'door-slide-open',
    name: 'Sliding door opens (sci-fi)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.3, f: 3000, type: 'highpass', vol: 0.4, a: 0.01 });
      fx.tone(t + 0.05, { len: 0.6, f: [180, 260, 200], wave: 'sawtooth', vol: 0.06, hold: 0.3 });
      fx.noise(t + 0.05, { len: 0.6, f: 600, q: 1.5, vol: 0.25, a: 0.1, hold: 0.3 });
      fx.thud(t + 0.65, 140, 80, 0.06, 0.4);
    },
  },
  'door-slide-close': {
    id: 'door-slide-close',
    name: 'Sliding door closes (sci-fi)',
    make: (fx, t) => {
      fx.tone(t, { len: 0.55, f: [200, 260, 170], wave: 'sawtooth', vol: 0.06, hold: 0.3 });
      fx.noise(t, { len: 0.55, f: 600, q: 1.5, vol: 0.25, a: 0.1, hold: 0.3 });
      fx.thud(t + 0.55, 120, 60, 0.1, 0.7);
      fx.noise(t + 0.55, { len: 0.25, f: 3000, type: 'highpass', vol: 0.3 });
    },
  },
  'door-metal-open': {
    id: 'door-metal-open',
    name: 'Heavy metal door opens',
    make: (fx, t) => {
      clack(fx, t, 900, 0.7);
      rumble(fx, t + 0.05, 1.2, 0.5, 90, 0.2);
      creak(fx, t + 0.1, 1.1, 75, 0.06, 0.8);
      fx.ring(t + 1.2, 260, 0.6, 0.15);
    },
  },
  'door-metal-close': {
    id: 'door-metal-close',
    name: 'Heavy metal door slams shut',
    make: (fx, t) => {
      rumble(fx, t, 0.7, 0.4, 90, 0.3);
      fx.thud(t + 0.65, 80, 35, 0.4, 1);
      fx.ring(t + 0.65, 180, 1.2, 0.2);
      fx.noise(t + 0.65, { len: 0.3, f: [1500, 300], type: 'lowpass', vol: 0.8 });
    },
  },
  'gate-open': {
    id: 'gate-open',
    name: 'Portcullis or gate grinding up',
    make: (fx, t) => {
      for (let i = 0; i < 10; i++) clack(fx, t + i * 0.16, fx.r(1100, 1500), 0.35);
      fx.grains(t, 40, 1.6, [2000, 6000], 0.2, 4);
      rumble(fx, t, 1.7, 0.35, 100, 0.1);
    },
  },
  'gate-close': {
    id: 'gate-close',
    name: 'Portcullis or gate crashing down',
    make: (fx, t) => {
      fx.grains(t, 20, 0.4, [2000, 6000], 0.3, 4);
      fx.thud(t + 0.4, 70, 30, 0.5, 1);
      fx.ring(t + 0.4, 150, 1, 0.15);
      fx.noise(t + 0.4, { len: 0.5, f: [1200, 200], type: 'lowpass', vol: 0.8 });
    },
  },
  keycard: {
    id: 'keycard',
    name: 'Keycard accepted',
    cls: 'ui',
    make: (fx, t) => {
      fx.noise(t, { len: 0.15, f: [2000, 3500], q: 2, vol: 0.25, a: 0.05 });
      beep(fx, t + 0.18, 1320, 0.07, 0.12);
      beep(fx, t + 0.27, 1760, 0.1, 0.12);
    },
  },
  'keycard-denied': {
    id: 'keycard-denied',
    name: 'Keycard refused',
    cls: 'ui',
    make: (fx, t) => {
      fx.noise(t, { len: 0.15, f: [2000, 3500], q: 2, vol: 0.25, a: 0.05 });
      beep(fx, t + 0.18, 220, 0.14, 0.16, 'sawtooth');
      beep(fx, t + 0.36, 220, 0.14, 0.16, 'sawtooth');
    },
  },
  'switch-toggle': {
    id: 'switch-toggle',
    name: 'Wall switch flicked',
    make: (fx, t) => {
      fx.click(t, 2400, 0.6, 0.01, 3);
      fx.thud(t, 400, 250, 0.02, 0.2);
      fx.noise(t + 0.004, { len: 0.05, f: 900, q: 2, vol: 0.35 });
    },
  },
  'button-press': {
    id: 'button-press',
    name: 'Console button with a soft beep',
    cls: 'ui',
    make: (fx, t) => {
      fx.click(t, 2000, 0.4, 0.01, 3);
      beep(fx, t + 0.02, 1046, 0.08, 0.06, 'sine');
    },
  },
  'lever-heavy': {
    id: 'lever-heavy',
    name: 'Heavy lever thrown',
    make: (fx, t) => {
      creak(fx, t, 0.3, 140, 0.04);
      clack(fx, t + 0.28, 700, 0.9);
      fx.thud(t + 0.28, 100, 50, 0.15, 0.6);
      fx.tone(t + 0.3, { len: 0.3, f: 160, wave: 'triangle', vol: 0.05, am: [22, 1] });
    },
  },
  valve: {
    id: 'valve',
    name: 'Valve wheel turned (and steam)',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) creak(fx, t + i * 0.35, 0.25, fx.r(250, 330), 0.04);
      fx.noise(t + 0.9, { len: 1.2, f: 3500, type: 'highpass', vol: 0.3, a: 0.2, hold: 0.4 });
    },
  },
  'elevator-ding': {
    id: 'elevator-ding',
    name: 'Elevator arrives (chime)',
    cls: 'ui',
    make: (fx, t) => {
      fx.ring(t, 1319, 1.2, 0.12, BELL);
      fx.ring(t + 0.4, 1047, 1.4, 0.12, BELL);
    },
  },
  'elevator-start': {
    id: 'elevator-start',
    name: 'Elevator starts',
    make: (fx, t) => {
      clack(fx, t, 800, 0.6);
      fx.tone(t + 0.05, { len: 1.2, f: [40, 60, 62], wave: 'sawtooth', vol: 0.12, a: 0.4, hold: 0.5 });
      fx.noise(t + 0.05, { len: 1.2, f: 300, type: 'lowpass', vol: 0.3, a: 0.4, hold: 0.5 });
    },
  },
  'elevator-stop': {
    id: 'elevator-stop',
    name: 'Elevator stops',
    make: (fx, t) => {
      fx.tone(t, { len: 0.8, f: [62, 40], wave: 'sawtooth', vol: 0.12, hold: 0.3 });
      fx.noise(t, { len: 0.8, f: 300, type: 'lowpass', vol: 0.3, hold: 0.3 });
      fx.thud(t + 0.7, 90, 40, 0.2, 0.8);
      clack(fx, t + 0.72, 900, 0.5);
    },
  },
  'terminal-beep': {
    id: 'terminal-beep',
    name: 'Terminal beep',
    cls: 'ui',
    make: (fx, t) => beep(fx, t, fx.pick([880, 988, 1175]), 0.08, 0.1),
  },
  'terminal-type': {
    id: 'terminal-type',
    name: 'Typing on a keyboard',
    make: (fx, t) => {
      let at = t;
      for (let i = 0; i < 9; i++) {
        fx.click(at, fx.r(1800, 2600), fx.r(0.3, 0.5), 0.012, 3);
        fx.thud(at, 300, 200, 0.02, 0.1);
        at += fx.r(0.06, 0.16);
      }
    },
  },
  'terminal-boot': {
    id: 'terminal-boot',
    name: 'Terminal starts up',
    cls: 'ui',
    make: (fx, t) => {
      fx.tone(t, { len: 1.2, f: [60, 60], wave: 'sawtooth', vol: 0.03, a: 0.3, hold: 0.8 });
      fx.noise(t, { len: 1.2, f: 3000, q: 4, vol: 0.06, a: 0.4, hold: 0.6 });
      [523, 659, 784].forEach((f, i) => beep(fx, t + 0.5 + i * 0.12, f, 0.1, 0.07, 'triangle'));
    },
  },
  'terminal-accept': {
    id: 'terminal-accept',
    name: 'Terminal: access granted',
    cls: 'ui',
    make: (fx, t) => {
      beep(fx, t, 988, 0.07, 0.1, 'triangle');
      beep(fx, t + 0.08, 1319, 0.14, 0.1, 'triangle');
    },
  },
  'terminal-error': {
    id: 'terminal-error',
    name: 'Terminal: error',
    cls: 'ui',
    make: (fx, t) => {
      beep(fx, t, 330, 0.12, 0.12, 'square');
      beep(fx, t + 0.15, 247, 0.22, 0.12, 'square');
    },
  },
  'computer-chatter': {
    id: 'computer-chatter',
    name: 'Computer data chatter',
    cls: 'ui',
    make: (fx, t) => {
      for (let i = 0; i < 10; i++) beep(fx, t + i * 0.07, fx.pick([1200, 1600, 2000, 2400, 1800]), 0.04, 0.05, 'square');
    },
  },
  alarm: {
    id: 'alarm',
    name: 'Alarm (one whoop)',
    make: (fx, t) => {
      fx.tone(t, { len: 0.9, f: [500, 1100], wave: 'sawtooth', vol: 0.12, a: 0.05, hold: 0.7 });
      fx.tone(t, { len: 0.9, f: [503, 1105], wave: 'square', vol: 0.06, a: 0.05, hold: 0.7 });
    },
  },
  klaxon: {
    id: 'klaxon',
    name: 'Klaxon (two blasts)',
    make: (fx, t) => {
      for (const at of [0, 0.55])
        fx.vox(t + at, {
          len: 0.45,
          f: 220,
          wave: 'sawtooth',
          form: [
            [800, 1, 3],
            [1600, 0.6, 4],
          ],
          drive: 2,
          a: 0.01,
          hold: 0.38,
          vol: 0.35,
          wander: 0,
        });
    },
  },
  siren: {
    id: 'siren',
    name: 'Siren (rising and falling)',
    make: (fx, t) => fx.tone(t, { len: 2.4, f: [600, 1200, 600], wave: 'triangle', vol: 0.2, a: 0.1, hold: 2 }),
  },
  'generator-start': {
    id: 'generator-start',
    name: 'Generator starts',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) fx.noise(t + i * 0.25, { len: 0.18, f: [700, 2000], q: 1.5, vol: 0.2 });
      for (let i = 0; i < 12; i++) fx.thud(t + 0.8 + i * Math.max(0.04, 0.12 - i * 0.008), 80, 50, 0.06, 0.5);
      fx.vox(t + 1.4, {
        len: 1.2,
        f: [35, 42, 40],
        form: [
          [300, 1, 2],
          [900, 0.5, 3],
        ],
        rough: [18, 0.8],
        a: 0.3,
        vol: 0.4,
      });
    },
  },
  'generator-stop': {
    id: 'generator-stop',
    name: 'Generator stops',
    make: (fx, t) => {
      fx.vox(t, {
        len: 1.4,
        f: [40, 20],
        form: [
          [300, 1, 2],
          [900, 0.5, 3],
        ],
        rough: [16, 0.9],
        vol: 0.4,
        hold: 0.6,
      });
      for (let i = 0; i < 5; i++) fx.thud(t + 1.2 + i * (0.12 + i * 0.05), 70, 45, 0.06, 0.4 * (1 - i / 6));
    },
  },
  'machine-start': {
    id: 'machine-start',
    name: 'Machine spins up',
    make: (fx, t) => {
      clack(fx, t, 900, 0.5);
      fx.tone(t, { len: 1.5, f: [40, 120, 125], wave: 'sawtooth', vol: 0.1, a: 1, hold: 0.3 });
      fx.noise(t, { len: 1.5, f: [200, 900], q: 2, vol: 0.25, a: 1, hold: 0.3 });
    },
  },
  'machine-stop': {
    id: 'machine-stop',
    name: 'Machine winds down',
    make: (fx, t) => {
      fx.tone(t, { len: 1.6, f: [125, 30], wave: 'sawtooth', vol: 0.1, hold: 0.5 });
      fx.noise(t, { len: 1.6, f: [900, 150], q: 2, vol: 0.25, hold: 0.5 });
      clack(fx, t + 1.5, 700, 0.4);
    },
  },
  'glass-break': { id: 'glass-break', name: 'Glass breaks', make: (fx, t) => shatter(fx, t, 1) },
  'wood-break': {
    id: 'wood-break',
    name: 'Crate or planks smash',
    make: (fx, t) => {
      for (let i = 0; i < 5; i++) fx.noise(t + fx.r(0, 0.12), { len: 0.08, f: fx.r(300, 900), q: 4, vol: 0.7 });
      fx.thud(t, 110, 50, 0.15, 0.8);
      fx.grains(t + 0.05, 25, 0.5, [800, 4000], 0.3, 2);
    },
  },
  'metal-impact': {
    id: 'metal-impact',
    name: 'Heavy metal impact',
    make: (fx, t) => {
      fx.ring(t, fx.r(180, 260), 1.2, 0.25);
      fx.thud(t, 90, 40, 0.3, 0.9);
      fx.noise(t, { len: 0.2, f: [2500, 400], type: 'lowpass', vol: 0.7 });
    },
  },
  'chest-open': {
    id: 'chest-open',
    name: 'Chest opened',
    make: (fx, t) => {
      clack(fx, t, 1300, 0.5);
      creak(fx, t + 0.1, 0.6, 180, 0.05);
      fx.thud(t + 0.7, 140, 80, 0.08, 0.4);
    },
  },
  drawer: {
    id: 'drawer',
    name: 'Drawer pulled out',
    make: (fx, t) => {
      fx.noise(t, { len: 0.35, f: [500, 800], q: 2, vol: 0.4, a: 0.05, hold: 0.15, am: [30, 0.6] });
      fx.thud(t + 0.33, 180, 100, 0.05, 0.4);
    },
  },
  'radio-on': {
    id: 'radio-on',
    name: 'Radio switched on',
    cls: 'ui',
    make: (fx, t) => {
      fx.click(t, 2000, 0.4);
      fx.noise(t + 0.02, { len: 0.5, f: 2500, q: 0.6, vol: 0.25, a: 0.01, hold: 0.3 });
      beep(fx, t + 0.4, 1000, 0.1, 0.05, 'sine');
    },
  },
  'fuse-spark': {
    id: 'fuse-spark',
    name: 'Fuse box sparks',
    make: (fx, t) => {
      arc(fx, t, 0.5, 0.5);
      fx.click(t, 2000, 0.6);
    },
  },
  'pressure-plate': {
    id: 'pressure-plate',
    name: 'Pressure plate sinks (click and grind)',
    make: (fx, t) => {
      fx.thud(t, 120, 60, 0.12, 0.6);
      clack(fx, t + 0.05, 900, 0.5);
      fx.noise(t + 0.1, { len: 0.4, f: 400, q: 2, vol: 0.3, am: [25, 0.7] });
    },
  },
  'trap-spikes': {
    id: 'trap-spikes',
    name: 'Spike trap shoots up',
    make: (fx, t) => {
      whoosh(fx, t, 800, 3000, 0.12, 0.5, 1.5);
      fx.ring(t + 0.1, 2400, 0.4, 0.08);
      fx.thud(t + 0.1, 150, 80, 0.05, 0.4);
    },
  },
  'bell-ring': {
    id: 'bell-ring',
    name: 'Bell rings',
    make: (fx, t) => fx.ring(t, fx.r(380, 440), 3, 0.2, BELL),
  },
};

/** The player: effort, breath, pickups and goals. */
const PLAYER: Recipes = {
  'heal-chime': {
    id: 'heal-chime',
    name: 'Healing glow (soft rising chime)',
    cls: 'ui',
    make: (fx, t) => {
      [784, 988, 1175].forEach((f, i) => fx.ring(t + i * 0.09, f, 0.7, 0.07, BELL));
      fx.noise(t, { len: 0.6, f: 6000, type: 'highpass', vol: 0.05, a: 0.2 });
    },
  },
  jump: {
    id: 'jump',
    name: 'Jump (a short effort and cloth)',
    make: (fx, t) => {
      breath(fx, t, 0.15, 0.25, false, 1.1);
      fx.noise(t, { len: 0.2, f: 2500, q: 0.8, vol: 0.1, a: 0.05, color: 'pink' });
    },
  },
  land: {
    id: 'land',
    name: 'Landing (thud and gear)',
    make: (fx, t) => {
      fx.thud(t, 95, 45, 0.15, 0.9);
      fx.noise(t, { len: 0.1, f: [800, 300], type: 'lowpass', vol: 0.6 });
      fx.grains(t + 0.02, 4, 0.1, [2500, 5000], 0.12);
    },
  },
  exertion: {
    id: 'exertion',
    name: 'Exertion grunt',
    make: (fx, t) => {
      fx.vox(t, {
        len: fx.r(0.18, 0.26),
        f: [fx.r(120, 140), fx.r(95, 110)],
        form: [
          [600, 1, 5],
          [1100, 0.6, 6],
          [2500, 0.25, 6],
        ],
        breath: 0.5,
        rough: [30, 0.3],
        a: 0.02,
        vol: 0.5,
      });
    },
  },
  'breath-heavy': {
    id: 'breath-heavy',
    name: 'Heavy breathing (tired)',
    make: (fx, t) => {
      for (let i = 0; i < 2; i++) {
        breath(fx, t + i * 0.9, 0.4, 0.35, true);
        breath(fx, t + i * 0.9 + 0.42, 0.45, 0.3, false);
      }
    },
  },
  'breath-scared': {
    id: 'breath-scared',
    name: 'Shaky, frightened breathing',
    make: (fx, t) => {
      for (let i = 0; i < 4; i++) breath(fx, t + i * 0.32, 0.2, 0.25, i % 2 === 0, 1.2);
      fx.noise(t, { len: 1.3, f: 1400, q: 1, vol: 0.05, am: [9, 0.8], color: 'pink' });
    },
  },
  heartbeat: {
    id: 'heartbeat',
    name: 'Heartbeat (lub-dub)',
    make: (fx, t) => {
      for (const at of [0, 0.8]) {
        fx.thud(t + at, 65, 40, 0.12, 0.9);
        fx.thud(t + at + 0.18, 55, 35, 0.14, 0.7);
      }
    },
  },
  'flashlight-flicker': {
    id: 'flashlight-flicker',
    name: 'Flashlight failing (buzz and flicker)',
    make: (fx, t) => {
      for (const at of [0, 0.12, 0.2, 0.45, 0.52]) fx.click(t + at, 3500, 0.3);
      fx.tone(t, { len: 0.7, f: 120, wave: 'sawtooth', vol: 0.03, am: [11, 1], hold: 0.5 });
    },
  },
  'item-pickup': {
    id: 'item-pickup',
    name: 'Item picked up',
    cls: 'ui',
    make: (fx, t) => {
      fx.noise(t, { len: 0.1, f: 2500, q: 0.8, vol: 0.15, color: 'pink' });
      fx.click(t + 0.04, 2600, 0.2);
      fx.tone(t + 0.05, { len: 0.15, f: [1320, 1760], wave: 'triangle', vol: 0.12 });
    },
  },
  'pickup-rock': {
    id: 'pickup-rock',
    name: 'Rock picked up (gritty scrape and knock)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.15, f: [1800, 2600], q: 1.5, vol: 0.25, a: 0.04, am: [30, 0.7] });
      fx.grains(t, 6, 0.12, [2000, 5000], 0.12, 2);
      fx.noise(t + 0.14, { len: 0.03, f: fx.r(1300, 1900), q: 5, vol: 0.5 });
      fx.noise(t + 0.08, { len: 0.15, f: 2500, q: 0.8, vol: 0.08, a: 0.05, color: 'pink' });
    },
  },
  'pickup-javelin': {
    id: 'pickup-javelin',
    name: 'Javelin pulled free and picked up',
    make: (fx, t) => {
      fx.noise(t, { len: 0.18, f: [500, 900], type: 'lowpass', vol: 0.4, a: 0.06, color: 'pink' });
      fx.grains(t + 0.05, 5, 0.1, [700, 2000], 0.12, 2);
      fx.noise(t + 0.2, { len: 0.1, f: 600, q: 3, vol: 0.3 });
      fx.tone(t + 0.2, { len: 0.3, f: 120, wave: 'triangle', vol: 0.03, am: [16, 1] });
      fx.noise(t + 0.25, { len: 0.18, f: 2300, q: 0.8, vol: 0.08, a: 0.05, color: 'pink' });
    },
  },
  collectible: {
    id: 'collectible',
    name: 'Collectible found (sparkle)',
    cls: 'ui',
    make: (fx, t) => {
      [1047, 1319, 1568, 2093].forEach((f, i) => fx.ring(t + i * 0.06, f, 0.5, 0.06, GLASS));
    },
  },
  objective: {
    id: 'objective',
    name: 'Objective complete',
    cls: 'ui',
    make: (fx, t) => {
      [392, 523, 659].forEach((f, i) => beep(fx, t + i * 0.1, f, 0.18, 0.1, 'triangle'));
      fx.tone(t + 0.3, { len: 0.8, f: 784, wave: 'triangle', vol: 0.12, vib: [5, 0.006] });
      fx.ring(t + 0.3, 1568, 0.8, 0.05, GLASS);
    },
  },
  'objective-new': {
    id: 'objective-new',
    name: 'New objective',
    cls: 'ui',
    make: (fx, t) => {
      beep(fx, t, 659, 0.12, 0.1, 'triangle');
      beep(fx, t + 0.14, 880, 0.2, 0.1, 'triangle');
    },
  },
  'objective-failed': {
    id: 'objective-failed',
    name: 'Objective failed',
    cls: 'ui',
    make: (fx, t) => {
      [392, 370, 294].forEach((f, i) => beep(fx, t + i * 0.16, f, 0.25, 0.1, 'triangle'));
    },
  },
  checkpoint: {
    id: 'checkpoint',
    name: 'Checkpoint reached',
    cls: 'ui',
    make: (fx, t) => {
      fx.tone(t, { len: 0.5, f: [440, 880], wave: 'sine', vol: 0.1 });
      fx.ring(t + 0.2, 1760, 0.6, 0.05, GLASS);
    },
  },
};

/** Horror: screams, whispers, knocks, scratches, drones and broken transmissions (all synthesised). */
const HORROR: Recipes = {
  'ghost-moan': {
    id: 'ghost-moan',
    name: 'Ghostly moan (hollow, wavering)',
    make: (fx, t) => {
      const f = fx.r(160, 230);
      fx.vox(t, {
        len: 2.2,
        f: [f, f * 1.25, f * 0.8],
        form: [
          [380, 1, 6],
          [800, 0.3, 8],
        ],
        form2: [300, 700],
        wave: 'sine',
        a: 0.6,
        vib: [4.5, 0.03],
        breath: 0.5,
        wander: 0.03,
        vol: 0.5,
      });
      fx.noise(t, { len: 2.2, f: [900, 600], q: 5, vol: 0.12, a: 0.8 });
    },
  },
  'object-rattle': {
    id: 'object-rattle',
    name: 'Objects rattle on their own',
    make: (fx, t) => {
      const n = 5 + Math.floor(fx.r(0, 5));
      for (let i = 0; i < n; i++) {
        const at = t + i * fx.r(0.04, 0.09);
        clack(fx, at, fx.r(600, 1500), 0.35);
        if (fx.chance(0.3)) fx.ring(at, fx.r(900, 1600), 0.15, 0.05, GLASS);
      }
    },
  },
  'flesh-squelch': {
    id: 'flesh-squelch',
    name: 'Wet flesh squelches',
    make: (fx, t) => {
      for (let i = 0; i < 2; i++) {
        const at = t + i * fx.r(0.2, 0.4);
        fx.noise(at, { len: 0.3, f: [fx.r(500, 800), 250], q: 3, vol: 0.6, a: 0.03, rate: 0.6 });
        fx.tone(at + 0.05, { len: 0.12, f: [fx.r(150, 250), 90], vol: 0.25 });
        fx.grains(at + 0.05, 4, 0.04, [600, 1400], 0.12);
      }
    },
  },
  'flies-buzz': {
    id: 'flies-buzz',
    name: 'Flies buzzing',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) {
        const f = fx.r(170, 240);
        const at = t + fx.r(0, 0.4);
        fx.tone(at, {
          len: fx.r(1, 1.6),
          f: [f, f * fx.r(0.85, 1.2), f * fx.r(0.85, 1.15)],
          vol: 0.15,
          a: 0.15,
          wave: 'sawtooth',
          am: [fx.r(10, 25), 0.5],
          pan: fx.r(-0.6, 0.6),
        });
      }
    },
  },
  'scream-distant': {
    id: 'scream-distant',
    name: 'Distant scream (inhuman, far off)',
    cls: 'distant',
    make: (fx, t) => {
      const f = fx.r(550, 750);
      fx.vox(t, {
        len: fx.r(1.2, 1.8),
        f: [f * 0.8, f * 1.25, f * 1.2, f * 0.7],
        form: [
          [900, 1, 5],
          [1500, 0.7, 6],
          [2900, 0.3, 6],
        ],
        vib: [6, 0.03],
        breath: 0.3,
        drive: 1.5,
        a: 0.15,
        vol: 0.4,
      });
      fx.noise(t + 0.2, { len: 2, f: 700, type: 'lowpass', vol: 0.05, a: 0.4 });
    },
  },
  shriek: {
    id: 'shriek',
    name: 'Shriek (close and inhuman)',
    make: (fx, t) => {
      const f = fx.r(900, 1200);
      fx.vox(t, {
        len: 0.9,
        f: [f, f * 1.4, f * 0.9],
        wave: 'sawtooth',
        form: [
          [1800, 1, 4],
          [3200, 0.6, 5],
        ],
        vib: [32, 0.06],
        breath: 0.6,
        drive: 2.5,
        a: 0.02,
        vol: 0.4,
      });
    },
  },
  whisper: {
    id: 'whisper',
    name: 'Whisper (breathy, wordless)',
    make: (fx, t) => {
      let at = t;
      for (let i = 0; i < 6; i++) {
        const len = fx.r(0.12, 0.25);
        const a = fx.r(1200, 2500);
        fx.noise(at, { len, f: [a, a * fx.r(0.7, 1.4)], q: 3, vol: 0.4, a: len * 0.3, color: 'white', pan: fx.r(-0.3, 0.3) });
        fx.noise(at, { len, f: 5000, type: 'highpass', vol: fx.chance(0.4) ? 0.15 : 0.03, a: len * 0.2 });
        at += len + fx.r(0.02, 0.12);
      }
    },
  },
  whispers: {
    id: 'whispers',
    name: 'Many whispers all around',
    make: (fx, t) => {
      for (let v = 0; v < 4; v++) {
        let at = t + fx.r(0, 0.5);
        const pan = fx.r(-0.9, 0.9);
        for (let i = 0; i < 5; i++) {
          const len = fx.r(0.1, 0.22);
          const a = fx.r(1200, 2800);
          fx.noise(at, { len, f: [a, a * fx.r(0.7, 1.4)], q: 3, vol: 0.25, a: len * 0.3, pan });
          at += len + fx.r(0.03, 0.2);
        }
      }
    },
  },
  knock: {
    id: 'knock',
    name: 'Three knocks',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) {
        fx.noise(t + i * 0.28, { len: 0.08, f: 250, q: 4, vol: 1 });
        fx.thud(t + i * 0.28, 140, 80, 0.06, 0.4);
      }
    },
  },
  bang: {
    id: 'bang',
    name: 'Banging on a door',
    make: (fx, t) => {
      for (let i = 0; i < 4; i++) {
        const at = t + i * fx.r(0.3, 0.45);
        fx.thud(at, 90, 45, 0.2, 1);
        fx.noise(at, { len: 0.15, f: [900, 200], type: 'lowpass', vol: 0.8 });
        fx.grains(at, 3, 0.1, [2000, 4000], 0.1);
      }
    },
  },
  scratch: {
    id: 'scratch',
    name: 'Scratching inside the walls',
    make: (fx, t) => {
      for (let i = 0; i < 5; i++) {
        const len = fx.r(0.15, 0.35);
        fx.noise(t + i * 0.3, { len, f: [fx.r(1500, 2500), fx.r(2500, 4000)], q: 4, vol: 0.4, a: len * 0.2, am: [fx.r(40, 90), 0.9] });
      }
    },
  },
  'creak-floor': {
    id: 'creak-floor',
    name: 'Floorboard creaks',
    make: (fx, t) => creak(fx, t, fx.r(0.4, 0.7), fx.r(90, 140), 0.08),
  },
  breathing: {
    id: 'breathing',
    name: 'Something breathing close by',
    make: (fx, t) => {
      for (let i = 0; i < 2; i++) {
        breath(fx, t + i * 1.4, 0.6, 0.3, true, 0.6);
        fx.vox(t + i * 1.4 + 0.65, {
          len: 0.6,
          f: [70, 60],
          form: [
            [400, 1, 3],
            [900, 0.4, 4],
          ],
          breath: 1.2,
          rough: [24, 0.7],
          vol: 0.25,
        });
      }
    },
  },
  'drone-swell': {
    id: 'drone-swell',
    name: 'Unsettling drone swell',
    make: (fx, t) => {
      for (const f of [55, 58.3, 82.4]) fx.tone(t, { len: 3.5, f: [f, f * 0.98], wave: 'sawtooth', vol: 0.05, a: 2.5, vib: [0.3, 0.01] });
      fx.noise(t, { len: 3.5, f: [200, 1200], q: 3, vol: 0.15, a: 2.8 });
    },
  },
  'impact-distant': {
    id: 'impact-distant',
    name: 'Distant heavy impact (boom)',
    cls: 'distant',
    make: (fx, t) => {
      fx.thud(t, 60, 25, 0.8, 1);
      rumble(fx, t, 2, 0.5, 80, 0.05);
    },
  },
  'static-burst': {
    id: 'static-burst',
    name: 'Burst of static',
    make: (fx, t) => {
      fx.noise(t, { len: 0.6, f: 3000, q: 0.5, vol: 0.5, a: 0.005, hold: 0.4, am: [fx.r(8, 20), 0.7] });
      fx.grains(t, 15, 0.5, [2000, 8000], 0.3, 1);
    },
  },
  'radio-interference': {
    id: 'radio-interference',
    name: 'Radio interference (whistles and wow)',
    make: (fx, t) => {
      fx.tone(t, { len: 1.5, f: [1800, 600, 2400], vol: 0.06, vib: [6, 0.1], a: 0.2, hold: 0.8 });
      fx.noise(t, { len: 1.5, f: 2500, q: 0.6, vol: 0.3, a: 0.1, hold: 1, am: [3, 0.8] });
      fx.tone(t + 0.4, { len: 0.8, f: [300, 3000], wave: 'square', vol: 0.02 });
    },
  },
  transmission: {
    id: 'transmission',
    name: 'Distorted transmission (a garbled voice)',
    make: (fx, t) => {
      fx.noise(t, { len: 0.1, f: 3000, type: 'highpass', vol: 0.3 });
      const radio = fx.bus(3, 0.6);
      babble(radio, t + 0.1, fx.r(1.6, 2.2), 0.5, fx.r(100, 140));
      fx.noise(t + 2.2, { len: 0.12, f: 3000, type: 'highpass', vol: 0.3 });
    },
  },
  stinger: {
    id: 'stinger',
    name: 'Jump scare stinger',
    make: (fx, t) => {
      for (const f of [622, 659, 698, 1244]) fx.tone(t, { len: 1.2, f: [f, f * 0.97], wave: 'sawtooth', vol: 0.06, vib: [7, 0.01], a: 0.01 });
      fx.thud(t, 70, 30, 0.6, 0.8);
      fx.noise(t, { len: 0.5, f: [3000, 800], q: 1, vol: 0.4 });
    },
  },
  'music-box': {
    id: 'music-box',
    name: 'Music box (a few lonely notes)',
    make: (fx, t) => {
      const notes = fx.pick([
        [1568, 1319, 1175, 1047, 988, 1047],
        [1319, 1568, 1480, 1175, 1109, 988],
        [2093, 1760, 1568, 1397, 1319, 1175],
      ]);
      notes.forEach((f, i) => fx.ring(t + i * 0.33 + fx.r(0, 0.04), f * fx.r(0.985, 1.0), 1, 0.08, GLASS));
    },
  },
  'bell-toll': {
    id: 'bell-toll',
    name: 'Distant bell tolling',
    cls: 'distant',
    make: (fx, t) => {
      fx.ring(t, 196, 4, 0.25, BELL);
      fx.ring(t + 2.2, 196, 3, 0.18, BELL);
    },
  },
  chains: {
    id: 'chains',
    name: 'Chains rattling',
    make: (fx, t) => {
      for (let i = 0; i < 18; i++) fx.ring(t + fx.r(0, 0.9), fx.r(1800, 3500), 0.08, 0.04, METAL, fx.r(-0.4, 0.4));
      fx.grains(t, 20, 0.9, [2500, 6000], 0.2, 4);
    },
  },
  'footsteps-above': {
    id: 'footsteps-above',
    name: 'Footsteps on the floor above',
    cls: 'distant',
    make: (fx, t) => {
      for (let i = 0; i < 4; i++) {
        fx.thud(t + i * 0.55, 80, 50, 0.1, 0.8);
        fx.noise(t + i * 0.55, { len: 0.08, f: 250, type: 'lowpass', vol: 0.6 });
      }
      creak(fx, t + 1.2, 0.4, 100, 0.03);
    },
  },
  'metal-groan': {
    id: 'metal-groan',
    name: 'Metal hull groaning',
    make: (fx, t) => {
      creak(fx, t, fx.r(1.8, 2.6), fx.r(40, 60), 0.12, 0.7);
      fx.noise(t, { len: 2.2, f: 200, type: 'lowpass', vol: 0.2, a: 0.8, color: 'brown' });
    },
  },
};

/** Weather and the world around: thunder, distant war, collapses, pipes. */
const ENVIRONMENT: Recipes = {
  'fire-crackle': {
    id: 'fire-crackle',
    name: 'Fire crackles and pops',
    make: (fx, t) => {
      crackle(fx, t, fx.r(0.6, 1.1), 0.5, 10);
      fx.noise(t, { len: 1, f: 600, type: 'lowpass', vol: 0.12, a: 0.2, color: 'brown' });
      if (fx.chance(0.6)) fx.click(t + fx.r(0.1, 0.6), fx.r(1500, 3000), 0.6, 0.012, 1.5);
    },
  },
  'lava-bubble': {
    id: 'lava-bubble',
    name: 'Lava bubbles and blurps',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) {
        const at = t + i * fx.r(0.15, 0.3);
        const f = fx.r(70, 120);
        fx.tone(at, { len: 0.18, f: [f, f * 2.2], vol: 0.5, a: 0.03 });
        fx.noise(at + 0.12, { len: 0.12, f: [500, 150], type: 'lowpass', vol: 0.4 });
      }
      fx.noise(t, { len: 1, f: 200, type: 'lowpass', vol: 0.2, a: 0.2, color: 'brown' });
    },
  },
  thunder: { id: 'thunder', name: 'Thunder (close crack)', make: (fx, t) => thunder(fx, t, 1, true) },
  'thunder-distant': { id: 'thunder-distant', name: 'Thunder (distant roll)', cls: 'distant', make: (fx, t) => thunder(fx, t, 1, false) },
  'explosion-distant': {
    id: 'explosion-distant',
    name: 'Distant explosion',
    cls: 'distant',
    make: (fx, t) => {
      fx.thud(t, 70, 25, 0.7, 1);
      fx.noise(t, { len: 1.5, f: [600, 120], type: 'lowpass', vol: 0.8, color: 'brown' });
      rumble(fx, t + 0.1, 2.5, 0.4, 80, 0.1);
    },
  },
  'gunfire-distant': {
    id: 'gunfire-distant',
    name: 'Distant gunfire',
    cls: 'distant',
    make: (fx, t) => {
      let at = t;
      const n = fx.pick([3, 5, 8]);
      for (let i = 0; i < n; i++) {
        fx.noise(at, { len: 0.25, f: [900, 250], type: 'lowpass', vol: 0.7 });
        fx.thud(at, 90, 40, 0.1, 0.4);
        at += fx.r(0.08, 0.14);
      }
      fx.noise(t + 0.1, { len: at - t + 0.8, f: 400, type: 'lowpass', vol: 0.15, a: 0.1, color: 'pink' });
    },
  },
  collapse: {
    id: 'collapse',
    name: 'Collapse (rubble and destruction)',
    cls: 'heavy',
    make: (fx, t) => {
      fx.noise(t, { len: 0.15, f: 1500, type: 'highpass', vol: 0.6 });
      fx.thud(t + 0.1, 60, 25, 0.6, 1);
      rumble(fx, t + 0.05, 2.5, 0.7, 120, 0.05);
      for (let i = 0; i < 14; i++) fx.noise(t + fx.r(0.1, 2), { len: fx.r(0.05, 0.15), f: fx.r(300, 1200), q: 3, vol: fx.r(0.2, 0.5) });
      fx.grains(t + 0.3, 50, 2.2, [1500, 6000], 0.25, 2);
    },
  },
  rockfall: {
    id: 'rockfall',
    name: 'Rocks falling',
    make: (fx, t) => {
      for (let i = 0; i < 10; i++) {
        const at = t + fx.r(0, 1.2);
        fx.thud(at, fx.r(120, 220), 60, 0.06, fx.r(0.3, 0.7));
        fx.noise(at, { len: 0.06, f: fx.r(800, 2000), q: 2, vol: 0.3 });
      }
      fx.grains(t, 30, 1.4, [2000, 6000], 0.2, 2);
    },
  },
  'building-settle': {
    id: 'building-settle',
    name: 'Building settling (a deep creak and dust)',
    make: (fx, t) => {
      creak(fx, t, 1.4, 55, 0.1, 0.8);
      fx.grains(t + 0.8, 20, 1, [3000, 7000], 0.08, 2);
      fx.thud(t + 1.2, 80, 40, 0.2, 0.3);
    },
  },
  'pipe-rattle': {
    id: 'pipe-rattle',
    name: 'Pipes rattling',
    make: (fx, t) => {
      for (let i = 0; i < 12; i++) fx.ring(t + i * fx.r(0.05, 0.09), fx.r(500, 800), 0.12, 0.12, METAL);
      fx.thud(t, 120, 70, 0.1, 0.4);
    },
  },
  'pipe-knock': {
    id: 'pipe-knock',
    name: 'Pipe knocking (water hammer)',
    make: (fx, t) => {
      for (let i = 0; i < 3; i++) {
        fx.ring(t + i * 0.45, fx.r(300, 380), 0.5, 0.2, METAL);
        fx.thud(t + i * 0.45, 110, 60, 0.08, 0.6);
      }
    },
  },
  'steam-burst': {
    id: 'steam-burst',
    name: 'Steam bursting from a pipe',
    make: (fx, t) => {
      fx.noise(t, { len: 1.5, f: 2500, type: 'highpass', vol: 0.6, a: 0.01, hold: 0.6 });
      fx.noise(t, { len: 1.5, f: 900, q: 1, vol: 0.25, a: 0.01, hold: 0.6 });
      clack(fx, t, 1200, 0.4);
    },
  },
  drip: {
    id: 'drip',
    name: 'A drip (into water)',
    make: (fx, t) => {
      const f = fx.r(700, 1300);
      fx.tone(t, { len: 0.06, f: [f, f * 2.2], vol: 0.4 });
      fx.noise(t, { len: 0.03, f: 3000, q: 2, vol: 0.1 });
    },
  },
  'splash-big': {
    id: 'splash-big',
    name: 'Something heavy splashes in',
    make: (fx, t) => {
      fx.noise(t, { len: 0.8, f: [1600, 250], type: 'lowpass', vol: 0.9 });
      fx.noise(t, { len: 0.5, f: [2600, 900], q: 0.9, vol: 0.4 });
      fx.thud(t, 180, 50, 0.3, 0.6);
      drops(fx, t + 0.3, 10, 0.08, 0.8);
    },
  },
  'wind-gust': {
    id: 'wind-gust',
    name: 'Gust of wind',
    make: (fx, t) => fx.noise(t, { len: 2.2, f: [300, 900, 400], q: 2, vol: 0.6, a: 0.8, color: 'pink', am: [1.3, 0.4] }),
  },
  'birds-flutter': {
    id: 'birds-flutter',
    name: 'Birds taking off (wings)',
    make: (fx, t) => {
      for (let b = 0; b < 6; b++) {
        const at = t + fx.r(0, 0.4);
        for (let i = 0; i < 6; i++) fx.noise(at + i * fx.r(0.07, 0.1), { len: 0.06, f: fx.r(800, 1600), q: 1, vol: 0.25, pan: fx.r(-0.7, 0.7) });
      }
    },
  },
  'tree-creak': {
    id: 'tree-creak',
    name: 'Tree creaking in the wind',
    make: (fx, t) => creak(fx, t, fx.r(1, 1.6), fx.r(60, 90), 0.1, 0.6),
  },
  'pa-chime': {
    id: 'pa-chime',
    name: 'Public address chime (ding-dong)',
    cls: 'ui',
    make: (fx, t) => {
      fx.ring(t, 784, 1.2, 0.12, BELL);
      fx.ring(t + 0.45, 622, 1.4, 0.12, BELL);
    },
  },
  announcement: {
    id: 'announcement',
    name: 'Security announcement (chime and a garbled voice)',
    make: (fx, t) => {
      fx.ring(t, 784, 1.2, 0.1, BELL);
      fx.ring(t + 0.45, 622, 1.4, 0.1, BELL);
      const pa = fx.bus(2, 0.6);
      babble(pa, t + 1.2, 2.4, 0.55, fx.r(110, 150));
    },
  },
  crowd: {
    id: 'crowd',
    name: 'Distant voices (a murmur, no words)',
    cls: 'distant',
    make: (fx, t) => {
      for (let v = 0; v < 4; v++) babble(fx, t + fx.r(0, 0.4), 2.2, 0.25, fx.r(100, 220), false);
    },
  },
};

/** Every sound preset by id. */
const PRESETS: Record<string, Preset> = {};
const add = (group: string, cls: LoudnessClass, recipes: Recipes) => {
  for (const [id, r] of Object.entries(recipes)) PRESETS[id] = { name: r.name, group, cls: r.cls ?? cls, make: r.make };
};
for (const s of STEP_PRESETS) PRESETS[s.id] = { name: s.name, group: 'Footsteps', cls: 'step', make: (fx, t) => footfall(fx, t, s.surface, 1, false) };
add('Weapon handling', 'handling', HANDLING);
add('Hits and impacts', 'hit', HITS);
add('Doors and objects', 'object', OBJECTS);
add('Player', 'player', PLAYER);
add('Horror', 'horror', HORROR);
add('Environment', 'env', ENVIRONMENT);

/** Every sound preset: id, name, group (Footsteps, Weapon handling, Hits and impacts, Doors and objects, Player, Horror, Environment). */
export const SOUND_PRESETS: readonly { id: string; name: string; group: string; cls: LoudnessClass }[] = Object.entries(PRESETS).map(([id, p]) => ({
  id,
  name: p.name,
  group: p.group,
  cls: p.cls,
}));

/** Is this a sound preset? */
export const isSoundPreset = (id: string): boolean => id in PRESETS;

/**
 * Play a sound preset (SOUND_PRESETS) into `dest`. `pitch` 1 = as designed;
 * every play varies a little. Unknown ids play nothing and return false.
 */
export function playSound(
  ctx: BaseAudioContext,
  dest: AudioNode,
  id: string,
  opts: { pitch?: number; gain?: number; delay?: number; rng?: Rand } = {},
): boolean {
  const p = PRESETS[id];
  if (!p) return false;
  const fx = new Fx(ctx, dest, opts.rng);
  const pitch = Math.max(0.25, Math.min(4, opts.pitch ?? 1));
  fx.pitch = pitch * fx.v(1, 0.03);
  fx.stretch = Math.pow(pitch, -0.3);
  const bus = fx
    .limit()
    .bus(0, dbToGain(LEVEL.presets[id] ?? 0) * (opts.gain ?? 1))
    .bus(1);
  p.make(bus, ctx.currentTime + (opts.delay ?? 0));
  return true;
}

/** The trims (dB) that bring each preset to its loudness class (written by the level calibration). */
export const SOUND_LEVELS = LEVEL;

/** One of the game's own sounds (a SoundId recipe) through an Fx, at its pitch (voices use the built-in enemies' sounds). */
export function classicSound(fx: Fx, id: SoundId, t: number): void {
  const c = new Classic(fx.ctx, fx.noiseBuf.white, fx.dest, fx.rng);
  c.pitch = fx.pitch;
  c.make(id, t);
}

// ------------------------------------------------------------ loops

/** A running loop or ambience: change its level, or stop it (with a fade). */
export interface LoopHandle {
  setGain(gain: number, glide?: number): void;
  stop(fade?: number): void;
}

interface NoiseLayer {
  vol: number;
  color?: NoiseColor;
  f?: number;
  type?: BiquadFilterType;
  q?: number;
  /** Amplitude wobble [rate Hz, depth 0 … 1]. */
  am?: readonly [number, number];
  /** Filter sweep [rate Hz, ± Hz]. */
  sweep?: readonly [number, number];
  /** Slow wandering of the level [rate Hz, depth 0 … 1] (wind, surf, rain gusts). */
  drift?: readonly [number, number];
  pan?: number;
  /** Playback rate of the noise (lower is darker and grainier). */
  rate?: number;
}

interface ToneLayer {
  f: number;
  vol: number;
  wave?: OscillatorType;
  am?: readonly [number, number];
  /** Vibrato [rate Hz, depth as a fraction of the pitch]. */
  vib?: readonly [number, number];
  /** A filter after it [type, Hz, Q]. */
  filter?: readonly [BiquadFilterType, number, number?];
  drive?: number;
  pan?: number;
}

/**
 * Builds steady, endless sound for loops and ambience beds: every layer runs
 * until the loop is stopped. Noise layers loop the shared noise buffers, which
 * are seamless, so there is no join to click. `pitch` scales every frequency.
 */
export class LoopKit {
  /** Everything mixes into here (the level trim), then a soft clipper, then the fader. */
  readonly mix: GainNode;
  private readonly fader: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly noiseBuf: Record<NoiseColor, AudioBuffer>;
  private stopped = false;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly dest: AudioNode,
    readonly rng: Rand = Math.random,
    readonly pitch = 1,
  ) {
    this.noiseBuf = noiseBuffers(ctx);
    this.mix = ctx.createGain();
    const sh = ctx.createWaveShaper();
    sh.curve = softClip(ctx, 1);
    this.fader = ctx.createGain();
    this.fader.gain.value = 0;
    this.mix.connect(sh).connect(this.fader).connect(dest);
  }

  r(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  private run(src: AudioScheduledSourceNode): void {
    src.start(this.ctx.currentTime);
    this.sources.push(src);
  }

  /** Wobble a parameter with an LFO: rate Hz, ± depth. */
  lfo(param: AudioParam, rate: number, depth: number, type: OscillatorType = 'sine'): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = depth;
    o.connect(g).connect(param);
    this.run(o);
  }

  /** Wander a parameter slowly (two LFOs at unrelated rates, so it never quite repeats). */
  wander(param: AudioParam, rate: number, depth: number): void {
    this.lfo(param, rate * this.r(0.8, 1.25), depth * 0.6);
    this.lfo(param, rate * this.r(2.3, 2.9), depth * 0.4, 'triangle');
  }

  /** A gain whose level wobbles: base `vol`, AM [rate, depth] and slow drift [rate, depth]. */
  private level(vol: number, am?: readonly [number, number], drift?: readonly [number, number]): GainNode {
    const g = this.ctx.createGain();
    const d = (am?.[1] ?? 0) / 2 + (drift?.[1] ?? 0) / 2;
    g.gain.value = vol * (1 - d);
    if (am) this.lfo(g.gain, am[0], (vol * am[1]) / 2);
    if (drift) this.wander(g.gain, drift[0], (vol * drift[1]) / 2);
    return g;
  }

  private out(node: AudioNode, pan = 0): void {
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(p).connect(this.mix);
    } else node.connect(this.mix);
  }

  /** A layer of filtered noise. Returns its filter (to modulate more), if it has one. */
  noise(o: NoiseLayer): BiquadFilterNode | null {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf[o.color ?? 'white'];
    src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    let head: AudioNode = src;
    let filter: BiquadFilterNode | null = null;
    if (o.f) {
      filter = this.ctx.createBiquadFilter();
      filter.type = o.type ?? 'bandpass';
      const f = Math.min(o.f * this.pitch, this.ctx.sampleRate * 0.45);
      filter.frequency.value = f;
      filter.Q.value = o.q ?? 1;
      if (o.sweep) this.wander(filter.frequency, o.sweep[0], Math.min(o.sweep[1] * this.pitch, f * 0.9));
      head.connect(filter);
      head = filter;
    }
    const g = this.level(o.vol, o.am, o.drift);
    head.connect(g);
    this.out(g, o.pan);
    src.start(this.ctx.currentTime, this.r(0, NOISE_SECONDS));
    this.sources.push(src);
    return filter;
  }

  /** A steady tone layer. Returns its oscillator. */
  tone(o: ToneLayer): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    const f = Math.min(o.f * this.pitch, this.ctx.sampleRate * 0.45);
    osc.frequency.value = f;
    if (o.vib) this.lfo(osc.frequency, o.vib[0], f * o.vib[1]);
    let head: AudioNode = osc;
    if (o.drive) {
      const sh = this.ctx.createWaveShaper();
      sh.curve = softClip(this.ctx, o.drive);
      head.connect(sh);
      head = sh;
    }
    if (o.filter) {
      const bq = this.ctx.createBiquadFilter();
      bq.type = o.filter[0];
      bq.frequency.value = Math.min(o.filter[1] * this.pitch, this.ctx.sampleRate * 0.45);
      bq.Q.value = o.filter[2] ?? 1;
      head.connect(bq);
      head = bq;
    }
    const g = this.level(o.vol, o.am);
    head.connect(g);
    this.out(g, o.pan);
    this.run(osc);
    return osc;
  }

  /**
   * An engine or motor: a buzz at the firing rate `f`, roughened at half of
   * it, driven, through a throat of formants, with a noisy rattle on top.
   */
  engine(f: number, vol: number, form: readonly Formant[] = ENGINE_FORM, wobble = 0.02): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f * this.pitch;
    this.wander(osc.frequency, 0.7, f * this.pitch * wobble);
    const rough = this.ctx.createGain();
    rough.gain.value = 0.55;
    this.lfo(rough.gain, (f * this.pitch) / 2, 0.45, 'triangle');
    const sh = this.ctx.createWaveShaper();
    sh.curve = softClip(this.ctx, 2);
    osc.connect(rough).connect(sh);
    const g = this.ctx.createGain();
    g.gain.value = vol;
    for (const [ff, gain, q] of form) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(ff * this.pitch, this.ctx.sampleRate * 0.45);
      bp.Q.value = q ?? 3;
      const fg = this.ctx.createGain();
      fg.gain.value = gain * Math.sqrt(q ?? 3) * 0.9;
      sh.connect(bp).connect(fg).connect(g);
    }
    this.out(g);
    this.run(osc);
    this.noise({ f: f * 30, q: 1.2, vol: vol * 0.3, am: [f * this.pitch, 0.8] });
  }

  /** Fade the loop in to `level`, and hand back its controls. */
  begin(level: number, fade = 0.3): LoopHandle {
    const now = this.ctx.currentTime;
    this.mix.gain.value = level;
    this.fader.gain.setValueAtTime(0, now);
    this.fader.gain.linearRampToValueAtTime(1, now + Math.max(0.01, fade));
    return {
      setGain: (gain: number, glide = 0.2) => {
        if (this.stopped) return;
        this.mix.gain.setTargetAtTime(level * Math.max(0, gain), this.ctx.currentTime, Math.max(0.005, glide / 3));
      },
      stop: (out = 0.3) => {
        if (this.stopped) return;
        this.stopped = true;
        const t = this.ctx.currentTime;
        const end = t + Math.max(0.01, out);
        this.fader.gain.cancelScheduledValues(t);
        this.fader.gain.setValueAtTime(this.fader.gain.value, t);
        this.fader.gain.linearRampToValueAtTime(0, end);
        for (const s of this.sources) s.stop(end + 0.05);
      },
    };
  }
}

const ENGINE_FORM: readonly Formant[] = [
  [420, 1, 2],
  [1150, 0.6, 3],
  [2600, 0.3, 3],
];

interface LoopRecipe {
  id?: string;
  name: string;
  group: string;
  cls: LoudnessClass;
  make: (k: LoopKit) => void;
}

/** Endless weapon and machine sounds, for `startLoop`. */
const LOOPS: Record<string, LoopRecipe> = {
  'chainsaw-idle': {
    id: 'chainsaw-idle',
    name: 'Chainsaw idling',
    group: 'Chainsaw',
    cls: 'melee',
    make: (k) => k.engine(42, 0.5, ENGINE_FORM, 0.03),
  },
  'chainsaw-run': {
    id: 'chainsaw-run',
    name: 'Chainsaw running at speed (chain spinning, nothing cut)',
    group: 'Chainsaw',
    cls: 'gun',
    make: (k) => {
      k.engine(105, 0.55);
      k.noise({ f: 3200, q: 1.5, vol: 0.15, am: [52, 0.6] });
    },
  },
  'chainsaw-cut-metal': {
    id: 'chainsaw-cut-metal',
    name: 'Chainsaw cutting metal (screech and sparks)',
    group: 'Chainsaw',
    cls: 'gun',
    make: (k) => {
      k.engine(95, 0.5, ENGINE_FORM, 0.05);
      k.tone({ f: 2800, vol: 0.05, wave: 'sawtooth', vib: [9, 0.03], am: [13, 0.5], filter: ['bandpass', 2800, 4] });
      k.tone({ f: 4300, vol: 0.03, vib: [11, 0.02], am: [7, 0.6] });
      k.noise({ f: 5000, type: 'highpass', vol: 0.25, am: [37, 0.9], drift: [0.8, 0.6] });
    },
  },
  'chainsaw-cut-flesh': {
    id: 'chainsaw-cut-flesh',
    name: 'Chainsaw cutting flesh (bogged down and wet)',
    group: 'Chainsaw',
    cls: 'gun',
    make: (k) => {
      k.engine(82, 0.55, ENGINE_FORM, 0.07);
      k.noise({ f: 650, type: 'lowpass', q: 2, vol: 0.35, am: [9, 0.8], color: 'pink', drift: [0.6, 0.5] });
      k.noise({ f: 320, q: 3, vol: 0.25, am: [5.5, 0.7] });
    },
  },
  'electric-saw-loop': {
    id: 'electric-saw-loop',
    name: 'Electric saw spinning',
    group: 'Electric saw',
    cls: 'energy',
    make: (k) => {
      const o = k.tone({ f: 220, wave: 'sawtooth', vol: 0.07, filter: ['lowpass', 1500, 1] });
      k.wander(o.frequency, 0.5, 3);
      k.tone({ f: 660, vol: 0.09, vib: [7, 0.004] });
      k.tone({ f: 1320, vol: 0.03, vib: [5, 0.004] });
      k.noise({ f: 3200, q: 3, vol: 0.3, am: [220, 0.5] });
    },
  },
  'energy-blade-hum': {
    id: 'energy-blade-hum',
    name: 'Energy blade humming',
    group: 'Energy blade',
    cls: 'melee',
    make: (k) => {
      k.tone({ f: 110, wave: 'sawtooth', vol: 0.12, filter: ['lowpass', 1100, 2] });
      k.tone({ f: 111.4, wave: 'sawtooth', vol: 0.1, filter: ['lowpass', 900, 2] });
      k.tone({ f: 220, vol: 0.06, vib: [4.5, 0.01] });
      k.noise({ f: 6000, type: 'highpass', vol: 0.03, am: [50, 0.9] });
    },
  },
  'shock-baton-hum': {
    id: 'shock-baton-hum',
    name: 'Shock baton buzzing (switched on)',
    group: 'Shock baton',
    cls: 'melee',
    make: (k) => {
      k.tone({ f: 120, wave: 'sawtooth', vol: 0.06, am: [17, 0.6], filter: ['bandpass', 1500, 1.5] });
      k.noise({ f: 4000, type: 'highpass', vol: 0.12, am: [23, 0.95], drift: [1.3, 0.8] });
    },
  },
  'sling-whirl': {
    id: 'sling-whirl',
    name: 'Sling whirling overhead',
    group: 'Sling',
    cls: 'melee',
    make: (k) => {
      const f = k.noise({ f: 1100, q: 1.6, vol: 0.5, am: [2.6, 1] });
      if (f) k.lfo(f.frequency, 2.6, 500 * k.pitch);
      k.noise({ f: 3000, q: 3, vol: 0.08, am: [2.6, 1] });
    },
  },
};

/** Every loop: id, name, group (Chainsaw, Electric saw, Energy blade, Shock baton, Sling). */
export const LOOP_PRESETS: readonly { id: string; name: string; group: string; cls: LoudnessClass }[] = Object.entries(LOOPS).map(([id, l]) => ({
  id,
  name: l.name,
  group: l.group,
  cls: l.cls,
}));

/**
 * Start an endless loop (LOOP_PRESETS) into `dest`; it fades in, and runs
 * until `stop()`. Unknown ids return null.
 */
export function startLoop(
  ctx: BaseAudioContext,
  dest: AudioNode,
  id: string,
  opts: { pitch?: number; gain?: number; fade?: number; rng?: Rand } = {},
): LoopHandle | null {
  const l = LOOPS[id];
  if (!l) return null;
  const k = new LoopKit(ctx, dest, opts.rng, Math.max(0.25, Math.min(4, opts.pitch ?? 1)));
  l.make(k);
  return k.begin(dbToGain(LEVEL.loops[id] ?? 0) * (opts.gain ?? 1), opts.fade ?? 0.3);
}

/** The level trims (dB) of loops and ambience, for ambience.ts. */
export const dbGain = dbToGain;
