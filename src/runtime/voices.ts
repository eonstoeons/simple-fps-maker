// Creature voices, made in code: one preset per kind of creature, each with
// all six kinds of sound (idle, alert, attack, pain, death, step) and several
// variations of each. Pitch follows size: 1 is the size a preset was made
// for, lower is bigger and slower, higher is smaller and quicker.
//
// The calls are built from small vocal recipes (growls, roars, barks, howls,
// hisses, chitters, chirps, servos...) on the toolkit in sound.ts. The nine
// built-in enemies keep their original sounds as one variation of their preset.

import { BELL, GLASS, LOUDNESS, SOUND_LEVELS, beep, breath, classicSound, crackle, creak, drops, rumble, Fx, type Formant, type Rand } from './sound';
import { isSoundId } from '../project/media';
import { voicePresetId } from '../assets/renamed';

export type VoiceKind = 'idle' | 'alert' | 'attack' | 'pain' | 'death' | 'step';
export const VOICE_KINDS: readonly VoiceKind[] = ['idle', 'alert', 'attack', 'pain', 'death', 'step'];

/** How loud each kind of creature sound sits (dB, as the loudness tests measure it), before a creature's own size offset. */
export const VOICE_LOUDNESS: Readonly<Record<VoiceKind, number>> = {
  idle: -33,
  alert: -27,
  attack: -28,
  pain: -29,
  death: -28,
  step: LOUDNESS.step + 1,
};

/** Vowel shapes: formants of a person-sized throat [Hz, gain, Q]. A voice's `fm` and the pitch move them. */
const V = {
  a: [
    [750, 1, 5],
    [1200, 0.65, 6],
    [2600, 0.25, 7],
  ],
  o: [
    [480, 1, 5],
    [820, 0.6, 6],
    [2500, 0.15, 7],
  ],
  u: [
    [320, 1, 5],
    [760, 0.35, 6],
    [2300, 0.1, 7],
  ],
  e: [
    [520, 1, 5],
    [1750, 0.6, 7],
    [2550, 0.3, 7],
  ],
  i: [
    [300, 1, 5],
    [2250, 0.55, 8],
    [3000, 0.3, 8],
  ],
  // A wide, rough throat (growls).
  r: [
    [420, 1, 3],
    [1000, 0.8, 3],
    [2300, 0.4, 4],
  ],
  // A wide-open mouth (roars).
  w: [
    [650, 1, 3],
    [1350, 0.7, 4],
    [3000, 0.35, 5],
  ],
  // A nasal hum.
  n: [
    [260, 1, 4],
    [1050, 0.25, 6],
    [2400, 0.1, 6],
  ],
} as const satisfies Record<string, readonly Formant[]>;
type Vowel = keyof typeof V;

type Arch = 'beast' | 'person' | 'bird' | 'bug' | 'machine' | 'spirit' | 'reptile' | 'water';
type Feet =
  | 'paw'
  | 'hoof'
  | 'boot'
  | 'claw'
  | 'heavy'
  | 'giant'
  | 'skitter'
  | 'scuttle'
  | 'slither'
  | 'hop'
  | 'wings'
  | 'servo'
  | 'float'
  | 'splash'
  | 'bones'
  | 'slime'
  | 'stone'
  | 'hover';

type Call = (fx: Fx, t: number, v: Voice) => void;
/** A voice preset as listed (the id is what creature packs name). */
export type VoicePreset = Voice & { id: string };
type Calls = Partial<Record<Exclude<VoiceKind, 'step'>, readonly Call[]>>;

export interface Voice {
  name: string;
  about: string;
  arch: Arch;
  /** The voice's pitch (Hz) at its designed size. */
  f: number;
  /** Formant scale: a bigger throat is lower (0.6), a small one higher (1.8). */
  fm?: number;
  vowel?: Vowel;
  wave?: OscillatorType;
  rough?: readonly [number, number];
  breath?: number;
  drive?: number;
  sub?: number;
  feet: Feet;
  calls?: Calls;
  /** A built-in enemy whose own sounds are one variation of this voice. */
  classic?: string;
  /** dB above (big) or below (small) the usual level. */
  loud?: number;
}

// ------------------------------------------------------------ vocal recipes

interface Say {
  len: number;
  /** Pitch contour, as multiples of the voice's pitch. */
  f?: readonly number[];
  vol?: number;
  form?: Vowel;
  to?: Vowel;
  rough?: readonly [number, number] | null;
  breath?: number;
  drive?: number;
  sub?: number;
  vib?: readonly [number, number];
  a?: number;
  hold?: number;
  wave?: OscillatorType;
  wander?: number;
  pan?: number;
  fm?: number;
}

/** One voiced sound through the voice's throat. */
function say(fx: Fx, t: number, v: Voice, o: Say): void {
  const fm = (o.fm ?? 1) * (v.fm ?? 1);
  const shape = V[o.form ?? v.vowel ?? 'a'];
  fx.vox(t, {
    len: o.len,
    vol: o.vol ?? 0.5,
    f: (o.f ?? [1]).map((m) => m * v.f),
    form: shape.map(([f, g, q]) => [f * fm, g, q] as const),
    form2: o.to ? V[o.to].map(([f]) => f * fm) : undefined,
    wave: o.wave ?? v.wave,
    a: o.a,
    hold: o.hold,
    vib: o.vib,
    rough: o.rough === null ? undefined : (o.rough ?? v.rough),
    breath: o.breath ?? v.breath,
    drive: o.drive ?? v.drive,
    sub: o.sub ?? v.sub,
    wander: o.wander,
    pan: o.pan,
  });
}

/** A value give or take `amt` (a fraction). */
const j = (fx: Fx, x: number, amt = 0.15) => x * fx.r(1 - amt, 1 + amt);
/** Several calls one after the other: [seconds, call]. */
const seq =
  (...parts: readonly (readonly [number, Call])[]): Call =>
  (fx, t, v) => {
    for (const [at, c] of parts) c(fx, t + fx.s(at), v);
  };

/** A low, rumbling growl. */
const growl =
  (len = 1, vol = 0.5, form: Vowel = 'r'): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.25),
      f: [1, fx.r(1.05, 1.25), fx.r(0.85, 1.05), fx.r(0.9, 1.1)],
      form,
      vol,
      rough: v.rough ?? [fx.r(18, 30), 0.9],
      breath: (v.breath ?? 0.3) + 0.15,
      a: 0.15 * len,
      hold: len * 0.6,
    });

/** A roar: opens up, peaks and falls away. */
const roar =
  (len = 1.2, peak = 1.6, vol = 0.6): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len),
      f: [0.75, peak * fx.r(0.9, 1.1), peak * fx.r(0.75, 0.9), 0.55],
      form: 'w',
      to: 'o',
      vol,
      drive: (v.drive ?? 1) + 1.5,
      breath: (v.breath ?? 0.3) + 0.3,
      a: 0.06 * len,
      hold: len * 0.55,
    });

/** A snarl: a short, bared-teeth rasp. */
const snarl =
  (len = 0.45, vol = 0.55): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [1.3, fx.r(1.6, 1.9), 1.2],
      form: 'e',
      to: 'r',
      vol,
      drive: (v.drive ?? 1) + 1,
      rough: [fx.r(30, 45), 0.95],
      breath: 0.6,
      a: 0.02,
    });

/** Yelps: short high cries. */
const yelp =
  (n = 1, peak = 3, vol = 0.45): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * fx.r(0.16, 0.22)), v, {
        len: fx.r(0.12, 0.2),
        f: [peak * 0.8, peak * fx.r(1.05, 1.2), peak * 0.7],
        form: 'i',
        to: 'a',
        vol: vol * (1 - i * 0.2),
        rough: null,
        breath: 0.2,
        a: 0.01,
      });
  };

/** A long, falling groan (dying). */
const groan =
  (len = 1.4, vol = 0.5, from = 1.3): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [from, from * fx.r(1.05, 1.15), 0.7, 0.45],
      form: 'a',
      to: 'u',
      vol,
      breath: (v.breath ?? 0.3) + 0.3,
      a: 0.05,
      hold: len * 0.35,
    });

/** Barks: sharp, driven bursts. */
const bark =
  (n = 2, peak = 1, vol = 0.55, gap = 0.28): Call =>
  (fx, t, v) => {
    const k = Math.max(1, Math.round(n * fx.r(0.7, 1.3)));
    for (let i = 0; i < k; i++)
      say(fx, t + fx.s(i * j(fx, gap)), v, {
        len: fx.r(0.1, 0.16),
        f: [peak * 0.85, peak * fx.r(1.1, 1.25), peak * 0.8],
        form: 'w',
        to: 'a',
        vol,
        drive: (v.drive ?? 1) + 1.5,
        breath: 0.4,
        a: 0.005,
        hold: 0.04,
      });
  };

/** A howl: rises, holds with a waver, and falls. */
const howl =
  (len = 2.4, peak = 3.2, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len),
      f: [peak * 0.55, peak * fx.r(0.95, 1.05), peak * fx.r(0.95, 1.05), peak * 0.7],
      form: 'u',
      to: 'o',
      vol,
      rough: null,
      drive: 0,
      breath: 0.1,
      vib: [fx.r(4.5, 6), 0.012],
      a: 0.35,
      hold: len * 0.6,
      wave: 'triangle',
    });

/** A hiss: air forced through teeth. */
const hiss =
  (len = 0.8, vol = 0.5, f = 4500): Call =>
  (fx, t) =>
    fx.noise(t, { len: j(fx, len, 0.2), f: [f * 0.8, f, f * 0.9], q: 0.7, vol, a: 0.04, hold: len * 0.5 });

/** A chitter: a rapid run of clicks. */
const chitter =
  (n = 12, rate = 28, f = 3500, vol = 0.5): Call =>
  (fx, t) => {
    const k = Math.round(n * fx.r(0.7, 1.3));
    for (let i = 0; i < k; i++) fx.click(t + fx.s(i / rate) + fx.r(0, 0.008), f * fx.r(0.8, 1.25), vol * fx.r(0.5, 1), 0.006, 5);
  };

/** A screech: a harsh, high, driven cry. */
const screech =
  (len = 0.7, peak = 2, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [peak * 0.8, peak * fx.r(1.1, 1.25), peak * 0.75],
      form: 'i',
      to: 'e',
      vol,
      drive: (v.drive ?? 1) + 2,
      breath: 0.5,
      vib: [fx.r(25, 40), 0.03],
      a: 0.02,
    });

const sniff =
  (n = 3, vol = 0.3): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) fx.noise(t + fx.s(i * fx.r(0.13, 0.17)), { len: 0.09, f: [1400, 2400], q: 1.5, vol, a: 0.03, color: 'pink' });
  };

const snort =
  (vol = 0.5): Call =>
  (fx, t, v) => {
    fx.noise(t, { len: 0.25, f: [900, 400], type: 'lowpass', q: 1, vol, a: 0.01, color: 'pink', am: [fx.r(25, 40), 0.7] });
    say(fx, t, v, { len: 0.2, f: [1, 0.8], form: 'n', vol: vol * 0.3, rough: [30, 0.9], breath: 1.5 });
  };

const pant =
  (n = 4, vol = 0.3): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) breath(fx, t + fx.s(i * 0.22), 0.18, vol, i % 2 === 0, 1.1);
  };

const grunt =
  (n = 1, vol = 0.5, peak = 1): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * fx.r(0.25, 0.35)), v, {
        len: fx.r(0.15, 0.25),
        f: [peak, peak * 0.8],
        form: 'u',
        to: 'o',
        vol,
        rough: v.rough ?? [28, 0.5],
        breath: 0.4,
        a: 0.02,
      });
  };

const moan =
  (len = 1.6, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.25),
      f: [1, fx.r(1.1, 1.3), fx.r(0.8, 0.95), 0.75],
      form: 'o',
      to: 'u',
      vol,
      breath: (v.breath ?? 0.3) + 0.2,
      a: 0.25,
      hold: len * 0.5,
      vib: [fx.r(3, 5), 0.02],
    });

const shout =
  (vol = 0.55, peak = 1.8): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: fx.r(0.35, 0.5),
      f: [peak * 0.8, peak * fx.r(1.05, 1.15), peak * 0.85],
      form: 'e',
      to: 'a',
      vol,
      drive: (v.drive ?? 0.5) + 1,
      breath: 0.3,
      a: 0.02,
    });

const scream =
  (len = 1, peak = 3, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [peak * 0.75, peak * fx.r(1.05, 1.15), peak, peak * 0.7],
      form: 'a',
      to: 'e',
      vol,
      drive: (v.drive ?? 0.5) + 1.5,
      breath: 0.4,
      vib: [fx.r(6, 8), 0.025],
      a: 0.03,
    });

/** Chirps: quick whistled sweeps. */
const chirp =
  (n = 3, up = true, len = 0.06, gap = 0.1, vol = 0.3): Call =>
  (fx, t, v) => {
    const k = Math.max(1, Math.round(n * fx.r(0.7, 1.4)));
    for (let i = 0; i < k; i++) {
      const f = v.f * fx.r(0.85, 1.2);
      fx.tone(t + fx.s(i * j(fx, gap, 0.2)), { len: j(fx, len, 0.2), f: up ? [f * 0.75, f * 1.3] : [f * 1.3, f * 0.75], vol: vol * fx.r(0.6, 1), a: 0.005 });
    }
  };

/** A trill: a fast, warbled whistle. */
const trill =
  (len = 0.6, rate = 28, vol = 0.25): Call =>
  (fx, t, v) =>
    fx.tone(t, {
      len: j(fx, len, 0.25),
      f: [v.f * fx.r(0.9, 1.1), v.f * fx.r(0.85, 1.15)],
      vol,
      vib: [rate * fx.r(0.85, 1.15), 0.12],
      am: [rate, 0.8],
      a: 0.02,
    });

/** A little song of chirps, trills and whistles. */
const song: Call = (fx, t, v) => {
  let at = t;
  const k = 3 + Math.floor(fx.r(0, 4));
  for (let i = 0; i < k; i++) {
    const p = fx.r(0, 1);
    if (p < 0.4) chirp(2, fx.chance(0.5), 0.05, 0.07, 0.3)(fx, at, v);
    else if (p < 0.7) trill(fx.r(0.2, 0.45), fx.r(20, 40), 0.2)(fx, at, v);
    else fx.tone(at, { len: 0.18, f: [v.f * fx.r(0.8, 1.3), v.f * fx.r(0.8, 1.3), v.f * fx.r(0.7, 1.4)], vol: 0.25, a: 0.01 });
    at += fx.s(fx.r(0.18, 0.35));
  }
};

const caw =
  (n = 3, vol = 0.5): Call =>
  (fx, t, v) => {
    const k = Math.max(1, Math.round(n * fx.r(0.7, 1.3)));
    for (let i = 0; i < k; i++)
      say(fx, t + fx.s(i * fx.r(0.3, 0.42)), v, {
        len: fx.r(0.22, 0.32),
        f: [1, fx.r(1.05, 1.15), 0.85],
        form: 'a',
        vol,
        drive: 2.5,
        rough: [fx.r(60, 90), 0.6],
        breath: 0.4,
        a: 0.01,
        fm: 1.2,
      });
  };

const hoot =
  (n = 2, vol = 0.45, len = 0.35): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++) {
      const at = t + fx.s(i * fx.r(0.45, 0.6));
      fx.tone(at, { len: j(fx, len), f: [v.f * 1.04, v.f, v.f * 0.95], wave: 'sine', vol, a: 0.06, hold: len * 0.4 });
      fx.noise(at, { len: j(fx, len), f: v.f * 2, q: 3, vol: vol * 0.15, a: 0.06 });
    }
  };

const honk =
  (n = 2, vol = 0.5, len = 0.3): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * fx.r(0.35, 0.5)), v, {
        len: j(fx, len, 0.2),
        f: [0.9, 1.05, 1],
        form: 'n',
        to: 'a',
        vol,
        drive: 1.5,
        sub: 0.2,
        a: 0.02,
        rough: null,
        breath: 0.15,
      });
  };

const croak =
  (n = 2, vol = 0.5): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * fx.r(0.3, 0.45)), v, {
        len: fx.r(0.2, 0.35),
        f: [1, 0.9],
        form: 'o',
        vol,
        rough: [fx.r(35, 55), 1],
        drive: 1,
        breath: 0.2,
        a: 0.01,
      });
  };

/** A wing buzz (the voice's pitch is the wingbeat). */
const buzz =
  (len = 1, vol = 0.4): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [1, 1.05, 0.95, 1.02],
      form: 'w',
      vol,
      rough: null,
      breath: 0.2,
      vib: [fx.r(3, 7), 0.04],
      a: 0.1,
      hold: len * 0.7,
    });

const beeps =
  (n = 3, vol = 0.25, gap = 0.09): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++) beep(fx, t + fx.s(i * gap), v.f * fx.pick([4, 5, 6, 8]), 0.06, vol, 'square');
  };

const servo =
  (len = 0.5, up = true, vol = 0.3): Call =>
  (fx, t, v) => {
    const a = v.f * 2;
    const b = v.f * 3.2;
    const L = j(fx, len, 0.2);
    fx.tone(t, { len: L, f: up ? [a, b] : [b, a], wave: 'sawtooth', vol: vol * 0.25, a: 0.03, hold: L * 0.7 });
    fx.noise(t, { len: L, f: up ? [a * 4, b * 4] : [b * 4, a * 4], q: 4, vol, a: 0.03, hold: L * 0.7 });
  };

const clank =
  (vol = 0.5): Call =>
  (fx, t) => {
    fx.thud(t, 110, 55, 0.12, vol);
    fx.ring(t, fx.r(300, 420), 0.35, vol * 0.2);
    fx.click(t, 2200, vol * 0.4);
  };

const glitch =
  (n = 6, vol = 0.3): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++) {
      const at = t + fx.s(fx.r(0, 0.5));
      if (fx.chance(0.5)) beep(fx, at, v.f * fx.r(2, 12), fx.r(0.02, 0.06), vol, 'square');
      else fx.noise(at, { len: fx.r(0.02, 0.06), f: fx.r(1500, 6000), q: 2, vol: vol * 1.5 });
    }
  };

const powerDown =
  (len = 1.2, vol = 0.35): Call =>
  (fx, t, v) => {
    fx.tone(t, { len, f: [v.f * 4, v.f * 0.5], wave: 'sawtooth', vol: vol * 0.4, hold: len * 0.4 });
    fx.tone(t, { len, f: [v.f * 8, v.f], wave: 'square', vol: vol * 0.15, hold: len * 0.3 });
    crackle(fx, t, len * 0.6, vol * 0.6, 12);
  };

const gurgle =
  (len = 1, vol = 0.4): Call =>
  (fx, t, v) => {
    const k = Math.round(len * 14 * fx.r(0.8, 1.2));
    for (let i = 0; i < k; i++) {
      const f = v.f * fx.r(2.5, 6);
      fx.tone(t + fx.s(fx.r(0, len)), { len: fx.r(0.03, 0.08), f: [f, f * fx.r(1.5, 2.5)], vol: vol * fx.r(0.4, 1) });
    }
    fx.noise(t, { len, f: [v.f * 4, v.f * 6], q: 3, vol: vol * 0.6, am: [fx.r(8, 14), 0.9], a: 0.1, color: 'pink' });
  };

const rattle =
  (len = 1.2, vol = 0.45, rate = 55): Call =>
  (fx, t) =>
    fx.noise(t, { len: j(fx, len, 0.2), f: 6000, q: 0.8, vol, am: [rate * fx.r(0.9, 1.1), 1], a: 0.05, hold: len * 0.7 });

