/**
 * The moods and genres: what each one means musically (scales, chord
 * progressions, tempo, instruments, drum style), and the honest one-line
 * descriptions shown to creators.
 */
import type { GenreId, InstrumentId, MoodId, PartRole, ScaleId } from './types';

export interface MoodDef {
  id: MoodId;
  name: string;
  description: string;
  /** 0 calm … 1 energetic: pushes tempo and busyness. */
  energy: number;
  scales: ScaleId[];
  /** Four-chord progressions (Roman numerals), for major-type and minor-type scales. */
  prog: { major: string[][]; minor: string[][] };
  /** The chord that leads back to the top of the loop. */
  turn: { major: string; minor: string };
  /** Extra chord colours (semitones above the root) and how often to add one. */
  color: number[];
  colorProb: number;
  /** 0 … 1: clusters, a dissonant drone voice, creepy detuning. */
  dissonance: number;
  /** Melody busyness multiplier. */
  density: number;
  /** Melody register shift in semitones. */
  register: number;
}

export const MOOD_DEFS: Record<MoodId, MoodDef> = {
  dread: {
    id: 'dread',
    name: 'Dread',
    description: 'Slow and heavy. Low drones, Phrygian and Locrian minor, a flat second that never resolves.',
    energy: 0.1,
    scales: ['phrygian', 'locrian', 'minor', 'harmonic-minor'],
    prog: {
      minor: [
        ['i', 'bII', 'i', 'bII'],
        ['i', 'bVI', 'bII', 'i'],
        ['i', 'iv', 'bII', 'i'],
        ['i', 'i', 'bvi', 'bII'],
        ['i', '#iv°', 'i', 'bII'],
      ],
      major: [['I', 'bII', 'I', 'bII']],
    },
    turn: { minor: 'bII', major: 'bII' },
    color: [13, 1],
    colorProb: 0.45,
    dissonance: 0.85,
    density: 0.6,
    register: -3,
  },
  tense: {
    id: 'tense',
    name: 'Tense',
    description: 'Something is about to happen. Minor keys, a steady pulse underneath, unresolved chords.',
    energy: 0.5,
    scales: ['minor', 'harmonic-minor', 'phrygian'],
    prog: {
      minor: [
        ['i', 'bVI', 'i', 'V'],
        ['i', 'i', 'bVI', 'bVII'],
        ['i', 'iv', 'bVI', 'V'],
        ['i', 'bII', 'bVI', 'V'],
        ['i', 'bVII', 'bVI', 'V'],
      ],
      major: [['I', 'bVI', 'I', 'bVII']],
    },
    turn: { minor: 'V', major: 'bVII' },
    color: [14],
    colorProb: 0.2,
    dissonance: 0.4,
    density: 0.9,
    register: 0,
  },
  eerie: {
    id: 'eerie',
    name: 'Eerie',
    description: 'Unsettling rather than scary: chords that slide to strange neighbours, thin bells, slightly out-of-tune music box.',
    energy: 0.2,
    scales: ['harmonic-minor', 'locrian', 'minor', 'whole-tone'],
    prog: {
      minor: [
        ['i', 'iii', 'bvi', 'i'],
        ['i', 'bII', '#iv°', 'i'],
        ['i', 'bvi', 'iii', 'bII'],
        ['i', 'VI', 'i', 'bVI'],
      ],
      major: [
        ['I+', 'II+', 'I+', 'bVII+'],
        ['I', 'II', 'I', 'bVI+'],
      ],
    },
    turn: { minor: '#iv°', major: 'bVI+' },
    color: [13, 6],
    colorProb: 0.35,
    dissonance: 0.7,
    density: 0.6,
    register: 4,
  },
  sad: {
    id: 'sad',
    name: 'Sad',
    description: 'Slow minor chords that sigh downward, a simple lonely tune.',
    energy: 0.2,
    scales: ['minor', 'dorian'],
    prog: {
      minor: [
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'iv', 'bVII', 'bIII'],
        ['i', 'bVI', 'iv', 'V'],
        ['i', 'v', 'bVI', 'iv'],
        ['i', 'bIII', 'iv', 'bVI'],
      ],
      major: [
        ['I', 'vi', 'IV', 'iv'],
        ['I', 'iii', 'vi', 'IV'],
      ],
    },
    turn: { minor: 'bVII', major: 'iv' },
    color: [14, 10],
    colorProb: 0.4,
    dissonance: 0.1,
    density: 0.7,
    register: -2,
  },
  calm: {
    id: 'calm',
    name: 'Calm',
    description: 'Gentle and open: major sevenths, soft pads, nothing urgent.',
    energy: 0.15,
    scales: ['major', 'lydian', 'pentatonic-major', 'dorian'],
    prog: {
      major: [
        ['Imaj7', 'IVmaj7', 'Imaj7', 'IVmaj7'],
        ['I', 'vi', 'IV', 'V'],
        ['I', 'iii', 'IV', 'I'],
        ['Iadd9', 'V', 'vi', 'IV'],
        ['I', 'II', 'I', 'II'],
      ],
      minor: [
        ['i7', 'IV', 'i7', 'IV'],
        ['i7', 'iv7', 'bVIImaj7', 'bIIImaj7'],
      ],
    },
    turn: { major: 'Vsus4', minor: 'bVII' },
    color: [14, 11],
    colorProb: 0.5,
    dissonance: 0,
    density: 0.6,
    register: 0,
  },
  heroic: {
    id: 'heroic',
    name: 'Heroic',
    description: 'Bold and forward: Mixolydian and Dorian chord moves, horn-like melodies, a strong beat.',
    energy: 0.65,
    scales: ['mixolydian', 'major', 'dorian', 'minor'],
    prog: {
      major: [
        ['I', 'bVII', 'IV', 'I'],
        ['I', 'V', 'vi', 'IV'],
        ['I', 'bVI', 'bVII', 'I'],
        ['I', 'IV', 'bVII', 'IV'],
      ],
      minor: [
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'bVII', 'bVI', 'bVII'],
        ['i', 'IV', 'bVI', 'bVII'],
      ],
    },
    turn: { major: 'bVII', minor: 'bVII' },
    color: [14],
    colorProb: 0.15,
    dissonance: 0,
    density: 1,
    register: 2,
  },
  driving: {
    id: 'driving',
    name: 'Driving',
    description: 'Keeps you moving: straight eighth-note bass, a solid backbeat, minor rock chord loops.',
    energy: 0.75,
    scales: ['minor', 'dorian', 'phrygian', 'pentatonic-minor'],
    prog: {
      minor: [
        ['i', 'bVII', 'bVI', 'bVII'],
        ['i', 'i', 'bVI', 'bVII'],
        ['i', 'bIII', 'bVII', 'iv'],
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'iv', 'i', 'bVII'],
      ],
      major: [
        ['I', 'bVII', 'IV', 'I'],
        ['I', 'V', 'IV', 'V'],
      ],
    },
    turn: { minor: 'bVII', major: 'V' },
    color: [],
    colorProb: 0,
    dissonance: 0.2,
    density: 1,
    register: 0,
  },
  frantic: {
    id: 'frantic',
    name: 'Frantic',
    description: 'Fast and on edge: Phrygian half-steps, quick chord changes, busy drums.',
    energy: 1,
    scales: ['phrygian', 'harmonic-minor', 'minor', 'phrygian-dominant'],
    prog: {
      minor: [
        ['i', 'bII', 'i', 'bII'],
        ['i', 'bVI', 'bII', 'V'],
        ['i', 'bvii', 'bVI', 'V'],
        ['i', 'iv', 'bII', 'V'],
      ],
      major: [['I', 'bII', 'I', 'bII']],
    },
    turn: { minor: 'V', major: 'bII' },
    color: [13],
    colorProb: 0.2,
    dissonance: 0.5,
    density: 1.15,
    register: 0,
  },
  mysterious: {
    id: 'mysterious',
    name: 'Mysterious',
    description: 'Curious, not threatening: Dorian and Lydian colours, a question in every phrase.',
    energy: 0.35,
    scales: ['dorian', 'harmonic-minor', 'lydian', 'minor'],
    prog: {
      minor: [
        ['i', 'IV', 'i', 'IV'],
        ['i', 'bVII', 'IV', 'i'],
        ['i', 'bIII', 'IV', 'i'],
        ['i', 'bVI', 'bII', 'i'],
      ],
      major: [
        ['I', 'II', 'I', 'II'],
        ['Imaj7', 'II', 'vii', 'II'],
        ['I', 'II', 'iii', 'II'],
      ],
    },
    turn: { minor: 'bVII', major: 'II' },
    color: [14],
    colorProb: 0.45,
    dissonance: 0.2,
    density: 0.8,
    register: 2,
  },
  triumphant: {
    id: 'triumphant',
    name: 'Triumphant',
    description: 'Victory: bright major chords, the flat-six to flat-seven to one lift, big drums.',
    energy: 0.6,
    scales: ['major', 'mixolydian', 'lydian'],
    prog: {
      major: [
        ['I', 'IV', 'V', 'I'],
        ['I', 'bVI', 'bVII', 'I'],
        ['I', 'V', 'vi', 'IV'],
        ['IV', 'V', 'I', 'I'],
        ['I', 'iii', 'IV', 'V'],
      ],
      minor: [
        ['i', 'bVI', 'bVII', 'I'],
        ['i', 'bIII', 'bVII', 'I'],
      ],
    },
    turn: { major: 'V', minor: 'bVII' },
    color: [14],
    colorProb: 0.2,
    dissonance: 0,
    density: 1,
    register: 3,
  },
};

