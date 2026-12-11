/**
 * A small offline Web Audio renderer, for tests and for writing WAV files in
 * Node (which has no OfflineAudioContext). It renders the same node graphs
 * the game builds (oscillators, buffer sources, gains, biquad filters, stereo
 * panners, wave shapers, delays and constant sources) with the formulas of the
 * Web Audio spec: biquads from the Audio EQ Cookbook (lowpass and highpass Q
 * in dB), equal-power panning, and AudioParam automation (setValueAtTime,
 * linear and exponential ramps, setTargetAtTime, value curves) plus audio-rate
 * modulation of params. Square and sawtooth oscillators are band-limited
 * (PolyBLEP), close to what browsers play.
 *
 * It also throws where browsers throw (an exponential ramp to 0, negative
 * times, starting a source twice), so a mistake shows up in the tests.
 *
 * Use: const ctx = new OfflineRenderer(44100); …build a graph with ctx as a
 * BaseAudioContext…; const { left, right } = ctx.render(seconds);
 */

import { activeLoudness } from '../music/render';

const BLOCK = 128;
const TAU = Math.PI * 2;

type Event =
  | { kind: 'set'; t: number; v: number }
  | { kind: 'lin'; t: number; v: number }
  | { kind: 'exp'; t: number; v: number }
  | { kind: 'target'; t: number; v: number; tc: number }
  | { kind: 'curve'; t: number; v: number; curve: Float32Array; dur: number };

function finite(...xs: number[]): void {
  for (const x of xs) if (!Number.isFinite(x)) throw new TypeError(`The provided value is non-finite: ${x}`);
}

function time(t: number): void {
  finite(t);
  if (t < 0) throw new RangeError(`Time must be ≥ 0 (got ${t})`);
}

export class OfflineParam {
  private events: Event[] = [];
  readonly inputs: OfflineNode[] = [];
  private buf = new Float32Array(BLOCK);
  private stamp = -1;
  private def: number;

  constructor(
    private readonly ctx: OfflineRenderer,
    value: number,
    readonly minValue = -3.4028234663852886e38,
    readonly maxValue = 3.4028234663852886e38,
  ) {
    this.def = value;
  }

  get defaultValue(): number {
    return this.def;
  }

  get value(): number {
    return this.events.length ? this.valueAt(this.ctx.currentTime) : this.def;
  }

  set value(v: number) {
    finite(v);
    if (this.events.length) this.setValueAtTime(v, this.ctx.currentTime);
    else this.def = v;
  }

