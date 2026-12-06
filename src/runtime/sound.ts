/**
 * Sound effects, made in code with the browser's audio engine (no recorded
 * files): filtered noise for shots and blasts, short tones for pickups. Every
 * sound here is original to this project.
 */
import type { SoundId } from '../project/media';

export type { EnemySound, SoundId } from '../project/media';

/** Where a sound comes from: quieter further away, and to the left or right. */
export interface SoundPlace {
  /** 0 … 1. */
  vol: number;
  /** −1 (left) … 1 (right). */
  pan: number;
}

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
  }

  /** Little bubbles: quick rising blips. */
  private blips(t: number, n: number, vol: number): void {
    for (let i = 0; i < n; i++) {
      const at = t + i * (0.05 + Math.random() * 0.06);
      const f = 380 + Math.random() * 700;
      this.tone(at, { len: 0.05 + Math.random() * 0.04, type: 'sine', from: f, to: f * 2.2, vol });
    }
  }

  /** Where the next sounds go (set by play()). */
  private dest: AudioNode | null = null;

  private get target(): AudioNode {
    return this.dest ?? this.out;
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
    src.connect(f).connect(g).connect(this.target);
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
    o.connect(g).connect(this.target);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  /**
   * A creature's voice: a buzzing tone through a mouth-like filter, with a
   * wobble. `rough` mixes in breath noise.
   */
  private voice(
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
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + len);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = wobble;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = from * depth;
    lfo.connect(lfoGain).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = formant;
    f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.05, len * 0.2));
    g.gain.setValueAtTime(vol, at + len * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(f).connect(g).connect(this.target);
    o.start(at);
    lfo.start(at);
    o.stop(at + len + 0.02);
    lfo.stop(at + len + 0.02);
    if (rough > 0) this.burst(at, { len, type: 'bandpass', freq: formant * 1.4, to: formant * 0.8, q: 1.5, vol: vol * rough });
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
    if (place) {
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

  /** A bow's string, or a crossbow's thump and string. */
  private archery(t: number, a: { pitch: number; thump: number; crossbow: boolean; magic?: boolean; crude?: boolean }): void {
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

  private make(id: SoundId, delay: number): void {
    const t = this.ctx.currentTime + delay;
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
        this.burst(t, { len: 0.2, type: 'bandpass', freq: 950 + Math.random() * 300, to: 340, q: 1.3, vol: 0.3 });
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