/** Which generator writes a part. */
export type GenKind = 'pad' | 'drone' | 'bass' | 'melody' | 'arp' | 'pulse' | 'guitar' | 'drums' | 'timpani' | 'fx';

export interface PartPlan {
  id: string;
  role: PartRole;
  gen: GenKind;
  inst: InstrumentId;
  /** Which layers: letters b(ase), t(ension), c(ombat). */
  layers: string;
  pan: number;
  /** How loud the part is while it plays, relative to the others (1 = the drums in a full mix). */
  gain: number;
  rev: number;
  dly: number;
  opt?: Record<string, number | string | boolean>;
}

export type DrumStyleId = 'rock' | 'metal' | 'electro' | 'tracker' | 'industrial' | 'march' | 'horror' | 'survival' | 'folk' | 'epic' | 'soft';

export interface GenreDef {
  id: GenreId;
  name: string;
  description: string;
  tempo: [number, number];
  /** Chance of 3/4 time. */
  waltz: number;
  bars: number;
  /** Bars per chord. */
  hr: number;
  keys: string[];
  scales: ScaleId[];
  swing: number;
  /** Timing looseness, seconds. */
  human: number;
  reverb: { size: number; rt60: number; damp: number; mix: number };
  delay: { beats: number; fb: number; mix: number } | null;
  parts: PartPlan[];
}

