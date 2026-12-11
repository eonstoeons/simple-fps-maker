/**
 * Environmental audio as sound (the owner's spatial audio spec, 2026-12-10): one shared chain per game (reverb,
 * the listener's early reflections, distinct echoes, a soft limiter) that every sound sends into, and the game's
 * side of it (GameAudioEnv): where the listener is, what room that is (acoustics.ts), and how each sound reaches
 * them. Sounds (sound.ts) builds each sound's own few nodes from the SoundPlace this returns.
 *
 * - The reverb is a convolution with an impulse response made from the room (makeImpulse: decaying noise in three
 *   bands, sparse then dense, unit energy, so the room's wet level is the send's level). Two convolvers crossfade
 *   when the room changes: sounds made after the change ring in the new room, earlier tails ring out in the old one.
 * - Early reflections of the player's own sounds: a few delay taps (the room's box: walls round, the ceiling, the
 *   floor), each damped by its material and from its side. Sounds elsewhere in the room get their own (sourceTaps).
 * - Echoes: one to three single delays from far walls (a corridor's end, buildings across open ground). Nothing
 *   feeds back, so an echo never echoes, and nothing builds up under automatic fire (its sends also duck).
 * - Nothing here changes a sound when the creator turned it all off: place() then returns the old distance and side.
 */
import { audioOf, type FullAudioSettings, type SoundCategory } from '../project/audioSettings';
import type { AudioQuality, AudioSettings, MapAcoustics, SoundTweak } from '../project/types';
import type { Space } from '../project/space';
import {
  AcousticMap,
  CATEGORY,
  CELL_M,
  ROOM_PRESETS,
  SOUND_SPEED,
  neutralRoom,
  presetRoom,
  soundCategory,
  sourceTaps,
  type Heard,
  type RoomInfo,
  type RoomType,
  type SoundCatalog,
  type Tap,
} from './acoustics';
import type { Blocker } from './player';
import { SOUND_PRESETS, WEAPON_SOUNDS, type EnvSink, type EnvTap, type PlaceEnv, type SoundPlace } from './sound';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------ impulse responses

export interface ImpulseParams {
  rt60: number;
  hfRatio: number;
  lfRatio: number;
  diffusion: number;
}

/** The longest reverb tail made at each quality (seconds). */
export const IR_SECONDS: Readonly<Record<AudioQuality, number>> = { low: 1.4, medium: 2.6, high: 4.5 };

/** Repeatable random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A stereo impulse response for a room: noise decaying at the room's rate, faster in the highs (hfRatio) and slower
 * or faster in the lows (lfRatio); sparse at first (separate reflections), dense later, sooner the more diffuse the
 * room. Each channel has unit energy (the wet level is set by the send), the two channels are uncorrelated (wide).
 */
export function makeImpulse(p: ImpulseParams, sampleRate: number, quality: AudioQuality = 'medium', seed = 1): [Float32Array, Float32Array] {
  const rt = clamp(p.rt60, 0.1, 8);
  const full = rt * 1.15;
  const seconds = Math.min(IR_SECONDS[quality], Math.max(0.15, full));
  const n = Math.max(32, Math.round(seconds * sampleRate));
  const rand = rng(seed);
  const decay = (r: number) => Math.exp(-6.9078 / (Math.max(0.05, r) * sampleRate));
  const dL = decay(rt * clamp(p.lfRatio, 0.3, 2));
  const dM = decay(rt);
  const dH = decay(rt * clamp(p.hfRatio, 0.08, 1.2));
  const aLo = 1 - Math.exp((-2 * Math.PI * 300) / sampleRate);
  const aHi = 1 - Math.exp((-2 * Math.PI * 3500) / sampleRate);
  const dense = 0.012 + 0.07 * (1 - clamp(p.diffusion, 0, 1));
  const onset = Math.round(0.0015 * sampleRate);
  // A truncated tail fades out over its last fifth instead of stopping.
  const fade = seconds < full ? Math.round(n * 0.2) : Math.round(n * 0.05);
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  for (const ch of out) {
    let lo = 0;
    let hi = 0;
    let eL = 1;
    let eM = 1;
    let eH = 1;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let x = rand() * 2 - 1;
      if (t < dense) {
        const q = 0.02 + 0.98 * (t / dense) * (t / dense);
        x = rand() < q ? x / Math.sqrt(q) : 0;
      }
      lo += aLo * (x - lo);
      hi += aHi * (x - hi);
      let y = lo * eL + (hi - lo) * eM + (x - hi) * eH;
      eL *= dL;
      eM *= dM;
      eH *= dH;
      if (i < onset) y *= i / onset;
      if (i >= n - fade) y *= (n - i) / fade;
      ch[i] = y;
    }
    let e = 0;
    for (let i = 0; i < n; i++) e += ch[i] * ch[i];
    const k = e > 0 ? 1 / Math.sqrt(e) : 0;
    for (let i = 0; i < n; i++) ch[i] *= k;
  }
  return out;
}

