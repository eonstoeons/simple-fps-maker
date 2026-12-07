// Ambience, made in code: an endless bed (wind, rain, hum, surf...) built from
// steady layers that never join, so they never click, plus "spots": things
// that happen now and then at random (a gust, a bird, a drip, a distant
// roar), so the same place never sounds quite the same twice.
//
// Start one with startAmbience(); call tick() every frame or so (it schedules
// the next couple of seconds of spots); stop() fades it out.

import { BELL, GLASS, LoopKit, SOUND_LEVELS, beep, crackle, creak, dbGain, drops, playSound, rumble, Fx, type LoopHandle, type Rand } from './sound';
import { playVoiceWith, type VoiceKind } from './voices';

/** How loud an ambience bed sits (dB, as the loudness tests measure it). */
export const AMBIENCE_LOUDNESS = -31;

type Play = (fx: Fx, t: number) => void;

interface Spot {
  /** Seconds between, [least, most]. */
  every: readonly [number, number];
  play: Play;
  /** How far to either side it can be (0 … 1). */
  spread?: number;
}

interface Ambience {
  /** The same as its key (the asset catalog reads it). */
  id?: string;
  name: string;
  group: string;
  about: string;
  bed: (k: LoopKit) => void;
  spots?: readonly Spot[];
  /** An echo on the spots: [delay seconds, feedback 0 … 0.8, low-pass Hz]. */
  echo?: readonly [number, number, number];
  /** dB above or below the usual ambience level. */
  loud?: number;
}

/** A sound preset as a spot (gain, and a pitch range). */
const P =
  (id: string, gain = 1, pitch: readonly [number, number] = [0.9, 1.1]): Play =>
  (fx, t) =>
    playSound(fx.ctx, fx.dest, id, { gain, pitch: fx.r(pitch[0], pitch[1]), delay: Math.max(0, t - fx.ctx.currentTime), rng: fx.rng });

/** A creature call as a spot. */
const C =
  (preset: string, kind: VoiceKind, gain = 1, pitch: readonly [number, number] = [0.9, 1.1]): Play =>
  (fx, t) =>
    playVoiceWith(fx.ctx, fx.dest, preset, kind, { gain, pitch: fx.r(pitch[0], pitch[1]), delay: Math.max(0, t - fx.ctx.currentTime), rng: fx.rng });

/** One of several spots, at random. */
const any =
  (...plays: readonly Play[]): Play =>
  (fx, t) =>
    fx.pick(plays)(fx, t);

/** Far away: quieter and duller (through a low-pass). */
const far =
  (play: Play, hz = 1200): Play =>
  (fx, t) => {
    const lp = fx.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = hz;
    lp.connect(fx.dest);
    play(fx.into(lp), t);
  };

const rainDrops =
  (n: number, vol: number): Play =>
  (fx, t) =>
    drops(fx, t, n, vol, 0.4);
const crackles =
  (vol: number): Play =>
  (fx, t) =>
    crackle(fx, t, fx.r(0.2, 0.5), vol, 6);