const P = (
  id: string,
  role: PartRole,
  gen: GenKind,
  inst: InstrumentId,
  layers: string,
  gain: number,
  pan = 0,
  rev = 0.3,
  dly = 0,
  opt?: PartPlan['opt'],
): PartPlan => ({ id, role, gen, inst, layers, gain, pan, rev, dly, opt });

export const GENRE_DEFS: Record<GenreId, GenreDef> = {
  horror: {
    id: 'horror',
    name: 'Horror ambient',
    description:
      'Drones, dark pads, a synth choir and a detuned music box; heartbeat and taiko-style hits when things get bad. Synthesis does this style very well.',
    tempo: [60, 84],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'C#', 'D', 'Eb', 'E', 'F'],
    scales: ['phrygian', 'locrian', 'harmonic-minor', 'minor'],
    swing: 0,
    human: 0.02,
    reverb: { size: 0.95, rt60: 5, damp: 0.7, mix: 0.55 },
    delay: { beats: 0.75, fb: 0.35, mix: 0.15 },
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.55, 0, 0.4, 0, { dissonant: true }),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.5, 0, 0.6, 0, { lo: 48, hi: 67, voices: 3 }),
      P('musicbox', 'melody', 'melody', 'music-box', 'bt', 0.45, 0.25, 0.7, 0.35, { lo: 72, hi: 89, sparse: true, density: 0.35, detune: 0.14 }),
      P('wind', 'fx', 'fx', 'wind', 'btc', 0.2, 0, 0.3, 0, { kind: 'wind' }),
      P('choir', 'pad', 'pad', 'choir', 'tc', 0.4, 0, 0.6, 0, { lo: 55, hi: 74, voices: 3 }),
      P('resonator', 'fx', 'fx', 'resonator', 'tc', 0.25, -0.3, 0.6, 0, { kind: 'resonator' }),
      P('heart', 'perc', 'drums', 'kit-horror', 't', 0.6, 0, 0.3, 0, { style: 'horror', kind: 'perc' }),
      P('ostinato', 'pulse', 'pulse', 'strings', 'tc', 0.45, -0.15, 0.35, 0, { lo: 43, hi: 55, grid: 0.5, pattern: 'straight', notes: 'root5' }),
      P('drums', 'drums', 'drums', 'kit-horror', 'c', 0.9, 0, 0.35, 0, { style: 'horror', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.5, 0, 0, 0, { style: 'roots' }),
      P('lead', 'lead', 'melody', 'strings', 'c', 0.55, 0.1, 0.5, 0, { lo: 62, hi: 81, density: 0.45, legato: 1 }),
      P('swells', 'fx', 'fx', 'swell', 'c', 0.35, 0, 0.5, 0, { kind: 'swells' }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.6, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  industrial: {
    id: 'industrial',
    name: 'Dark industrial',
    description:
      'Machine rhythms: distorted bass, clanking metal percussion, hiss and grinding pads. Synthesis does this well; it will not sound like a real band.',
    tempo: [100, 132],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'F#', 'G'],
    scales: ['phrygian', 'minor', 'locrian', 'harmonic-minor'],
    swing: 0.1,
    human: 0.004,
    reverb: { size: 0.7, rt60: 2.4, damp: 0.6, mix: 0.32 },
    delay: { beats: 0.75, fb: 0.4, mix: 0.18 },
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.4, 0, 0.3, 0),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.4, 0, 0.5, 0, { lo: 50, hi: 69, voices: 3 }),
      P('hiss', 'fx', 'fx', 'wind', 'btc', 0.15, 0, 0.2, 0, { kind: 'wind', pitch: 84 }),
      P('clank', 'perc', 'drums', 'kit-industrial', 'b', 0.4, 0, 0.7, 0.3, { style: 'industrial', kind: 'sparse' }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 'tc', 0.5, 0, 0.1, 0, { lo: 36, hi: 48, grid: 0.25, pattern: '332', notes: 'root' }),
      P('perc', 'perc', 'drums', 'kit-industrial', 't', 0.6, 0, 0.3, 0, { style: 'industrial', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-industrial', 'c', 1, 0, 0.28, 0, { style: 'industrial', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-dist', 'c', 0.65, 0, 0.05, 0, { style: 'synco' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.55, 0.15, 0.3, 0.3, { lo: 60, hi: 79, density: 0.45 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.35, 0, 0.4, 0, { kind: 'risers' }),
    ],
  },
  action: {
    id: 'action',
    name: 'Action rock / metal',
    description:
      'Power-chord chugs, a driving rock kit and a screaming lead, all synthesised. It reads as "metal" in a game, but the guitars are clearly synth guitars, not a real band.',
    tempo: [124, 172],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['E', 'D', 'C#', 'C', 'F#', 'A'],
    scales: ['minor', 'phrygian', 'dorian', 'harmonic-minor', 'mixolydian', 'pentatonic-minor'],
    swing: 0,
    human: 0.006,
    reverb: { size: 0.45, rt60: 1.5, damp: 0.5, mix: 0.2 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.1 },
    parts: [
      P('pad', 'pad', 'pad', 'strings', 'btc', 0.25, 0, 0.4, 0, { lo: 52, hi: 72, voices: 3 }),
      P('clean', 'arp', 'arp', 'harp', 'bt', 0.5, 0.2, 0.35, 0.25, { lo: 52, hi: 76, rate: 0.5, pattern: 'updown' }),
      P('chugL', 'pulse', 'guitar', 'guitar', 't', 0.45, -0.7, 0.12, 0, { mode: 'chug' }),
      P('chugR', 'pulse', 'guitar', 'guitar', 't', 0.45, 0.7, 0.12, 0, { mode: 'chug' }),
      P('perc', 'perc', 'drums', 'kit-rock', 't', 0.55, 0, 0.2, 0, { style: 'rock', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-rock', 'c', 1, 0, 0.18, 0, { style: 'rock', kind: 'main' }),
      P('gtrL', 'pulse', 'guitar', 'guitar', 'c', 0.5, -0.75, 0.12, 0, { mode: 'full' }),
      P('gtrR', 'pulse', 'guitar', 'guitar', 'c', 0.5, 0.75, 0.12, 0, { mode: 'full' }),
      P('bass', 'bass', 'bass', 'bass-pluck', 'c', 0.6, 0, 0, 0, { style: 'pulse8' }),
      P('lead', 'lead', 'melody', 'guitar-lead', 'c', 0.7, 0.05, 0.3, 0.22, { lo: 59, hi: 81, density: 0.55, bends: true }),
    ],
  },
  military: {
    id: 'military',
    name: 'Military march',
    description: "Snare-drum marches, timpani, synth strings and FM brass. Sounds like a 90s game soundtrack's idea of an orchestra, not a real one.",
    tempo: [96, 124],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'Bb'],
    scales: ['minor', 'dorian', 'major', 'mixolydian', 'harmonic-minor'],
    swing: 0,
    human: 0.01,
    reverb: { size: 0.85, rt60: 2.6, damp: 0.55, mix: 0.36 },
    delay: null,
    parts: [
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.45, 0, 0.5, 0, { lo: 50, hi: 74, voices: 4 }),
      P('fife', 'melody', 'melody', 'flute', 'bt', 0.5, 0.3, 0.45, 0, { lo: 67, hi: 88, density: 0.4 }),
      P('horns', 'pad', 'pad', 'brass', 'tc', 0.35, -0.2, 0.5, 0, { lo: 46, hi: 64, voices: 3 }),
      P('snare', 'perc', 'drums', 'kit-orchestral', 't', 0.55, 0, 0.35, 0, { style: 'march', kind: 'perc' }),
      P('timpani', 'perc', 'timpani', 'timpani', 'tc', 0.6, -0.1, 0.4, 0),
      P('ostinato', 'pulse', 'pulse', 'strings', 'tc', 0.4, 0.2, 0.3, 0, { lo: 50, hi: 62, grid: 0.5, pattern: 'march', notes: 'root5' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.9, 0, 0.35, 0, { style: 'march', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-synth', 'c', 0.5, 0, 0.1, 0, { style: 'march' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.7, 0, 0.45, 0, { lo: 58, hi: 79, density: 0.5 }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.5, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  scifi: {
    id: 'scifi',
    name: 'Sci-fi synth',
    description: 'Glassy pads, bubbling arpeggios, deep sub bass and electronic drums. Synthesis is at home here.',
    tempo: [92, 128],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
    scales: ['minor', 'dorian', 'lydian', 'phrygian', 'mixolydian', 'major'],
    swing: 0,
    human: 0.003,
    reverb: { size: 0.8, rt60: 3.2, damp: 0.4, mix: 0.4 },
    delay: { beats: 0.75, fb: 0.45, mix: 0.24 },
    parts: [
      P('pad', 'pad', 'pad', 'pad-glass', 'btc', 0.45, 0, 0.6, 0, { lo: 52, hi: 74, voices: 4 }),
      P('arp', 'arp', 'arp', 'arp-pluck', 'btc', 0.4, -0.25, 0.3, 0.45, { lo: 57, hi: 81, rate: 0.5, pattern: 'up' }),
      P('bells', 'melody', 'melody', 'bell', 'bt', 0.4, 0.35, 0.6, 0.3, { lo: 72, hi: 91, sparse: true, density: 0.35 }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 't', 0.5, 0, 0.1, 0.1, { lo: 36, hi: 48, grid: 0.5, pattern: 'straight', notes: 'root' }),
      P('perc', 'perc', 'drums', 'kit-electro', 't', 0.5, 0, 0.25, 0, { style: 'electro', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-electro', 'c', 1, 0, 0.22, 0, { style: 'electro', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-synth', 'c', 0.65, 0, 0.05, 0, { style: 'synco' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.65, 0.1, 0.35, 0.35, { lo: 62, hi: 82, density: 0.5 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  retro: {
    id: 'retro',
    name: 'Retro 90s FPS (tracker)',
    description:
      "Like a 90s shooter's tracker module: square and pulse waves, chip arpeggios, crunchy 8-bit drums, a chuggy synth guitar. Synthesis nails this style.",
    tempo: [118, 160],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['E', 'D', 'C', 'A', 'G', 'F#'],
    scales: ['minor', 'phrygian', 'dorian', 'pentatonic-minor', 'harmonic-minor', 'mixolydian'],
    swing: 0,
    human: 0.002,
    reverb: { size: 0.35, rt60: 1, damp: 0.5, mix: 0.16 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.12 },
    parts: [
      P('pad', 'pad', 'pad', 'pad-warm', 'btc', 0.3, 0, 0.35, 0, { lo: 52, hi: 72, voices: 3 }),
      P('chip', 'arp', 'arp', 'arp-square', 'btc', 0.4, 0.3, 0.2, 0.2, { lo: 60, hi: 84, rate: 0.25, pattern: 'up', chip: true }),
      P('softbass', 'bass', 'bass', 'bass-pulse', 'bt', 0.5, 0, 0, 0, { style: 'roots' }),
      P('perc', 'perc', 'drums', 'kit-tracker', 't', 0.55, 0, 0.12, 0, { style: 'tracker', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-tracker', 'c', 1, 0, 0.12, 0, { style: 'tracker', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-pulse', 'c', 0.7, 0, 0, 0, { style: 'octave' }),
      P('guitar', 'pulse', 'guitar', 'guitar', 'c', 0.45, -0.4, 0.1, 0, { mode: 'full' }),
      P('lead', 'lead', 'melody', 'lead-square', 'c', 0.75, 0.15, 0.2, 0.25, { lo: 62, hi: 84, density: 0.6 }),
    ],
  },
  fantasy: {
    id: 'fantasy',
    name: 'Fantasy / medieval',
    description:
      'Modal tunes over a drone, plucked harp and lute (Karplus-Strong strings), a breathy flute, frame drums and horns. Plucked strings sound convincing; the flute and horns are clearly synths.',
    tempo: [72, 116],
    waltz: 0.4,
    bars: 16,
    hr: 1,
    keys: ['D', 'E', 'G', 'A', 'C', 'F'],
    scales: ['dorian', 'mixolydian', 'minor', 'phrygian', 'major', 'pentatonic-minor'],
    swing: 0,
    human: 0.012,
    reverb: { size: 0.8, rt60: 2.5, damp: 0.55, mix: 0.36 },
    delay: null,
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.3, 0, 0.4, 0, { fifth: true }),
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.4, 0, 0.5, 0, { lo: 50, hi: 72, voices: 3 }),
      P('harp', 'arp', 'arp', 'harp', 'btc', 0.5, -0.25, 0.4, 0, { lo: 50, hi: 79, rate: 0.5, pattern: 'updown' }),
      P('flute', 'melody', 'melody', 'flute', 'bt', 0.55, 0.2, 0.45, 0, { lo: 67, hi: 88, density: 0.45 }),
      P('choir', 'pad', 'pad', 'choir', 'tc', 0.35, 0, 0.6, 0, { lo: 55, hi: 74, voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-folk', 'tc', 0.5, 0, 0.3, 0, { style: 'folk', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-folk', 'c', 0.85, 0, 0.3, 0, { style: 'folk', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-pluck', 'c', 0.55, 0, 0.1, 0, { style: 'march' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.65, -0.1, 0.45, 0, { lo: 58, hi: 79, density: 0.45 }),
    ],
  },
  survival: {
    id: 'survival',
    name: 'Survival tension',
    description: 'Sparse and cold: a low drone, wind, a lonely electric piano, ticking and a heartbeat. Synthesis suits this well.',
    tempo: [62, 96],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'G', 'A'],
    scales: ['minor', 'phrygian', 'dorian', 'locrian', 'harmonic-minor'],
    swing: 0,
    human: 0.015,
    reverb: { size: 0.9, rt60: 4.2, damp: 0.65, mix: 0.46 },
    delay: { beats: 1.5, fb: 0.4, mix: 0.18 },
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.5, 0, 0.4, 0),
      P('wind', 'fx', 'fx', 'wind', 'btc', 0.25, 0, 0.2, 0, { kind: 'wind' }),
      P('keys', 'melody', 'melody', 'keys', 'bt', 0.5, 0.2, 0.6, 0.35, { lo: 60, hi: 84, sparse: true, density: 0.3 }),
      P('pad', 'pad', 'pad', 'pad-dark', 'tc', 0.4, 0, 0.6, 0, { lo: 48, hi: 67, voices: 3 }),
      P('ticks', 'perc', 'drums', 'kit-horror', 'tc', 0.5, 0, 0.3, 0, { style: 'survival', kind: 'perc' }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 'tc', 0.45, 0, 0.15, 0, { lo: 33, hi: 45, grid: 0.5, pattern: 'straight', notes: 'root' }),
      P('drums', 'drums', 'drums', 'kit-horror', 'c', 0.9, 0, 0.3, 0, { style: 'horror', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.55, 0, 0, 0, { style: 'roots' }),
      P('lead', 'lead', 'melody', 'strings', 'c', 0.55, 0.1, 0.5, 0, { lo: 62, hi: 81, density: 0.4, legato: 1 }),
      P('risers', 'fx', 'fx', 'riser', 'c', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  menu: {
    id: 'menu',
    name: 'Menu / title',
    description: 'A theme for the title screen: warm pad, an electric-piano tune, a bell arpeggio, and a big drum-and-brass build for the top layer.',
    tempo: [70, 110],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'A', 'Bb'],
    scales: ['minor', 'dorian', 'major', 'lydian', 'mixolydian'],
    swing: 0,
    human: 0.01,
    reverb: { size: 0.85, rt60: 3.2, damp: 0.5, mix: 0.42 },
    delay: { beats: 0.75, fb: 0.35, mix: 0.18 },
    parts: [
      P('pad', 'pad', 'pad', 'pad-warm', 'btc', 0.45, 0, 0.6, 0, { lo: 50, hi: 72, voices: 4 }),
      P('theme', 'melody', 'melody', 'keys', 'bt', 0.6, 0.1, 0.5, 0.25, { lo: 60, hi: 84, density: 0.4 }),
      P('bells', 'arp', 'arp', 'bell', 'btc', 0.3, 0.35, 0.6, 0.3, { lo: 67, hi: 91, rate: 1, pattern: 'updown' }),
      P('bassline', 'bass', 'bass', 'bass-sub', 'btc', 0.45, 0, 0, 0, { style: 'roots' }),
      P('strings', 'pad', 'pad', 'strings', 'tc', 0.35, 0, 0.5, 0, { lo: 55, hi: 76, voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-electro', 't', 0.45, 0, 0.3, 0, { style: 'soft', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.85, 0, 0.4, 0, { style: 'epic', kind: 'main' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.7, 0, 0.45, 0, { lo: 58, hi: 79, density: 0.45 }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.45, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
};

/** Drum patterns: one string per drum per bar of 16 sixteenths (or 12 in 3/4). */
export interface Groove {
  [drum: number]: string;
}

export interface DrumStyle {
  main: Groove[];
  perc: Groove[];
  sparse?: Groove;
  /** Patterns for 3/4 time (12 steps), when the style has them. */
  main3?: Groove[];
  perc3?: Groove[];
  fill: 'toms' | 'snare' | 'tracker' | 'taiko' | 'march' | 'metal' | 'none';
  /** The accent at the start of a phrase (crash, or a boom). */
  crash: number;
}

// Pattern letters: X accent, x normal, - soft, g ghost, o open hat, r roll (two quick hits), . rest.
export const DRUM_STYLES: Record<DrumStyleId, DrumStyle> = {
  rock: {
    main: [
      { 36: 'x.....x.x.......', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.....x.x.x.....', 38: '....X.......X..g', 42: 'x.x.x.x.x.x.x.xo' },
      { 36: 'x.x...x.x.x...x.', 38: '....X..g....X...', 42: 'x-x-x-x-x-x-x-x-' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x...............' },
      { 42: 'x-x-x-x-x-x-x-x-', 36: 'x.......x.......', 41: '..............x.' },
    ],
    fill: 'toms',
    crash: 49,
  },
  metal: {
    main: [
      { 36: 'x.x.x.x.x.x.x.x.', 38: '....X.......X...', 51: 'x...x...x...x...' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '....X.......X...', 51: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [{ 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' }],
    fill: 'toms',
    crash: 49,
  },
  electro: {
    main: [
      { 36: 'x...x...x...x...', 39: '....X.......X...', 42: 'xgxgxgxgxgxgxgxg' },
      { 36: 'x..x..x...x..x..', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 46: '.....o.......o..' },
      { 36: 'x...x...x...x.x.', 39: '....X.......X...', 42: 'xgxoxgxgxgxoxgxg' },
    ],
    perc: [
      { 42: 'xgxgxgxgxgxgxgxg', 37: '...x......x.....' },
      { 70: 'x-x-x-x-x-x-x-x-', 36: 'x.......x.......', 42: '..x...x...x...x.' },
    ],
    fill: 'snare',
    crash: 49,
  },
  tracker: {
    main: [
      { 36: 'x.....x...x.....', 38: '....X.......X..x', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.....x.x.x...x.', 38: '....X.......X.gx', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.x...x.x.x...x.', 38: '....X..x....X...', 42: 'xxxxxxxxxxxxxxxx' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 42: 'x-x-x-x-x-x-x-x-', 36: 'x.....x...x.....' },
    ],
    fill: 'tracker',
    crash: 49,
  },
  industrial: {
    main: [
      { 36: 'x...x...x...x...', 38: '....X.......X...', 42: 'x-x-x-x-x-x-x-x-', 56: '..x.......x..x..' },
      { 36: 'x..x..x.x...x...', 39: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 56: '......x.......x.' },
      { 36: 'x.x.x...x.x.x...', 38: '....X.......X...', 42: 'xxxxxxxxxxxxxxxx', 56: '..x...x...x...x.' },
    ],
    perc: [
      { 42: 'x-x-x-x-x-x-x-x-', 56: '..x.......x.....', 39: '............x...' },
      { 42: 'xgxgxgxgxgxgxgxg', 56: '......x.......x.', 36: 'x...............' },
    ],
    sparse: { 56: 'x...............' },
    fill: 'metal',
    crash: 49,
  },
  march: {
    main: [
      { 38: 'X.rxX.x.X.rxX.xx', 36: 'X.......x.......' },
      { 38: 'X.x.X.rxX.x.rrrr', 36: 'X.......x.......' },
    ],
    perc: [
      { 38: 'x...x.g.x...x.g.', 36: 'x.......x.......' },
      { 38: 'x.g.x.g.x.g.x.r.', 36: 'x...............' },
    ],
    fill: 'march',
    crash: 49,
  },
  horror: {
    main: [
      { 35: 'X.........x.....', 38: '........X.......', 41: '......x.....x...', 56: '..............x.' },
      { 35: 'X.....x...x.....', 38: '........X.......', 41: '..x.......x...x.', 42: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [
      { 33: 'x...............', 37: '....x.......x...' },
      { 33: 'x.......x.......', 37: '..x...x...x...x.' },
    ],
    fill: 'taiko',
    crash: 35,
  },
  survival: {
    main: [{ 35: 'X.........x.....', 38: '........X.......', 41: '......x.....x...' }],
    perc: [
      { 33: 'x...............', 37: 'x.x.x.x.x.x.x.x.' },
      { 33: 'x.......x.......', 37: '..x...x...x...x.' },
    ],
    fill: 'taiko',
    crash: 35,
  },
  folk: {
    main: [
      { 36: 'x..x..x.x.......', 38: '....x.......x...', 54: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x..x..x.x..x....', 38: '....x.......x.x.', 54: 'x-x-x-x-x-x-x-x-' },
    ],
    perc: [
      { 36: 'x.....x.........', 70: 'x-x-x-x-x-x-x-x-' },
      { 36: 'x.......x.......', 54: '..x...x...x...x.' },
    ],
    main3: [{ 36: 'x.......x...', 38: '....x.....x.', 54: 'x.x.x.x.x.x.' }],
    perc3: [{ 36: 'x...........', 70: 'x-x-x-x-x-x-' }],
    fill: 'toms',
    crash: 49,
  },
  epic: {
    main: [
      { 35: 'X.......x.x.....', 41: '....x.......x...', 38: '....x.......x...' },
      { 35: 'X.....x.x.....x.', 41: '..x.x...x...x.x.', 38: '....X.......X...' },
    ],
    perc: [{ 41: 'x.......x.......', 42: '..x...x...x...x.' }],
    fill: 'taiko',
    crash: 49,
  },
  soft: {
    main: [{ 36: 'x.......x.......', 37: '....x.......x...', 42: '..x...x...x...x.' }],
    perc: [
      { 42: '..x...x...x...x.', 70: 'x-x-x-x-x-x-x-x-' },
      { 70: 'x-x-x-x-x-x-x-x-', 37: '....x.......x...' },
    ],
    fill: 'snare',
    crash: 49,
  },
};