  private insert(e: Event): this {
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].t > e.t) i--;
    this.events.splice(i, 0, e);
    this.stamp = -1;
    return this;
  }

  setValueAtTime(v: number, t: number): this {
    finite(v);
    time(t);
    return this.insert({ kind: 'set', t, v });
  }

  linearRampToValueAtTime(v: number, t: number): this {
    finite(v);
    time(t);
    return this.insert({ kind: 'lin', t, v });
  }

  exponentialRampToValueAtTime(v: number, t: number): this {
    finite(v);
    time(t);
    if (v === 0) throw new RangeError('exponentialRampToValueAtTime: the value must not be 0');
    return this.insert({ kind: 'exp', t, v });
  }

  setTargetAtTime(v: number, t: number, tc: number): this {
    finite(v, tc);
    time(t);
    if (tc < 0) throw new RangeError('setTargetAtTime: the time constant must be ≥ 0');
    return this.insert({ kind: 'target', t, v, tc });
  }

  setValueCurveAtTime(values: ArrayLike<number>, t: number, dur: number): this {
    time(t);
    finite(dur);
    if (values.length < 2) throw new RangeError('setValueCurveAtTime: needs at least two values');
    if (dur <= 0) throw new RangeError('setValueCurveAtTime: the duration must be > 0');
    const curve = Float32Array.from(values);
    return this.insert({ kind: 'curve', t, v: curve[curve.length - 1], curve, dur });
  }

  cancelScheduledValues(t: number): this {
    time(t);
    this.events = this.events.filter((e) => e.t < t);
    this.stamp = -1;
    return this;
  }

  cancelAndHoldAtTime(t: number): this {
    time(t);
    const v = this.valueAt(t);
    this.events = this.events.filter((e) => e.t < t);
    return this.insert({ kind: 'set', t, v });
  }

  /** The automation's value at a time (without audio-rate inputs). */
  valueAt(t: number): number {
    const ev = this.events;
    if (!ev.length || t < ev[0].t) {
      // Before the first event: the default, unless the first event is a ramp (which ramps from the default).
      if (ev.length && (ev[0].kind === 'lin' || ev[0].kind === 'exp')) return this.ramp(ev[0], this.def, 0, t);
      return this.def;
    }
    // The last event at or before t.
    let i = 0;
    while (i + 1 < ev.length && ev[i + 1].t <= t) i++;
    const e = ev[i];
    const next = ev[i + 1];
    if (next && (next.kind === 'lin' || next.kind === 'exp')) {
      const v0 = this.endValue(i);
      return this.ramp(next, v0, e.t, t);
    }
    switch (e.kind) {
      case 'set':
      case 'lin':
      case 'exp':
        return e.v;
      case 'target': {
        const v0 = i > 0 ? this.endValue(i - 1, e.t) : this.def;
        if (e.tc === 0) return e.v;
        return e.v + (v0 - e.v) * Math.exp(-(t - e.t) / e.tc);
      }
      case 'curve': {
        if (t >= e.t + e.dur) return e.v;
        const n = e.curve.length;
        const pos = ((t - e.t) / e.dur) * (n - 1);
        const k = Math.floor(pos);
        const f = pos - k;
        return e.curve[k] + (e.curve[Math.min(n - 1, k + 1)] - e.curve[k]) * f;
      }
    }
  }

  /** The value an event leaves behind (for a target: its value at `at`). */
  private endValue(i: number, at?: number): number {
    const e = this.events[i];
    if (e.kind === 'target') {
      const v0 = i > 0 ? this.endValue(i - 1, e.t) : this.def;
      const t = at ?? e.t;
      return e.tc === 0 ? e.v : e.v + (v0 - e.v) * Math.exp(-(t - e.t) / e.tc);
    }
    return e.v;
  }

  private ramp(e: Event, v0: number, t0: number, t: number): number {
    const t1 = e.t;
    if (t1 <= t0) return e.v;
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    if (e.kind === 'lin') return v0 + (e.v - v0) * f;
    // Exponential: holds v0 if it is 0 or the signs differ (as the spec says).
    if (v0 === 0 || v0 * e.v < 0) return v0;
    return v0 * Math.pow(e.v / v0, f);
  }

  /** The values for one block, with audio-rate inputs added and clamped to the param's range. */
  block(b: number): Float32Array {
    if (this.stamp === b) return this.buf;
    const out = this.buf;
    const sr = this.ctx.sampleRate;
    const t0 = (b * BLOCK) / sr;
    const ev = this.events;
    if (!ev.length) out.fill(this.def);
    else if (ev[ev.length - 1].t <= t0 && ev[ev.length - 1].kind !== 'target' && ev[ev.length - 1].kind !== 'curve') out.fill(ev[ev.length - 1].v);
    else for (let i = 0; i < BLOCK; i++) out[i] = this.valueAt(t0 + i / sr);
    for (const n of this.inputs) {
      const x = n.pull(b);
      if (x.length === 1) {
        const a = x[0];
        for (let i = 0; i < BLOCK; i++) out[i] += a[i];
      } else {
        const [l, r] = x;
        for (let i = 0; i < BLOCK; i++) out[i] += 0.5 * (l[i] + r[i]);
      }
    }
    const lo = this.minValue;
    const hi = this.maxValue;
    for (let i = 0; i < BLOCK; i++) {
      const v = out[i];
      out[i] = v < lo ? lo : v > hi ? hi : v;
    }
    this.stamp = b;
    return out;
  }

  /** True when the param never changes (no events, no inputs): lets nodes skip per-sample work. */
  get steady(): boolean {
    return !this.inputs.length && this.events.length === 0;
  }
}

type Chans = Float32Array[];

export abstract class OfflineNode {
  readonly inputs: OfflineNode[] = [];
  private readonly outs: (OfflineNode | OfflineParam)[] = [];
  protected stamp = -1;
  protected out: Chans = [new Float32Array(BLOCK)];
  channelCount = 2;
  readonly numberOfInputs: number = 1;
  readonly numberOfOutputs: number = 1;

  constructor(readonly context: OfflineRenderer) {}

  connect<T extends OfflineNode | OfflineParam>(target: T): T {
    if (target instanceof OfflineParam) target.inputs.push(this);
    else target.inputs.push(this);
    this.outs.push(target);
    return target;
  }

  disconnect(): void {
    for (const t of this.outs) {
      const list = t.inputs;
      const i = list.indexOf(this);
      if (i >= 0) list.splice(i, 1);
    }
    this.outs.length = 0;
  }

  /** Sum the inputs for one block (stereo if any input is stereo). */
  protected mix(b: number): Chans {
    if (!this.inputs.length) return [];
    const got = this.inputs.map((n) => n.pull(b));
    const stereo = got.some((x) => x.length > 1);
    const res: Chans = stereo ? [new Float32Array(BLOCK), new Float32Array(BLOCK)] : [new Float32Array(BLOCK)];
    for (const x of got) {
      if (!stereo) {
        const a = x[0];
        const o = res[0];
        for (let i = 0; i < BLOCK; i++) o[i] += a[i];
      } else {
        const l = x[0];
        const r = x.length > 1 ? x[1] : x[0];
        const ol = res[0];
        const or = res[1];
        for (let i = 0; i < BLOCK; i++) {
          ol[i] += l[i];
          or[i] += r[i];
        }
      }
    }
    return res;
  }

  pull(b: number): Chans {
    if (this.stamp === b) return this.out;
    this.out = this.process(b);
    this.stamp = b;
    return this.out;
  }