const clatter =
  (n = 8, vol = 0.45, spread = 0.35): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) {
      const at = t + fx.s(fx.r(0, spread));
      fx.noise(at, { len: 0.03, f: fx.r(900, 1800), q: 6, vol: vol * fx.r(0.5, 1) });
      fx.click(at, fx.r(2500, 3500), vol * 0.3, 0.006, 4);
    }
  };

const whistle =
  (len = 0.5, vol = 0.3, contour: readonly number[] = [1, 1.4, 0.9]): Call =>
  (fx, t, v) => {
    const k = fx.r(0.9, 1.1);
    fx.tone(t, { len: j(fx, len, 0.2), f: contour.map((m) => m * v.f * k), vol, a: 0.02, vib: [fx.r(5, 9), 0.01] });
  };

const clicks =
  (n = 20, rate = 40, vol = 0.4): Call =>
  (fx, t, v) => {
    const r = rate * fx.r(0.8, 1.2);
    for (let i = 0; i < n; i++) fx.click(t + fx.s(i / r), v.f * fx.r(0.6, 1), vol, 0.003, 2);
  };

const whaleSong =
  (len = 3, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [1, fx.r(1.3, 1.8), fx.r(0.9, 1.4), fx.r(0.6, 0.9)],
      form: 'u',
      to: fx.pick(['o', 'a'] as const),
      vol,
      rough: null,
      wave: 'triangle',
      vib: [fx.r(2, 4), 0.02],
      breath: 0.05,
      a: 0.6,
      hold: len * 0.6,
    });

const trumpet =
  (vol = 0.55): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: fx.r(0.9, 1.4),
      f: [1, fx.r(1.15, 1.3), fx.r(1.1, 1.2), 0.85],
      form: 'a',
      to: 'e',
      vol,
      drive: 3,
      vib: [fx.r(5, 7), 0.03],
      breath: 0.5,
      rough: [fx.r(25, 35), 0.3],
      a: 0.03,
      fm: 1.6,
    });

const whinny =
  (vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: fx.r(1.1, 1.5),
      f: [1.4, 1.5, 1.1, 0.9, 0.7],
      form: 'i',
      to: 'a',
      vol,
      vib: [fx.r(9, 13), 0.08],
      breath: 0.4,
      drive: 1.5,
      a: 0.03,
      hold: 0.6,
    });

const moo =
  (vol = 0.5): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: fx.r(1, 1.6),
      f: [0.9, 1.05, 1, 0.85],
      form: 'n',
      to: 'o',
      vol,
      rough: [fx.r(20, 30), 0.25],
      breath: 0.25,
      sub: 0.2,
      a: 0.15,
      hold: 0.8,
    });

const bleat =
  (vol = 0.45, n = 1): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * 0.7), v, {
        len: fx.r(0.45, 0.75),
        f: [1, 1.1, 0.95],
        form: 'e',
        to: 'a',
        vol,
        rough: [fx.r(6, 9), 0.8],
        vib: [7, 0.04],
        breath: 0.3,
        a: 0.03,
      });
  };

const meow =
  (vol = 0.4): Call =>
  (fx, t, v) =>
    say(fx, t, v, { len: fx.r(0.5, 0.8), f: [0.9, fx.r(1.2, 1.4), 0.85], form: 'i', to: 'u', vol, rough: null, breath: 0.15, a: 0.04 });

const purr =
  (len = 1.5, vol = 0.4): Call =>
  (fx, t, v) =>
    say(fx, t, v, { len, f: [0.12, 0.12], form: 'n', vol, rough: [fx.r(22, 28), 1], breath: 0.6, a: 0.3, hold: len * 0.7 });

const chuff =
  (n = 3, vol = 0.4): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++)
      fx.noise(t + fx.s(i * 0.12), { len: 0.1, f: [600, 300], type: 'lowpass', q: 2, vol, a: 0.01, color: 'pink', am: [fx.r(35, 45), 1] });
  };

const wail =
  (len = 2, vol = 0.4): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [0.8, fx.r(1.2, 1.5), fx.r(0.9, 1.1), 0.6],
      form: 'u',
      to: 'o',
      vol,
      rough: null,
      wave: 'triangle',
      breath: 0.5,
      vib: [fx.r(4, 6), 0.03],
      a: len * 0.3,
      hold: len * 0.4,
    });

const whisper =
  (len = 1.2, vol = 0.35): Call =>
  (fx, t) => {
    let at = t;
    while (at < t + len) {
      const l = fx.r(0.08, 0.22);
      const a = fx.r(1200, 2800);
      fx.noise(at, { len: l, f: [a, a * fx.r(0.7, 1.4)], q: 3, vol, a: l * 0.3, pan: fx.r(-0.3, 0.3) });
      at += l + fx.r(0.02, 0.1);
    }
  };

const cackle =
  (n = 6, vol = 0.45): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * fx.r(0.09, 0.12)), v, {
        len: fx.r(0.07, 0.1),
        f: [1.2 - i * 0.04, 1.3 - i * 0.05],
        form: 'a',
        vol: vol * (1 - i * 0.07),
        drive: 1.5,
        breath: 0.5,
        a: 0.005,
        hold: 0.03,
        rough: null,
      });
  };

const chant =
  (len = 2, vol = 0.4): Call =>
  (fx, t, v) => {
    let at = 0;
    while (at < len) {
      const l = fx.r(0.25, 0.5);
      say(fx, t + fx.s(at), v, {
        len: l,
        f: [1, fx.pick([1, 1.12, 0.89])],
        form: fx.pick(['o', 'u', 'a', 'n'] as const),
        vol,
        a: 0.05,
        hold: l * 0.7,
        rough: null,
      });
      at += l + 0.03;
    }
  };

const fireRoar =
  (len = 1.2, vol = 0.5): Call =>
  (fx, t) => {
    rumble(fx, t, len, vol, 220, 0.2);
    fx.noise(t, { len, f: [800, 1400, 600], q: 0.8, vol: vol * 0.5, a: len * 0.2, am: [fx.r(9, 15), 0.6] });
    crackle(fx, t, len, vol * 0.5, Math.round(len * 30));
  };

const iceCrack =
  (n = 3, vol = 0.4): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) {
      const at = t + fx.s(fx.r(0, 0.4));
      fx.click(at, fx.r(2500, 4500), vol, 0.01, 2);
      fx.ring(at, fx.r(1800, 3200), 0.4, vol * 0.15, GLASS);
    }
    fx.noise(t, { len: 0.5, f: 5000, type: 'highpass', vol: vol * 0.2 });
  };

const chimes =
  (n = 4, vol = 0.12): Call =>
  (fx, t, v) => {
    for (let i = 0; i < n; i++) fx.ring(t + fx.s(i * fx.r(0.06, 0.12)), v.f * fx.pick([2, 2.5, 3, 4, 5]), 0.8, vol, GLASS, fx.r(-0.4, 0.4));
  };

const grind =
  (len = 1, vol = 0.5): Call =>
  (fx, t, v) => {
    fx.noise(t, { len, f: [v.f * 8, v.f * 12, v.f * 7], q: 2, vol, am: [fx.r(14, 22), 0.9], a: 0.1, hold: len * 0.6, color: 'pink' });
    fx.grains(t, Math.round(len * 25), len, [1500, 5000], vol * 0.4, 2);
    rumble(fx, t, len, vol * 0.6, v.f * 3);
  };

const squelch =
  (vol = 0.5): Call =>
  (fx, t) => {
    fx.noise(t, { len: fx.r(0.2, 0.35), f: [fx.r(300, 500), fx.r(900, 1500), 400], q: 6, vol, a: 0.02, color: 'pink' });
    fx.tone(t + fx.s(0.05), { len: 0.08, f: [200, 600], vol: vol * 0.3 });
  };

const bubbles =
  (n = 8, vol = 0.35, spread = 0.6): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) {
      const f = fx.r(300, 900);
      fx.tone(t + fx.s(fx.r(0, spread)), { len: fx.r(0.03, 0.08), f: [f, f * fx.r(1.8, 2.6)], vol: vol * fx.r(0.5, 1) });
    }
  };

const flap =
  (n = 3, vol = 0.4, rate = 0.16): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++)
      fx.noise(t + fx.s(i * rate), { len: rate * 0.8, f: [400, 900, 300], q: 0.9, vol: vol * fx.r(0.7, 1), a: rate * 0.3, color: 'pink' });
  };

const snap =
  (vol = 0.6): Call =>
  (fx, t) => {
    fx.click(t, 1800, vol, 0.01, 2);
    fx.thud(t, 220, 100, 0.06, vol * 0.7);
    fx.noise(t, { len: 0.05, f: 900, q: 2, vol: vol * 0.6 });
  };

const bellow =
  (len = 1.5, vol = 0.55): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [0.9, 1.1, 1, 0.8],
      form: 'o',
      to: 'u',
      vol,
      rough: v.rough ?? [fx.r(14, 22), 0.85],
      sub: (v.sub ?? 0) + 0.4,
      breath: 0.4,
      drive: 1,
      a: 0.2,
      hold: len * 0.5,
    });

const squeal =
  (len = 0.6, peak = 2, vol = 0.45): Call =>
  (fx, t, v) =>
    say(fx, t, v, {
      len: j(fx, len, 0.2),
      f: [peak * 0.8, peak * fx.r(1.1, 1.3), peak * 0.9],
      form: 'i',
      to: 'e',
      vol,
      drive: 2,
      rough: [fx.r(35, 50), 0.5],
      breath: 0.3,
      a: 0.02,
    });

const stridulate =
  (n = 3, vol = 0.35): Call =>
  (fx, t, v) => {
    const k = Math.max(1, Math.round(n * fx.r(0.7, 1.3)));
    for (let i = 0; i < k; i++) fx.tone(t + fx.s(i * 0.18), { len: 0.1, f: v.f * fx.r(0.97, 1.03), vol, am: [fx.r(50, 70), 1], a: 0.005, hold: 0.07 });
  };

const swarmBuzz =
  (len = 1.5, vol = 0.3): Call =>
  (fx, t, v) => {
    for (let i = 0; i < 5; i++)
      fx.tone(t + fx.s(fx.r(0, 0.2)), {
        len: j(fx, len, 0.2),
        f: [v.f * fx.r(0.8, 1.2), v.f * fx.r(0.8, 1.2)],
        wave: 'sawtooth',
        vol: vol * 0.15,
        vib: [fx.r(3, 8), 0.05],
        a: 0.2,
        hold: len * 0.6,
        pan: fx.r(-0.8, 0.8),
      });
    fx.grains(t, Math.round(len * 30), len, [2500, 6000], vol * 0.5, 4);
  };

const rasp =
  (len = 0.6, vol = 0.4): Call =>
  (fx, t, v) =>
    say(fx, t, v, { len: j(fx, len, 0.2), f: [1, 0.95], form: 'e', vol, rough: [fx.r(40, 70), 1], breath: 1.5, drive: 1, a: 0.05, hold: len * 0.6 });

const breathe =
  (n = 2, vol = 0.35, f = 1): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) {
      breath(fx, t + fx.s(i * 1.1), 0.5, vol, true, f);
      breath(fx, t + fx.s(i * 1.1 + 0.5), 0.55, vol * 0.9, false, f);
    }
  };

const thump =
  (n = 4, vol = 0.6): Call =>
  (fx, t) => {
    for (let i = 0; i < n; i++) {
      fx.thud(t + fx.s(i * 0.11), 130, 70, 0.08, vol);
      fx.noise(t + fx.s(i * 0.11), { len: 0.06, f: 500, q: 2, vol: vol * 0.5 });
    }
  };

const hydraulic =
  (len = 0.6, vol = 0.4): Call =>
  (fx, t) => {
    fx.noise(t, { len: j(fx, len, 0.2), f: 3500, type: 'highpass', vol, a: 0.02, hold: len * 0.5 });
    fx.thud(t + fx.s(len * 0.8), 90, 45, 0.15, vol);
  };

const radio =
  (vol = 0.3): Call =>
  (fx, t) => {
    fx.noise(t, { len: 0.12, f: 3000, type: 'highpass', vol, a: 0.002 });
    fx.noise(t + fx.s(0.15), { len: 0.25, f: 2500, q: 0.7, vol: vol * 0.6, am: [fx.r(12, 20), 0.7] });
  };

const wingRoar =
  (len = 1.5, vol = 0.6): Call =>
  (fx, t, v) => {
    roar(len, 1.6, vol)(fx, t, v);
    fx.noise(t + fx.s(len * 0.3), { len, f: [2000, 800], q: 0.8, vol: vol * 0.25, a: len * 0.3 });
  };

const fall =
  (vol = 0.7): Call =>
  (fx, t) => {
    fx.thud(t, 80, 35, 0.3, vol);
    fx.noise(t, { len: 0.25, f: [700, 200], type: 'lowpass', vol: vol * 0.8, color: 'pink' });
  };

// ------------------------------------------------------------ feet

const FEET: Record<Feet, Call> = {
  paw: (fx, t) => {
    fx.thud(t, 120, 70, 0.06, 0.5);
    fx.noise(t, { len: 0.06, f: [600, 300], type: 'lowpass', vol: 0.4, color: 'pink' });
    if (fx.chance(0.5)) fx.click(t + fx.s(0.01), 3000, 0.08, 0.004, 4);
  },
  hoof: (fx, t) => {
    const d = fx.r(0.06, 0.1);
    fx.noise(t, { len: 0.05, f: fx.r(450, 650), q: 5, vol: 0.9 });
    fx.thud(t, 150, 90, 0.04, 0.4);
    fx.noise(t + fx.s(d), { len: 0.05, f: fx.r(450, 650), q: 5, vol: 0.5 });
    fx.thud(t + fx.s(d), 150, 90, 0.04, 0.25);
  },
  boot: (fx, t) => {
    fx.thud(t, 110, 70, 0.05, 0.45);
    fx.noise(t, { len: 0.05, f: [900, 500], type: 'lowpass', vol: 0.55 });
    fx.noise(t + fx.s(0.045), { len: 0.035, f: 1600, q: 1.5, vol: 0.22 });
  },
  claw: (fx, t) => {
    fx.thud(t, 140, 80, 0.05, 0.4);
    fx.click(t, 2800, 0.3, 0.006, 4);
    fx.click(t + fx.s(0.03), 3200, 0.2, 0.006, 4);
    fx.noise(t + fx.s(0.02), { len: 0.08, f: 3000, q: 2, vol: 0.08 });
  },
  heavy: (fx, t) => {
    fx.thud(t, 70, 35, 0.25, 0.9);
    fx.noise(t, { len: 0.2, f: [500, 150], type: 'lowpass', vol: 0.7, color: 'brown' });
    fx.grains(t + 0.02, 4, 0.15, [1500, 4000], 0.08);
  },
  giant: (fx, t) => {
    fx.thud(t, 50, 22, 0.6, 1);
    fx.noise(t, { len: 0.8, f: [300, 80], type: 'lowpass', vol: 0.8, color: 'brown' });
    rumble(fx, t, 1.2, 0.3, 90, 0.05);
    fx.grains(t + 0.05, 10, 0.5, [1500, 5000], 0.08);
  },
  skitter: (fx, t) => {
    for (let i = 0; i < 6; i++) fx.click(t + fx.s(i * fx.r(0.025, 0.045)), fx.r(2500, 4500), fx.r(0.2, 0.4), 0.005, 4, fx.r(-0.3, 0.3));
  },
  scuttle: (fx, t) => {
    for (let i = 0; i < 5; i++) {
      const at = t + fx.s(i * fx.r(0.03, 0.05));
      fx.click(at, fx.r(1500, 2500), fx.r(0.25, 0.45), 0.008, 5);
      fx.noise(at, { len: 0.02, f: fx.r(700, 1100), q: 6, vol: 0.2 });
    }
  },
  slither: (fx, t) => fx.noise(t, { len: fx.r(0.5, 0.8), f: [1500, 2500, 1200], q: 1.2, vol: 0.3, a: 0.2, hold: 0.2, color: 'pink' }),
  hop: (fx, t) => {
    fx.thud(t, 200, 120, 0.04, 0.3);
    fx.noise(t, { len: 0.06, f: 2500, q: 0.8, vol: 0.1 });
  },
  wings: (fx, t, v) => flap(2, 0.5, 0.18)(fx, t, v),
  servo: (fx, t, v) => {
    servo(0.25, fx.chance(0.5), 0.25)(fx, t, v);
    clank(0.6)(fx, t + fx.s(0.2), v);
  },
  float: (fx, t) => fx.noise(t, { len: 0.8, f: [300, 600, 300], q: 1.5, vol: 0.2, a: 0.3, color: 'pink' }),
  splash: (fx, t) => {
    fx.noise(t, { len: 0.3, f: [1100, 400], q: 1.2, vol: 0.5 });
    drops(fx, t + fx.s(0.05), 4, 0.05, 0.25);
  },
  bones: (fx, t, v) => {
    fx.thud(t, 160, 100, 0.04, 0.3);
    clatter(4, 0.35, 0.12)(fx, t, v);
  },
  slime: (fx, t, v) => squelch(0.5)(fx, t, v),
  stone: (fx, t) => {
    fx.thud(t, 60, 30, 0.35, 1);
    fx.noise(t, { len: 0.15, f: 1500, type: 'highpass', vol: 0.15 });
    fx.grains(t, 8, 0.3, [1500, 5000], 0.15);
  },
  hover: (fx, t, v) => {
    fx.tone(t, { len: 0.8, f: [v.f, v.f * 1.05, v.f], wave: 'sawtooth', vol: 0.05, a: 0.2, am: [fx.r(40, 60), 0.3] });
    fx.noise(t, { len: 0.8, f: v.f * 6, q: 2, vol: 0.2, a: 0.2 });
  },
};

// ------------------------------------------------------------ archetypes