/** A soft limiter's curve: straight up to 0.6, then easing into 1 (the wet sum never clips). */
export function limitCurve(points = 1025): Float32Array {
  const c = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= 0.6 ? a : 0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4);
    c[i] = Math.sign(x) * y;
  }
  return c;
}

// ------------------------------------------------------------ the shared chain

/** How many taps each quality affords: the listener's early reflections, echoes, and a sound's own reflections. */
export const QUALITY_TAPS: Readonly<Record<AudioQuality, { early: number; echoes: number; source: number }>> = {
  low: { early: 3, echoes: 1, source: 0 },
  medium: { early: 5, echoes: 2, source: 2 },
  high: { early: 6, echoes: 3, source: 3 },
};

/** How many of each kind of sound may ring at once before the oldest is faded (automatic fire, crowds). */
const VOICE_MOST: Partial<Record<string, number>> = { gunshot: 20, heavy: 10, explosion: 8, footstep: 12, impact: 16, casing: 12, voice: 16 };
const VOICE_ALL = 72;
/** How long each kind of sound counts as ringing (seconds). */
const VOICE_LEN: Partial<Record<string, number>> = { gunshot: 1.2, heavy: 2, explosion: 3, footstep: 0.4, impact: 0.6, casing: 0.6, voice: 1.5, handling: 0.8 };

interface TapNodes {
  delay: DelayNode;
  lp: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Slot {
  inp: GainNode;
  conv: ConvolverNode | null;
  out: GainNode;
  key: string;
}

const irKey = (r: ImpulseParams, q: AudioQuality) => {
  // Quantised so a step across a room does not make a new one: decay in 8% steps, ratios in tenths.
  const rt = Math.round(Math.log(clamp(r.rt60, 0.1, 8)) / Math.log(1.08));
  return `${q}|${rt}|${Math.round(r.hfRatio * 10)}|${Math.round(r.lfRatio * 10)}|${Math.round(r.diffusion * 5)}`;
};

/**
 * The shared chain: reverbIn → pre-delay → convolver (two, crossfading) ─┐
 *                    earlyIn → the listener's early reflection taps     ├→ wet → low cut → soft limiter → return → dest
 *                    echoIn → echo taps                                  │
 *                    tapsIn (each sound's own reflections) ─────────────┘
 */
export class EnvChain implements EnvSink {
  readonly reverbIn: GainNode;
  readonly earlyIn: GainNode;
  readonly echoIn: GainNode;
  readonly tapsIn: GainNode;
  private readonly pre: DelayNode;
  private readonly revSum: GainNode;
  private readonly slots: Slot[] = [];
  private active = 0;
  private readonly early: TapNodes[] = [];
  private readonly echoes: TapNodes[] = [];
  private readonly wet: GainNode;
  private readonly lowCut: BiquadFilterNode;
  private readonly limiter: WaveShaperNode;
  readonly ret: GainNode;
  private readonly irs = new Map<string, AudioBuffer>();
  private lastSwitch = -Infinity;
  private wanted: ImpulseParams | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly voices = new Map<string, { input: GainNode; end: number }[]>();
  private paused = false;
  private disposed = false;
  /** Counts for the probe and tests. */
  irsMade = 0;
  switches = 0;
  stolen = 0;
  started = 0;
  /** The room the chain is set for. */
  room: RoomInfo | null = null;
  private placedOnce = false;
  /** The reverb's level (linear), and the player's and creator's scaling of it. */
  wetLin = 0;
  level = 1;