const pop: Play = (fx, t) => {
  fx.click(t, fx.r(1500, 3000), 0.5, 0.01, 1.5);
  fx.noise(t, { len: 0.06, f: 900, type: 'lowpass', vol: 0.3 });
};
const twig: Play = (fx, t) => {
  fx.click(t, fx.r(1800, 2600), 0.4, 0.012, 3);
  fx.click(t + 0.03, fx.r(1400, 2000), 0.25, 0.01, 3);
};
const woodpecker: Play = (fx, t) => {
  const n = 8 + Math.floor(fx.r(0, 8));
  for (let i = 0; i < n; i++) fx.noise(t + i * 0.055, { len: 0.03, f: fx.r(900, 1100), q: 6, vol: 0.4 * (1 - i / (n * 1.5)) });
};
const horn: Play = (fx, t) => {
  const f = fx.r(330, 420);
  fx.tone(t, { len: fx.r(0.3, 0.7), f, wave: 'sawtooth', vol: 0.06, hold: 0.3 });
  fx.tone(t, { len: fx.r(0.3, 0.7), f: f * 1.26, wave: 'sawtooth', vol: 0.05, hold: 0.3 });
};
const sirenFar: Play = (fx, t) => fx.tone(t, { len: 4, f: [650, 950, 650, 950, 650], wave: 'triangle', vol: 0.05, a: 0.8, hold: 2.5 });
const monitorBeep: Play = (fx, t) => {
  for (let i = 0; i < 3; i++) beep(fx, t + i * 0.9, 960, 0.12, 0.05, 'sine');
};
const fluorescentFlicker: Play = (fx, t) => {
  for (let i = 0; i < 4; i++) fx.click(t + fx.r(0, 0.4), 3000, 0.2, 0.005, 2);
};
const lavaBubble: Play = (fx, t) => {
  const f = fx.r(60, 120);
  fx.tone(t, { len: fx.r(0.15, 0.3), f: [f, f * 2.5], vol: 0.25 });
  fx.noise(t + 0.1, { len: 0.2, f: 500, type: 'lowpass', vol: 0.2 });
};
const bubble: Play = (fx, t) => {
  for (let i = 0; i < 1 + Math.floor(fx.r(0, 5)); i++) {
    const f = fx.r(250, 700);
    fx.tone(t + fx.r(0, 0.3), { len: fx.r(0.04, 0.1), f: [f, f * fx.r(1.8, 2.4)], vol: fx.r(0.05, 0.12) });
  }
};
const gust: Play = (fx, t) => fx.noise(t, { len: fx.r(2, 3.5), f: [300, fx.r(700, 1100), 400], q: 2, vol: 0.45, a: 1, color: 'pink' });
const sandGust: Play = (fx, t) => fx.noise(t, { len: fx.r(2, 3), f: [2500, 4500, 3000], type: 'highpass', vol: 0.2, a: 0.9 });
const stoneGrind: Play = (fx, t) => {
  fx.noise(t, { len: 1.5, f: [400, 700], q: 2, vol: 0.4, am: [16, 0.9], a: 0.3, color: 'pink' });
  rumble(fx, t, 1.6, 0.3, 90);
};
const chimes: Play = (fx, t) => {
  for (let i = 0; i < 3; i++) fx.ring(t + i * fx.r(0.15, 0.3), fx.pick([1568, 1760, 2093, 2349, 2637]), 1.5, 0.03, GLASS);
};
const clank: Play = (fx, t) => {
  fx.thud(t, 110, 55, 0.12, 0.6);
  fx.ring(t, fx.r(250, 450), 0.6, 0.12);
};
const piston: Play = (fx, t) => {
  fx.noise(t, { len: 0.35, f: 3000, type: 'highpass', vol: 0.3, a: 0.01 });
  fx.thud(t + 0.3, 80, 40, 0.18, 0.8);
  fx.ring(t + 0.3, fx.r(180, 240), 0.5, 0.1);
};
const shipBell: Play = (fx, t) => fx.ring(t, 523, 2.5, 0.06, BELL);
const alienWarble: Play = (fx, t) => {
  const f = fx.r(300, 900);
  fx.tone(t, { len: fx.r(1, 2), f: [f, f * fx.r(0.6, 1.6), f], vol: 0.05, vib: [fx.r(5, 14), 0.08], a: 0.4 });
};