/** The default calls of each kind of creature; presets swap in their own. */
const ARCH: Record<Arch, Required<Calls>> = {
  beast: {
    idle: [growl(1.2, 0.45), seq([0, sniff(3, 0.25)], [0.5, growl(0.8, 0.3)]), snort(0.4)],
    alert: [roar(1.3, 1.6, 0.6), seq([0, snarl(0.35)], [0.3, roar(1, 1.5, 0.55)])],
    attack: [snarl(0.45), seq([0, snarl(0.3)], [0.2, snap(0.5)])],
    pain: [yelp(1, 2.6), (fx, t, v) => say(fx, t, v, { len: 0.35, f: [1.8, 2.2, 1.2], form: 'a', to: 'e', vol: 0.5, drive: 2, a: 0.01 })],
    death: [groan(1.5, 0.5), seq([0, yelp(1, 2.4, 0.4)], [0.25, groan(1.2, 0.4, 1)])],
  },
  person: {
    idle: [moan(1.4, 0.35), seq([0, breathe(1, 0.3)], [1.1, grunt(1, 0.35)]), grunt(2, 0.35, 0.9)],
    alert: [shout(0.55), seq([0, grunt(1, 0.4, 1.2)], [0.25, shout(0.55, 2)])],
    attack: [grunt(1, 0.55, 1.3), (fx, t, v) => say(fx, t, v, { len: 0.4, f: [1.3, 1.7, 1.2], form: 'a', vol: 0.55, drive: 2, a: 0.02 })],
    pain: [
      (fx, t, v) => say(fx, t, v, { len: fx.r(0.25, 0.35), f: [1.8, 2.1, 1.3], form: 'a', to: 'o', vol: 0.5, drive: 1, a: 0.01 }),
      (fx, t, v) => say(fx, t, v, { len: 0.3, f: [1.5, 1.2], form: 'u', to: 'o', vol: 0.5, rough: [30, 0.6], breath: 0.5, a: 0.01 }),
    ],
    death: [groan(1.3, 0.5, 1.6), seq([0, scream(0.6, 2.2, 0.45)], [0.5, groan(0.8, 0.35, 1)])],
  },
  bird: {
    idle: [song, chirp(3)],
    alert: [chirp(6, false, 0.05, 0.08, 0.35), (fx, t, v) => screech(0.4, 1, 0.4)(fx, t, v)],
    attack: [screech(0.5, 1.1, 0.5), seq([0, flap(3, 0.4)], [0.1, screech(0.35, 1.2, 0.45)])],
    pain: [squeal(0.3, 1.1, 0.45), chirp(3, false, 0.08, 0.08, 0.4)],
    death: [seq([0, squeal(0.4, 1.1, 0.45)], [0.3, flap(4, 0.35, 0.12)]), seq([0, chirp(2, false, 0.15, 0.2, 0.35)], [0.3, fall(0.4)])],
  },
  bug: {
    idle: [chitter(10, 22, 3200, 0.4), seq([0, chitter(6, 30, 2800, 0.35)], [0.4, chitter(6, 30, 3600, 0.3)])],
    alert: [seq([0, hiss(0.6, 0.45, 5000)], [0.1, chitter(14, 35, 3500, 0.45)]), screech(0.5, 1.5, 0.4)],
    attack: [seq([0, screech(0.35, 1.6, 0.45)], [0.05, chitter(8, 40, 3000, 0.5)]), seq([0, hiss(0.3, 0.5, 4000)], [0.15, snap(0.5)])],
    pain: [squeal(0.35, 1.8, 0.45), seq([0, chitter(6, 45, 4000, 0.5)], [0, squeal(0.25, 2, 0.4)])],
    death: [seq([0, squeal(0.5, 1.6, 0.45)], [0.3, chitter(10, 14, 2500, 0.35)]), seq([0, hiss(0.9, 0.4, 3500)], [0.2, clatter(6, 0.35, 0.6)])],
  },
  machine: {
    idle: [
      seq([0, beeps(2, 0.15, 0.15)], [0.4, servo(0.4, true, 0.2)]),
      (fx, t, v) => fx.tone(t, { len: 1.2, f: v.f, wave: 'sawtooth', vol: 0.04, a: 0.3, am: [fx.r(3, 6), 0.4] }),
    ],
    alert: [seq([0, beeps(4, 0.25, 0.08)], [0.35, servo(0.35, true, 0.3)]), seq([0, servo(0.3, true, 0.3)], [0.3, beeps(3, 0.25, 0.12)])],
    attack: [
      seq([0, servo(0.3, true, 0.3)], [0.25, clank(0.6)]),
      (fx, t, v) => fx.tone(t, { len: 0.5, f: [v.f * 2, v.f * 8], wave: 'sawtooth', vol: 0.12, a: 0.4 }),
    ],
    pain: [seq([0, glitch(6, 0.25)], [0, crackleCall(0.3, 0.4)]), seq([0, clank(0.5)], [0.05, glitch(4, 0.25)])],
    death: [seq([0, glitch(8, 0.25)], [0.2, powerDown(1.4, 0.4)], [1.3, clank(0.7)]), seq([0, powerDown(1.2, 0.4)], [1.1, fall(0.7)])],
  },
  spirit: {
    idle: [wail(2, 0.3), whisper(1.4, 0.25)],
    alert: [wail(1.6, 0.45), seq([0, whisper(0.6, 0.3)], [0.4, wail(1.2, 0.45)])],
    attack: [seq([0, scream(0.6, 2.5, 0.4)], [0, whooshCall(0.6, 0.4)]), screech(0.6, 2, 0.4)],
    pain: [(fx, t, v) => say(fx, t, v, { len: 0.5, f: [2, 1.4], form: 'i', to: 'u', vol: 0.4, rough: [12, 0.8], breath: 0.6 }), wail(0.7, 0.4)],
    death: [
      (fx, t, v) =>
        say(fx, t, v, { len: 2.4, f: [1.6, 1.8, 0.6, 0.3], form: 'a', to: 'u', vol: 0.45, rough: null, breath: 0.6, vib: [5, 0.04], a: 0.05, hold: 0.8 }),
      seq([0, wail(1.6, 0.4)], [0.5, whisper(1.2, 0.2)]),
    ],
  },
  reptile: {
    idle: [hiss(1.2, 0.35, 3500), growl(1.4, 0.4)],
    alert: [hiss(0.9, 0.55, 4000), seq([0, growl(0.6, 0.4)], [0.3, hiss(0.8, 0.5, 3800)])],
    attack: [seq([0, hiss(0.25, 0.5, 4500)], [0.15, snap(0.7)]), seq([0, snap(0.6)], [0, snarl(0.35, 0.4)])],
    pain: [seq([0, hiss(0.35, 0.5, 3000)], [0, squeal(0.3, 2, 0.35)]), hiss(0.4, 0.55, 5000)],
    death: [seq([0, hiss(1.5, 0.45, 3000)], [0.2, groan(1.2, 0.35, 1)]), seq([0, squeal(0.4, 1.6, 0.35)], [0.3, hiss(1.2, 0.35, 2500)])],
  },
  water: {
    idle: [bubbles(8, 0.3), seq([0, bubbles(4, 0.3, 0.2)], [0.3, splashCall(0.4)])],
    alert: [splashCall(0.6), seq([0, bubbles(10, 0.35, 0.3)], [0.2, splashCall(0.5)])],
    attack: [seq([0, splashCall(0.6)], [0.1, snap(0.6)]), seq([0, snap(0.6)], [0, bubbles(6, 0.35, 0.2)])],
    pain: [seq([0, splashCall(0.5)], [0, bubbles(10, 0.4, 0.3)]), bubbles(12, 0.4, 0.4)],
    death: [seq([0, splashCall(0.6)], [0.2, splashCall(0.4)], [0.5, bubbles(14, 0.3, 1.2)]), seq([0, bubbles(20, 0.3, 1.5)], [0.1, splashCall(0.4)])],
  },
};

function crackleCall(len: number, vol: number): Call {
  return (fx, t) => crackle(fx, t, len, vol, Math.round(len * 40));
}
function whooshCall(len: number, vol: number): Call {
  return (fx, t) => fx.noise(t, { len, f: [400, 2000, 600], q: 1.2, vol, a: len * 0.4 });
}
function splashCall(vol: number): Call {
  return (fx, t) => {
    fx.noise(t, { len: 0.5, f: [1800, 400], type: 'lowpass', vol, a: 0.01 });
    fx.noise(t, { len: 0.35, f: [2600, 900], q: 0.9, vol: vol * 0.4 });
    drops(fx, t + fx.s(0.15), 6, vol * 0.1, 0.5);
  };
}

// ------------------------------------------------------------ the presets