  constructor(
    private readonly ctx: BaseAudioContext,
    dest: AudioNode,
    readonly quality: AudioQuality = 'medium',
  ) {
    const g = (v = 1) => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    this.reverbIn = g();
    this.earlyIn = g();
    this.echoIn = g();
    this.tapsIn = g();
    this.wet = g();
    this.revSum = g(0);
    this.pre = ctx.createDelay(0.25);
    this.pre.delayTime.value = 0.01;
    this.reverbIn.connect(this.pre);
    for (let i = 0; i < 2; i++) {
      const s: Slot = { inp: g(i === 0 ? 1 : 0), conv: null, out: g(1), key: '' };
      this.pre.connect(s.inp);
      s.out.connect(this.revSum);
      this.slots.push(s);
    }
    this.revSum.connect(this.wet);
    const tap = (src: AudioNode, max: number): TapNodes => {
      const delay = ctx.createDelay(max);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 8000;
      lp.Q.value = 0.5;
      const gain = g(0);
      const pan = ctx.createStereoPanner();
      src.connect(delay).connect(lp).connect(gain).connect(pan).connect(this.wet);
      return { delay, lp, gain, pan };
    };
    const t = QUALITY_TAPS[quality];
    for (let i = 0; i < t.early; i++) this.early.push(tap(this.earlyIn, 0.2));
    for (let i = 0; i < t.echoes; i++) this.echoes.push(tap(this.echoIn, 2));
    this.tapsIn.connect(this.wet);
    this.lowCut = ctx.createBiquadFilter();
    this.lowCut.type = 'highpass';
    this.lowCut.frequency.value = 70;
    this.lowCut.Q.value = 0.5;
    this.limiter = ctx.createWaveShaper();
    this.limiter.curve = limitCurve() as Float32Array<ArrayBuffer>;
    this.ret = g(1);
    this.wet.connect(this.lowCut).connect(this.limiter).connect(this.ret).connect(dest);
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
  }

  /** The impulse response for a room (made once, a few kept). */
  private impulse(p: ImpulseParams, key: string): AudioBuffer {
    const had = this.irs.get(key);
    if (had) {
      this.irs.delete(key);
      this.irs.set(key, had);
      return had;
    }
    const sr = this.ctx.sampleRate;
    const [l, r] = makeImpulse(p, sr, this.quality, 7 + this.irsMade);
    const buf = this.ctx.createBuffer(2, l.length, sr);
    buf.getChannelData(0).set(l);
    buf.getChannelData(1).set(r);
    this.irsMade++;
    this.irs.set(key, buf);
    while (this.irs.size > 6) this.irs.delete(this.irs.keys().next().value as string);
    return buf;
  }

  /** Ring in a new room: the other convolver gets its response, new sounds go there, old tails ring out. */
  private switchTo(p: ImpulseParams): void {
    const key = irKey(p, this.quality);
    const cur = this.slots[this.active];
    if (cur.key === key && cur.conv) return;
    const now = this.ctx.currentTime;
    this.lastSwitch = now;
    this.switches++;
    const next = 1 - this.active;
    const s = this.slots[next];
    const buf = this.impulse(p, key);
    const install = () => {
      const old = s.conv;
      if (old) {
        s.inp.disconnect();
        old.disconnect();
      }
      const conv = this.ctx.createConvolver();
      conv.normalize = false;
      conv.buffer = buf;
      s.inp.connect(conv).connect(s.out);
      s.conv = conv;
      s.key = key;
      const t = this.ctx.currentTime;
      s.out.gain.cancelScheduledValues(t);
      s.out.gain.setValueAtTime(1, t);
      s.inp.gain.cancelScheduledValues(t);
      s.inp.gain.setTargetAtTime(1, t, 0.06);
      cur.inp.gain.cancelScheduledValues(t);
      cur.inp.gain.setTargetAtTime(0, t, 0.06);
    };
    this.active = next;
    if (s.conv) {
      // Still ringing from an earlier room: fade that tail quickly, then swap.
      s.out.gain.cancelScheduledValues(now);
      s.out.gain.setTargetAtTime(0, now, 0.012);
      this.later(70, install);
    } else install();
  }