/** Every ambience, by id. */
const AMBIENCES: Record<string, Ambience> = {
  // Weather
  wind: {
    id: 'wind',
    name: 'Wind',
    group: 'Weather',
    about: 'A steady wind rising and falling, with gusts.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 500, q: 0.8, vol: 0.5, sweep: [0.08, 250], drift: [0.07, 0.7] });
      k.noise({ color: 'pink', f: 1200, q: 3, vol: 0.12, sweep: [0.13, 500], drift: [0.1, 0.9] });
    },
    spots: [{ every: [6, 14], play: gust }],
  },
  'wind-howl': {
    id: 'wind-howl',
    name: 'Howling wind (a storm)',
    group: 'Weather',
    about: 'Strong wind whistling and howling, with gusts and creaking.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 450, q: 0.9, vol: 0.6, sweep: [0.1, 250], drift: [0.09, 0.6] });
      k.noise({ color: 'pink', f: 900, q: 8, vol: 0.2, sweep: [0.15, 400], drift: [0.12, 0.9] });
      k.noise({ color: 'pink', f: 1500, q: 10, vol: 0.12, sweep: [0.21, 600], drift: [0.17, 1] });
    },
    spots: [
      { every: [4, 9], play: gust },
      { every: [10, 25], play: P('tree-creak', 0.6) },
    ],
    loud: 2,
  },
  'desert-wind': {
    id: 'desert-wind',
    name: 'Desert wind',
    group: 'Weather',
    about: 'Dry wind with blowing sand hissing over the dunes.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 400, q: 0.8, vol: 0.4, sweep: [0.06, 200], drift: [0.06, 0.7] });
      k.noise({ f: 3500, type: 'highpass', vol: 0.12, drift: [0.11, 0.9] });
    },
    spots: [{ every: [5, 11], play: sandGust }],
  },
  rain: {
    id: 'rain',
    name: 'Rain',
    group: 'Weather',
    about: 'Steady rain with drops pattering close by.',
    bed: (k) => {
      k.noise({ f: 3000, q: 0.5, vol: 0.35, drift: [0.05, 0.25] });
      k.noise({ color: 'pink', f: 800, type: 'lowpass', vol: 0.2 });
    },
    spots: [{ every: [0.15, 0.5], play: rainDrops(3, 0.04), spread: 0.9 }],
  },
  'rain-heavy': {
    id: 'rain-heavy',
    name: 'Heavy rain',
    group: 'Weather',
    about: 'A downpour: roaring rain and splashing.',
    bed: (k) => {
      k.noise({ f: 2500, q: 0.4, vol: 0.5, drift: [0.07, 0.35] });
      k.noise({ color: 'pink', f: 600, type: 'lowpass', vol: 0.35, drift: [0.05, 0.3] });
      k.noise({ f: 6000, type: 'highpass', vol: 0.1 });
    },
    spots: [{ every: [0.1, 0.3], play: rainDrops(4, 0.05), spread: 0.9 }],
    loud: 2,
  },
  rainstorm: {
    id: 'rainstorm',
    name: 'Rainstorm (rain, wind and thunder)',
    group: 'Weather',
    about: 'Heavy rain and wind, with thunder now near, now far.',
    bed: (k) => {
      k.noise({ f: 2500, q: 0.4, vol: 0.45, drift: [0.07, 0.35] });
      k.noise({ color: 'pink', f: 600, type: 'lowpass', vol: 0.3, drift: [0.05, 0.3] });
      k.noise({ color: 'pink', f: 500, q: 0.8, vol: 0.25, sweep: [0.09, 250], drift: [0.07, 0.8] });
    },
    spots: [
      { every: [0.12, 0.35], play: rainDrops(3, 0.05), spread: 0.9 },
      { every: [7, 18], play: any(P('thunder-distant', 1.2), P('thunder-distant', 1), P('thunder', 0.8)) },
    ],
    loud: 2,
  },
  // Water
  drips: {
    id: 'drips',
    name: 'Dripping water',
    group: 'Water',
    about: 'A quiet, echoing space with water dripping.',
    bed: (k) => k.noise({ color: 'brown', f: 300, type: 'lowpass', vol: 0.15 }),
    spots: [
      { every: [0.5, 2], play: P('drip', 1, [0.8, 1.3]), spread: 0.8 },
      { every: [3, 7], play: P('drip', 0.6, [0.6, 0.8]), spread: 0.8 },
    ],
    echo: [0.23, 0.45, 2500],
    loud: -3,
  },
  river: {
    id: 'river',
    name: 'River',
    group: 'Water',
    about: 'A river running over stones.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 800, q: 0.6, vol: 0.5, drift: [0.15, 0.3] });
      k.noise({ f: 2500, q: 1, vol: 0.15, am: [7, 0.4], drift: [0.3, 0.6] });
    },
    spots: [{ every: [0.3, 1.2], play: bubble, spread: 0.7 }],
  },
  waterfall: {
    id: 'waterfall',
    name: 'Waterfall',
    group: 'Water',
    about: 'The roar of falling water.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 3000, type: 'lowpass', vol: 0.6, drift: [0.2, 0.15] });
      k.noise({ color: 'brown', f: 400, type: 'lowpass', vol: 0.5 });
    },
    loud: 3,
  },
  ocean: {
    id: 'ocean',
    name: 'Ocean',
    group: 'Water',
    about: 'Waves rolling in and drawing back, gulls now and then.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 1500, type: 'lowpass', vol: 0.6, am: [0.09, 0.85] });
      k.noise({ f: 3500, type: 'highpass', vol: 0.12, am: [0.09, 0.9] });
      k.noise({ color: 'brown', f: 200, type: 'lowpass', vol: 0.25 });
    },
    spots: [{ every: [8, 20], play: far(C('gull', 'idle', 0.5, [0.9, 1.2]), 3000) }],
    loud: 1,
  },
  underwater: {
    id: 'underwater',
    name: 'Underwater',
    group: 'Water',
    about: 'Muffled deep water: a low rush, bubbles and far-off calls.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 300, type: 'lowpass', vol: 0.5, drift: [0.1, 0.4] });
      k.tone({ f: 55, vol: 0.05, vib: [0.1, 0.05] });
    },
    spots: [
      { every: [0.5, 2], play: bubble, spread: 0.8 },
      { every: [12, 25], play: far(C('whale', 'idle', 0.4, [0.7, 1]), 900) },
    ],
  },
  sewer: {
    id: 'sewer',
    name: 'Sewer',
    group: 'Water',
    about: 'Flowing water in a tunnel, trickles, drips and a rat now and then.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 600, q: 0.7, vol: 0.4, drift: [0.1, 0.3] });
      k.noise({ f: 2500, q: 1.5, vol: 0.08, am: [6, 0.6] });
      k.tone({ f: 60, vol: 0.03 });
    },
    spots: [
      { every: [0.8, 2.5], play: P('drip', 0.8, [0.8, 1.2]), spread: 0.8 },
      { every: [10, 25], play: C('rodent', 'idle', 0.5) },
    ],
    echo: [0.2, 0.4, 2000],
  },
  // Places
  cave: {
    id: 'cave',
    name: 'Cave',
    group: 'Places',
    about: 'A deep, still cave: low air, echoing drips, a stone now and then.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 120, type: 'lowpass', vol: 0.4 });
      k.noise({ color: 'pink', f: 400, q: 2, vol: 0.12, sweep: [0.05, 150], drift: [0.05, 0.7] });
    },
    spots: [
      { every: [1, 4], play: P('drip', 0.8, [0.7, 1.2]), spread: 0.8 },
      { every: [15, 30], play: far(P('rockfall', 0.6)) },
    ],
    echo: [0.31, 0.5, 1800],
    loud: -2,
  },
  underground: {
    id: 'underground',
    name: 'Underground',
    group: 'Places',
    about: 'Deep underground: a low rumble, far-off machinery and groaning metal.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 90, type: 'lowpass', vol: 0.5, drift: [0.05, 0.4] });
      k.tone({ f: 50, wave: 'sawtooth', vol: 0.02, filter: ['lowpass', 200, 1] });
    },
    spots: [
      { every: [6, 14], play: far(clank, 800) },
      { every: [14, 30], play: any(P('metal-groan', 0.5), P('impact-distant', 0.6)) },
    ],
    echo: [0.35, 0.45, 1200],
  },
  stairwell: {
    id: 'stairwell',
    name: 'Stairwell',
    group: 'Places',
    about: 'A hollow concrete stairwell: air, a hum, doors and steps far above.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 250, q: 2, vol: 0.3, drift: [0.06, 0.4] });
      k.tone({ f: 60, vol: 0.02 });
    },
    spots: [
      { every: [10, 22], play: far(P('door-close', 0.5), 1500) },
      { every: [12, 26], play: P('footsteps-above', 0.5) },
    ],
    echo: [0.27, 0.55, 2000],
    loud: -2,
  },
  forest: {
    id: 'forest',
    name: 'Forest (day)',
    group: 'Nature',
    about: 'Leaves in the breeze, birdsong, a woodpecker, a crow far off.',
    bed: (k) => {
      k.noise({ f: 2500, type: 'highpass', vol: 0.08, drift: [0.1, 0.9] });
      k.noise({ color: 'pink', f: 500, q: 0.8, vol: 0.2, drift: [0.07, 0.7] });
    },
    spots: [
      { every: [1.5, 5], play: C('songbird', 'idle', 0.8, [0.8, 1.3]), spread: 0.9 },
      { every: [8, 18], play: any(C('dove', 'idle', 0.6), far(C('crow', 'idle', 0.5), 2500), woodpecker), spread: 0.8 },
    ],
  },
  'forest-night': {
    id: 'forest-night',
    name: 'Forest (night)',
    group: 'Nature',
    about: 'Crickets, an owl, a twig snapping, a wolf far away.',
    bed: (k) => {
      for (const [f, r] of [
        [4300, 28],
        [4700, 31],
        [3900, 25],
      ] as const)
        k.tone({ f, vol: 0.02, am: [r, 1], pan: k.r(-0.7, 0.7) });
      k.noise({ color: 'pink', f: 400, q: 0.8, vol: 0.12, drift: [0.05, 0.6] });
    },
    spots: [
      { every: [6, 14], play: C('owl', 'idle', 0.6), spread: 0.8 },
      { every: [10, 20], play: twig, spread: 0.9 },
      { every: [25, 50], play: far(C('wolf', 'idle', 0.5), 1500) },
    ],
  },
  jungle: {
    id: 'jungle',
    name: 'Jungle',
    group: 'Nature',
    about: 'Thick insect song, parrots, monkeys, frogs, and something big far off.',
    bed: (k) => {
      k.noise({ f: 5000, q: 4, vol: 0.15, am: [60, 0.6], drift: [0.1, 0.6] });
      k.noise({ f: 3800, q: 6, vol: 0.08, am: [45, 0.8], drift: [0.07, 0.8] });
      k.noise({ color: 'pink', f: 600, q: 0.8, vol: 0.15, drift: [0.06, 0.5] });
    },
    spots: [
      { every: [2, 6], play: any(C('songbird', 'idle', 0.7, [0.6, 0.9]), C('parrot', 'idle', 0.5)), spread: 0.9 },
      { every: [6, 14], play: any(far(C('monkey', 'idle', 0.6), 2500), C('frog', 'idle', 0.6)), spread: 0.8 },
      { every: [30, 60], play: far(C('big-cat', 'idle', 0.5), 900) },
    ],
  },
  swamp: {
    id: 'swamp',
    name: 'Swamp',
    group: 'Nature',
    about: 'Frogs croaking, insects, slow water and a mosquito.',
    bed: (k) => {
      k.noise({ f: 3000, q: 3, vol: 0.08, am: [35, 0.6], drift: [0.08, 0.7] });
      k.noise({ color: 'brown', f: 300, type: 'lowpass', vol: 0.2, drift: [0.05, 0.5] });
    },
    spots: [
      { every: [0.6, 2.5], play: C('frog', 'idle', 0.6, [0.7, 1.5]), spread: 0.9 },
      { every: [5, 12], play: bubble },
      { every: [12, 25], play: C('wasp', 'idle', 0.3, [1.8, 2]) },
    ],
  },
  insects: {
    id: 'insects',
    name: 'Insects (crickets and cicadas)',
    group: 'Nature',
    about: 'A chorus of crickets and the buzz of cicadas.',
    bed: (k) => {
      k.noise({ f: 5500, q: 5, vol: 0.12, am: [70, 0.7], drift: [0.05, 0.8] });
      k.tone({ f: 4400, vol: 0.02, am: [30, 1], pan: -0.4 });
      k.tone({ f: 4100, vol: 0.02, am: [26, 1], pan: 0.4 });
    },
    spots: [{ every: [1, 3], play: C('cricket', 'idle', 0.6, [0.9, 1.1]), spread: 0.9 }],
    loud: -2,
  },
  prehistoric: {
    id: 'prehistoric',
    name: 'Prehistoric wilderness',
    group: 'Nature',
    about: 'Warm wind, insects, and dinosaurs calling across the valley.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 450, q: 0.8, vol: 0.3, sweep: [0.06, 150], drift: [0.06, 0.6] });
      k.noise({ f: 4500, q: 4, vol: 0.05, am: [55, 0.7], drift: [0.08, 0.8] });
    },
    spots: [
      { every: [8, 16], play: any(far(C('hadrosaur', 'idle', 0.6), 1500), far(C('pterosaur', 'idle', 0.5), 2500)), spread: 0.9 },
      { every: [16, 30], play: any(far(C('sauropod', 'idle', 0.7), 600), far(C('theropod', 'alert', 0.5), 800)), spread: 0.8 },
      { every: [4, 9], play: C('raptor', 'idle', 0.3, [1.4, 1.7]), spread: 0.9 },
    ],
  },
  temple: {
    id: 'temple',
    name: 'Ancient temple',
    group: 'Places',
    about: 'Wind moaning through old stone, a deep drone, drips and distant grinding.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 300, q: 3, vol: 0.25, sweep: [0.05, 100], drift: [0.05, 0.7] });
      k.tone({ f: 73.4, vol: 0.03, vib: [0.2, 0.004] });
      k.tone({ f: 110, vol: 0.015, vib: [0.15, 0.004] });
    },
    spots: [
      { every: [3, 8], play: P('drip', 0.6, [0.7, 1]), spread: 0.8 },
      { every: [15, 30], play: any(far(stoneGrind, 900), chimes) },
    ],
    echo: [0.33, 0.5, 2000],
  },
  // Machines
  'machinery-hum': {
    id: 'machinery-hum',
    name: 'Machinery hum',
    group: 'Machines',
    about: 'A steady, deep machine hum.',
    bed: (k) => {
      k.tone({ f: 50, wave: 'sawtooth', vol: 0.12, filter: ['lowpass', 300, 1] });
      k.tone({ f: 100, vol: 0.05 });
      k.tone({ f: 150, vol: 0.02, am: [0.3, 0.3] });
      k.noise({ color: 'pink', f: 200, q: 1, vol: 0.2 });
    },
  },
  ventilation: {
    id: 'ventilation',
    name: 'Ventilation',
    group: 'Machines',
    about: 'Air rushing through ducts, a fan turning, a rattle now and then.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 900, q: 0.5, vol: 0.4 });
      k.noise({ color: 'brown', f: 300, type: 'lowpass', vol: 0.3, am: [12, 0.25] });
      k.tone({ f: 96, vol: 0.02 });
    },
    spots: [{ every: [12, 25], play: P('pipe-rattle', 0.3) }],
  },
  'electrical-hum': {
    id: 'electrical-hum',
    name: 'Electrical buzz',
    group: 'Machines',
    about: 'Mains hum and a buzzing transformer, with the odd spark.',
    bed: (k) => {
      k.tone({ f: 60, wave: 'sawtooth', vol: 0.06, filter: ['bandpass', 240, 2] });
      k.tone({ f: 120, wave: 'square', vol: 0.03, filter: ['bandpass', 1200, 3], am: [0.2, 0.3] });
      k.tone({ f: 180, vol: 0.02 });
    },
    spots: [{ every: [12, 30], play: any(P('fuse-spark', 0.4), fluorescentFlicker) }],
    loud: -2,
  },
  generator: {
    id: 'generator',
    name: 'Generator',
    group: 'Machines',
    about: 'A diesel generator chugging away.',
    bed: (k) => {
      k.engine(28, 0.4, undefined, 0.01);
      k.noise({ color: 'brown', f: 150, type: 'lowpass', vol: 0.3 });
    },
  },
  factory: {
    id: 'factory',
    name: 'Industrial machinery',
    group: 'Machines',
    about: 'A factory floor: rumbling, conveyors rattling, pistons slamming in rhythm.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 200, type: 'lowpass', vol: 0.4 });
      k.noise({ f: 2500, q: 2, vol: 0.08, am: [8, 0.8] });
      k.tone({ f: 55, wave: 'sawtooth', vol: 0.05, filter: ['lowpass', 250, 1] });
    },
    spots: [
      { every: [1.15, 1.25], play: piston, spread: 0.3 },
      { every: [5, 11], play: clank, spread: 0.8 },
      { every: [15, 30], play: P('steam-burst', 0.4) },
    ],
    echo: [0.25, 0.35, 2000],
    loud: 2,
  },
  'alarm-distant': {
    id: 'alarm-distant',
    name: 'Distant alarm',
    group: 'Machines',
    about: 'An alarm whooping somewhere down the corridors.',
    bed: (k) => k.noise({ color: 'brown', f: 200, type: 'lowpass', vol: 0.2 }),
    spots: [{ every: [1, 1], play: far(P('alarm', 0.6), 1500) }],
    echo: [0.3, 0.4, 1500],
  },
  elevator: {
    id: 'elevator',
    name: 'Elevator ride',
    group: 'Machines',
    about: 'An elevator car moving: motor hum, cable rattle, air in the shaft.',
    bed: (k) => {
      k.engine(40, 0.15, undefined, 0.01);
      k.noise({ color: 'pink', f: 500, q: 1, vol: 0.25, drift: [0.2, 0.3] });
      k.noise({ f: 2000, q: 3, vol: 0.05, am: [9, 0.7] });
    },
    spots: [{ every: [3, 7], play: (fx, t) => fx.click(t, fx.r(800, 1500), 0.3, 0.02, 2) }],
  },
  'computer-room': {
    id: 'computer-room',
    name: 'Computer room',
    group: 'Machines',
    about: 'Racks of computers: fans, a hum, chattering data, beeps.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 1200, q: 0.6, vol: 0.25 });
      k.tone({ f: 120, vol: 0.02 });
      k.tone({ f: 7000, vol: 0.004 });
    },
    spots: [{ every: [3, 8], play: any(P('computer-chatter', 0.6), P('terminal-beep', 0.5)), spread: 0.8 }],
  },
  pipes: {
    id: 'pipes',
    name: 'Pipes',
    group: 'Machines',
    about: 'Pipes hissing, knocking and rattling, steam now and then.',
    bed: (k) => {
      k.noise({ f: 3500, type: 'highpass', vol: 0.06, drift: [0.1, 0.7] });
      k.noise({ color: 'brown', f: 150, type: 'lowpass', vol: 0.2 });
    },
    spots: [
      { every: [6, 14], play: any(P('pipe-knock', 0.6), P('pipe-rattle', 0.5)), spread: 0.8 },
      { every: [15, 30], play: P('steam-burst', 0.5) },
      { every: [2, 6], play: P('drip', 0.4), spread: 0.8 },
    ],
    echo: [0.2, 0.35, 2500],
  },
  creaking: {
    id: 'creaking',
    name: 'Creaking structures',
    group: 'Places',
    about: 'An old structure groaning in the wind: creaks, settling, a hull straining.',
    bed: (k) => k.noise({ color: 'pink', f: 350, q: 1, vol: 0.25, sweep: [0.06, 120], drift: [0.06, 0.7] }),
    spots: [
      { every: [3, 8], play: any(P('creak-floor', 0.8), P('tree-creak', 0.6)), spread: 0.8 },
      { every: [12, 25], play: any(P('metal-groan', 0.6), P('building-settle', 0.6)) },
    ],
  },
  // Towns and vehicles
  city: {
    id: 'city',
    name: 'City (distant traffic)',
    group: 'Places',
    about: 'A city far off: traffic rumble, horns, a siren, voices.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 500, type: 'lowpass', vol: 0.4, drift: [0.05, 0.4] });
      k.noise({ f: 1500, q: 0.5, vol: 0.06, drift: [0.08, 0.6] });
    },
    spots: [
      { every: [6, 14], play: far(horn, 1500), spread: 0.9 },
      { every: [25, 50], play: far(sirenFar, 1500) },
      { every: [15, 30], play: far(P('crowd', 0.5), 1500) },
      { every: [20, 40], play: far(C('dog', 'alert', 0.4), 1500) },
    ],
  },
  vehicle: {
    id: 'vehicle',
    name: 'Vehicle interior',
    group: 'Places',
    about: 'Riding in a vehicle: engine drone, road noise, rattles.',
    bed: (k) => {
      k.engine(30, 0.25, undefined, 0.02);
      k.noise({ color: 'brown', f: 250, type: 'lowpass', vol: 0.5, drift: [0.3, 0.3] });
      k.noise({ f: 3000, q: 2, vol: 0.04, am: [11, 0.8], drift: [0.4, 0.9] });
    },
    spots: [{ every: [2, 6], play: (fx, t) => fx.thud(t, 70, 40, 0.12, 0.5) }],
    loud: 1,
  },
  spacecraft: {
    id: 'spacecraft',
    name: 'Spacecraft',
    group: 'Sci-fi',
    about: 'Inside a spacecraft: engine hum, air recyclers, systems beeping.',
    bed: (k) => {
      k.tone({ f: 55, wave: 'sawtooth', vol: 0.06, filter: ['lowpass', 220, 1] });
      k.tone({ f: 110, vol: 0.03, vib: [0.1, 0.003] });
      k.noise({ color: 'pink', f: 600, q: 0.6, vol: 0.25, drift: [0.05, 0.3] });
      k.noise({ f: 4000, q: 2, vol: 0.02 });
    },
    spots: [
      { every: [4, 10], play: any(P('terminal-beep', 0.4), P('computer-chatter', 0.4)), spread: 0.8 },
      { every: [20, 40], play: any(P('pa-chime', 0.4), P('door-slide-open', 0.3)) },
    ],
  },
  alien: {
    id: 'alien',
    name: 'Alien world',
    group: 'Sci-fi',
    about: 'Strange air: warbling tones, pulses, odd calls.',
    bed: (k) => {
      k.tone({ f: 82, vol: 0.05, am: [0.4, 0.6] });
      k.tone({ f: 123, vol: 0.03, vib: [0.13, 0.05] });
      k.noise({ color: 'pink', f: 900, q: 6, vol: 0.12, sweep: [0.07, 500], drift: [0.05, 0.8] });
    },
    spots: [
      { every: [3, 8], play: alienWarble, spread: 0.9 },
      { every: [8, 18], play: C('alien', 'idle', 0.5, [0.7, 1.2]), spread: 0.9 },
    ],
  },
  // Horror
  haunted: {
    id: 'haunted',
    name: 'Haunted house',
    group: 'Horror',
    about: 'A low drone, creaking floors, whispers, a door, a lonely music box.',
    bed: (k) => {
      k.tone({ f: 55, wave: 'sawtooth', vol: 0.04, filter: ['lowpass', 300, 2] });
      k.tone({ f: 58.3, wave: 'sawtooth', vol: 0.03, filter: ['lowpass', 300, 2] });
      k.noise({ color: 'pink', f: 400, q: 1.5, vol: 0.12, drift: [0.05, 0.8] });
    },
    spots: [
      { every: [5, 12], play: any(P('creak-floor', 0.8), P('door-creak', 0.6)), spread: 0.9 },
      { every: [15, 30], play: any(P('whispers', 0.7), P('knock', 0.5)), spread: 0.9 },
      { every: [40, 80], play: far(P('music-box', 0.5), 3000) },
    ],
    echo: [0.29, 0.4, 2500],
  },
  hospital: {
    id: 'hospital',
    name: 'Abandoned hospital',
    group: 'Horror',
    about: 'Flickering lights buzzing, a monitor beeping somewhere, a trolley wheel, drips.',
    bed: (k) => {
      k.tone({ f: 120, wave: 'sawtooth', vol: 0.04, filter: ['bandpass', 2400, 3], am: [0.5, 0.4] });
      k.tone({ f: 60, vol: 0.03 });
      k.noise({ color: 'brown', f: 200, type: 'lowpass', vol: 0.15 });
    },
    spots: [
      { every: [8, 16], play: far(monitorBeep, 2500) },
      { every: [10, 20], play: any(fluorescentFlicker, P('drip', 0.6), (fx, t) => creak(fx, t, 0.6, 700, 0.03)), spread: 0.8 },
      { every: [20, 40], play: far(P('door-slam', 0.4), 1200) },
    ],
    echo: [0.25, 0.45, 2500],
  },
  'horror-drone': {
    id: 'horror-drone',
    name: 'Unsettling drone',
    group: 'Horror',
    about: 'A dark, slowly shifting drone that never settles.',
    bed: (k) => {
      for (const f of [41.2, 43.7, 61.7, 82.4]) {
        const o = k.tone({ f, wave: 'sawtooth', vol: 0.04, filter: ['lowpass', 400, 2] });
        k.wander(o.frequency, 0.05, f * 0.01);
      }
      k.noise({ color: 'pink', f: 700, q: 5, vol: 0.1, sweep: [0.04, 400], drift: [0.03, 0.9] });
    },
    spots: [{ every: [15, 30], play: P('drone-swell', 0.6) }],
    loud: -1,
  },
  'radio-static': {
    id: 'radio-static',
    name: 'Radio static',
    group: 'Horror',
    about: 'A radio between stations: static, whistles, a voice breaking through.',
    bed: (k) => {
      k.noise({ f: 2500, q: 0.5, vol: 0.35, am: [7, 0.3], drift: [0.3, 0.7] });
      const o = k.tone({ f: 1500, vol: 0.02, vib: [0.4, 0.3] });
      k.wander(o.frequency, 0.2, 400);
    },
    spots: [{ every: [8, 18], play: any(P('transmission', 0.6), P('radio-interference', 0.6)) }],
    loud: -2,
  },
  // Fire
  fire: {
    id: 'fire',
    name: 'Fire (campfire)',
    group: 'Fire',
    about: 'A crackling fire: a soft roar, pops and snaps.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 600, type: 'lowpass', vol: 0.3, drift: [0.4, 0.5] });
      k.noise({ f: 1500, q: 0.8, vol: 0.06, drift: [0.7, 0.8] });
    },
    spots: [
      { every: [0.1, 0.4], play: crackles(0.15), spread: 0.4 },
      { every: [1.5, 5], play: pop, spread: 0.4 },
    ],
  },
  lava: {
    id: 'lava',
    name: 'Lava',
    group: 'Fire',
    about: 'A deep rumble, molten rock bubbling and hissing.',
    bed: (k) => {
      k.noise({ color: 'brown', f: 150, type: 'lowpass', vol: 0.5, drift: [0.1, 0.4] });
      k.noise({ f: 3000, type: 'highpass', vol: 0.04, drift: [0.2, 0.8] });
    },
    spots: [
      { every: [0.6, 2], play: lavaBubble, spread: 0.7 },
      { every: [8, 16], play: P('steam-burst', 0.3) },
    ],
    loud: 1,
  },
  harbour: {
    id: 'harbour',
    name: 'Harbour',
    group: 'Water',
    about: 'Water lapping at a quay, ropes creaking, gulls and a bell buoy.',
    bed: (k) => {
      k.noise({ color: 'pink', f: 900, type: 'lowpass', vol: 0.35, am: [0.25, 0.6] });
      k.noise({ color: 'brown', f: 200, type: 'lowpass', vol: 0.2 });
    },
    spots: [
      { every: [5, 12], play: any(C('gull', 'idle', 0.5), (fx, t) => creak(fx, t, 0.8, 200, 0.04)), spread: 0.9 },
      { every: [15, 30], play: far(shipBell, 2000) },
    ],
  },
};