/** Every creature voice preset: id, name, what it sounds like (and how it is made). */
export const VOICE_PRESETS: readonly VoicePreset[] = [
  // Undead and horror
  {
    id: 'zombie',
    name: 'Zombie',
    about: 'Wet moans, groans, gurgling bites.',
    arch: 'person',
    f: 85,
    vowel: 'o',
    rough: [22, 0.7],
    breath: 0.6,
    feet: 'boot',
    classic: 'zombie',
    calls: {
      idle: [moan(1.8, 0.45), seq([0, moan(1.1, 0.4)], [0.8, gurgle(0.6, 0.15)])],
      alert: [(fx, t, v) => say(fx, t, v, { len: 1.2, f: [1, 1.6, 1.3, 0.9], form: 'a', to: 'o', vol: 0.55, drive: 2, breath: 0.7, a: 0.1 }), moan(1.3, 0.55)],
      attack: [seq([0, grunt(1, 0.5, 1.2)], [0.15, snap(0.4)], [0.2, gurgle(0.4, 0.15)]), snarl(0.5, 0.5)],
      death: [seq([0, groan(1.8, 0.5, 1.4)], [0.8, gurgle(1, 0.2)]), groan(1.4, 0.5, 1.2)],
    },
  },
  {
    id: 'screamer',
    name: 'Screamer',
    about: 'Piercing shrieks and rasping breaths.',
    arch: 'person',
    f: 480,
    vowel: 'a',
    breath: 0.5,
    drive: 1,
    feet: 'boot',
    calls: {
      idle: [rasp(0.8, 0.35), seq([0, breathe(1, 0.35, 1.3)], [1.1, rasp(0.4, 0.3)])],
      alert: [scream(1.4, 1.3, 0.5), seq([0, rasp(0.3, 0.35)], [0.25, scream(1.1, 1.4, 0.5)])],
      attack: [screech(0.6, 1.2, 0.5), scream(0.5, 1.5, 0.5)],
      pain: [screech(0.35, 1.4, 0.5), scream(0.3, 1.6, 0.45)],
      death: [scream(2, 1.2, 0.5), seq([0, screech(0.5, 1.3, 0.45)], [0.4, rasp(1.2, 0.3)])],
    },
  },
  {
    id: 'skeleton',
    name: 'Skeleton',
    about: 'Dry bone rattles, jaw clacks, a hollow hiss (no breath).',
    arch: 'person',
    f: 150,
    feet: 'bones',
    calls: {
      idle: [clatter(6, 0.4, 0.5), seq([0, chitter(5, 12, 1400, 0.4)], [0.5, clatter(3, 0.3)])],
      alert: [seq([0, chitter(8, 14, 1300, 0.55)], [0.1, hiss(0.8, 0.35, 2500)]), seq([0, clatter(10, 0.45, 0.4)], [0.3, hiss(0.6, 0.35, 3000)])],
      attack: [seq([0, whooshCall(0.25, 0.3)], [0.15, clatter(5, 0.5, 0.15)]), seq([0, chitter(4, 18, 1300, 0.6)], [0.1, whooshCall(0.2, 0.3)])],
      pain: [clatter(8, 0.55, 0.2), seq([0, hiss(0.3, 0.4, 2500)], [0, clatter(5, 0.5, 0.15)])],
      death: [seq([0, clatter(25, 0.5, 1)], [0.6, fall(0.4)]), seq([0, hiss(0.8, 0.3, 2000)], [0.3, clatter(20, 0.5, 0.8)])],
    },
  },
  {
    id: 'ghost',
    name: 'Ghost',
    about: 'Airy wails, whistling moans, whispers.',
    arch: 'spirit',
    f: 300,
    breath: 0.6,
    feet: 'float',
  },
  {
    id: 'lich',
    name: 'Lich',
    about: 'A hollow, echoing growl and a magic shimmer.',
    arch: 'spirit',
    f: 75,
    vowel: 'o',
    breath: 0.6,
    rough: [16, 0.6],
    feet: 'float',
    calls: {
      idle: [chant(2.2, 0.35), seq([0, whisper(1, 0.25)], [0.6, chimes(3, 0.06)])],
      alert: [seq([0, growl(1.2, 0.5, 'o')], [0.3, chimes(5, 0.08)]), seq([0, chant(1.2, 0.45)], [0.8, growl(0.8, 0.45, 'o')])],
      attack: [seq([0, chimes(4, 0.1)], [0.1, roar(0.8, 1.6, 0.45)]), seq([0, whooshCall(0.5, 0.4)], [0.2, chimes(5, 0.1)])],
      pain: [seq([0, rasp(0.4, 0.45)], [0, chimes(2, 0.06)]), growl(0.5, 0.5, 'a')],
      death: [seq([0, groan(2.2, 0.5, 1.3)], [0.4, chimes(8, 0.07)], [1, whisper(1, 0.2)]), seq([0, wail(2.4, 0.45)], [0.3, chimes(6, 0.08)])],
    },
  },
  // Demons
  {
    id: 'demon',
    name: 'Demon',
    about: 'Deep roars and snarls with a fiery crackle.',
    arch: 'beast',
    f: 70,
    fm: 0.85,
    rough: [26, 0.85],
    drive: 1.5,
    feet: 'heavy',
    classic: 'demon',
    calls: {
      alert: [seq([0, roar(1.4, 1.7, 0.6)], [0, crackleCall(1, 0.3)]), seq([0, snarl(0.3)], [0.25, roar(1.1, 1.6, 0.6)])],
      death: [seq([0, groan(1.8, 0.55, 1.6)], [0.3, crackleCall(1.2, 0.3)]), seq([0, roar(0.6, 1.8, 0.55)], [0.5, groan(1.2, 0.45, 1)])],
    },
  },
  {
    id: 'cinderling',
    name: 'Cinderling',
    about: 'Hissing cackles, spitting shrieks.',
    arch: 'person',
    f: 330,
    breath: 0.4,
    feet: 'claw',
    calls: {
      idle: [cackle(5, 0.35), seq([0, hiss(0.5, 0.25, 4500)], [0.5, cackle(3, 0.3)])],
      alert: [screech(0.6, 1.5, 0.45), seq([0, cackle(4, 0.45)], [0.45, screech(0.4, 1.6, 0.45)])],
      attack: [seq([0, hiss(0.3, 0.45, 5000)], [0.1, screech(0.35, 1.8, 0.45)]), seq([0, cackle(3, 0.5)], [0.3, hiss(0.25, 0.4, 5000)])],
      pain: [squeal(0.3, 2, 0.45), screech(0.25, 2.2, 0.45)],
      death: [seq([0, squeal(0.6, 1.8, 0.45)], [0.4, crackleCall(0.6, 0.3)]), screech(1, 1.6, 0.45)],
    },
  },
  {
    id: 'hellhound',
    name: 'Hellhound',
    about: 'Snarls, snapping bites, yelps.',
    arch: 'beast',
    f: 140,
    rough: [30, 0.85],
    drive: 1.5,
    feet: 'paw',
    classic: 'hound',
    calls: {
      idle: [growl(1.3, 0.45), seq([0, sniff(3, 0.3)], [0.45, growl(0.7, 0.35)]), pant(4, 0.3)],
      alert: [bark(3, 1.6, 0.55), seq([0, snarl(0.4)], [0.35, bark(2, 1.6, 0.55)])],
      attack: [seq([0, snarl(0.25)], [0.15, snap(0.6)], [0.3, snap(0.5)]), snarl(0.5)],
      pain: [yelp(2, 3), yelp(1, 3.4)],
      death: [
        seq([0, yelp(1, 3)], [0.2, (fx, t, v) => say(fx, t, v, { len: 1.2, f: [2.2, 1.6, 0.9], form: 'i', to: 'u', vol: 0.4, rough: null, breath: 0.4 })]),
        groan(1.2, 0.45, 1.8),
      ],
    },
  },
  {
    id: 'demon-lord',
    name: 'Demon lord',
    about: 'Colossal roars with a sub-bass rumble.',
    arch: 'beast',
    f: 42,
    fm: 0.65,
    rough: [18, 0.9],
    drive: 2,
    sub: 0.5,
    feet: 'giant',
    classic: 'boss',
    loud: 2,
    calls: {
      idle: [seq([0, growl(2, 0.5)], [0, rumbleCall(2, 0.3)]), seq([0, breathe(1, 0.4, 0.5)], [1.1, growl(1, 0.4)])],
      alert: [seq([0, roar(2.2, 1.8, 0.65)], [0, rumbleCall(2.5, 0.35)]), seq([0, growl(0.8, 0.5)], [0.6, roar(1.8, 1.7, 0.65)])],
      attack: [roar(0.9, 2, 0.6), seq([0, snarl(0.6, 0.55)], [0.3, rumbleCall(0.8, 0.3)])],
      pain: [roar(0.7, 2.2, 0.55), (fx, t, v) => say(fx, t, v, { len: 0.6, f: [2.4, 2.8, 1.6], form: 'w', vol: 0.55, drive: 3, a: 0.02 })],
      death: [seq([0, roar(2.4, 2, 0.6)], [1.4, groan(2, 0.5, 1.2)], [2.4, fall(0.9)]), seq([0, groan(3, 0.6, 1.8)], [0.5, rumbleCall(3, 0.35)])],
    },
  },
  {
    id: 'shadow',
    name: 'Shadow',
    about: 'Whooshing breaths, reversed swells, hissing whispers.',
    arch: 'spirit',
    f: 110,
    breath: 1,
    feet: 'float',
    calls: {
      idle: [whisper(1.6, 0.3), seq([0, breathe(1, 0.35, 0.7)], [0.6, whisper(0.8, 0.2)])],
      alert: [reverseSwell(1.4, 0.5), seq([0, whisper(0.6, 0.35)], [0.5, reverseSwell(1, 0.5)])],
      attack: [seq([0, whooshCall(0.5, 0.5)], [0.2, hiss(0.5, 0.45, 3500)]), reverseSwell(0.6, 0.55)],
      pain: [hiss(0.5, 0.5, 3000), seq([0, reverseSwell(0.3, 0.45)], [0.3, hiss(0.3, 0.4, 4000)])],
      death: [seq([0, reverseSwell(1.2, 0.5)], [1.1, whooshCall(1.5, 0.4)], [1.2, whisper(1.2, 0.2)]), seq([0, wail(1.8, 0.4)], [0, whooshCall(2, 0.35)])],
    },
  },
  {
    id: 'eldritch',
    name: 'Eldritch horror',
    about: 'Wet squelches, gurgling bellows, gibbering.',
    arch: 'beast',
    f: 55,
    fm: 0.8,
    rough: [12, 0.9],
    breath: 0.6,
    sub: 0.3,
    feet: 'slime',
    calls: {
      idle: [seq([0, gurgle(1.4, 0.35)], [0.3, squelch(0.35)]), gibber(1.5, 0.35)],
      alert: [seq([0, bellow(1.6, 0.55)], [0.2, gurgle(1.4, 0.3)]), seq([0, gibber(0.8, 0.4)], [0.6, bellow(1.2, 0.55)])],
      attack: [seq([0, squelch(0.6)], [0.1, snarl(0.4, 0.5)]), seq([0, squelch(0.5)], [0.15, squelch(0.5)], [0.2, gurgle(0.4, 0.3)])],
      pain: [seq([0, gibber(0.5, 0.45)], [0, squelch(0.5)]), squeal(0.5, 2.5, 0.4)],
      death: [seq([0, bellow(2.2, 0.55)], [0.5, gurgle(1.8, 0.35)], [1.6, squelch(0.5)]), seq([0, gibber(1.2, 0.45)], [0.9, groan(1.6, 0.5, 1.5)])],
    },
  },
  // Insects and arachnids
  {
    id: 'spider',
    name: 'Spider',
    about: 'Skittering legs, hisses, fang clicks.',
    arch: 'bug',
    f: 900,
    feet: 'skitter',
    calls: {
      idle: [seq([0, FEETCALL('skitter')], [0.4, chitter(4, 20, 2200, 0.3)]), hiss(0.8, 0.25, 4000)],
      alert: [hiss(0.9, 0.5, 4200), seq([0, chitter(6, 25, 2400, 0.45)], [0.2, hiss(0.7, 0.45, 4500)])],
      attack: [seq([0, hiss(0.25, 0.5, 4500)], [0.1, chitter(3, 30, 1800, 0.6)]), seq([0, snap(0.5)], [0.05, snap(0.4)])],
    },
  },
  {
    id: 'insect',
    name: 'Insect',
    about: 'Clicking mandibles, chitters, carapace scrapes.',
    arch: 'bug',
    f: 700,
    feet: 'skitter',
    classic: 'skitter',
  },
  {
    id: 'wasp',
    name: 'Wasp',
    about: 'An angry wing buzz.',
    arch: 'bug',
    f: 190,
    fm: 1.3,
    feet: 'hover',
    calls: {
      idle: [buzz(1.6, 0.35), buzz(1, 0.3)],
      alert: [(fx, t, v) => say(fx, t, v, { len: 1.2, f: [1, 1.3, 1.2], form: 'w', vol: 0.5, rough: null, vib: [6, 0.05], a: 0.05 }), buzz(1.2, 0.5)],
      attack: [
        (fx, t, v) => say(fx, t, v, { len: 0.6, f: [1.2, 1.5, 1.3], form: 'w', vol: 0.55, rough: null, drive: 1, a: 0.02 }),
        seq([0, buzz(0.5, 0.5)], [0.3, snap(0.3)]),
      ],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.4, f: [1.5, 0.9], form: 'w', vol: 0.5, rough: [30, 0.7], a: 0.01 }), buzz(0.4, 0.5)],
      death: [
        (fx, t, v) => say(fx, t, v, { len: 1.2, f: [1.2, 0.5, 0.2], form: 'w', vol: 0.45, rough: [20, 0.8], a: 0.01, hold: 0.3 }),
        seq([0, buzz(0.5, 0.45)], [0.4, fall(0.25)]),
      ],
    },
  },
  {
    id: 'swarm',
    name: 'Swarm',
    about: 'A cloud of tiny skitters and buzzes.',
    arch: 'bug',
    f: 240,
    feet: 'skitter',
    calls: {
      idle: [swarmBuzz(2, 0.3), seq([0, swarmBuzz(1.2, 0.25)], [0.3, FEETCALL('skitter')])],
      alert: [swarmBuzz(1.5, 0.5), seq([0, swarmBuzz(1, 0.45)], [0, chitter(20, 50, 4000, 0.3)])],
      attack: [swarmBuzz(0.8, 0.55), seq([0, chitter(16, 60, 3500, 0.4)], [0, swarmBuzz(0.6, 0.45)])],
      pain: [chitter(20, 70, 4500, 0.45), swarmBuzz(0.5, 0.5)],
      death: [seq([0, swarmBuzz(1.5, 0.4)], [0.3, chitter(12, 10, 3000, 0.3)]), seq([0, chitter(25, 30, 4000, 0.4)], [0.5, swarmBuzz(1, 0.25)])],
    },
  },
  {
    id: 'cricket',
    name: 'Cricket',
    about: 'Chirping stridulation.',
    arch: 'bug',
    f: 4400,
    feet: 'hop',
    loud: -4,
    calls: {
      idle: [stridulate(3, 0.3), stridulate(5, 0.25)],
      alert: [stridulate(6, 0.35), seq([0, stridulate(2, 0.35)], [0.5, stridulate(3, 0.35)])],
      attack: [seq([0, chitter(6, 40, 3500, 0.4)], [0.1, stridulate(1, 0.35)]), chitter(8, 50, 3000, 0.45)],
      pain: [chitter(6, 60, 4500, 0.45), stridulate(1, 0.4)],
      death: [seq([0, stridulate(2, 0.3)], [0.5, chitter(5, 8, 3000, 0.3)]), chitter(8, 12, 3500, 0.35)],
    },
  },
  // Aliens
  {
    id: 'alien',
    name: 'Alien',
    about: 'Warbling, birdlike cries.',
    arch: 'bird',
    f: 600,
    fm: 1.3,
    feet: 'claw',
    classic: 'alien',
    calls: {
      idle: [trill(0.7, 18, 0.25), seq([0, trill(0.4, 22, 0.25)], [0.5, whistle(0.4, 0.25, [1, 1.5, 1.2])])],
      alert: [
        (fx, t, v) => say(fx, t, v, { len: 1, f: [1, 1.8, 1.4, 1.9], form: 'i', to: 'a', vol: 0.5, vib: [fx.r(14, 20), 0.06], breath: 0.3, a: 0.03 }),
        seq([0, trill(0.4, 25, 0.35)], [0.3, screech(0.6, 1.5, 0.45)]),
      ],
      attack: [screech(0.45, 1.8, 0.5), seq([0, chitter(6, 40, 3000, 0.4)], [0.1, screech(0.35, 2, 0.45)])],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.4, f: [2.2, 2.6, 1.5], form: 'i', vol: 0.5, vib: [30, 0.08], drive: 1.5, a: 0.01 }), squeal(0.3, 2.2, 0.45)],
      death: [
        (fx, t, v) => say(fx, t, v, { len: 1.6, f: [2, 2.2, 1, 0.5], form: 'i', to: 'u', vol: 0.45, vib: [fx.r(12, 18), 0.1], breath: 0.3, a: 0.02 }),
        seq([0, screech(0.5, 1.8, 0.45)], [0.4, trill(1, 10, 0.25)]),
      ],
    },
  },
  {
    id: 'xeno',
    name: 'Xeno',
    about: 'Hissing shrieks and clicking chitters.',
    arch: 'bug',
    f: 300,
    breath: 0.8,
    drive: 1.5,
    feet: 'claw',
    calls: {
      idle: [seq([0, hiss(1, 0.3, 3500)], [0.4, chitter(6, 18, 2000, 0.35)]), rasp(1, 0.3)],
      alert: [seq([0, hiss(0.4, 0.5, 4000)], [0.3, screech(0.8, 2.4, 0.5)]), screech(1, 2.2, 0.5)],
      attack: [seq([0, screech(0.4, 2.6, 0.5)], [0.25, snap(0.6)]), seq([0, hiss(0.3, 0.55, 4500)], [0.1, chitter(5, 35, 2200, 0.55)])],
      pain: [screech(0.35, 3, 0.5), seq([0, hiss(0.3, 0.5, 4000)], [0, squeal(0.3, 2.8, 0.4)])],
      death: [seq([0, screech(1.2, 2.4, 0.5)], [0.8, hiss(1.2, 0.35, 3000)]), seq([0, squeal(0.8, 2.6, 0.45)], [0.5, chitter(10, 10, 2000, 0.35)])],
    },
  },
  {
    id: 'alien-brute',
    name: 'Alien brute',
    about: 'Heavy rasping bellows with a metallic ring.',
    arch: 'beast',
    f: 60,
    fm: 0.75,
    rough: [35, 0.8],
    breath: 0.7,
    drive: 2,
    sub: 0.3,
    feet: 'heavy',
    loud: 1,
    calls: {
      idle: [seq([0, rasp(1.2, 0.4)], [0.2, ringCall(90, 0.04)]), breathe(1, 0.4, 0.6)],
      alert: [seq([0, bellow(1.6, 0.6)], [0, ringCall(110, 0.06)]), seq([0, rasp(0.4, 0.45)], [0.3, roar(1.3, 1.6, 0.6)])],
      death: [seq([0, bellow(2.2, 0.55)], [1.6, fall(0.8)], [1.6, ringCall(70, 0.08)]), groan(2, 0.55, 1.5)],
    },
  },
  {
    id: 'parasite',
    name: 'Parasite',
    about: 'Squeals, squeaks and quick skitters.',
    arch: 'bug',
    f: 900,
    feet: 'skitter',
    loud: -2,
    calls: {
      idle: [seq([0, squelch(0.3)], [0.3, chirp(2, true, 0.05, 0.1, 0.2)]), FEETCALL('skitter')],
      alert: [squeal(0.5, 1.5, 0.45), seq([0, chirp(4, true, 0.05, 0.07, 0.35)], [0.3, squeal(0.4, 1.4, 0.4)])],
      attack: [seq([0, squeal(0.3, 1.8, 0.45)], [0.1, squelch(0.45)]), seq([0, FEETCALL('skitter')], [0.15, squeal(0.3, 1.7, 0.45)])],
      pain: [squeal(0.25, 2, 0.45), chirp(3, false, 0.06, 0.05, 0.4)],
      death: [seq([0, squeal(0.6, 1.6, 0.45)], [0.4, squelch(0.45)]), seq([0, squelch(0.5)], [0.1, chirp(3, false, 0.1, 0.12, 0.3)])],
    },
  },
  {
    id: 'biomech',
    name: 'Biomech',
    about: 'Hissing pistons and organic groans.',
    arch: 'machine',
    f: 90,
    rough: [20, 0.7],
    breath: 0.5,
    feet: 'servo',
    calls: {
      idle: [
        seq([0, hydraulic(0.5, 0.3)], [0.6, (fx, t, v) => say(fx, t, v, { len: 1, f: [1, 1.1, 0.9], form: 'o', vol: 0.35, a: 0.2 })]),
        seq([0, breathe(1, 0.3, 0.8)], [0.5, servo(0.4, true, 0.2)]),
      ],
      alert: [seq([0, hydraulic(0.4, 0.45)], [0.3, roar(1, 1.6, 0.55)]), seq([0, groan(0.8, 0.5, 1.6)], [0.3, servo(0.4, true, 0.3)])],
      attack: [seq([0, hydraulic(0.3, 0.5)], [0.2, snarl(0.4)]), seq([0, servo(0.25, true, 0.35)], [0.2, clank(0.6)])],
      pain: [seq([0, rasp(0.4, 0.45)], [0, glitch(3, 0.2)]), seq([0, hydraulic(0.25, 0.5)], [0, grunt(1, 0.5, 1.5)])],
      death: [seq([0, groan(1.6, 0.5, 1.5)], [0.3, powerDown(1.4, 0.35)], [1.4, clank(0.7)]), seq([0, hydraulic(1, 0.45)], [0.3, groan(1.4, 0.45, 1.2)])],
    },
  },
  // Mutants
  {
    id: 'mutant',
    name: 'Mutant',
    about: 'Strained snarls, ragged breathing, howling screams.',
    arch: 'person',
    f: 110,
    rough: [28, 0.6],
    breath: 0.6,
    drive: 1,
    feet: 'heavy',
    calls: {
      idle: [seq([0, rasp(0.8, 0.35)], [0.9, rasp(0.6, 0.3)]), growl(1.2, 0.4, 'a')],
      alert: [scream(1.2, 2.4, 0.55), seq([0, snarl(0.4)], [0.35, roar(1.1, 2, 0.55)])],
      attack: [snarl(0.5, 0.55), roar(0.6, 2.2, 0.55)],
      death: [seq([0, scream(0.8, 2.4, 0.5)], [0.6, groan(1.4, 0.45, 1.4)]), groan(1.8, 0.5, 1.8)],
    },
  },
  {
    id: 'bloater',
    name: 'Bloater',
    about: 'Wet gurgles and belches; a burst when it dies.',
    arch: 'person',
    f: 80,
    fm: 0.85,
    rough: [16, 0.8],
    breath: 0.6,
    feet: 'heavy',
    classic: 'bloater',
    calls: {
      idle: [gurgle(1.2, 0.35), seq([0, belch(0.6, 0.45)], [0.6, gurgle(0.6, 0.25)])],
      alert: [belch(0.9, 0.55), seq([0, gurgle(0.5, 0.35)], [0.3, belch(0.8, 0.55)])],
      attack: [seq([0, belch(0.5, 0.55)], [0.2, squelch(0.6)]), seq([0, gurgle(0.4, 0.4)], [0.1, belch(0.4, 0.55)])],
      pain: [seq([0, grunt(1, 0.5, 1.3)], [0, squelch(0.45)]), gurgle(0.5, 0.45)],
      death: [seq([0, belch(0.6, 0.5)], [0.5, burst(0.9)]), seq([0, gurgle(0.8, 0.4)], [0.7, burst(0.9)])],
    },
  },
  {
    id: 'sludge',
    name: 'Sludge',
    about: 'Bubbling slime, squelches, plops.',
    arch: 'water',
    f: 60,
    feet: 'slime',
    calls: {
      idle: [gurgle(1.4, 0.3), seq([0, bubbles(6, 0.25, 0.8)], [0.4, squelch(0.3)])],
      alert: [seq([0, squelch(0.5)], [0.15, gurgle(1, 0.4)]), seq([0, belch(0.7, 0.45)], [0.2, bubbles(10, 0.3, 0.6)])],
      attack: [seq([0, squelch(0.6)], [0.12, squelch(0.5)]), seq([0, belch(0.4, 0.5)], [0.1, squelch(0.55)])],
      pain: [seq([0, squelch(0.5)], [0, bubbles(8, 0.35, 0.3)]), gurgle(0.5, 0.45)],
      death: [
        seq([0, gurgle(1.5, 0.4)], [0.3, squelch(0.5)], [0.8, squelch(0.4)], [1, bubbles(12, 0.25, 1.2)]),
        seq([0, belch(1, 0.45)], [0.6, gurgle(1.2, 0.3)]),
      ],
    },
  },
  // People
  {
    id: 'soldier',
    name: 'Soldier',
    about: 'Gas-masked barks and a radio crackle.',
    arch: 'person',
    f: 120,
    rough: [30, 0.3],
    breath: 0.4,
    drive: 1,
    feet: 'boot',
    classic: 'soldier',
    calls: {
      idle: [seq([0, radio(0.25)], [0.1, (fx, t, v) => maskTalk(fx, t, v, 0.8, 0.3)]), breathe(1, 0.25, 1.2)],
      alert: [seq([0, (fx, t, v) => maskTalk(fx, t, v, 0.5, 0.5)], [0.55, radio(0.3)]), seq([0, radio(0.3)], [0.2, shout(0.5)])],
      attack: [(fx, t, v) => maskTalk(fx, t, v, 0.3, 0.55), shout(0.5, 2)],
    },
  },
  {
    id: 'gunner',
    name: 'Heavy gunner',
    about: 'Deep grunts and heavy breathing.',
    arch: 'person',
    f: 85,
    fm: 0.85,
    rough: [26, 0.4],
    breath: 0.5,
    feet: 'heavy',
    classic: 'gunner',
    calls: {
      idle: [breathe(2, 0.35, 0.7), seq([0, breathe(1, 0.3, 0.7)], [1.1, grunt(1, 0.35, 0.9)])],
      alert: [seq([0, grunt(1, 0.5)], [0.3, shout(0.55, 1.5)]), roar(0.8, 1.6, 0.5)],
    },
  },
  {
    id: 'human',
    name: 'Human',
    about: 'Wordless grunts, gasps, pain cries and death groans.',
    arch: 'person',
    f: 120,
    breath: 0.4,
    feet: 'boot',
    calls: {
      idle: [
        seq([0, (fx, t) => breathCall(fx, t, 0.5)], [0.7, (fx, t, v) => say(fx, t, v, { len: 0.4, f: [1, 0.85], form: 'n', vol: 0.3, breath: 0.3 })]),
        (fx, t) => breathCall(fx, t, 0.6),
      ],
      alert: [(fx, t, v) => say(fx, t, v, { len: 0.35, f: [1.6, 2.4, 2], form: 'a', to: 'e', vol: 0.5, breath: 0.6, a: 0.01 }), shout(0.5, 1.7)],
    },
  },
  {
    id: 'cultist',
    name: 'Cultist',
    about: 'Low droning chant murmurs.',
    arch: 'person',
    f: 100,
    breath: 0.3,
    feet: 'boot',
    calls: {
      idle: [chant(2.4, 0.35), whisper(1.6, 0.3)],
      alert: [
        seq([0, chant(0.8, 0.45)], [0.85, shout(0.5, 1.6)]),
        (fx, t, v) => say(fx, t, v, { len: 1.4, f: [1, 1.12, 1.12, 1], form: 'o', to: 'a', vol: 0.5, a: 0.1, vib: [5, 0.02] }),
      ],
    },
  },
  // Robots and machines
  {
    id: 'robot',
    name: 'Robot',
    about: 'Servo whirs, alert beeps, a power-down.',
    arch: 'machine',
    f: 220,
    feet: 'servo',
  },
  {
    id: 'android',
    name: 'Android',
    about: 'A buzzing vocoder voice and glitches.',
    arch: 'machine',
    f: 140,
    wave: 'square',
    feet: 'boot',
    calls: {
      idle: [(fx, t, v) => robotTalk(fx, t, v, 1.2, 0.3), seq([0, glitch(3, 0.15)], [0.3, (fx, t, v) => robotTalk(fx, t, v, 0.6, 0.3)])],
      alert: [seq([0, beeps(2, 0.25, 0.1)], [0.25, (fx, t, v) => robotTalk(fx, t, v, 0.8, 0.45)]), (fx, t, v) => robotTalk(fx, t, v, 1, 0.5)],
      attack: [seq([0, (fx, t, v) => robotTalk(fx, t, v, 0.3, 0.5)], [0.3, servo(0.25, true, 0.3)]), servo(0.4, true, 0.4)],
      pain: [
        seq([0, glitch(6, 0.3)], [0.1, (fx, t, v) => say(fx, t, v, { len: 0.3, f: [1.6, 1.1], form: 'a', vol: 0.4, rough: [45, 1], a: 0.01 })]),
        glitch(8, 0.3),
      ],
      death: [
        seq(
          [0, (fx, t, v) => say(fx, t, v, { len: 1.6, f: [1, 0.3], form: 'a', to: 'u', vol: 0.4, rough: [30, 0.9], a: 0.02, hold: 0.6 })],
          [0.2, glitch(6, 0.25)],
          [1.4, fall(0.6)],
        ),
        seq([0, glitch(10, 0.3)], [0.4, powerDown(1.2, 0.4)]),
      ],
    },
  },
  {
    id: 'drone',
    name: 'Drone',
    about: 'A rotor hum, chirping beeps, a falling crash.',
    arch: 'machine',
    f: 160,
    feet: 'hover',
    loud: -1,
    calls: {
      idle: [rotor(1.6, 0.3), seq([0, rotor(1.2, 0.25)], [0.5, beeps(2, 0.15, 0.1)])],
      alert: [seq([0, beeps(3, 0.25, 0.07)], [0.2, rotor(1, 0.4, 1.3)]), seq([0, rotor(0.8, 0.4, 1.2)], [0.1, beeps(4, 0.25, 0.06)])],
      attack: [
        seq([0, rotor(0.5, 0.45, 1.4)], [0.1, beeps(1, 0.3)]),
        (fx, t, v) => fx.tone(t, { len: 0.4, f: [v.f * 6, v.f * 12], wave: 'square', vol: 0.08, a: 0.3 }),
      ],
      pain: [seq([0, clank(0.5)], [0, glitch(4, 0.25)]), seq([0, rotor(0.5, 0.45, 0.7)], [0, crackleCall(0.3, 0.35)])],
      death: [
        seq(
          [0, (fx, t, v) => fx.tone(t, { len: 1.3, f: [v.f, v.f * 0.4], wave: 'sawtooth', vol: 0.12, am: [fx.r(30, 40), 0.5], hold: 0.4 })],
          [0, glitch(5, 0.25)],
          [1.2, fall(0.6)],
          [1.2, clank(0.6)],
        ),
        seq([0, glitch(6, 0.3)], [0.3, powerDown(1, 0.4)], [1.1, clank(0.6)]),
      ],
    },
  },
  {
    id: 'turret',
    name: 'Turret',
    about: 'Swivel servos, lock-on beeps, a wind-down.',
    arch: 'machine',
    f: 300,
    feet: 'servo',
    calls: {
      idle: [seq([0, servo(0.6, true, 0.2)], [0.9, servo(0.6, false, 0.2)]), seq([0, beeps(1, 0.12)], [0.3, servo(0.5, true, 0.2)])],
      alert: [
        seq([0, servo(0.3, true, 0.3)], [0.3, beeps(3, 0.25, 0.08)], [0.6, (fx, t, v) => beep(fx, t, v.f * 8, 0.35, 0.25, 'square')]),
        seq([0, beeps(5, 0.25, 0.06)], [0.4, servo(0.25, true, 0.3)]),
      ],
      attack: [
        seq([0, servo(0.15, true, 0.35)], [0.12, clank(0.5)]),
        (fx, t, v) => fx.tone(t, { len: 0.5, f: [v.f * 3, v.f * 9], wave: 'sawtooth', vol: 0.1, a: 0.4 }),
      ],
    },
  },
  {
    id: 'mech',
    name: 'Mech',
    about: 'Heavy hydraulics, deep servos, clanking stomps.',
    arch: 'machine',
    f: 50,
    feet: 'giant',
    loud: 2,
    calls: {
      idle: [
        seq([0, hydraulic(0.7, 0.35)], [0.9, servo(0.6, false, 0.3)]),
        (fx, t, v) => fx.tone(t, { len: 1.5, f: v.f, wave: 'sawtooth', vol: 0.08, a: 0.4, am: [fx.r(2, 4), 0.4] }),
      ],
      alert: [seq([0, servo(0.6, true, 0.4)], [0.5, (fx, t, v) => klaxonCall(fx, t, v)]), seq([0, hydraulic(0.5, 0.5)], [0.4, beeps(3, 0.3, 0.12)])],
      attack: [
        seq([0, hydraulic(0.3, 0.55)], [0.25, clank(0.9)]),
        seq([0, servo(0.4, true, 0.45)], [0.35, (fx, t, v) => fx.tone(t, { len: 0.6, f: [v.f * 3, v.f * 12], wave: 'sawtooth', vol: 0.12, a: 0.5 })]),
      ],
      pain: [seq([0, clank(0.8)], [0, crackleCall(0.4, 0.4)]), seq([0, hydraulic(0.3, 0.55)], [0.1, glitch(4, 0.3)])],
      death: [
        seq([0, powerDown(2, 0.45)], [0.3, hydraulic(1.2, 0.45)], [1.8, FEETCALL('giant')], [1.9, clank(0.9)]),
        seq([0, glitch(8, 0.3)], [0.4, crackleCall(1.5, 0.4)], [1.5, FEETCALL('giant')]),
      ],
    },
  },
  // Fantasy
  {
    id: 'orc',
    name: 'Orc',
    about: 'Guttural war barks and grunts.',
    arch: 'person',
    f: 95,
    fm: 0.9,
    rough: [32, 0.6],
    breath: 0.5,
    drive: 1.5,
    feet: 'boot',
    calls: {
      idle: [grunt(2, 0.4, 0.9), seq([0, snort(0.4)], [0.4, growl(0.8, 0.35, 'a')])],
      alert: [bark(2, 1.6, 0.55, 0.35), seq([0, grunt(1, 0.45, 1.1)], [0.3, roar(0.9, 1.8, 0.55)])],
      attack: [bark(1, 1.8, 0.6), roar(0.5, 2, 0.55)],
    },
  },
  {
    id: 'goblin',
    name: 'Goblin',
    about: 'Cackling chatter and squeals.',
    arch: 'person',
    f: 260,
    fm: 1.25,
    breath: 0.4,
    feet: 'claw',
    calls: {
      idle: [gibber(1.2, 0.35), cackle(5, 0.35)],
      alert: [seq([0, squeal(0.4, 1.4, 0.45)], [0.4, gibber(0.8, 0.45)]), cackle(7, 0.5)],
      attack: [squeal(0.4, 1.6, 0.5), seq([0, cackle(3, 0.5)], [0.3, squeal(0.3, 1.7, 0.5)])],
      pain: [squeal(0.3, 2, 0.45), yelp(2, 1.8, 0.45)],
      death: [seq([0, squeal(0.7, 1.7, 0.45)], [0.6, groan(0.8, 0.35, 1.3)]), squeal(1, 1.5, 0.45)],
    },
  },
  {
    id: 'ogre',
    name: 'Ogre',
    about: 'Deep, slow grunts and bellows.',
    arch: 'person',
    f: 60,
    fm: 0.7,
    rough: [20, 0.7],
    breath: 0.5,
    sub: 0.3,
    feet: 'giant',
    loud: 1,
    calls: {
      idle: [seq([0, grunt(1, 0.4, 1)], [0.6, snort(0.45)]), breathe(1, 0.4, 0.6)],
      alert: [bellow(1.6, 0.6), roar(1.4, 1.6, 0.6)],
      attack: [seq([0, grunt(1, 0.55, 1.3)], [0.25, roar(0.5, 1.8, 0.55)]), bellow(0.7, 0.6)],
      death: [seq([0, bellow(2, 0.55)], [1.6, FEETCALL('giant')]), groan(2.2, 0.55, 1.5)],
    },
  },
  {
    id: 'golem',
    name: 'Golem',
    about: 'Grinding stone, a deep rumble, a crumbling death.',
    arch: 'machine',
    f: 40,
    feet: 'stone',
    loud: 1,
    calls: {
      idle: [grind(1.4, 0.35), rumbleCall(1.5, 0.3)],
      alert: [seq([0, grind(0.8, 0.5)], [0.3, bellowStone]), seq([0, rumbleCall(1.5, 0.45)], [0.2, grind(1, 0.45)])],
      attack: [seq([0, grind(0.4, 0.5)], [0.3, FEETCALL('stone')]), seq([0, whooshCall(0.4, 0.35)], [0.3, crash(0.8)])],
      pain: [seq([0, crash(0.6)], [0.1, grind(0.4, 0.4)]), seq([0, grind(0.3, 0.5)], [0, fx_grains(0.6)])],
      death: [seq([0, grind(1.4, 0.5)], [0.8, crash(0.9)], [1.1, rockfall(1.6, 0.6)]), seq([0, rumbleCall(2, 0.5)], [0.4, rockfall(2, 0.6)])],
    },
  },
  {
    id: 'fire-elemental',
    name: 'Fire elemental',
    about: 'Roaring flames and crackles.',
    arch: 'spirit',
    f: 60,
    feet: 'float',
    calls: {
      idle: [fireRoar(1.6, 0.35), crackleCall(1.5, 0.4)],
      alert: [fireRoar(1.4, 0.6), seq([0, crackleCall(0.4, 0.5)], [0.2, fireRoar(1.2, 0.6)])],
      attack: [seq([0, whooshCall(0.4, 0.5)], [0.2, fireRoar(0.6, 0.6)]), fireRoar(0.7, 0.65)],
      pain: [seq([0, crackleCall(0.4, 0.6)], [0, whooshCall(0.3, 0.45)]), fireRoar(0.4, 0.6)],
      death: [seq([0, fireRoar(1.8, 0.6)], [1, hiss(1.5, 0.35, 3000)]), seq([0, whooshCall(1.5, 0.5)], [0.2, crackleCall(1.5, 0.45)])],
    },
  },
  {
    id: 'ice-elemental',
    name: 'Ice elemental',
    about: 'Crystal chimes, cracking ice, cold wind.',
    arch: 'spirit',
    f: 400,
    feet: 'float',
    calls: {
      idle: [chimes(4, 0.08), seq([0, windCall(1.6, 0.3)], [0.5, chimes(2, 0.06)])],
      alert: [seq([0, iceCrack(3, 0.5)], [0.2, windCall(1.2, 0.45)]), seq([0, chimes(6, 0.12)], [0.3, wail(1, 0.35)])],
      attack: [seq([0, windCall(0.4, 0.5)], [0.25, iceCrack(3, 0.6)]), iceCrack(5, 0.6)],
      pain: [iceCrack(2, 0.6), seq([0, chimes(3, 0.12)], [0, iceCrack(1, 0.5)])],
      death: [seq([0, iceCrack(6, 0.6)], [0.3, shatterCall(0.8)], [0.6, chimes(8, 0.08)]), seq([0, windCall(1.8, 0.4)], [0.5, iceCrack(5, 0.5)])],
    },
  },
  {
    id: 'spirit',
    name: 'Spirit',
    about: 'Soft airy chimes and breathy calls.',
    arch: 'spirit',
    f: 520,
    breath: 0.8,
    feet: 'float',
    loud: -2,
    calls: {
      idle: [
        chimes(5, 0.08),
        seq([0, (fx, t, v) => fx.tone(t, { len: 1.2, f: [v.f, v.f * 1.5, v.f * 1.2], vol: 0.12, a: 0.3, vib: [5, 0.01] })], [0.3, chimes(3, 0.06)]),
      ],
      alert: [seq([0, chimes(4, 0.1)], [0.2, wail(1, 0.35)]), (fx, t, v) => whistle(0.8, 0.25, [1, 1.5, 1.33])(fx, t, v)],
      attack: [seq([0, whooshCall(0.4, 0.4)], [0.1, chimes(4, 0.12)]), screech(0.4, 1, 0.35)],
      pain: [chimes(3, 0.14), wail(0.5, 0.4)],
      death: [seq([0, chimes(10, 0.08)], [0.2, wail(1.6, 0.35)]), seq([0, whisper(1, 0.25)], [0.3, chimes(8, 0.08)])],
    },
  },
  {
    id: 'dragon',
    name: 'Dragon',
    about: 'Huge roars with a fiery rasp, wingbeats.',
    arch: 'beast',
    f: 45,
    fm: 0.65,
    rough: [20, 0.9],
    drive: 2,
    sub: 0.4,
    breath: 0.6,
    feet: 'giant',
    loud: 2,
    calls: {
      idle: [seq([0, growl(1.8, 0.45)], [0.4, crackleCall(0.6, 0.2)]), seq([0, flap(3, 0.6, 0.35)], [0.3, growl(1, 0.35)])],
      alert: [seq([0, wingRoar(2, 0.65)], [0, flap(4, 0.4, 0.35)]), seq([0, snarl(0.5, 0.5)], [0.4, roar(2, 1.7, 0.65)])],
      attack: [seq([0, roar(0.5, 2, 0.5)], [0.3, fireRoar(1.2, 0.6)]), seq([0, snap(0.8)], [0, snarl(0.5, 0.55)])],
      pain: [
        roar(0.8, 2.3, 0.55),
        seq([0, (fx, t, v) => say(fx, t, v, { len: 0.6, f: [2.6, 3, 1.8], form: 'w', vol: 0.55, drive: 3 })], [0.2, flap(2, 0.4, 0.3)]),
      ],
      death: [seq([0, roar(2.2, 2, 0.6)], [1.4, groan(2, 0.5, 1.2)], [2.4, FEETCALL('giant')]), seq([0, groan(2.8, 0.6, 1.8)], [0.6, flap(3, 0.35, 0.5)])],
    },
  },
  {
    id: 'harpy',
    name: 'Harpy',
    about: 'Shrill screeches and flapping.',
    arch: 'bird',
    f: 700,
    fm: 1.1,
    drive: 1,
    feet: 'wings',
    calls: {
      idle: [seq([0, flap(3, 0.4)], [0.5, chirp(2, false, 0.12, 0.2, 0.25)]), cackle(5, 0.35)],
      alert: [screech(1, 1.3, 0.5), seq([0, flap(3, 0.45)], [0.3, screech(0.8, 1.4, 0.5)])],
    },
  },
  {
    id: 'werewolf',
    name: 'Werewolf',
    about: 'Snarls, howls, bestial roars.',
    arch: 'beast',
    f: 110,
    rough: [28, 0.85],
    drive: 1.5,
    breath: 0.5,
    feet: 'paw',
    calls: {
      idle: [growl(1.4, 0.45), seq([0, pant(4, 0.35)], [0.9, growl(0.6, 0.35)])],
      alert: [howl(2.4, 3.5, 0.5), seq([0, snarl(0.4)], [0.35, roar(1.2, 1.8, 0.6)])],
      death: [seq([0, yelp(1, 3)], [0.2, howl(1.6, 3, 0.4)]), groan(1.6, 0.5, 1.6)],
    },
  },
  {
    id: 'vampire',
    name: 'Vampire',
    about: 'Sharp hisses, cold breaths, bat-like shrieks.',
    arch: 'person',
    f: 150,
    breath: 0.5,
    feet: 'boot',
    calls: {
      idle: [breathe(1, 0.3, 0.8), whisper(1.2, 0.3)],
      alert: [hiss(1, 0.55, 4500), seq([0, breathe(1, 0.35, 1)], [0.5, hiss(0.7, 0.5, 5000)])],
      attack: [seq([0, hiss(0.3, 0.55, 5000)], [0.15, screech(0.35, 4, 0.4)]), screech(0.5, 4.5, 0.45)],
      pain: [hiss(0.4, 0.6, 4000), screech(0.3, 4, 0.45)],
      death: [seq([0, screech(0.8, 4, 0.45)], [0.6, hiss(1.5, 0.4, 3000)]), seq([0, groan(1.2, 0.45, 1.6)], [0.8, whisper(1, 0.25)])],
    },
  },
  // Mammals
  {
    id: 'big-cat',
    name: 'Big cat',
    about: 'Grunting roars, growls, snarls.',
    arch: 'beast',
    f: 75,
    fm: 0.8,
    rough: [24, 0.85],
    breath: 0.5,
    feet: 'paw',
    calls: {
      idle: [growl(1.2, 0.4), seq([0, grunt(1, 0.4, 1.2)], [0.5, grunt(1, 0.3, 1.1)])],
      // A lion's roar: a few big roars, then a run of grunts.
      alert: [seq([0, roar(1.4, 1.7, 0.6)], [1.5, roar(1, 1.5, 0.5)], [2.5, grunt(3, 0.4, 1.4)]), roar(1.5, 1.8, 0.6)],
      attack: [snarl(0.5, 0.55), seq([0, snarl(0.3)], [0.25, roar(0.5, 2, 0.55)])],
    },
  },
  {
    id: 'tiger',
    name: 'Tiger',
    about: 'Long rasping growl-roars and chuffs.',
    arch: 'beast',
    f: 70,
    fm: 0.8,
    rough: [20, 0.9],
    breath: 0.7,
    drive: 1.5,
    feet: 'paw',
    calls: {
      idle: [chuff(3, 0.45), growl(1.6, 0.45)],
      alert: [
        (fx, t, v) => say(fx, t, v, { len: 1.8, f: [0.9, 1.9, 1.6, 0.8], form: 'r', to: 'w', vol: 0.6, drive: 3, breath: 0.9, a: 0.2 }),
        seq([0, chuff(2, 0.4)], [0.4, roar(1.4, 1.8, 0.6)]),
      ],
      attack: [snarl(0.6, 0.55), seq([0, snarl(0.3)], [0.25, snap(0.6)])],
    },
  },
  {
    id: 'cat',
    name: 'Cat',
    about: 'Meows, hisses, yowls.',
    arch: 'beast',
    f: 550,
    fm: 1.6,
    feet: 'paw',
    loud: -2,
    calls: {
      idle: [meow(0.4), purr(1.6, 0.35)],
      alert: [
        hiss(0.8, 0.5, 5000),
        (fx, t, v) => say(fx, t, v, { len: 1.4, f: [0.8, 1.1, 0.9, 1.2, 0.8], form: 'u', to: 'a', vol: 0.5, rough: [18, 0.4], vib: [4, 0.03], a: 0.2 }),
      ],
      attack: [
        seq([0, hiss(0.3, 0.5, 5000)], [0.15, squeal(0.3, 1.2, 0.45)]),
        (fx, t, v) => say(fx, t, v, { len: 0.5, f: [1.2, 1.5, 1], form: 'e', to: 'a', vol: 0.5, drive: 2, rough: [30, 0.6] }),
      ],
      pain: [squeal(0.35, 1.4, 0.45), (fx, t, v) => say(fx, t, v, { len: 0.3, f: [1.4, 1.8, 1.2], form: 'i', to: 'a', vol: 0.45, drive: 1.5 })],
      death: [
        (fx, t, v) => say(fx, t, v, { len: 1.2, f: [1.2, 1.4, 0.7], form: 'i', to: 'u', vol: 0.45, vib: [5, 0.04] }),
        seq([0, squeal(0.5, 1.4, 0.4)], [0.5, hiss(0.8, 0.3, 4000)]),
      ],
    },
  },
  {
    id: 'wolf',
    name: 'Wolf',
    about: 'Howls, growls, yelps.',
    arch: 'beast',
    f: 130,
    rough: [30, 0.85],
    feet: 'paw',
    calls: {
      idle: [growl(1.2, 0.4), howl(2.2, 3.4, 0.35)],
      alert: [howl(2.6, 3.4, 0.5), seq([0, growl(0.7, 0.45)], [0.6, bark(2, 1.8, 0.5)])],
      attack: [seq([0, snarl(0.3)], [0.2, snap(0.6)]), snarl(0.5)],
      pain: [yelp(2, 3.2), yelp(3, 3)],
      death: [
        seq([0, yelp(1, 3)], [0.2, (fx, t, v) => say(fx, t, v, { len: 1.4, f: [3, 2.6, 1.2], form: 'u', vol: 0.4, rough: null, vib: [6, 0.03] })]),
        groan(1.3, 0.4, 2),
      ],
    },
  },
  {
    id: 'dog',
    name: 'Dog',
    about: 'Barks, growls, whimpers.',
    arch: 'beast',
    f: 300,
    fm: 1.1,
    rough: [32, 0.8],
    feet: 'paw',
    calls: {
      idle: [pant(5, 0.3), seq([0, sniff(4, 0.3)], [0.7, whimper(0.4)])],
      alert: [bark(3, 1, 0.55, 0.3), seq([0, growl(0.6, 0.4)], [0.5, bark(2, 1.1, 0.55)])],
      attack: [seq([0, snarl(0.3)], [0.2, snap(0.55)]), bark(1, 1.1, 0.6)],
      pain: [yelp(2, 1.8), yelp(3, 1.6)],
      death: [seq([0, yelp(1, 1.8)], [0.25, whimper(0.4)]), whimper(0.45)],
    },
  },
  {
    id: 'fox',
    name: 'Fox',
    about: 'Shrill screams and yips.',
    arch: 'beast',
    f: 700,
    fm: 1.5,
    feet: 'paw',
    loud: -1,
    calls: {
      idle: [bark(3, 1, 0.35, 0.25), seq([0, sniff(3, 0.25)], [0.5, bark(2, 1.1, 0.3)])],
      alert: [scream(0.9, 1.1, 0.5), bark(4, 1.2, 0.45, 0.2)],
      attack: [seq([0, snarl(0.3)], [0.2, snap(0.5)]), scream(0.4, 1.2, 0.5)],
      pain: [yelp(2, 1.4), scream(0.3, 1.4, 0.45)],
      death: [seq([0, scream(0.6, 1.2, 0.45)], [0.5, whimper(0.35)]), yelp(3, 1.2, 0.4)],
    },
  },
  {
    id: 'hyena',
    name: 'Hyena',
    about: 'Whooping calls and giggling cackles.',
    arch: 'beast',
    f: 350,
    rough: [26, 0.6],
    feet: 'paw',
    calls: {
      idle: [(fx, t, v) => whoop(fx, t, v, 0.4), cackle(8, 0.35)],
      alert: [seq([0, (fx, t, v) => whoop(fx, t, v, 0.5)], [1, (fx, t, v) => whoop(fx, t, v, 0.45)]), cackle(10, 0.5)],
      attack: [seq([0, snarl(0.3)], [0.2, snap(0.55)]), seq([0, cackle(4, 0.5)], [0.4, snap(0.5)])],
    },
  },
  {
    id: 'bear',
    name: 'Bear',
    about: 'Deep growls, huffs, roars.',
    arch: 'beast',
    f: 75,
    fm: 0.75,
    rough: [20, 0.9],
    breath: 0.6,
    sub: 0.2,
    feet: 'heavy',
    calls: {
      idle: [seq([0, snort(0.45)], [0.4, snort(0.4)]), growl(1.5, 0.45)],
      alert: [seq([0, chuff(3, 0.45)], [0.45, roar(1.4, 1.6, 0.6)]), roar(1.6, 1.5, 0.6)],
      attack: [seq([0, roar(0.6, 1.8, 0.55)], [0.4, snap(0.6)]), snarl(0.6, 0.55)],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.5, f: [2, 2.5, 1.6], form: 'w', vol: 0.55, drive: 2.5, a: 0.02 }), grunt(2, 0.55, 1.8)],
    },
  },
  {
    id: 'pig',
    name: 'Pig',
    about: 'Grunts and squeals.',
    arch: 'beast',
    f: 160,
    rough: [40, 0.8],
    feet: 'hoof',
    calls: {
      idle: [grunt(3, 0.4, 1), seq([0, snort(0.4)], [0.4, grunt(2, 0.35, 1.1)])],
      alert: [seq([0, grunt(2, 0.45, 1.2)], [0.5, squeal(0.5, 3, 0.45)]), snort(0.55)],
      attack: [seq([0, snort(0.5)], [0.2, squeal(0.4, 3.2, 0.45)]), grunt(2, 0.55, 1.4)],
      pain: [squeal(0.6, 3.5, 0.5), squeal(0.35, 4, 0.45)],
      death: [squeal(1.5, 3.4, 0.45), seq([0, squeal(0.6, 3.5, 0.45)], [0.6, grunt(2, 0.35, 0.8)])],
    },
  },
  {
    id: 'elephant',
    name: 'Elephant',
    about: 'Trumpets and deep rumbles.',
    arch: 'beast',
    f: 300,
    fm: 0.9,
    rough: [16, 0.6],
    feet: 'giant',
    loud: 2,
    calls: {
      // The rumble is far below the trumpet: say() it two octaves and more down.
      idle: [
        (fx, t, v) => say(fx, t, v, { len: 2, f: [0.08, 0.09, 0.075], form: 'o', fm: 0.6, vol: 0.5, sub: 0.6, breath: 0.4, a: 0.4 }),
        seq([0, snort(0.45)], [0.5, (fx, t, v) => say(fx, t, v, { len: 1.2, f: [0.09, 0.08], form: 'u', fm: 0.6, vol: 0.45, sub: 0.5, a: 0.3 })]),
      ],
      alert: [trumpet(0.6), seq([0, (fx, t, v) => say(fx, t, v, { len: 0.8, f: [0.09, 0.1], form: 'o', fm: 0.6, vol: 0.45, sub: 0.5 })], [0.6, trumpet(0.6)])],
      attack: [trumpet(0.65), seq([0, trumpet(0.6)], [1, FEETCALL('giant')])],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.6, f: [1.2, 1.4, 0.9], form: 'a', to: 'e', vol: 0.55, drive: 3, fm: 1.6, a: 0.02 }), trumpet(0.55)],
      death: [
        seq(
          [0, trumpet(0.5)],
          [1.2, (fx, t, v) => say(fx, t, v, { len: 2.4, f: [0.1, 0.06], form: 'o', fm: 0.6, vol: 0.5, sub: 0.6, a: 0.2 })],
          [2.2, FEETCALL('giant')],
        ),
        seq([0, (fx, t, v) => say(fx, t, v, { len: 1.6, f: [1, 0.7, 0.4], form: 'a', to: 'u', vol: 0.5, drive: 2, fm: 1.4 })], [1.4, FEETCALL('giant')]),
      ],
    },
  },
  {
    id: 'rhino',
    name: 'Rhino',
    about: 'Snorts, bellows, wheezing honks.',
    arch: 'beast',
    f: 120,
    fm: 0.85,
    rough: [26, 0.7],
    breath: 0.7,
    feet: 'heavy',
    calls: {
      idle: [seq([0, snort(0.5)], [0.6, snort(0.45)]), (fx, t, v) => wheeze(fx, t, v, 0.4)],
      alert: [seq([0, snort(0.55)], [0.3, bellow(1.2, 0.55)]), (fx, t, v) => wheeze(fx, t, v, 0.55)],
      attack: [seq([0, snort(0.6)], [0.25, snort(0.6)], [0.5, FEETCALL('heavy')]), bellow(0.7, 0.6)],
    },
  },
  {
    id: 'horse',
    name: 'Horse',
    about: 'Neighs, whinnies, snorts.',
    arch: 'beast',
    f: 330,
    fm: 0.9,
    breath: 0.4,
    feet: 'hoof',
    calls: {
      idle: [
        seq([0, snort(0.5)], [0.3, (fx, t) => fx.noise(t, { len: 0.4, f: [600, 300], type: 'lowpass', vol: 0.4, am: [fx.r(30, 40), 1], color: 'pink' })]),
        (fx, t, v) => say(fx, t, v, { len: 0.8, f: [0.35, 0.32], form: 'n', vol: 0.4, rough: [12, 1], breath: 0.4 }),
      ],
      alert: [whinny(0.5), seq([0, snort(0.5)], [0.3, whinny(0.5)])],
      attack: [
        seq([0, snort(0.55)], [0.2, (fx, t, v) => say(fx, t, v, { len: 0.5, f: [1.2, 1.4, 1], form: 'e', to: 'a', vol: 0.5, drive: 2, vib: [12, 0.06] })]),
        seq([0, FEETCALL('hoof')], [0.15, FEETCALL('hoof')], [0.2, snort(0.5)]),
      ],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.6, f: [1.6, 1.8, 1.1], form: 'i', to: 'a', vol: 0.5, vib: [12, 0.08], drive: 2 }), whinny(0.5)],
      death: [
        seq(
          [0, whinny(0.45)],
          [1.2, (fx, t, v) => say(fx, t, v, { len: 1.2, f: [0.4, 0.3], form: 'n', to: 'u', vol: 0.4, rough: [10, 1], breath: 0.6 })],
          [1.6, fall(0.8)],
        ),
        groan(1.5, 0.45, 0.8),
      ],
    },
  },
  {
    id: 'donkey',
    name: 'Donkey',
    about: 'Hee-haw brays.',
    arch: 'beast',
    f: 300,
    breath: 0.5,
    feet: 'hoof',
    calls: {
      idle: [snort(0.45), (fx, t, v) => bray(fx, t, v, 2, 0.4)],
      alert: [(fx, t, v) => bray(fx, t, v, 4, 0.5), (fx, t, v) => bray(fx, t, v, 3, 0.5)],
      attack: [seq([0, snort(0.55)], [0.2, (fx, t, v) => bray(fx, t, v, 1, 0.55)]), (fx, t, v) => bray(fx, t, v, 2, 0.55)],
    },
  },
  {
    id: 'cattle',
    name: 'Cattle',
    about: 'Moos and bellows.',
    arch: 'beast',
    f: 130,
    fm: 0.85,
    breath: 0.3,
    feet: 'hoof',
    calls: {
      idle: [moo(0.45), seq([0, snort(0.4)], [0.5, moo(0.4)])],
      alert: [moo(0.55), seq([0, snort(0.5)], [0.3, bellow(1.2, 0.55)])],
      attack: [seq([0, snort(0.6)], [0.25, snort(0.55)], [0.5, FEETCALL('hoof')]), bellow(0.8, 0.6)],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.6, f: [1.4, 1.6, 1.1], form: 'n', to: 'a', vol: 0.5, drive: 1.5 }), bellow(0.5, 0.55)],
      death: [seq([0, bellow(1.6, 0.5)], [1.4, fall(0.8)]), moo(0.5)],
    },
  },
  {
    id: 'deer',
    name: 'Deer',
    about: 'Bleats, alarm barks, rutting bellows.',
    arch: 'beast',
    f: 600,
    fm: 1.2,
    feet: 'hoof',
    calls: {
      idle: [bleat(0.35), seq([0, sniff(2, 0.25)], [0.4, bleat(0.3)])],
      // The alarm bark: a sharp, hoarse "bowh".
      alert: [bark(2, 0.5, 0.5, 0.6), seq([0, snort(0.5)], [0.3, bark(1, 0.5, 0.5)])],
      attack: [seq([0, snort(0.55)], [0.2, bellow(0.6, 0.5)]), seq([0, FEETCALL('hoof')], [0.1, snort(0.55)])],
      pain: [bleat(0.5), squeal(0.4, 1.4, 0.45)],
      death: [seq([0, bleat(0.45)], [0.8, fall(0.6)]), squeal(0.9, 1.2, 0.45)],
    },
  },
  {
    id: 'elk',
    name: 'Elk',
    about: 'Rising bugle whistles.',
    arch: 'beast',
    f: 220,
    feet: 'hoof',
    calls: {
      idle: [seq([0, grunt(2, 0.35, 0.6)], [0.6, snort(0.4)]), bleat(0.3)],
      alert: [(fx, t, v) => bugle(fx, t, v, 0.5), seq([0, (fx, t, v) => bugle(fx, t, v, 0.45)], [1.8, grunt(3, 0.35, 0.6)])],
      attack: [seq([0, snort(0.55)], [0.2, bellow(0.6, 0.5)]), seq([0, FEETCALL('hoof')], [0.1, snort(0.55)])],
      pain: [squeal(0.5, 2, 0.45), bleat(0.5)],
    },
  },
  {
    id: 'goat',
    name: 'Goat',
    about: 'Bleats (baa and meh).',
    arch: 'beast',
    f: 420,
    fm: 1.1,
    feet: 'hoof',
    calls: {
      idle: [bleat(0.4), bleat(0.35, 2)],
      alert: [
        bleat(0.5, 2),
        (fx, t, v) => say(fx, t, v, { len: 0.8, f: [1.1, 1.2, 1], form: 'a', to: 'e', vol: 0.5, rough: [7, 0.9], vib: [7, 0.05], breath: 0.3 }),
      ],
      attack: [seq([0, snort(0.5)], [0.25, FEETCALL('hoof')], [0.3, thump(1, 0.6)]), bleat(0.55)],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.5, f: [1.4, 1.5, 1.2], form: 'e', vol: 0.5, rough: [8, 0.9], drive: 1.5 }), bleat(0.5)],
      death: [
        seq([0, bleat(0.45)], [0.8, fall(0.5)]),
        (fx, t, v) => say(fx, t, v, { len: 1.2, f: [1.2, 0.8], form: 'e', to: 'u', vol: 0.45, rough: [7, 0.8] }),
      ],
    },
  },
  {
    id: 'monkey',
    name: 'Monkey',
    about: 'Hoots, screeches, chatters.',
    arch: 'beast',
    f: 420,
    fm: 1.3,
    feet: 'hop',
    calls: {
      idle: [gibber(1.2, 0.35), hootSeries(4, 0.35)],
      alert: [seq([0, hootSeries(5, 0.45)], [1.1, screech(0.6, 1.6, 0.5)]), screech(0.8, 1.5, 0.5)],
      attack: [screech(0.5, 1.8, 0.55), seq([0, gibber(0.4, 0.5)], [0.35, screech(0.4, 1.8, 0.5)])],
      pain: [screech(0.3, 2, 0.5), yelp(3, 1.6, 0.45)],
    },
  },
  {
    id: 'ape',
    name: 'Ape',
    about: 'Hoots building to roars, chest beats.',
    arch: 'beast',
    f: 140,
    fm: 0.9,
    rough: [24, 0.6],
    breath: 0.5,
    feet: 'heavy',
    calls: {
      idle: [grunt(3, 0.35, 0.8), seq([0, snort(0.4)], [0.5, grunt(2, 0.35, 0.9)])],
      alert: [seq([0, hootSeries(5, 0.45)], [1.2, thump(6, 0.6)]), seq([0, roar(1.2, 2.2, 0.6)], [1, thump(5, 0.6)])],
      attack: [roar(0.7, 2.4, 0.6), seq([0, thump(3, 0.6)], [0.4, roar(0.5, 2.4, 0.55)])],
      pain: [screech(0.4, 2.2, 0.5), (fx, t, v) => say(fx, t, v, { len: 0.4, f: [2.4, 2.8, 1.8], form: 'a', vol: 0.5, drive: 2 })],
    },
  },
  {
    id: 'rodent',
    name: 'Rodent',
    about: 'Squeaks and scrabbling.',
    arch: 'beast',
    f: 3000,
    fm: 3,
    feet: 'skitter',
    loud: -4,
    calls: {
      idle: [chirp(3, true, 0.04, 0.08, 0.25), seq([0, FEETCALL('skitter')], [0.3, chirp(2, false, 0.04, 0.07, 0.2)])],
      alert: [chirp(5, true, 0.05, 0.06, 0.35), seq([0, chirp(2, true, 0.08, 0.1, 0.35)], [0.3, hiss(0.3, 0.3, 6000)])],
      attack: [seq([0, chirp(3, false, 0.05, 0.05, 0.4)], [0.1, snap(0.3)]), hiss(0.4, 0.4, 6000)],
      pain: [chirp(2, true, 0.1, 0.12, 0.45), chirp(4, false, 0.06, 0.06, 0.4)],
      death: [chirp(3, false, 0.15, 0.2, 0.35), seq([0, chirp(1, true, 0.2, 0.2, 0.4)], [0.25, chirp(2, false, 0.1, 0.15, 0.25)])],
    },
  },
  {
    id: 'bat',
    name: 'Bat',
    about: 'High squeaks and wing flutter.',
    arch: 'bird',
    f: 5500,
    feet: 'wings',
    loud: -3,
    calls: {
      idle: [seq([0, flap(4, 0.3, 0.08)], [0.1, chirp(3, false, 0.02, 0.07, 0.2)]), chirp(5, false, 0.02, 0.05, 0.2)],
      alert: [seq([0, chirp(6, false, 0.03, 0.05, 0.35)], [0.2, flap(5, 0.35, 0.07)]), chirp(8, false, 0.025, 0.04, 0.35)],
      attack: [seq([0, flap(3, 0.45, 0.06)], [0.1, screech(0.25, 0.5, 0.4)]), chirp(4, true, 0.05, 0.05, 0.45)],
      pain: [screech(0.25, 0.55, 0.45), chirp(3, true, 0.08, 0.08, 0.45)],
      death: [seq([0, screech(0.4, 0.5, 0.4)], [0.2, flap(6, 0.3, 0.07)], [0.7, fall(0.3)]), chirp(4, false, 0.1, 0.12, 0.35)],
    },
  },
  {
    id: 'seal',
    name: 'Seal',
    about: 'Barks, grunts, bellows.',
    arch: 'water',
    f: 250,
    rough: [30, 0.5],
    feet: 'splash',
    calls: {
      idle: [bark(3, 1, 0.4, 0.35), seq([0, grunt(2, 0.4, 0.8)], [0.6, snort(0.35)])],
      alert: [bark(5, 1.1, 0.5, 0.3), bellow(1.2, 0.5)],
      attack: [seq([0, bark(1, 1.2, 0.55)], [0.15, snap(0.55)]), bellow(0.6, 0.55)],
      pain: [(fx, t, v) => say(fx, t, v, { len: 0.4, f: [1.6, 1.9, 1.2], form: 'a', vol: 0.5, drive: 2 }), yelp(2, 1.8, 0.45)],
      death: [groan(1.6, 0.45, 1.3), seq([0, bark(1, 1, 0.45)], [0.4, groan(1, 0.4, 1)])],
    },
  },
  {
    id: 'whale',
    name: 'Whale',
    about: 'Long moaning songs.',
    arch: 'water',
    f: 120,
    fm: 0.8,
    feet: 'splash',
    loud: 1,
    calls: {
      idle: [whaleSong(3, 0.4), seq([0, whaleSong(1.6, 0.35)], [1.4, (fx, t, v) => whistle(1, 0.12, [3, 4.5, 3.5])(fx, t, v)])],
      alert: [whaleSong(2.4, 0.5), seq([0, (fx, t, v) => whistle(0.8, 0.15, [2.5, 4])(fx, t, v)], [0.6, whaleSong(1.8, 0.5)])],
      attack: [seq([0, bellow(0.8, 0.55)], [0.3, splashCall(0.6)]), splashCall(0.7)],
      pain: [
        (fx, t, v) => say(fx, t, v, { len: 0.8, f: [2, 2.4, 1.6], form: 'o', vol: 0.5, rough: null, wave: 'triangle', vib: [6, 0.04] }),
        bellow(0.6, 0.55),
      ],
      death: [
        seq([0, whaleSong(3, 0.45)], [1, bubbles(14, 0.25, 2)]),
        (fx, t, v) => say(fx, t, v, { len: 3, f: [1.5, 0.6], form: 'o', to: 'u', vol: 0.45, rough: null, wave: 'triangle' }),
      ],
    },
  },
  {
    id: 'dolphin',
    name: 'Dolphin',
    about: 'Clicks and whistles.',
    arch: 'water',
    f: 6000,
    feet: 'splash',
    loud: -1,
    calls: {
      idle: [clicks(16, 35, 0.35), seq([0, (fx, t, v) => whistle(0.5, 0.25, [0.9, 1.3, 1])(fx, t, v)], [0.6, clicks(8, 30, 0.3)])],
      alert: [
        (fx, t, v) => whistle(0.7, 0.35, [0.8, 1.4, 1.1, 1.5])(fx, t, v),
        seq([0, clicks(20, 60, 0.4)], [0.5, (fx, t, v) => whistle(0.5, 0.3, [1, 1.5])(fx, t, v)]),
      ],
      attack: [seq([0, clicks(30, 120, 0.45)], [0.3, splashCall(0.5)]), splashCall(0.6)],
      pain: [(fx, t, v) => whistle(0.4, 0.4, [1.5, 0.9])(fx, t, v), clicks(25, 150, 0.45)],
      death: [seq([0, (fx, t, v) => whistle(1.2, 0.35, [1.2, 1.3, 0.6])(fx, t, v)], [0.5, bubbles(10, 0.25, 1)]), clicks(12, 8, 0.35)],
    },
  },
  // Reptiles, amphibians, fish and small creatures
  {
    id: 'crocodile',
    name: 'Crocodile',
    about: 'Hisses and low rumbling growls.',
    arch: 'reptile',
    f: 45,
    fm: 0.75,
    rough: [16, 0.9],
    sub: 0.3,
    feet: 'claw',
    calls: {
      idle: [bellow(1.8, 0.45), hiss(1.2, 0.35, 3000)],
      alert: [seq([0, bellow(1.4, 0.55)], [0, rumbleCall(1.4, 0.25)]), hiss(1, 0.55, 3500)],
      attack: [seq([0, splashCall(0.5)], [0.1, snap(0.85)]), seq([0, hiss(0.3, 0.5, 3500)], [0.2, snap(0.8)])],
    },
  },
  {
    id: 'snake',
    name: 'Snake',
    about: 'Long hisses and strikes.',
    arch: 'reptile',
    f: 200,
    feet: 'slither',
    calls: {
      idle: [hiss(1.4, 0.3, 4500), seq([0, FEETCALL('slither')], [0.4, hiss(0.8, 0.25, 5000)])],
      alert: [hiss(1.6, 0.55, 4500), seq([0, hiss(0.4, 0.5, 5000)], [0.5, hiss(0.9, 0.55, 4500)])],
      attack: [seq([0, hiss(0.25, 0.55, 5000)], [0.12, whooshCall(0.15, 0.4)], [0.2, snap(0.5)]), seq([0, whooshCall(0.15, 0.4)], [0.1, snap(0.55)])],
      pain: [hiss(0.4, 0.6, 3500), seq([0, hiss(0.2, 0.6, 5000)], [0.15, FEETCALL('slither')])],
      death: [seq([0, hiss(1.8, 0.4, 3000)], [0.5, FEETCALL('slither')]), hiss(2.2, 0.4, 2500)],
    },
  },
  {
    id: 'rattlesnake',
    name: 'Rattlesnake',
    about: 'A buzzing tail rattle and hiss.',
    arch: 'reptile',
    f: 200,
    feet: 'slither',
    calls: {
      idle: [rattle(1.2, 0.35), seq([0, FEETCALL('slither')], [0.3, rattle(0.6, 0.3)])],
      alert: [rattle(2, 0.55, 60), seq([0, rattle(1.2, 0.5)], [0.4, hiss(0.8, 0.45, 4500)])],
      attack: [seq([0, rattle(0.4, 0.5)], [0.3, whooshCall(0.15, 0.4)], [0.4, snap(0.5)]), seq([0, hiss(0.25, 0.55, 5000)], [0.12, snap(0.55)])],
      pain: [seq([0, hiss(0.3, 0.6, 4500)], [0, rattle(0.4, 0.5, 70)]), hiss(0.4, 0.55, 4000)],
      death: [seq([0, rattle(1.5, 0.45, 40)], [0.4, hiss(1.4, 0.35, 3000)]), rattle(2, 0.4, 30)],
    },
  },
  {
    id: 'frog',
    name: 'Frog',
    about: 'Croaks and ribbits.',
    arch: 'reptile',
    f: 220,
    fm: 0.9,
    feet: 'hop',
    loud: -2,
    calls: {
      idle: [croak(2, 0.45), croak(3, 0.4)],
      alert: [croak(4, 0.5), (fx, t, v) => say(fx, t, v, { len: 0.6, f: [1, 1.05], form: 'o', vol: 0.5, rough: [fx.r(25, 35), 1], drive: 1 })],
      attack: [seq([0, (fx, t) => fx.noise(t, { len: 0.08, f: [800, 2500], q: 2, vol: 0.4 })], [0.08, snap(0.4)]), croak(1, 0.55)],
      pain: [squeal(0.3, 2.5, 0.45), croak(1, 0.5)],
      death: [seq([0, squeal(0.4, 2.2, 0.4)], [0.3, croak(1, 0.35)]), croak(2, 0.35)],
    },
  },
  {
    id: 'fish',
    name: 'Fish',
    about: 'No voice: bubbles, tail splashes, a thrash.',
    arch: 'water',
    f: 200,
    feet: 'splash',
    loud: -2,
  },
  {
    id: 'crab',
    name: 'Crab',
    about: 'Clicking claws and scuttles.',
    arch: 'bug',
    f: 1500,
    feet: 'scuttle',
    loud: -2,
    calls: {
      idle: [seq([0, FEETCALL('scuttle')], [0.3, chitter(3, 12, 1800, 0.35)]), bubbles(6, 0.25, 0.5)],
      alert: [chitter(8, 16, 1600, 0.5), seq([0, FEETCALL('scuttle')], [0.15, chitter(6, 20, 1800, 0.5)])],
      attack: [seq([0, snap(0.6)], [0.15, snap(0.5)]), chitter(4, 10, 1400, 0.6)],
      pain: [chitter(10, 40, 2000, 0.5), seq([0, snap(0.4)], [0, bubbles(6, 0.3, 0.3)])],
      death: [seq([0, chitter(6, 8, 1500, 0.4)], [0.6, fall(0.4)]), seq([0, bubbles(10, 0.3, 0.8)], [0.2, chitter(4, 6, 1300, 0.35)])],
    },
  },
  // Birds
  {
    id: 'bird-of-prey',
    name: 'Bird of prey',
    about: 'Piercing screams ("kee-ee-arr").',
    arch: 'bird',
    f: 2200,
    fm: 2,
    feet: 'wings',
    calls: {
      idle: [(fx, t, v) => keeArr(fx, t, v, 0.35), seq([0, flap(3, 0.35, 0.25)], [0.6, (fx, t, v) => keeArr(fx, t, v, 0.3)])],
      alert: [(fx, t, v) => keeArr(fx, t, v, 0.5), seq([0, (fx, t, v) => keeArr(fx, t, v, 0.45)], [1.1, (fx, t, v) => keeArr(fx, t, v, 0.4)])],
    },
  },
  {
    id: 'owl',
    name: 'Owl',
    about: 'Hoots and screeches.',
    arch: 'bird',
    f: 380,
    feet: 'wings',
    calls: {
      idle: [hoot(2, 0.4), seq([0, hoot(1, 0.4, 0.2)], [0.35, hoot(3, 0.35, 0.25)])],
      alert: [hoot(4, 0.5, 0.3), (fx, t) => fx.noise(t, { len: 1, f: [3000, 4500, 2500], q: 2, vol: 0.5, a: 0.05, hold: 0.5 })],
      attack: [seq([0, flap(2, 0.4, 0.2)], [0.2, (fx, t) => fx.noise(t, { len: 0.6, f: [3500, 5000, 3000], q: 2, vol: 0.55, a: 0.02 })]), hiss(0.5, 0.5, 4000)],
    },
  },
  {
    id: 'crow',
    name: 'Crow',
    about: 'Harsh caws.',
    arch: 'bird',
    f: 650,
    fm: 1.2,
    feet: 'hop',
    calls: {
      idle: [caw(2, 0.4), seq([0, caw(1, 0.35)], [0.5, flap(2, 0.3, 0.2)])],
      alert: [caw(4, 0.5), seq([0, flap(3, 0.4, 0.15)], [0.3, caw(3, 0.5)])],
      attack: [caw(1, 0.55), seq([0, flap(2, 0.45, 0.12)], [0.1, caw(1, 0.55)])],
    },
  },
  {
    id: 'songbird',
    name: 'Songbird',
    about: 'Trills, chirps and warbles.',
    arch: 'bird',
    f: 3400,
    feet: 'hop',
    loud: -4,
    calls: {
      alert: [chirp(8, false, 0.04, 0.07, 0.35), seq([0, chirp(3, true, 0.04, 0.06, 0.35)], [0.4, trill(0.4, 30, 0.3)])],
      attack: [seq([0, flap(3, 0.3, 0.08)], [0.05, chirp(3, false, 0.05, 0.05, 0.4)]), chirp(5, true, 0.04, 0.04, 0.4)],
    },
  },
  {
    id: 'parrot',
    name: 'Parrot',
    about: 'Loud squawks and screeches.',
    arch: 'bird',
    f: 1100,
    fm: 1.6,
    drive: 1,
    feet: 'hop',
    calls: {
      idle: [seq([0, chirp(2, true, 0.08, 0.15, 0.25)], [0.4, gibber(0.6, 0.3)]), screech(0.3, 1, 0.35)],
      alert: [screech(0.6, 1, 0.5), seq([0, screech(0.3, 1.1, 0.5)], [0.4, screech(0.4, 1, 0.5)])],
    },
  },
  {
    id: 'chicken',
    name: 'Chicken',
    about: 'Clucks, a rooster crow, squawks.',
    arch: 'bird',
    f: 420,
    fm: 1.3,
    feet: 'hop',
    loud: -1,
    calls: {
      idle: [(fx, t, v) => cluck(fx, t, v, 4, 0.35), (fx, t, v) => cluck(fx, t, v, 2, 0.35)],
      alert: [(fx, t, v) => crow(fx, t, v, 0.5), seq([0, (fx, t, v) => cluck(fx, t, v, 3, 0.45)], [0.5, squeal(0.5, 1.6, 0.45)])],
      attack: [seq([0, flap(3, 0.45, 0.1)], [0.1, squeal(0.3, 1.7, 0.5)]), squeal(0.4, 1.8, 0.5)],
    },
  },
  {
    id: 'duck',
    name: 'Duck',
    about: 'Quacks.',
    arch: 'bird',
    f: 420,
    fm: 1.3,
    feet: 'splash',
    calls: {
      idle: [(fx, t, v) => quack(fx, t, v, 3, 0.4), (fx, t, v) => quack(fx, t, v, 2, 0.35)],
      alert: [(fx, t, v) => quack(fx, t, v, 6, 0.5), seq([0, flap(3, 0.4, 0.12)], [0.2, (fx, t, v) => quack(fx, t, v, 3, 0.5)])],
      attack: [seq([0, hiss(0.4, 0.4, 3500)], [0.3, (fx, t, v) => quack(fx, t, v, 1, 0.55)]), (fx, t, v) => quack(fx, t, v, 2, 0.55)],
      pain: [(fx, t, v) => quack(fx, t, v, 1, 0.55), squeal(0.3, 1.6, 0.45)],
    },
  },
  {
    id: 'goose',
    name: 'Goose',
    about: 'Honks and hisses.',
    arch: 'bird',
    f: 480,
    fm: 1.2,
    feet: 'hop',
    calls: {
      idle: [honk(2, 0.4), honk(3, 0.35, 0.2)],
      alert: [honk(4, 0.55, 0.25), seq([0, hiss(0.8, 0.5, 3500)], [0.7, honk(2, 0.55)])],
      attack: [hiss(0.9, 0.55, 3500), seq([0, flap(3, 0.45, 0.12)], [0.1, honk(1, 0.6, 0.3)])],
    },
  },
  {
    id: 'gull',
    name: 'Gull',
    about: 'Laughing "kee-ow" calls.',
    arch: 'bird',
    f: 1250,
    fm: 1.6,
    feet: 'hop',
    calls: {
      idle: [(fx, t, v) => keeow(fx, t, v, 2, 0.4), (fx, t, v) => keeow(fx, t, v, 1, 0.4)],
      alert: [seq([0, (fx, t, v) => keeow(fx, t, v, 1, 0.5)], [0.6, cackle(6, 0.4)]), (fx, t, v) => keeow(fx, t, v, 4, 0.5)],
    },
  },
  {
    id: 'dove',
    name: 'Dove',
    about: 'Soft coos.',
    arch: 'bird',
    f: 420,
    fm: 0.9,
    feet: 'hop',
    loud: -3,
    calls: {
      idle: [(fx, t, v) => coo(fx, t, v, 0.35), seq([0, (fx, t, v) => coo(fx, t, v, 0.3)], [1.4, (fx, t, v) => coo(fx, t, v, 0.3)])],
      alert: [seq([0, flap(5, 0.45, 0.07)], [0.1, (fx, t) => fx.tone(t, { len: 0.5, f: [2200, 2600, 2000], vol: 0.06, am: [14, 1] })]), flap(6, 0.5, 0.06)],
      attack: [flap(4, 0.5, 0.07), seq([0, flap(2, 0.45, 0.08)], [0.1, (fx, t, v) => coo(fx, t, v, 0.45)])],
    },
  },
  {
    id: 'big-bird',
    name: 'Big bird',
    about: 'Booming grunts and hisses.',
    arch: 'bird',
    f: 70,
    fm: 0.8,
    rough: [20, 0.6],
    feet: 'claw',
    calls: {
      idle: [(fx, t, v) => boom(fx, t, v, 3, 0.45), seq([0, hiss(0.8, 0.3, 3000)], [0.6, (fx, t, v) => boom(fx, t, v, 1, 0.4)])],
      alert: [seq([0, hiss(0.6, 0.5, 3500)], [0.5, (fx, t, v) => boom(fx, t, v, 2, 0.55)]), (fx, t, v) => boom(fx, t, v, 4, 0.55)],
      attack: [seq([0, hiss(0.3, 0.55, 4000)], [0.2, snap(0.7)]), seq([0, FEETCALL('claw')], [0.1, hiss(0.4, 0.55, 3500)])],
      pain: [squeal(0.4, 4, 0.45), seq([0, hiss(0.3, 0.55, 4000)], [0.1, grunt(1, 0.5, 2)])],
      death: [seq([0, squeal(0.6, 3.5, 0.45)], [0.6, fall(0.7)]), seq([0, (fx, t, v) => boom(fx, t, v, 2, 0.45)], [0.9, hiss(1, 0.3, 2500)])],
    },
  },
  // Dinosaurs and prehistoric reptiles
  {
    id: 'theropod',
    name: 'Theropod',
    about: 'Deep rumbling roars, closed-mouth booms, heavy breaths.',
    arch: 'beast',
    f: 38,
    fm: 0.6,
    rough: [16, 0.9],
    drive: 2,
    sub: 0.5,
    breath: 0.7,
    feet: 'giant',
    loud: 2,
    calls: {
      idle: [seq([0, breathe(1, 0.45, 0.45)], [1.2, (fx, t, v) => boom(fx, t, v, 2, 0.45)]), growl(2, 0.45)],
      alert: [seq([0, roar(2.4, 2.2, 0.65)], [0, rumbleCall(2.6, 0.3)]), seq([0, (fx, t, v) => boom(fx, t, v, 2, 0.5)], [1, roar(2, 2, 0.65)])],
      attack: [seq([0, roar(0.8, 2.4, 0.6)], [0.6, snap(0.9)]), seq([0, snarl(0.6, 0.55)], [0.4, snap(0.9)])],
      pain: [roar(0.9, 2.8, 0.55), (fx, t, v) => say(fx, t, v, { len: 0.7, f: [3, 3.4, 2], form: 'w', vol: 0.55, drive: 3 })],
      death: [
        seq([0, roar(2, 2.4, 0.6)], [1.2, groan(2.4, 0.5, 1.4)], [2.4, FEETCALL('giant')], [2.6, FEETCALL('giant')]),
        seq([0, groan(3, 0.55, 2)], [1.6, rumbleCall(2, 0.4)]),
      ],
    },
  },
  {
    id: 'raptor',
    name: 'Raptor',
    about: 'Chirps, barks, hissing shrieks.',
    arch: 'bird',
    f: 650,
    fm: 1.1,
    drive: 1.5,
    breath: 0.6,
    feet: 'claw',
    calls: {
      idle: [
        chirp(3, false, 0.08, 0.15, 0.3),
        seq([0, sniff(3, 0.3)], [0.5, (fx, t, v) => say(fx, t, v, { len: 0.5, f: [0.6, 0.65, 0.55], form: 'r', vol: 0.35, rough: [40, 0.9] })]),
      ],
      alert: [seq([0, bark(2, 0.5, 0.5, 0.25)], [0.6, screech(0.8, 1.3, 0.5)]), screech(1, 1.2, 0.5)],
      attack: [seq([0, hiss(0.3, 0.55, 4000)], [0.15, screech(0.4, 1.5, 0.5)], [0.4, snap(0.6)]), seq([0, screech(0.3, 1.5, 0.5)], [0.25, snap(0.6)])],
      pain: [screech(0.3, 1.8, 0.5), squeal(0.3, 1.8, 0.45)],
      death: [
        seq([0, screech(0.8, 1.4, 0.45)], [0.6, chirp(3, false, 0.12, 0.2, 0.3)], [1, fall(0.6)]),
        seq([0, squeal(0.6, 1.5, 0.45)], [0.5, hiss(1, 0.35, 3000)]),
      ],
    },
  },
  {
    id: 'sauropod',
    name: 'Sauropod',
    about: 'Deep rumbles and slow moans.',
    arch: 'beast',
    f: 24,
    fm: 0.55,
    rough: [10, 0.6],
    sub: 0.6,
    breath: 0.5,
    feet: 'giant',
    loud: 2,
    calls: {
      idle: [
        seq([0, (fx, t, v) => say(fx, t, v, { len: 2.4, f: [1, 1.2, 0.9], form: 'o', to: 'u', vol: 0.5, a: 0.5, hold: 1.2 })], [0, rumbleCall(2.4, 0.3)]),
        seq([0, snort(0.5)], [0.6, rumbleCall(1.6, 0.35)]),
      ],
      alert: [
        (fx, t, v) => say(fx, t, v, { len: 2.8, f: [2, 3.2, 2.6, 1.6], form: 'o', to: 'a', vol: 0.6, a: 0.4, hold: 1.4, drive: 1.5, vib: [3, 0.02] }),
        seq([0, rumbleCall(1.2, 0.4)], [0.6, bellow(2.2, 0.6)]),
      ],
      attack: [seq([0, bellow(1, 0.6)], [0.8, FEETCALL('giant')]), seq([0, whooshCall(0.8, 0.5)], [0.6, crash(0.9)])],
      pain: [(fx, t, v) => say(fx, t, v, { len: 1.2, f: [3.5, 4, 2.8], form: 'w', to: 'o', vol: 0.6, drive: 2 }), bellow(1, 0.6)],
      death: [
        seq(
          [0, (fx, t, v) => say(fx, t, v, { len: 3.2, f: [3, 3.3, 1.5, 1], form: 'o', to: 'u', vol: 0.55, a: 0.2, hold: 1 })],
          [2.8, FEETCALL('giant')],
          [3.1, rumbleCall(2, 0.4)],
        ),
        seq([0, bellow(2.4, 0.55)], [2, FEETCALL('giant')]),
      ],
    },
  },
  {
    id: 'hadrosaur',
    name: 'Hadrosaur',
    about: 'Resonant horn-like honks.',
    arch: 'beast',
    f: 110,
    fm: 0.7,
    breath: 0.3,
    feet: 'heavy',
    calls: {
      idle: [(fx, t, v) => horn(fx, t, v, 1.6, 0.4), seq([0, snort(0.45)], [0.5, grunt(2, 0.35, 0.8)])],
      alert: [(fx, t, v) => horn(fx, t, v, 2.2, 0.55), seq([0, (fx, t, v) => horn(fx, t, v, 0.8, 0.5)], [1, (fx, t, v) => horn(fx, t, v, 1.6, 0.5)])],
      attack: [seq([0, snort(0.6)], [0.25, bellow(0.7, 0.55)]), seq([0, (fx, t, v) => horn(fx, t, v, 0.6, 0.55)], [0.4, FEETCALL('heavy')])],
      pain: [(fx, t, v) => horn(fx, t, v, 0.6, 0.55, 1.4), squeal(0.5, 2.4, 0.45)],
      death: [seq([0, (fx, t, v) => horn(fx, t, v, 2.4, 0.5, 1.2)], [2, fall(0.9)]), groan(2, 0.5, 1.4)],
    },
  },
  {
    id: 'ceratopsian',
    name: 'Ceratopsian',
    about: 'Snorts, bellows, grunts.',
    arch: 'beast',
    f: 85,
    fm: 0.75,
    rough: [22, 0.8],
    breath: 0.6,
    sub: 0.3,
    feet: 'heavy',
    loud: 1,
    calls: {
      idle: [seq([0, snort(0.5)], [0.5, grunt(2, 0.4, 0.8)]), bellow(1.4, 0.4)],
      alert: [seq([0, snort(0.55)], [0.3, snort(0.55)], [0.6, bellow(1.4, 0.6)]), bellow(1.8, 0.6)],
      attack: [seq([0, snort(0.6)], [0.2, FEETCALL('heavy')], [0.45, crash(0.8)]), seq([0, bellow(0.6, 0.6)], [0.4, crash(0.8)])],
    },
  },
  {
    id: 'pterosaur',
    name: 'Pterosaur',
    about: 'Screeches, croaks, leathery wingbeats.',
    arch: 'bird',
    f: 800,
    fm: 1.2,
    drive: 1.5,
    feet: 'wings',
    calls: {
      idle: [seq([0, flap(2, 0.45, 0.4)], [0.5, croak(1, 0.35)]), croak(2, 0.4)],
      alert: [screech(1, 1, 0.5), seq([0, flap(3, 0.45, 0.35)], [0.4, screech(0.8, 1.1, 0.5)])],
      death: [seq([0, screech(1, 1, 0.45)], [0.5, flap(4, 0.4, 0.2)], [1.4, fall(0.7)]), seq([0, croak(2, 0.45)], [0.6, flap(3, 0.35, 0.3)])],
    },
  },
  {
    id: 'marine-reptile',
    name: 'Marine reptile',
    about: 'Deep bubbling bellows underwater.',
    arch: 'water',
    f: 45,
    fm: 0.65,
    rough: [14, 0.8],
    sub: 0.5,
    feet: 'splash',
    loud: 2,
    calls: {
      idle: [seq([0, bellow(1.8, 0.45)], [0.3, bubbles(10, 0.25, 1.4)]), seq([0, clicks(8, 6, 0.3)], [0.5, bubbles(6, 0.25, 0.6)])],
      alert: [seq([0, bellow(2, 0.6)], [0.4, bubbles(14, 0.3, 1.4)]), seq([0, splashCall(0.5)], [0.3, bellow(1.6, 0.6)])],
      attack: [seq([0, splashCall(0.7)], [0.15, snap(0.9)]), seq([0, bellow(0.6, 0.6)], [0.4, snap(0.9)])],
      pain: [seq([0, bellow(0.7, 0.6)], [0, bubbles(10, 0.4, 0.4)]), (fx, t, v) => say(fx, t, v, { len: 0.8, f: [3, 3.4, 2], form: 'w', vol: 0.55, drive: 2 })],
    },
  },
];
const VOICES: Record<string, VoicePreset> = Object.fromEntries(VOICE_PRESETS.map((v) => [v.id, v]));