  /** Follow the listener: the room's reverb, and the early reflections and echoes from where they stand, facing yaw. */
  update(room: RoomInfo, yaw: number, reflections = 1): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    // The first time, everything is set at once (no glide from nothing); afterwards it glides as the listener moves.
    const first = !this.placedOnce;
    this.placedOnce = true;
    const to = (p: AudioParam, v: number, tc: number) => (first ? p.setValueAtTime(v, now) : p.setTargetAtTime(v, now, tc));
    if (room !== this.room) {
      this.room = room;
      this.wanted = room;
      to(this.pre.delayTime, clamp(room.preDelay, 0, 0.2), 0.1);
      this.wetLin = Math.pow(10, room.wetDb / 20);
    }
    if (this.wanted && (now - this.lastSwitch >= 0.6 || !this.slots[this.active].conv)) {
      this.switchTo(this.wanted);
      this.wanted = null;
    }
    to(this.revSum.gain, this.wetLin * this.level, 0.15);
    const set = (nodes: TapNodes[], taps: readonly Tap[], k: number) => {
      nodes.forEach((n, i) => {
        const t = taps[i];
        to(n.gain.gain, t ? t.gain * k : 0, 0.08);
        if (!t) return;
        to(n.delay.delayTime, t.delay, 0.05);
        to(n.lp.frequency, t.hz, 0.08);
        to(n.pan.pan, t.az === null ? 0 : Math.sin(t.az - yaw) * 0.8, 0.05);
      });
    };
    set(this.early, room.early, reflections * Math.min(1.5, this.level));
    set(this.echoes, room.echoes, reflections * Math.min(1.5, this.level));
  }

  /** In the pause menu the room's tails fade (the game is still). */
  setPaused(on: boolean): void {
    if (on === this.paused || this.disposed) return;
    this.paused = on;
    this.ret.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, on ? 0.05 : 0.15);
  }

  /** A sound started (EnvSink): the oldest of its kind fades when too many ring at once. */
  voice(category: string, input: GainNode, seconds: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.started++;
    let list = this.voices.get(category);
    if (!list) this.voices.set(category, (list = []));
    for (let i = list.length - 1; i >= 0; i--) if (list[i].end <= now) list.splice(i, 1);
    list.push({ input, end: now + Math.min(seconds, VOICE_LEN[category] ?? 1.5) });
    const most = VOICE_MOST[category] ?? 16;
    const steal = (v: { input: GainNode }) => {
      v.input.gain.cancelScheduledValues(now);
      v.input.gain.setTargetAtTime(0, now, 0.012);
      this.stolen++;
    };
    while (list.length > most) steal(list.shift()!);
    let all = 0;
    for (const l of this.voices.values()) all += l.length;
    while (all > VOICE_ALL) {
      // The oldest of the most crowded kind.
      let big: { input: GainNode; end: number }[] | null = null;
      for (const l of this.voices.values()) if (!big || l.length > big.length) big = l;
      if (!big?.length) break;
      steal(big.shift()!);
      all--;
    }
  }

  /** Sounds ringing now (for the probe). */
  get ringing(): number {
    const now = this.ctx.currentTime;
    let n = 0;
    for (const l of this.voices.values()) for (const v of l) if (v.end > now) n++;
    return n;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    try {
      this.ret.disconnect();
      this.reverbIn.disconnect();
      this.earlyIn.disconnect();
      this.echoIn.disconnect();
      this.tapsIn.disconnect();
      for (const s of this.slots) s.conv?.disconnect();
    } catch {
      // A closed context: nothing to let go of.
    }
    this.irs.clear();
    this.voices.clear();
  }
}

// ------------------------------------------------------------ the game's side

/** The player's own choices (Options): reverb amount, direction cues, quality, ambience volume. */
export interface EnvPrefs {
  /** 0 … 1.5 of the reverb, reflections and echoes. */
  reverb: number;
  /** Direction cues: sound round corners from the opening, behind is duller, passing sounds change pitch. */
  spatial: boolean;
  quality: AudioQuality | 'auto';
  /** 0 … 1: ambience (weather, rain, wind, hum). */
  ambience: number;
}

export const ENV_PREFS: EnvPrefs = { reverb: 1, spatial: true, quality: 'auto', ambience: 1 };

/**
 * A sound's source: where (cells), the height of the sound itself (steps: a creature's mouth, a muzzle, an explosion;
 * unknown: chest high over the floor nearest the listener's), how it moves (cells a second).
 */
export interface EnvSource {
  x: number;
  y: number;
  z?: number;
  vx?: number;
  vy?: number;
}

/** What the probe keeps of each placed sound. */
export interface PlacedInfo {
  id: string;
  category: SoundCategory;
  vol: number;
  occlusion: number;
  lowpass: number;
  via: Heard['via'] | 'near';
  reverb: number;
  taps: number;
}

let catalog: SoundCatalog | null = null;
/** The sound library's groups (weapon sounds and presets), for telling kinds of sound apart. */
export function soundCatalog(): SoundCatalog {
  if (!catalog) {
    const w = new Map<string, string>(WEAPON_SOUNDS.map((x) => [x.id, x.group]));
    const p = new Map<string, string>(SOUND_PRESETS.map((x) => [x.id, x.group]));
    catalog = { weaponGroup: (id) => w.get(id) ?? null, presetGroup: (id) => p.get(id) ?? null };
  }
  return catalog;
}