  protected abstract process(b: number): Chans;
}

const silent = (): Chans => [new Float32Array(BLOCK)];

export class OfflineBuffer {
  readonly length: number;
  readonly duration: number;
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    length: number,
    readonly sampleRate: number,
  ) {
    if (numberOfChannels < 1 || length < 1) throw new RangeError('createBuffer: needs at least one channel and one sample');
    this.length = length;
    this.duration = length / sampleRate;
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c: number): Float32Array {
    return this.data[c];
  }
  copyToChannel(src: Float32Array, c: number, start = 0): void {
    this.data[c].set(src.subarray(0, this.length - start), start);
  }
  copyFromChannel(dst: Float32Array, c: number, start = 0): void {
    dst.set(this.data[c].subarray(start, start + dst.length));
  }
}

abstract class Source extends OfflineNode {
  protected startAt = -1;
  protected stopAt = Infinity;
  onended: (() => void) | null = null;
  override readonly numberOfInputs = 0;

  start(when = 0, ..._rest: number[]): void {
    time(when);
    if (this.startAt >= 0) throw new DOMException('start() was already called', 'InvalidStateError');
    this.startAt = Math.max(when, 0);
  }

  stop(when = 0): void {
    time(when);
    if (this.startAt < 0) throw new DOMException('stop() before start()', 'InvalidStateError');
    this.stopAt = when;
  }

  /** The block's first and last+1 sample that play, or null when silent. */
  protected span(b: number): [number, number] | null {
    if (this.startAt < 0) return null;
    const sr = this.context.sampleRate;
    const s0 = b * BLOCK;
    const a = Math.max(0, Math.ceil(this.startAt * sr - 1e-9) - s0);
    const z = Math.min(BLOCK, Math.ceil(this.stopAt * sr - 1e-9) - s0);
    if (a >= BLOCK || z <= 0 || z <= a) return null;
    return [a, z];
  }
}

function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

export class OfflinePeriodicWave {
  readonly table: Float32Array;
  constructor(real: ArrayLike<number>, imag: ArrayLike<number>, normalize: boolean) {
    const N = 2048;
    const t = new Float32Array(N);
    const n = Math.max(real.length, imag.length);
    for (let k = 1; k < n; k++) {
      const a = real[k] ?? 0;
      const b = imag[k] ?? 0;
      if (!a && !b) continue;
      for (let i = 0; i < N; i++) {
        const ph = (TAU * k * i) / N;
        t[i] += a * Math.cos(ph) + b * Math.sin(ph);
      }
    }
    if (normalize) {
      let m = 0;
      for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(t[i]));
      if (m > 0) for (let i = 0; i < N; i++) t[i] /= m;
    }
    this.table = t;
  }
}

export class OfflineOscillator extends Source {
  type: OscillatorType = 'sine';
  readonly frequency: OfflineParam;
  readonly detune: OfflineParam;
  private phase = 0;
  private wave: OfflinePeriodicWave | null = null;

  constructor(ctx: OfflineRenderer) {
    super(ctx);
    const ny = ctx.sampleRate / 2;
    this.frequency = new OfflineParam(ctx, 440, -ny, ny);
    this.detune = new OfflineParam(ctx, 0);
  }

  setPeriodicWave(w: OfflinePeriodicWave): void {
    this.wave = w;
    this.type = 'custom';
  }

  protected process(b: number): Chans {
    const fr = this.frequency.block(b);
    const dt = this.detune.block(b);
    const sp = this.span(b);
    if (!sp) return silent();
    const out = new Float32Array(BLOCK);
    const sr = this.context.sampleRate;
    const steadyDet = this.detune.steady;
    const detMul = Math.pow(2, dt[0] / 1200);
    let phase = this.phase;
    for (let i = sp[0]; i < sp[1]; i++) {
      const f = fr[i] * (steadyDet ? detMul : Math.pow(2, dt[i] / 1200));
      const inc = Math.min(0.5, Math.abs(f) / sr);
      let v: number;
      switch (this.type) {
        case 'sine':
          v = Math.sin(TAU * phase);
          break;
        case 'sawtooth': {
          // Starts at 0 rising, like the browsers' band-limited sawtooth.
          const p = (phase + 0.5) % 1;
          v = 2 * p - 1 - polyBlep(p, inc);
          break;
        }
        case 'square': {
          let s = phase < 0.5 ? 1 : -1;
          s += polyBlep(phase, inc);
          s -= polyBlep((phase + 0.5) % 1, inc);
          v = s;
          break;
        }
        case 'triangle': {
          v = phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4;
          break;
        }
        default: {
          const tb = this.wave!.table;
          const pos = phase * tb.length;
          const k = Math.floor(pos);
          v = tb[k % tb.length] + (tb[(k + 1) % tb.length] - tb[k % tb.length]) * (pos - k);
        }
      }
      out[i] = v;
      phase += f / sr;
      phase -= Math.floor(phase);
    }
    this.phase = phase;
    return [out];
  }
}