// ------------------------------------------------------------ signature calls used above

function FEETCALL(f: Feet): Call {
  return (fx, t, v) => FEET[f](fx, t, v);
}
function rumbleCall(len: number, vol: number): Call {
  return (fx, t, v) => rumble(fx, t, len, vol, Math.max(50, v.f * 2));
}
function ringCall(f: number, vol: number): Call {
  return (fx, t) => fx.ring(t, f * 3, 1.2, vol);
}
function windCall(len: number, vol: number): Call {
  return (fx, t) => fx.noise(t, { len, f: [500, 1400, 700], q: 2.5, vol, a: len * 0.4, color: 'pink', am: [fx.r(1, 2), 0.4] });
}
function shatterCall(vol: number): Call {
  return (fx, t) => {
    fx.noise(t, { len: 0.3, f: 3500, type: 'highpass', vol: vol * 0.6 });
    for (let i = 0; i < 8; i++) fx.ring(t + fx.r(0, 0.1), fx.r(2500, 6500), fx.r(0.08, 0.25), vol * fx.r(0.04, 0.1), GLASS, fx.r(-0.5, 0.5));
  };
}
function crash(vol: number): Call {
  return (fx, t) => {
    fx.thud(t, 70, 30, 0.4, vol);
    fx.noise(t, { len: 0.4, f: [1500, 300], type: 'lowpass', vol: vol * 0.8 });
    fx.grains(t + 0.02, 12, 0.4, [1500, 5000], vol * 0.25, 2);
  };
}
function rockfall(len: number, vol: number): Call {
  return (fx, t) => {
    for (let i = 0; i < 10; i++) {
      const at = t + fx.s(fx.r(0, len));
      fx.thud(at, fx.r(90, 180), 50, 0.08, vol * fx.r(0.4, 1));
      fx.noise(at, { len: 0.06, f: fx.r(800, 2000), q: 2, vol: vol * 0.4 });
    }
    fx.grains(t, Math.round(len * 25), len, [2000, 6000], vol * 0.3, 2);
  };
}
function fx_grains(vol: number): Call {
  return (fx, t) => fx.grains(t, 15, 0.4, [1500, 5000], vol * 0.3, 2);
}
function bellowStone(fx: Fx, t: number, v: Voice): void {
  say(fx, t, v, { len: 1.4, f: [1, 1.2, 0.9], form: 'o', vol: 0.5, rough: [10, 1], breath: 1, sub: 0.6, drive: 1 });
}
function reverseSwell(len: number, vol: number): Call {
  return (fx, t) => {
    // Swells up and stops dead, like a sound played backwards.
    fx.noise(t, { len, f: [300, 2500], q: 1.5, vol, a: len * 0.95, hold: 0, lin: true });
    fx.tone(t, { len, f: [60, 90], wave: 'sawtooth', vol: vol * 0.1, a: len * 0.95, lin: true });
  };
}
function gibber(len: number, vol: number): Call {
  return (fx, t, v) => {
    let at = 0;
    while (at < len) {
      const l = fx.r(0.05, 0.12);
      say(fx, t + fx.s(at), v, {
        len: l,
        f: [fx.r(0.9, 1.6), fx.r(0.8, 1.5)],
        form: fx.pick(['a', 'e', 'i', 'o', 'u'] as const),
        vol: vol * fx.r(0.6, 1),
        a: 0.005,
        hold: l * 0.5,
        rough: null,
      });
      at += l + fx.r(0.01, 0.06);
    }
  };
}
function belch(len: number, vol: number): Call {
  return (fx, t, v) =>
    say(fx, t, v, { len: j(fx, len), f: [1, 1.15, 0.8], form: 'o', to: 'a', vol, rough: [fx.r(30, 45), 1], breath: 0.4, drive: 1.5, a: 0.03 });
}
function burst(vol: number): Call {
  return (fx, t) => {
    fx.thud(t, 90, 35, 0.3, vol);
    fx.noise(t, { len: 0.5, f: [2000, 400], type: 'lowpass', vol: vol * 0.9 });
    for (let i = 0; i < 8; i++) fx.noise(t + fx.s(fx.r(0.05, 0.6)), { len: 0.1, f: fx.r(300, 900), q: 5, vol: vol * 0.3 });
  };
}
function whimper(vol: number): Call {
  return (fx, t, v) => {
    for (let i = 0; i < 2; i++)
      say(fx, t + fx.s(i * 0.45), v, {
        len: 0.35,
        f: [1.6, 1.9, 1.4],
        form: 'n',
        to: 'u',
        vol: vol * (1 - i * 0.25),
        rough: null,
        breath: 0.3,
        vib: [6, 0.03],
      });
  };
}
function hootSeries(n: number, vol: number): Call {
  return (fx, t, v) => {
    for (let i = 0; i < n; i++)
      say(fx, t + fx.s(i * 0.22 * (1 - i * 0.05)), v, {
        len: 0.18,
        f: [1 + i * 0.12, 1.1 + i * 0.12],
        form: 'u',
        to: 'o',
        vol: vol * (0.6 + i * 0.1),
        rough: null,
        breath: 0.5,
        a: 0.03,
      });
  };
}
function maskTalk(fx: Fx, t: number, v: Voice, len: number, vol: number): void {
  // Clipped barks through a mask: bursts of vowels, narrow and boxy.
  const box = fx.bus(2.5, 1);
  let at = 0;
  while (at < len) {
    const l = fx.r(0.08, 0.18);
    say(box, t + fx.s(at), v, { len: l, f: [fx.r(1, 1.4), fx.r(0.9, 1.2)], form: fx.pick(['a', 'e', 'o'] as const), vol, a: 0.01, hold: l * 0.6, breath: 0.5 });
    at += l + fx.r(0.02, 0.08);
  }
}
function robotTalk(fx: Fx, t: number, v: Voice, len: number, vol: number): void {
  let at = 0;
  while (at < len) {
    const l = fx.r(0.08, 0.16);
    say(fx, t + fx.s(at), v, {
      len: l,
      f: [fx.pick([1, 1.2, 0.9])],
      form: fx.pick(['a', 'e', 'o', 'i'] as const),
      vol,
      a: 0.005,
      hold: l * 0.8,
      rough: [fx.r(60, 90), 0.5],
      wander: 0,
    });
    at += l + 0.02;
  }
}
function rotor(len: number, vol: number, k = 1): Call {
  return (fx, t, v) => {
    fx.tone(t, { len, f: [v.f * k, v.f * k * 1.02], wave: 'sawtooth', vol: vol * 0.15, a: 0.1, hold: len * 0.7, am: [fx.r(45, 60), 0.5] });
    fx.noise(t, { len, f: v.f * k * 8, q: 3, vol, a: 0.1, hold: len * 0.7, am: [fx.r(45, 60), 0.6] });
  };
}
function klaxonCall(fx: Fx, t: number, v: Voice): void {
  for (let i = 0; i < 2; i++) beep(fx, t + fx.s(i * 0.35), v.f * 8, 0.25, 0.2, 'sawtooth');
}
function breathCall(fx: Fx, t: number, vol: number): void {
  breath(fx, t, 0.5, vol * 0.5, true);
  breath(fx, t + fx.s(0.55), 0.6, vol * 0.45, false);
}
function whoop(fx: Fx, t: number, v: Voice, vol: number): void {
  say(fx, t, v, { len: fx.r(0.8, 1.1), f: [0.5, 1.6, 1.8], form: 'u', to: 'o', vol, rough: null, breath: 0.2, a: 0.1 });
}
function wheeze(fx: Fx, t: number, v: Voice, vol: number): void {
  for (let i = 0; i < 2; i++) {
    fx.noise(t + fx.s(i * 0.5), { len: 0.4, f: [1200, 2000], q: 3, vol, a: 0.1 });
    say(fx, t + fx.s(i * 0.5), v, { len: 0.4, f: [2, 2.6], form: 'n', to: 'a', vol: vol * 0.5, rough: null, breath: 0.8 });
  }
}
function bray(fx: Fx, t: number, v: Voice, n: number, vol: number): void {
  // Hee (breathing in, high) — haw (breathing out, low), again and again.
  for (let i = 0; i < n; i++) {
    const at = t + fx.s(i * 0.75);
    say(fx, at, v, { len: 0.3, f: [1.8, 2], form: 'i', vol: vol * 0.7, rough: [30, 0.6], breath: 0.6, drive: 1.5, a: 0.03 });
    say(fx, at + fx.s(0.33), v, { len: 0.38, f: [0.8, 0.65], form: 'a', to: 'o', vol, rough: [25, 0.8], drive: 2, a: 0.02 });
  }
}
function bugle(fx: Fx, t: number, v: Voice, vol: number): void {
  // A low growl that climbs into a high, whistled scream, then breaks into grunts.
  say(fx, t, v, { len: 0.5, f: [1, 1.6], form: 'o', vol: vol * 0.7, rough: [25, 0.6], breath: 0.4, a: 0.05 });
  fx.tone(t + fx.s(0.4), { len: 1.3, f: [v.f * 3, v.f * 7, v.f * 7.3, v.f * 5], vol: vol * 0.3, vib: [6, 0.015], a: 0.2, hold: 0.6 });
  fx.noise(t + fx.s(0.4), { len: 1.3, f: [v.f * 7, v.f * 14], q: 4, vol: vol * 0.3, a: 0.2 });
}
function keeArr(fx: Fx, t: number, v: Voice, vol: number): void {
  say(fx, t, v, { len: 0.2, f: [1, 1.1], form: 'i', vol: vol * 0.6, rough: null, breath: 0.4, drive: 1, a: 0.01 });
  say(fx, t + fx.s(0.25), v, { len: fx.r(0.6, 0.9), f: [1.1, 1.05, 0.7], form: 'i', to: 'a', vol, rough: [fx.r(40, 60), 0.4], breath: 0.6, drive: 2, a: 0.02 });
}
function cluck(fx: Fx, t: number, v: Voice, n: number, vol: number): void {
  for (let i = 0; i < n; i++)
    say(fx, t + fx.s(i * fx.r(0.18, 0.3)), v, { len: 0.08, f: [1, 0.9], form: 'u', to: 'a', vol, rough: null, breath: 0.4, a: 0.005, hold: 0.03 });
}
function crow(fx: Fx, t: number, v: Voice, vol: number): void {
  // The rooster's crow: four rising and falling parts.
  const parts: readonly (readonly [number, number, readonly number[]])[] = [
    [0, 0.2, [1.4, 1.6]],
    [0.25, 0.25, [1.8, 2]],
    [0.55, 0.5, [2, 2.2, 1.9]],
    [1.1, 0.4, [1.8, 1.2]],
  ];
  for (const [at, len, f] of parts) say(fx, t + fx.s(at), v, { len, f, form: 'a', to: 'u', vol, drive: 2, rough: [fx.r(40, 60), 0.4], breath: 0.4, a: 0.02 });
}
function quack(fx: Fx, t: number, v: Voice, n: number, vol: number): void {
  for (let i = 0; i < n; i++)
    say(fx, t + fx.s(i * fx.r(0.2, 0.3)), v, {
      len: fx.r(0.14, 0.2),
      f: [1, 0.85],
      form: 'a',
      vol: vol * (1 - i * 0.08),
      drive: 2.5,
      rough: [fx.r(70, 90), 0.5],
      a: 0.005,
      fm: 1.3,
    });
}
function keeow(fx: Fx, t: number, v: Voice, n: number, vol: number): void {
  for (let i = 0; i < n; i++)
    say(fx, t + fx.s(i * 0.5), v, { len: fx.r(0.35, 0.45), f: [1.3, 1.4, 0.8], form: 'i', to: 'u', vol, rough: null, drive: 1, breath: 0.3, a: 0.01 });
}
function coo(fx: Fx, t: number, v: Voice, vol: number): void {
  for (const [at, len, f] of [
    [0, 0.25, 1],
    [0.35, 0.5, 1.1],
    [0.95, 0.3, 0.95],
  ] as const)
    say(fx, t + fx.s(at), v, { len, f: [f, f * 0.95], form: 'u', vol, rough: [fx.r(25, 35), 0.4], wave: 'triangle', breath: 0.2, a: 0.05 });
}
function boom(fx: Fx, t: number, v: Voice, n: number, vol: number): void {
  // A closed-mouth boom: a deep hum swelling in the throat.
  for (let i = 0; i < n; i++)
    say(fx, t + fx.s(i * 0.6), v, { len: 0.5, f: [1, 1.05, 0.95], form: 'u', vol, rough: null, sub: 0.8, breath: 0.2, a: 0.15, hold: 0.2, fm: 0.8 });
}
function horn(fx: Fx, t: number, v: Voice, len: number, vol: number, k = 1): void {
  // A resonant crest: a steady low tone with a strong upper partial, like a horn.
  say(fx, t, v, {
    len: j(fx, len, 0.1),
    f: [k * 0.97, k, k * 1.01, k * 0.92],
    form: 'o',
    vol,
    rough: null,
    sub: 0.3,
    breath: 0.25,
    vib: [4, 0.008],
    a: 0.15,
    hold: len * 0.7,
  });
  fx.tone(t, { len: j(fx, len, 0.1), f: [v.f * k * 3, v.f * k * 3.02], vol: vol * 0.08, a: 0.2, hold: len * 0.6 });
}