/** The distance law the game has always used: full at the listener, nothing at `range` cells. */
export const distanceLaw = (range: number) => (d: number) => Math.pow(Math.max(0, 1 - d / range), 1.6);

/** Kinds of sound that carry further than the game's usual reach (an explosion is heard across the map). */
const REACH: Partial<Record<SoundCategory, number>> = { explosion: 2, heavy: 1.5 };

/**
 * The game's environmental audio: build one per game (map) once the audio context exists, call listen() every
 * frame, and ask place() (a sound somewhere) or near() (the player's own) for each sound's SoundPlace.
 */
export class GameAudioEnv {
  readonly map: AcousticMap;
  private chain: EnvChain | null = null;
  private readonly s: FullAudioSettings;
  private prefs: EnvPrefs = { ...ENV_PREFS };
  /** The room the listener is in. */
  room: RoomInfo = neutralRoom();
  private lis = { x: 0, y: 0, feet: 0, ear: 5.5, yaw: 0, under: false, set: false };
  private readonly times = new Map<string, number[]>();
  readonly last: PlacedInfo[] = [];
  placed = 0;
  private underRoom: RoomInfo | null = null;
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    space: Space,
    acoustics: MapAcoustics | undefined,
    settings: AudioSettings | undefined,
    names: Readonly<Record<string, string>> = {},
    blockers: () => readonly Blocker[] = () => [],
    private readonly catalog: SoundCatalog = soundCatalog(),
  ) {
    this.s = audioOf({ audio: settings });
    this.map = new AcousticMap(space, acoustics, names, blockers);
    this.rebuild();
  }

  /** The reverb, reflections and echoes are on (the creator's switch). */
  get on(): boolean {
    return this.s.environment && !this.disposed;
  }

  /** How loud ambience is (the creator's and the player's ambience volume), 0 … 2.25. */
  get ambience(): number {
    return (this.s.ambience / 100) * this.prefs.ambience;
  }

  /** The creator's settings, defaults filled in (footsteps, doors…). */
  get settings(): FullAudioSettings {
    return this.s;
  }

  get quality(): AudioQuality {
    return this.prefs.quality === 'auto' ? this.s.quality : this.prefs.quality;
  }

  /** The shared chain (for Sounds.env); null when the environment is off. */
  get sink(): EnvChain | null {
    return this.chain;
  }

  private rebuild(): void {
    const old = this.chain;
    if (old && old.quality === this.quality && this.on) return;
    old?.dispose();
    this.chain = null;
    if (!this.on) return;
    try {
      this.chain = new EnvChain(this.ctx, this.dest, this.quality);
      this.chain.level = (this.s.reverb / 100) * this.prefs.reverb;
    } catch {
      // No convolver (an old browser): sounds stay dry, occlusion and direction still work.
      this.chain = null;
    }
  }

  /** The player's choices (Options). */
  setPrefs(p: Partial<EnvPrefs>): void {
    this.prefs = { ...this.prefs, ...p };
    this.prefs.reverb = clamp(this.prefs.reverb, 0, 1.5);
    this.prefs.ambience = clamp(this.prefs.ambience, 0, 1.5);
    this.rebuild();
    if (this.chain) {
      this.chain.level = (this.s.reverb / 100) * this.prefs.reverb;
      this.chain.room = null;
      this.update();
    }
  }

  /** Where the listener is: cells, feet and ear height (steps), facing, under water. Every frame. */
  listen(x: number, y: number, feet: number, ear: number, yaw: number, under = false): void {
    if (this.disposed) return;
    const l = this.lis;
    l.x = x;
    l.y = y;
    l.feet = feet;
    l.ear = ear;
    l.yaw = yaw;
    l.under = under;
    l.set = true;
    this.update();
  }

  private update(): void {
    const l = this.lis;
    if (!l.set) return;
    if (l.under) {
      if (!this.underRoom) {
        const p = ROOM_PRESETS.underwater;
        this.underRoom = {
          ...neutralRoom(),
          type: 'underwater',
          rt60: p.rt60,
          hfRatio: p.hfRatio,
          lfRatio: p.lfRatio,
          diffusion: p.diffusion,
          preDelay: p.preDelay,
          wetDb: p.wetDb,
        };
      }
      this.room = this.underRoom;
    } else this.room = this.map.room(l.x, l.y, l.feet, l.ear);
    this.chain?.update(this.room, l.yaw);
  }

  setPaused(on: boolean): void {
    this.chain?.setPaused(on);
  }

  /** The creator's tweak for a sound: its kind's, then its own on top, then its weapon's (Game settings → Weapons). */
  private tweak(id: string, cat: SoundCategory, own?: SoundTweak): SoundTweak {
    const t = this.s.sounds;
    if (!t && !own) return {};
    return { ...t?.[`cat:${cat}`], ...t?.[id], ...own };
  }

  /** Same-kind sounds in the last moment (automatic fire): their sends duck a little. */
  private busy(cat: string): number {
    const now = this.ctx.currentTime;
    let list = this.times.get(cat);
    if (!list) this.times.set(cat, (list = []));
    while (list.length && list[0] < now - 0.4) list.shift();
    list.push(now);
    return list.length;
  }

  private note(info: PlacedInfo): void {
    this.placed++;
    this.last.push(info);
    if (this.last.length > 12) this.last.shift();
  }

  private pitch(t: SoundTweak): number {
    const v = (t.pitchVar ?? 0) / 100;
    return v > 0 ? 1 + (Math.random() * 2 - 1) * v : 1;
  }

  /**
   * The player's own sound (a shot, a footstep, a reload): no distance, but the room answers it. Undefined: play it
   * as before (nothing to add).
   */
  near(id: string, category?: SoundCategory, own?: SoundTweak): SoundPlace | undefined {
    if (this.disposed) return undefined;
    const cat = category ?? soundCategory(id, this.catalog);
    const prof = CATEGORY[cat];
    const tw = this.tweak(id, cat, own);
    const vol = ((tw.volume ?? 100) / 100) * (cat === 'ambience' ? this.ambience : 1);
    const rate = this.pitch(tw);
    const wantEnv = this.chain && tw.environment !== false && prof.reverb + prof.early + prof.echo > 0;
    if (!wantEnv) {
      if (vol === 1 && rate === 1) return undefined;
      return { vol, pan: 0, env: { category: cat, near: true, reverb: 0, early: 0, echo: 0, rate } };
    }
    const k = (tw.reverb ?? 100) / 100;
    const duck = 1 / Math.sqrt(1 + Math.max(0, this.busy(cat) - 2) * 0.3);
    const env: PlaceEnv = {
      category: cat,
      near: true,
      reverb: prof.reverb * k * duck * vol,
      early: prof.early * Math.min(1.5, k) * vol,
      echo: prof.echo * k * duck * vol,
      rate,
    };
    this.note({ id, category: cat, vol, occlusion: 0, lowpass: 20000, via: 'near', reverb: env.reverb, taps: 0 });
    return { vol, pan: 0, env };
  }

  /**
   * A sound somewhere in the world, `range` cells its reach (the game's 24, or 20 for objects and weather). Null:
   * too far to hear (as before). `prescaled`: the level the sound is already made at (creature voices are made at
   * their distance's level), so the place carries only what is on top of it. `tweak`: its weapon's own.
   */
  place(src: EnvSource, id: string, o: { range?: number; category?: SoundCategory; prescaled?: number; tweak?: SoundTweak } = {}): SoundPlace | null {
    const l = this.lis;
    const cat = o.category ?? soundCategory(id, this.catalog);
    const prof = CATEGORY[cat];
    const tw = this.tweak(id, cat, o.tweak);
    const on = !this.disposed && l.set && tw.spatial !== false;
    const range = clamp(tw.range ?? (o.range ?? 24) * (on && this.on ? (REACH[cat] ?? 1) : 1), 2, 96);
    const pre = o.prescaled && o.prescaled > 0 ? o.prescaled : 1;
    const dx = src.x - l.x;
    const dy = src.y - l.y;
    const flat = Math.hypot(dx, dy);
    const law = distanceLaw(range);
    // The old way (and the way when all of this is off): flat distance, the side it is on.
    const oldPan = flat > 0.01 ? ((dx * -Math.sin(l.yaw) + dy * Math.cos(l.yaw)) / flat) * 0.8 : 0;
    const volume = ((tw.volume ?? 100) / 100) * (cat === 'ambience' ? this.ambience : 1);
    const plain = (): SoundPlace | null => {
      const v = law(flat);
      if (v < 0.02) return null;
      const vol = pre !== 1 ? (v * volume) / pre : v * volume;
      return volume === 1 && pre === 1 ? { vol: v, pan: oldPan } : { vol, pan: oldPan };
    };
    if (!on) return plain();
    const occl = this.s.occlusion ? ((tw.occlusion ?? 100) / 100) * prof.occlusion : 0;
    const wantEnv = !!this.chain && tw.environment !== false;
    const spatial = this.prefs.spatial && this.s.spatial;
    if (!wantEnv && occl <= 0 && !spatial) return plain();
    // Height: a sound on the same floor counts as level (as before); on another floor, the height counts too.
    const z = src.z ?? this.guessZ(src.x, src.y);
    const lisFeet = l.feet;
    const dzCells = Math.max(0, Math.abs(z - l.ear) - 4) / 8;
    const d = Math.hypot(flat, dzCells);
    const g0 = law(d);
    if (g0 < 0.02) return null;
    let heard: Heard;
    if (occl > 0) {
      heard = this.map.hear({ x: src.x, y: src.y, z }, { x: l.x, y: l.y, z: l.ear, feet: lisFeet }, law, occl);
    } else heard = { vol: g0, dist: d, path: d, occlusion: 0, lowpass: 20000, from: { x: src.x, y: src.y }, via: 'direct', lossDb: 0 };
    let vol = heard.vol * volume;
    // Where it seems to come from: round a corner, the opening it comes through.
    let pan = oldPan;
    let rear = 0;
    if (spatial) {
      const fx = heard.from.x - l.x;
      const fy = heard.from.y - l.y;
      const fd = Math.hypot(fx, fy);
      if (fd > 0.01) {
        pan = ((fx * -Math.sin(l.yaw) + fy * Math.cos(l.yaw)) / fd) * 0.8;
        const front = (fx * Math.cos(l.yaw) + fy * Math.sin(l.yaw)) / fd;
        rear = Math.max(0, -front);
      }
    }
    // Air over distance, walls on the way, a little duller from behind.
    const airHzAt = 18000 * Math.exp(-heard.path / 13.4);
    let lowpass = Math.min(heard.lowpass, Math.max(1500, airHzAt));
    if (spatial && rear > 0) lowpass = Math.min(lowpass, 20000 * (1 - 0.5 * Math.pow(rear, 1.5)));
    if (spatial && rear > 0) vol *= 1 - 0.1 * rear;
    // Passing fast (a leaping creature): a little higher coming, lower going.
    let rate = this.pitch(tw);
    if (spatial && (src.vx || src.vy) && flat > 0.3) {
      const vr = (-((src.vx ?? 0) * dx + (src.vy ?? 0) * dy) / flat) * CELL_M;
      if (Math.abs(vr) > 4) rate *= clamp(SOUND_SPEED / (SOUND_SPEED - vr), 0.94, 1.06);
    }
    const env: PlaceEnv = { category: cat, lowpass: lowpass < 19000 ? lowpass : undefined, reverb: 0, early: 0, echo: 0, rate };
    let taps: EnvTap[] | undefined;
    if (wantEnv) {
      const k = (tw.reverb ?? 100) / 100;
      const duck = 1 / Math.sqrt(1 + Math.max(0, this.busy(cat) - 2) * 0.3);
      // Further off is wetter (the reverb falls slower than the sound); behind walls, more of what is heard is room.
      env.reverb = prof.reverb * k * duck * Math.sqrt(Math.max(1e-4, vol)) * (1 + 0.5 * heard.occlusion);
      env.echo = prof.echo * k * duck * Math.pow(Math.max(1e-4, vol), 0.75);
      const most = QUALITY_TAPS[this.quality].source;
      if (heard.via === 'direct' && most > 0 && prof.early > 0 && duck > 0.7) {
        const ts = sourceTaps(this.room, { x: src.x, y: src.y, z }, { x: l.x, y: l.y, z: l.ear }, most);
        const width = (tw.width ?? 100) / 100;
        taps = ts.map((t) => ({
          delay: t.delay,
          gain: t.gain * vol * prof.early * Math.min(1.5, k),
          pan: t.az === null ? 0 : Math.sin(t.az - l.yaw) * 0.8 * width,
          hz: Math.min(t.hz, lowpass),
        }));
        env.early = 0.25 * prof.early * k * vol;
      } else env.early = (heard.via === 'direct' ? 0.35 : 0.15) * prof.early * k * vol;
      if (taps?.length) env.taps = taps;
    }
    this.note({ id, category: cat, vol, occlusion: heard.occlusion, lowpass, via: heard.via, reverb: env.reverb, taps: taps?.length ?? 0 });
    if (pre !== 1) {
      // The sound comes in at `pre` already: everything here is relative to that.
      const inv = 1 / pre;
      env.reverb *= inv;
      env.early *= inv;
      env.echo *= inv;
      if (env.taps) env.taps = env.taps.map((t) => ({ ...t, gain: t.gain * inv }));
      return { vol: vol * inv, pan, env };
    }
    return { vol, pan, env };
  }

  /** The height of a sound given without one: chest high over the floor nearest the listener's in that column. */
  private guessZ(x: number, y: number): number {
    const sp = this.map.space;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= sp.width || cy >= sp.height) return this.lis.feet + 3;
    const c = cy * sp.width + cx;
    let best = this.lis.feet;
    let gap = Infinity;
    for (let k = sp.first[c]; k < sp.first[c] + sp.count[c]; k++) {
      const f = sp.bottom[k];
      const g = Math.abs(f - this.lis.feet);
      if (g < gap) {
        gap = g;
        best = f;
      }
    }
    return best + 3;
  }

  /** What the environment is doing now (tests, the automation API, the debug panel). */
  probe() {
    const r = this.room;
    const c = this.chain;
    return {
      on: this.on,
      occlusion: this.s.occlusion,
      spatial: this.s.spatial && this.prefs.spatial,
      quality: this.quality,
      room: r.type,
      outdoor: r.outdoor,
      material: r.material,
      rt60: Math.round(r.rt60 * 100) / 100,
      wetDb: Math.round(r.wetDb * 10) / 10,
      preDelay: Math.round(r.preDelay * 1000) / 1000,
      early: r.early.length,
      echoes: r.echoes.map((e) => Math.round(e.delay * 1000) / 1000),
      size: {
        width: Math.round(r.width * 10) / 10,
        length: Math.round(r.length * 10) / 10,
        height: Number.isFinite(r.height) ? Math.round(r.height * 10) / 10 : null,
      },
      convolvers: c ? c.irsMade : 0,
      switches: c ? c.switches : 0,
      ringing: c ? c.ringing : 0,
      started: c ? c.started : 0,
      stolen: c ? c.stolen : 0,
      placed: this.placed,
      searches: this.map.searches,
      probes: this.map.probes,
      last: this.last.map((p) => ({
        ...p,
        vol: Math.round(p.vol * 1000) / 1000,
        occlusion: Math.round(p.occlusion * 100) / 100,
        lowpass: Math.round(p.lowpass),
      })),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.chain?.dispose();
    this.chain = null;
  }
}