export class OfflineBufferSource extends Source {
  buffer: OfflineBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate: OfflineParam;
  readonly detune: OfflineParam;
  private pos = -1;
  private offset = 0;
  private dur = Infinity;
  private played = 0;

  constructor(ctx: OfflineRenderer) {
    super(ctx);
    this.playbackRate = new OfflineParam(ctx, 1);
    this.detune = new OfflineParam(ctx, 0);
  }

  override start(when = 0, offset = 0, duration?: number): void {
    super.start(when);
    finite(offset);
    if (offset < 0) throw new RangeError('start: the offset must be ≥ 0');
    this.offset = offset;
    if (duration !== undefined) {
      finite(duration);
      if (duration < 0) throw new RangeError('start: the duration must be ≥ 0');
      this.dur = duration;
    }
  }

  protected process(b: number): Chans {
    const rate = this.playbackRate.block(b);
    const det = this.detune.block(b);
    const sp = this.span(b);
    const buf = this.buffer;
    if (!sp || !buf) return silent();
    const chans = buf.numberOfChannels > 1 ? 2 : 1;
    const out: Chans = Array.from({ length: chans }, () => new Float32Array(BLOCK));
    const data = [buf.getChannelData(0), buf.getChannelData(Math.min(1, buf.numberOfChannels - 1))];
    const n = buf.length;
    const ratio = buf.sampleRate / this.context.sampleRate;
    if (this.pos < 0) this.pos = Math.min(n, this.offset * buf.sampleRate);
    const ls = this.loop ? Math.max(0, Math.min(n, this.loopStart * buf.sampleRate)) : 0;
    const le0 = this.loopEnd > 0 ? Math.min(n, this.loopEnd * buf.sampleRate) : n;
    const le = this.loop && le0 > ls ? le0 : n;
    // k-rate, as the spec has it for buffer sources.
    const step = rate[0] * Math.pow(2, det[0] / 1200) * ratio;
    const maxPlayed = this.dur * this.context.sampleRate;
    let pos = this.pos;
    for (let i = sp[0]; i < sp[1]; i++) {
      if (this.played >= maxPlayed) break;
      if (this.loop) {
        if (pos >= le) pos = ls + ((pos - ls) % (le - ls));
        else if (pos < 0) pos = le - ((ls - pos) % (le - ls));
      } else if (pos >= n || pos < 0) break;
      const k = Math.floor(pos);
      const f = pos - k;
      const k2 = this.loop && k + 1 >= le ? ls : Math.min(n - 1, k + 1);
      for (let c = 0; c < chans; c++) {
        const d = data[c];
        out[c][i] = d[k] + (d[k2] - d[k]) * f;
      }
      pos += step;
      this.played++;
    }
    this.pos = pos;
    return out;
  }
}

export class OfflineConstantSource extends Source {
  readonly offset: OfflineParam;
  constructor(ctx: OfflineRenderer) {
    super(ctx);
    this.offset = new OfflineParam(ctx, 1);
  }
  protected process(b: number): Chans {
    const o = this.offset.block(b);
    const sp = this.span(b);
    if (!sp) return silent();
    const out = new Float32Array(BLOCK);
    for (let i = sp[0]; i < sp[1]; i++) out[i] = o[i];
    return [out];
  }
}

export class OfflineGain extends OfflineNode {
  readonly gain: OfflineParam;
  constructor(ctx: OfflineRenderer) {
    super(ctx);
    this.gain = new OfflineParam(ctx, 1);
  }
  protected process(b: number): Chans {
    const x = this.mix(b);
    const g = this.gain.block(b);
    if (!x.length) return silent();
    for (const c of x) for (let i = 0; i < BLOCK; i++) c[i] *= g[i];
    return x;
  }
}