// ------------------------------------------------------------ playing

const FALLBACK = 'demon';
const CLASSIC_KIND: Record<Exclude<VoiceKind, 'step'>, string> = { idle: 'idle', alert: 'sight', attack: 'attack', pain: 'pain', death: 'death' };

/** Is this a voice preset? (A renamed preset's old id counts: src/assets/renamed.ts.) */
export const isVoicePreset = (id: string): boolean => voicePresetId(id) in VOICES;

/** The variations of one kind of sound for a preset (a built-in enemy's own sound comes last). */
function variants(v: Voice, kind: VoiceKind): readonly { call: Call; classic: boolean }[] {
  if (kind === 'step') {
    const f = FEET[v.feet];
    return [{ call: f, classic: false }];
  }
  const calls = (v.calls?.[kind] ?? ARCH[v.arch][kind]).map((call) => ({ call, classic: false }));
  const c = v.classic && `${v.classic}_${CLASSIC_KIND[kind]}`;
  if (c && isSoundId(c)) calls.push({ call: (fx, t) => classicSound(fx, c, t), classic: true });
  return calls;
}

/** How many variations a preset has of a kind of sound. */
export function voiceVariants(preset: string, kind: VoiceKind): number {
  return variants(VOICES[voicePresetId(preset)] ?? VOICES[FALLBACK], kind).length;
}