/** Every ambience: id, name, group and what it sounds like. */
export const AMBIENCE_PRESETS: readonly { id: string; name: string; group: string; about: string }[] = Object.entries(AMBIENCES).map(([id, a]) => ({
  id,
  name: a.name,
  group: a.group,
  about: a.about,
}));

/** The loudness (dB) an ambience is trimmed to. */
export const ambienceTarget = (id: string): number => AMBIENCE_LOUDNESS + (AMBIENCES[id]?.loud ?? 0);

export interface AmbienceHandle extends LoopHandle {
  /** Schedule the spots of the next couple of seconds (call it every frame or so). */
  tick(): void;
  /** Schedule spots up to a time (seconds on the audio clock). */
  schedule(until: number): void;
}

/**
 * Start an ambience (AMBIENCE_PRESETS) into `dest`. It fades in and runs until
 * stopped; call tick() regularly for its spots. Unknown ids return null.
 */
export function startAmbience(
  ctx: BaseAudioContext,
  dest: AudioNode,
  id: string,
  opts: { gain?: number; fade?: number; rng?: Rand; spots?: boolean } = {},
): AmbienceHandle | null {
  const a = AMBIENCES[id];
  if (!a) return null;
  const rng = opts.rng ?? Math.random;
  const k = new LoopKit(ctx, dest, rng);
  a.bed(k);
  // The spots go in through their own bus (with an echo, if the place has one).
  const spots = ctx.createGain();
  spots.connect(k.mix);
  if (a.echo) {
    const [time, fb, hz] = a.echo;
    const d = ctx.createDelay(2);
    d.delayTime.value = time;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.value = fb;
    spots.connect(d).connect(lp).connect(g).connect(d);
    lp.connect(k.mix);
  }
  const loop = k.begin(dbGain(SOUND_LEVELS.ambience[id] ?? 0) * (opts.gain ?? 1), opts.fade ?? 1.5);
  const fx = new Fx(ctx, spots, rng);
  const next = (a.spots ?? []).map((s) => ctx.currentTime + fx.r(0, s.every[1]));
  let stopped = false;
  const schedule = (until: number) => {
    if (stopped || opts.spots === false) return;
    (a.spots ?? []).forEach((s, i) => {
      while (next[i] < until) {
        const pan = fx.r(-1, 1) * (s.spread ?? 0.5);
        s.play(fx.bus(0, 1, pan), Math.max(ctx.currentTime, next[i]));
        next[i] += fx.r(s.every[0], s.every[1]);
      }
    });
  };
  schedule(ctx.currentTime + 2);
  return {
    setGain: loop.setGain,
    stop: (fade = 1) => {
      stopped = true;
      loop.stop(fade);
    },
    tick: () => schedule(ctx.currentTime + 2),
    schedule,
  };
}