/** Biquad coefficients, as the Web Audio spec computes them. */
function biquadCoefs(type: BiquadFilterType, f: number, Q: number, gainDb: number, sr: number): [number, number, number, number, number] {
  const ny = sr / 2;
  const fr = Math.min(Math.max(f, 0), ny) / sr;
  // Edge cases at 0 Hz and Nyquist, roughly as browsers do.
  if (fr <= 0) {
    if (type === 'lowpass' || type === 'bandpass') return [0, 0, 0, 0, 0];
    return [1, 0, 0, 0, 0];
  }
  if (fr >= 0.5) {
    if (type === 'highpass' || type === 'bandpass') return [0, 0, 0, 0, 0];
    return [1, 0, 0, 0, 0];
  }
  const w0 = TAU * fr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const A = Math.pow(10, gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (type) {
    case 'lowpass': {
      const alpha = sw / (2 * Math.pow(10, Q / 20));
      b0 = (1 - cw) / 2;
      b1 = 1 - cw;
      b2 = (1 - cw) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    }
    case 'highpass': {
      const alpha = sw / (2 * Math.pow(10, Q / 20));
      b0 = (1 + cw) / 2;
      b1 = -(1 + cw);
      b2 = (1 + cw) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    }
    case 'bandpass': {
      const alpha = sw / (2 * Math.max(Q, 1e-4));
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    }
    case 'notch': {
      const alpha = sw / (2 * Math.max(Q, 1e-4));
      b0 = 1;
      b1 = -2 * cw;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    }
    case 'allpass': {
      const alpha = sw / (2 * Math.max(Q, 1e-4));
      b0 = 1 - alpha;
      b1 = -2 * cw;
      b2 = 1 + alpha;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    }
    case 'peaking': {
      const alpha = sw / (2 * Math.max(Q, 1e-4));
      b0 = 1 + alpha * A;
      b1 = -2 * cw;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cw;
      a2 = 1 - alpha / A;
      break;
    }
    case 'lowshelf': {
      const alpha = (sw / 2) * Math.sqrt(2);
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cw + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cw);
      b2 = A * (A + 1 - (A - 1) * cw - s);
      a0 = A + 1 + (A - 1) * cw + s;
      a1 = -2 * (A - 1 + (A + 1) * cw);
      a2 = A + 1 + (A - 1) * cw - s;
      break;
    }
    case 'highshelf': {
      const alpha = (sw / 2) * Math.sqrt(2);
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cw + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cw);
      b2 = A * (A + 1 + (A - 1) * cw - s);
      a0 = A + 1 - (A - 1) * cw + s;
      a1 = 2 * (A - 1 - (A + 1) * cw);
      a2 = A + 1 - (A - 1) * cw - s;
      break;
    }
    default:
      return [1, 0, 0, 0, 0];
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

export class OfflineBiquad extends OfflineNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency: OfflineParam;
  readonly Q: OfflineParam;
  readonly gain: OfflineParam;
  readonly detune: OfflineParam;
  private state: Float64Array[] = [];

  constructor(ctx: OfflineRenderer) {
    super(ctx);
    this.frequency = new OfflineParam(ctx, 350, 0, ctx.sampleRate / 2);
    this.Q = new OfflineParam(ctx, 1);
    this.gain = new OfflineParam(ctx, 0);
    this.detune = new OfflineParam(ctx, 0);
  }

  protected process(b: number): Chans {
    const x = this.mix(b);
    const f = this.frequency.block(b);
    const q = this.Q.block(b);
    const g = this.gain.block(b);
    const d = this.detune.block(b);
    if (!x.length) {
      // Still ring out what is left in the filter.
      if (!this.state.length || this.state.every((s) => Math.abs(s[2]) + Math.abs(s[3]) < 1e-9)) return silent();
      x.push(...this.state.map(() => new Float32Array(BLOCK)));
    }
    while (this.state.length < x.length) this.state.push(this.state[0] ? Float64Array.from(this.state[0]) : new Float64Array(4));
    const sr = this.context.sampleRate;
    const steady = this.frequency.steady && this.Q.steady && this.gain.steady && this.detune.steady;
    let c = biquadCoefs(this.type, f[0] * Math.pow(2, d[0] / 1200), q[0], g[0], sr);
    for (let ch = 0; ch < x.length; ch++) {
      const s = this.state[ch];
      const io = x[ch];
      let [x1, x2, y1, y2] = s;
      for (let i = 0; i < BLOCK; i++) {
        if (!steady && (i & 7) === 0) c = biquadCoefs(this.type, f[i] * Math.pow(2, d[i] / 1200), q[i], g[i], sr);
        const xi = io[i];
        const y = c[0] * xi + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
        x2 = x1;
        x1 = xi;
        y2 = y1;
        y1 = Math.abs(y) < 1e-25 ? 0 : y;
        io[i] = y;
      }
      s[0] = x1;
      s[1] = x2;
      s[2] = y1;
      s[3] = y2;
    }
    return x;
  }
}

export class OfflinePanner extends OfflineNode {
  readonly pan: OfflineParam;
  constructor(ctx: OfflineRenderer) {
    super(ctx);
    this.pan = new OfflineParam(ctx, 0, -1, 1);
  }
  protected process(b: number): Chans {
    const x = this.mix(b);
    const p = this.pan.block(b);
    if (!x.length) return [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const L = new Float32Array(BLOCK);
    const R = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      const pan = p[i];
      if (x.length === 1) {
        const a = ((pan + 1) / 2) * (Math.PI / 2);
        L[i] = x[0][i] * Math.cos(a);
        R[i] = x[0][i] * Math.sin(a);
      } else if (pan <= 0) {
        const a = (pan + 1) * (Math.PI / 2);
        L[i] = x[0][i] + x[1][i] * Math.cos(a);
        R[i] = x[1][i] * Math.sin(a);
      } else {
        const a = pan * (Math.PI / 2);
        L[i] = x[0][i] * Math.cos(a);
        R[i] = x[1][i] + x[0][i] * Math.sin(a);
      }
    }
    return [L, R];
  }
}