/**
 * The editor's "listen in a room": one sound as the player would hear their own in a typical place of a kind, with
 * the game's environmental audio settings (reverb, the sound's tweaks, quality). `place(id)` gives the SoundPlace to
 * play it with on a Sounds whose env is `sink`; `dispose()` when done (after its tail).
 */
export function roomPreview(
  ctx: BaseAudioContext,
  dest: AudioNode,
  type: RoomType,
  settings: AudioSettings | undefined,
  catalog: SoundCatalog = soundCatalog(),
): { sink: EnvChain | null; place: (id: string, category?: SoundCategory, own?: SoundTweak) => SoundPlace | undefined; dispose: () => void } {
  const s = audioOf({ audio: settings });
  const chain = s.environment ? new EnvChain(ctx, dest, s.quality) : null;
  if (chain) {
    chain.level = s.reverb / 100;
    chain.update(presetRoom(type), 0);
  }
  const place = (id: string, category?: SoundCategory, own?: SoundTweak): SoundPlace | undefined => {
    const cat = category ?? soundCategory(id, catalog);
    const prof = CATEGORY[cat];
    const tw: SoundTweak = { ...s.sounds[`cat:${cat}`], ...s.sounds[id], ...own };
    const vol = (tw.volume ?? 100) / 100;
    if (!chain || tw.environment === false || prof.reverb + prof.early + prof.echo <= 0) return vol === 1 ? undefined : { vol, pan: 0 };
    const k = (tw.reverb ?? 100) / 100;
    return {
      vol,
      pan: 0,
      env: { category: cat, near: true, reverb: prof.reverb * k * vol, early: prof.early * Math.min(1.5, k) * vol, echo: prof.echo * k * vol },
    };
  };
  return { sink: chain, place, dispose: () => chain?.dispose() };
}