/** Is variation `i` of a preset's kind a built-in enemy's own sound (played as it always was)? */
export function isClassicVariant(preset: string, kind: VoiceKind, i: number): boolean {
  const vs = variants(VOICES[voicePresetId(preset)] ?? VOICES[FALLBACK], kind);
  return vs[((i % vs.length) + vs.length) % vs.length].classic;
}

/** The loudness (dB) a preset's kind of sound is trimmed to. */
export function voiceTarget(preset: string, kind: VoiceKind): number {
  const v = VOICES[voicePresetId(preset)] ?? VOICES[FALLBACK];
  return VOICE_LOUDNESS[kind] + (v.loud ?? 0);
}

/**
 * Play one creature sound, with more control than playVoice: a seeded `rng`
 * (to repeat a sound), a chosen `variant`, a `delay` in seconds.
 */
export function playVoiceWith(
  ctx: BaseAudioContext,
  dest: AudioNode,
  preset: string,
  kind: VoiceKind,
  opts: { pitch?: number; gain?: number; rng?: Rand; variant?: number; delay?: number } = {},
): void {
  const id = voicePresetId(preset) in VOICES ? voicePresetId(preset) : FALLBACK;
  const v = VOICES[id];
  const fx = new Fx(ctx, dest, opts.rng);
  const pitch = Math.max(0.25, Math.min(4, opts.pitch ?? 1));
  fx.pitch = pitch * fx.v(1, 0.04);
  fx.stretch = Math.max(0.6, Math.min(1.8, Math.pow(pitch, -0.5)));
  const vs = variants(v, kind);
  const pick = opts.variant === undefined ? Math.floor(fx.r(0, vs.length)) : ((opts.variant % vs.length) + vs.length) % vs.length;
  const { call, classic } = vs[Math.min(vs.length - 1, pick)];
  const gain = Math.max(0, opts.gain ?? 1);
  const t = ctx.currentTime + (opts.delay ?? 0);
  if (classic) {
    call(fx.bus(0, gain), t, v);
    return;
  }
  const k = SOUND_LEVELS.voices[id]?.[VOICE_KINDS.indexOf(kind)];
  const trim = (Array.isArray(k) ? k[pick] : k) ?? 0;
  call(
    fx
      .limit()
      .bus(0, Math.pow(10, trim / 20) * gain)
      .bus(1),
    t,
    v,
  );
}

/** Play one creature sound into `dest` (pitch 1 = as designed); unknown presets fall back to a generic one. */
export function playVoice(ctx: BaseAudioContext, dest: AudioNode, preset: string, kind: VoiceKind, pitch?: number, gain?: number): void {
  playVoiceWith(ctx, dest, preset, kind, { pitch, gain });
}

// Keep the bell table in use for a lich's toll (and the import honest).
void BELL;
void creak;