export class OfflineShaper extends OfflineNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
  protected process(b: number): Chans {
    const x = this.mix(b);
    if (!x.length) return silent();
    const c = this.curve;
    if (!c || c.length < 2) return x;
    const n = c.length;
    for (const ch of x) {
      for (let i = 0; i < BLOCK; i++) {
        const v = ((n - 1) / 2) * (ch[i] + 1);
        if (v <= 0) ch[i] = c[0];
        else if (v >= n - 1) ch[i] = c[n - 1];
        else {
          const k = Math.floor(v);
          ch[i] = c[k] + (c[k + 1] - c[k]) * (v - k);
        }
      }
    }
    return x;
  }
}

export class OfflineDelay extends OfflineNode {
  readonly delayTime: OfflineParam;
  private ring: Float32Array[] = [];
  /** Samples written so far. */
  private written = 0;
  private busy = false;
  private readonly size: number;

  constructor(ctx: OfflineRenderer, max = 1) {
    super(ctx);
    this.delayTime = new OfflineParam(ctx, 0, 0, max);
    this.size = Math.ceil(max * ctx.sampleRate) + BLOCK * 2 + 2;
  }

  /** The output for block `b`, whose first sample is sample number `start` of the input. */
  private read(b: number, start: number): Chans {
    const d = this.delayTime.block(b);
    const sr = this.context.sampleRate;
    const chans = Math.max(1, this.ring.length);
    const out: Chans = Array.from({ length: chans }, () => new Float32Array(BLOCK));
    if (!this.ring.length) return out;
    const size = this.size;
    for (let c = 0; c < chans; c++) {
      const r = this.ring[c];
      const o = out[c];
      for (let i = 0; i < BLOCK; i++) {
        const pos = start + i - d[i] * sr;
        if (pos < 0) continue;
        const k = Math.floor(pos);
        const f = pos - k;
        o[i] = r[k % size] + (r[(k + 1) % size] - r[k % size]) * f;
      }
    }
    return out;
  }

  private write(x: Chans): void {
    while (this.ring.length < x.length) this.ring.push(this.ring[0] ? Float32Array.from(this.ring[0]) : new Float32Array(this.size));
    const size = this.size;
    for (let c = 0; c < this.ring.length; c++) {
      const src = x[Math.min(c, x.length - 1)];
      const r = this.ring[c];
      for (let i = 0; i < BLOCK; i++) r[(this.written + i) % size] = src[i];
    }
    this.written += BLOCK;
  }

  override pull(b: number): Chans {
    if (this.stamp === b) return this.out;
    const start = this.written;
    if (this.busy) {
      // In a feedback loop: answer from the past (the spec needs at least one block of delay here).
      this.out = this.read(b, start);
      this.stamp = b;
      return this.out;
    }
    this.busy = true;
    const x = this.mix(b);
    this.busy = false;
    this.write(x.length ? x : [new Float32Array(BLOCK)]);
    if (this.stamp !== b) {
      this.out = this.read(b, start);
      this.stamp = b;
    }
    return this.out;
  }

  protected process(): Chans {
    return this.out;
  }
}

/** In-place radix-2 FFT (re, im of length n, a power of two); `inv` for the inverse (scaled by 1/n). */
function fft(re: Float64Array, im: Float64Array, inv: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) ((re[i] /= n), (im[i] /= n));
}

/**
 * A convolver (reverb from an impulse response), as uniformly partitioned FFT convolution in blocks of 128. A mono
 * input with a stereo response comes out stereo; `normalize` is not modelled (the game sets it false).
 */
export class OfflineConvolver extends OfflineNode {
  normalize = true;
  private ir: Float64Array[][][] = [];
  private irBuf: OfflineBuffer | null = null;
  /** Spectra of the latest input blocks, newest first: [block][channel] → [re, im]. */
  private hist: [Float64Array, Float64Array][][] = [];
  private prevIn: Float32Array[] = [];
  private live = 0;

  get buffer(): OfflineBuffer | null {
    return this.irBuf;
  }
  set buffer(b: OfflineBuffer | null) {
    this.irBuf = b;
    this.ir = [];
    this.hist = [];
    this.live = 0;
    if (!b) return;
    const N = BLOCK * 2;
    const parts = Math.ceil(b.length / BLOCK);
    for (let c = 0; c < Math.min(2, b.numberOfChannels); c++) {
      const d = b.getChannelData(c);
      const list: Float64Array[][] = [];
      for (let p = 0; p < parts; p++) {
        const re = new Float64Array(N);
        const im = new Float64Array(N);
        for (let i = 0; i < BLOCK && p * BLOCK + i < d.length; i++) re[i] = d[p * BLOCK + i];
        fft(re, im, false);
        list.push([re, im]);
      }
      this.ir.push(list);
    }
  }

