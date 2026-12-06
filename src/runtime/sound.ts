/**
 * Sound effects, made in code with the browser's audio engine (no recorded
 * files): filtered noise for shots and blasts, short tones for pickups. Every
 * sound here is original to this project.
 */
import type { WeaponId } from '../project/things';

export type SoundId = WeaponId | 'explosion' | 'pickup' | 'health' | 'armor' | 'reload' | 'empty' | 'switch' | 'hurt' | 'spin';

export class Sounds {
  private noise: AudioBuffer;
  readonly out: GainNode;

  constructor(private ctx: AudioContext) {
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(ctx.destination);
  }

  /** A burst of filtered noise. */
  private burst(
    at: number,
    { len, type, freq, to, q = 0.8, vol }: { len: number; type: BiquadFilterType; freq: number; to?: number; q?: number; vol: number },
  ): void {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    if (to) f.frequency.exponentialRampToValueAtTime(to, at + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    src.connect(f).connect(g).connect(this.out);
    src.start(at, Math.random() * 0.5);
    src.stop(at + len + 0.02);
  }

  /** A falling or rising tone. */
  private tone(at: number, { len, type, from, to, vol }: { len: number; type: OscillatorType; from: number; to: number; vol: number }): void {
    const { ctx } = this;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  play(id: SoundId, delay = 0): void {
    const t = this.ctx.currentTime + delay;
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
    }
  }
}