  protected process(b: number): Chans {
    const x = this.mix(b);
    if (!this.ir.length) return silent();
    const N = BLOCK * 2;
    const parts = this.ir[0].length;
    const inCh = x.length ? x.length : Math.max(1, this.prevIn.length);
    const outCh = this.ir.length > 1 || inCh > 1 ? 2 : 1;
    let loud = false;
    for (const c of x) for (let i = 0; i < BLOCK && !loud; i++) if (c[i] !== 0) loud = true;
    if (!loud && this.live <= 0) {
      // Idle (the tail has rung out): nothing to compute.
      this.hist = [];
      this.prevIn = [];
      return silent();
    }
    // This block's input spectrum per channel (the last block and this one: overlap-save).
    const spectra: [Float64Array, Float64Array][] = [];
    let any = false;
    for (let c = 0; c < inCh; c++) {
      const cur = x[c] ?? new Float32Array(BLOCK);
      const prev = this.prevIn[c] ?? new Float32Array(BLOCK);
      const re = new Float64Array(N);
      const im = new Float64Array(N);
      for (let i = 0; i < BLOCK; i++) {
        re[i] = prev[i];
        re[BLOCK + i] = cur[i];
        if (cur[i] !== 0) any = true;
      }
      fft(re, im, false);
      spectra.push([re, im]);
      this.prevIn[c] = Float32Array.from(cur);
    }
    this.hist.unshift(spectra);
    if (this.hist.length > parts) this.hist.length = parts;
    this.live = any ? parts + 1 : this.live - 1;
    if (this.live <= 0 && !any) return silent();
    const out: Chans = [];
    for (let o = 0; o < outCh; o++) {
      const irc = this.ir[Math.min(o, this.ir.length - 1)];
      const ar = new Float64Array(N);
      const ai = new Float64Array(N);
      for (let p = 0; p < this.hist.length; p++) {
        const sp = this.hist[p][Math.min(o, this.hist[p].length - 1)];
        const [hr, hi] = irc[p];
        const [xr, xi] = sp;
        for (let k = 0; k < N; k++) {
          ar[k] += xr[k] * hr[k] - xi[k] * hi[k];
          ai[k] += xr[k] * hi[k] + xi[k] * hr[k];
        }
      }
      fft(ar, ai, true);
      const y = new Float32Array(BLOCK);
      for (let i = 0; i < BLOCK; i++) y[i] = ar[BLOCK + i];
      out.push(y);
    }
    return out;
  }
}

export class OfflineDestination extends OfflineNode {
  readonly maxChannelCount = 2;
  protected process(b: number): Chans {
    const x = this.mix(b);
    if (!x.length) return [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    if (x.length === 1) return [x[0], Float32Array.from(x[0])];
    return x;
  }
}

/** Stands in for an OfflineAudioContext (cast it to BaseAudioContext). */
export class OfflineRenderer {
  readonly destination: OfflineDestination;
  currentTime = 0;
  readonly state = 'running';
  readonly listener = {};

  constructor(readonly sampleRate = 44100) {
    this.destination = new OfflineDestination(this);
  }

  createBuffer(channels: number, length: number, sampleRate: number): OfflineBuffer {
    return new OfflineBuffer(channels, length, sampleRate);
  }
  createBufferSource(): OfflineBufferSource {
    return new OfflineBufferSource(this);
  }
  createOscillator(): OfflineOscillator {
    return new OfflineOscillator(this);
  }
  createConstantSource(): OfflineConstantSource {
    return new OfflineConstantSource(this);
  }
  createGain(): OfflineGain {
    return new OfflineGain(this);
  }
  createBiquadFilter(): OfflineBiquad {
    return new OfflineBiquad(this);
  }
  createStereoPanner(): OfflinePanner {
    return new OfflinePanner(this);
  }
  createWaveShaper(): OfflineShaper {
    return new OfflineShaper(this);
  }
  createDelay(max = 1): OfflineDelay {
    return new OfflineDelay(this, max);
  }
  createConvolver(): OfflineConvolver {
    return new OfflineConvolver(this);
  }
  createPeriodicWave(real: ArrayLike<number>, imag: ArrayLike<number>, opts?: { disableNormalization?: boolean }): OfflinePeriodicWave {
    return new OfflinePeriodicWave(real, imag, !opts?.disableNormalization);
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }

  private events: { t: number; fn: () => void }[] = [];

  /** Run `fn` when the render reaches time `t` (like a game frame calling in). */
  at(t: number, fn: () => void): void {
    this.events.push({ t, fn });
    this.events.sort((x, y) => x.t - y.t);
  }

  /** Render `seconds` of the graph into a stereo pair. */
  render(seconds: number): { left: Float32Array; right: Float32Array; sampleRate: number } {
    const n = Math.max(1, Math.round(seconds * this.sampleRate));
    const blocks = Math.ceil(n / BLOCK);
    const left = new Float32Array(blocks * BLOCK);
    const right = new Float32Array(blocks * BLOCK);
    for (let b = 0; b < blocks; b++) {
      this.currentTime = (b * BLOCK) / this.sampleRate;
      while (this.events.length && this.events[0].t <= this.currentTime) this.events.shift()!.fn();
      const [l, r] = this.destination.pull(b);
      left.set(l, b * BLOCK);
      right.set(r, b * BLOCK);
    }
    this.currentTime = n / this.sampleRate;
    return { left: left.subarray(0, n), right: right.subarray(0, n), sampleRate: this.sampleRate };
  }

  /** This renderer as the browser type (for the code under test). */
  get asContext(): BaseAudioContext {
    return this as unknown as BaseAudioContext;
  }
}

export interface SoundStats {
  /** Largest sample, 0 … 1 (≥ 1 clips). */
  peak: number;
  /** Loudness while it sounds (RMS of 50 ms blocks, gated, roughly hearing-weighted), in dBFS. */
  loudDb: number;
  /** Plain RMS of the loudest 100 ms, in dBFS. */
  maxRmsDb: number;
  /** Seconds until it falls silent for good (below −60 dBFS). */
  length: number;
  /** Seconds before it is first heard (above −40 dBFS). */
  onset: number;
  /** Average sample value. */
  dc: number;
  /** Any NaN or infinite sample. */
  bad: boolean;
}

/** Measure a rendered one-shot sound. */
export function measure(left: Float32Array, right: Float32Array, sampleRate: number): SoundStats {
  const n = left.length;
  let peak = 0;
  let last = -1;
  let first = -1;
  let dc = 0;
  let bad = false;
  for (let i = 0; i < n; i++) {
    const a = left[i];
    const b = right[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      bad = true;
      continue;
    }
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > peak) peak = m;
    if (m > 0.001) last = i;
    if (first < 0 && m > 0.01) first = i;
    dc += a + b;
  }
  const win = Math.max(1, Math.round(0.1 * sampleRate));
  let best = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += left[i] * left[i] + right[i] * right[i];
    if (i >= win) acc -= left[i - win] * left[i - win] + right[i - win] * right[i - win];
    if (acc > best) best = acc;
  }
  const maxRms = Math.sqrt(Math.max(0, best) / (2 * Math.min(win, n)));
  return {
    peak,
    loudDb: 20 * Math.log10(Math.max(1e-9, activeLoudness(left, right, n, sampleRate))),
    maxRmsDb: 20 * Math.log10(Math.max(1e-9, maxRms)),
    length: (last + 1) / sampleRate,
    onset: Math.max(0, first) / sampleRate,
    dc: dc / Math.max(1, 2 * n),
    bad,
  };
}

/**
 * Render a sound as the game plays it: `play` builds it into `dest`, which
 * goes through the effects output's gain (0.5, as Sounds.out has it).
 */
export function renderSound(
  seconds: number,
  play: (ctx: BaseAudioContext, dest: AudioNode, at: (t: number, fn: () => void) => void) => void,
  sampleRate = 44100,
): { left: Float32Array; right: Float32Array; sampleRate: number } {
  const r = new OfflineRenderer(sampleRate);
  const out = r.createGain();
  out.gain.value = 0.5;
  out.connect(r.destination);
  play(r.asContext, out as unknown as AudioNode, (t, fn) => r.at(t, fn));
  return r.render(seconds);
}

/**
 * Render a one-shot until it has died away: `short` seconds first, longer
 * (up to `most`) if it is still sounding at the end.
 */
export function renderOneShot(
  play: (ctx: BaseAudioContext, dest: AudioNode) => void,
  sampleRate = 32000,
  short = 3,
  most = 8,
): { left: Float32Array; right: Float32Array; sampleRate: number } {
  const first = renderSound(short, play, sampleRate);
  const tail = Math.round(0.1 * sampleRate);
  let live = false;
  for (let i = first.left.length - tail; i < first.left.length; i++) if (Math.abs(first.left[i]) > 0.001 || Math.abs(first.right[i]) > 0.001) live = true;
  return live ? renderSound(most, play, sampleRate) : first;
}

/** A rough fingerprint of a sound (to tell copies apart): loudness, length and brightness (zero crossings a second). */
export function fingerprint(left: Float32Array, right: Float32Array, sampleRate: number): [number, number, number] {
  const m = measure(left, right, sampleRate);
  let zc = 0;
  let prev = 0;
  for (let i = 0; i < left.length; i++) {
    const x = left[i] + right[i];
    if ((x > 0 && prev <= 0) || (x < 0 && prev >= 0)) zc++;
    prev = x;
  }
  return [m.loudDb, m.length, zc / Math.max(0.01, m.length)];
}

/** RMS (dB) of each `win`-second window between `from` and `to`. */
export function windowsDb(left: Float32Array, right: Float32Array, sampleRate: number, from: number, to: number, win = 0.5): number[] {
  const out: number[] = [];
  const n = Math.round(win * sampleRate);
  for (let s = Math.round(from * sampleRate); s + n <= Math.min(left.length, Math.round(to * sampleRate)); s += n) {
    let acc = 0;
    for (let i = s; i < s + n; i++) acc += left[i] * left[i] + right[i] * right[i];
    out.push(10 * Math.log10(Math.max(1e-12, acc / (2 * n))));
  }
  return out;
}

/** A piece of a render. */
export function slice(r: { left: Float32Array; right: Float32Array; sampleRate: number }, from: number, to: number) {
  const a = Math.round(from * r.sampleRate);
  const b = Math.min(r.left.length, Math.round(to * r.sampleRate));
  return { left: r.left.subarray(a, b), right: r.right.subarray(a, b), sampleRate: r.sampleRate };
}
