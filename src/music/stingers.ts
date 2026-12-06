/**
 * Stingers: short one-shots (2 to 6 seconds) for game moments, in the key and
 * tempo of a recipe and with its genre's instruments. Not looped: they ring
 * out and fade.
 */
import { compose } from './composer';
import { renderScoreGen, runSync, pickRate } from './render';
import { scaleTonality } from './theory';
import { DRUM } from './synth';
import type { GenreId, InstrumentId, MusicChoice, MusicRecipe, MusicTrack, NoteEvent, Score, ScorePart } from './types';
import { GENRE_DEFS } from './styles';

export type StingerId = 'victory' | 'death' | 'secret' | 'item' | 'boss' | 'level-start' | 'danger';

export const STINGERS: readonly MusicChoice<StingerId>[] = [
  { id: 'victory', name: 'Victory', description: 'A short fanfare: a pickup, a lift through the flat-seven chord, a big held major chord.' },
  { id: 'death', name: 'Death / game over', description: 'A low hit and a falling chromatic line onto a dark, clashing minor chord.' },
  { id: 'secret', name: 'Secret found', description: 'A rising sparkle of bells into a bright, dreamy chord.' },
  { id: 'item', name: 'Key / item get', description: 'A quick bright arpeggio and a chime.' },
  { id: 'boss', name: 'Boss appears', description: 'Heavy drums speeding up, clashing low brass and a build into a huge hit.' },
  { id: 'level-start', name: 'Level start', description: 'A build-up into a hit and a two-note call.' },
  { id: 'danger', name: 'Danger / ambush', description: 'Stabbing strings, a snare build and a sudden hit.' },
];

interface Flavour {
  lead: InstrumentId;
  chords: InstrumentId;
  kit: InstrumentId;
  bass: InstrumentId;
  sparkle: InstrumentId;
}

const FLAVOURS: Record<GenreId, Flavour> = {
  horror: { lead: 'strings', chords: 'pad-dark', kit: 'kit-horror', bass: 'bass-sub', sparkle: 'music-box' },
  industrial: { lead: 'lead-saw', chords: 'pad-dark', kit: 'kit-industrial', bass: 'bass-dist', sparkle: 'bell' },
  action: { lead: 'guitar-lead', chords: 'guitar', kit: 'kit-rock', bass: 'bass-pluck', sparkle: 'bell' },
  military: { lead: 'brass', chords: 'strings', kit: 'kit-orchestral', bass: 'bass-synth', sparkle: 'bell' },
  scifi: { lead: 'lead-saw', chords: 'pad-glass', kit: 'kit-electro', bass: 'bass-synth', sparkle: 'bell' },
  retro: { lead: 'lead-square', chords: 'pad-warm', kit: 'kit-tracker', bass: 'bass-pulse', sparkle: 'arp-square' },
  fantasy: { lead: 'brass', chords: 'strings', kit: 'kit-folk', bass: 'bass-pluck', sparkle: 'harp' },
  survival: { lead: 'strings', chords: 'pad-dark', kit: 'kit-horror', bass: 'bass-sub', sparkle: 'keys' },
  menu: { lead: 'brass', chords: 'pad-warm', kit: 'kit-orchestral', bass: 'bass-sub', sparkle: 'bell' },
};

const DEFAULT_RECIPE: MusicRecipe = { v: 1, name: 'Stinger', seed: 1, mood: 'heroic', genre: 'military', intensity: 0.6, key: 'C', tempo: 120 };

type N = [t: number, d: number, p: number, v?: number, a?: number];

interface Sketch {
  beats: number;
  tail: number;
  parts: { id: string; inst: InstrumentId; gain: number; pan?: number; rev?: number; notes: N[]; chordRoots?: boolean }[];
}

/** Write a stinger. r = the key note near middle C; minor/major from the recipe where it matters. */
function sketch(id: StingerId, r: number, minor: boolean, f: Flavour): Sketch {
  const third = minor ? 3 : 4;
  const chord = (t: number, d: number, root: number, tones: number[], v = 0.7): N[] => tones.map((x) => [t, d, root + x, v] as N);
  const kit = (hits: [number, number, number?][]): N[] => hits.map(([t, p, v]) => [t, 0.25, p, v ?? 0.85]);
  /** Short, accented (stabs). */
  const stab = (ns: N[]): N[] => ns.map(([t, d, p, v]) => [t, d, p, v, 1]);
  switch (id) {
    case 'victory':
      return {
        beats: 6,
        tail: 1.6,
        parts: [
          {
            id: 'lead',
            inst: f.lead,
            gain: 0.5,
            notes: [
              [0, 0.3, r + 7, 0.75],
              [1 / 3, 0.3, r + 7, 0.8],
              [2 / 3, 0.3, r + 7, 0.85],
              [1, 1.4, r + 12, 0.95],
              [2.5, 0.45, r + 10, 0.85],
              [3, 3, r + 12, 1],
            ],
          },
          {
            id: 'harmony',
            inst: f.lead,
            gain: 0.32,
            pan: -0.3,
            notes: [
              [1, 1.4, r + 7, 0.8],
              [2.5, 0.45, r + 5, 0.75],
              [3, 3, r + 4, 0.85],
            ],
          },
          {
            id: 'chords',
            inst: f.chords,
            gain: 0.4,
            chordRoots: true,
            notes: [...chord(1, 1.5, r - 12, [0, 4, 7]), ...chord(2.5, 0.5, r - 14, [0, 4, 7]), ...chord(3, 3, r - 12, [0, 4, 7, 12])],
          },
          {
            id: 'bass',
            inst: f.bass,
            gain: 0.45,
            notes: [
              [1, 1.5, r - 24, 0.9],
              [2.5, 0.5, r - 26, 0.8],
              [3, 3, r - 24, 0.95],
            ],
          },
          {
            id: 'drums',
            inst: f.kit,
            gain: 0.75,
            notes: kit([
              [0, DRUM.snare, 0.55],
              [1 / 3, DRUM.snare, 0.65],
              [2 / 3, DRUM.snare, 0.75],
              [1, DRUM.kick, 1],
              [1, DRUM.crash, 0.8],
              [2.5, DRUM.snare, 0.8],
              [3, DRUM.kick, 1],
              [3, DRUM.crash, 1],
              [3, DRUM.boom, 0.7],
            ]),
          },
          {
            id: 'sparkle',
            inst: f.sparkle,
            gain: 0.3,
            pan: 0.35,
            notes: [
              [3, 0.25, r + 12, 0.6],
              [3.25, 0.25, r + 16, 0.65],
              [3.5, 0.25, r + 19, 0.7],
              [3.75, 2, r + 24, 0.75],
            ],
          },
        ],
      };
    case 'death':
      return {
        beats: 6.5,
        tail: 1.8,
        parts: [
          { id: 'hit', inst: 'impact', gain: 0.55, notes: [[0, 1, 0, 0.9]] },
          {
            id: 'lead',
            inst: f.lead === 'guitar-lead' || f.lead === 'lead-square' ? f.lead : 'strings',
            gain: 0.5,
            notes: [
              [0, 1, r + 7, 0.85],
              [1, 1, r + 6, 0.8],
              [2, 1, r + 5, 0.75],
              [3, 0.75, r + 3, 0.75],
              [3.75, 2.75, r, 0.8],
            ],
          },
          {
            id: 'chords',
            inst: f.chords === 'guitar' ? 'pad-dark' : f.chords,
            gain: 0.42,
            notes: [...chord(0, 2, r - 12, [0, 3, 7]), ...chord(2, 1.75, r - 16, [0, 4, 7]), ...chord(3.75, 2.75, r - 12, [0, 3, 7, 13])],
          },
          { id: 'choir', inst: 'choir', gain: 0.25, notes: chord(3.75, 2.75, r, [0, 1]) },
          {
            id: 'bass',
            inst: f.bass,
            gain: 0.45,
            notes: [
              [0, 2, r - 24, 0.9],
              [2, 1.75, r - 28, 0.8],
              [3.75, 2.75, r - 24, 0.9],
            ],
          },
          {
            id: 'drums',
            inst: f.kit,
            gain: 0.6,
            notes: kit([
              [0, DRUM.boom, 1],
              [3.75, DRUM.boom, 0.7],
            ]),
          },
        ],
      };
    case 'secret':
      return {
        beats: 4.5,
        tail: 1.6,
        parts: [
          {
            id: 'sparkle',
            inst: f.sparkle === 'keys' ? 'bell' : f.sparkle,
            gain: 0.45,
            pan: 0.2,
            notes: [0, 4, 7, 11, 12, 16, 18, 19].map((x, i) => [i * 0.25, i === 7 ? 2.5 : 0.3, r + 12 + x, 0.55 + i * 0.05] as N),
          },
          { id: 'swell', inst: 'swell', gain: 0.3, notes: [[0, 2, 0, 0.6]] },
          { id: 'pad', inst: 'pad-glass', gain: 0.4, notes: chord(2, 2.5, r - 12, [0, 4, 7, 11, 18], 0.65) },
          { id: 'bass', inst: 'bass-sub', gain: 0.35, notes: [[2, 2.5, r - 24, 0.8]] },
        ],
      };
    case 'item':
      return {
        beats: 2.5,
        tail: 1.3,
        parts: [
          {
            id: 'sparkle',
            inst: f.sparkle === 'music-box' || f.sparkle === 'keys' ? 'bell' : f.sparkle,
            gain: 0.45,
            notes: [
              [0, 0.17, r + 12, 0.7],
              [1 / 6, 0.17, r + 12 + third, 0.75],
              [2 / 6, 0.17, r + 19, 0.8],
              [3 / 6, 2, r + 24, 0.9],
            ],
          },
          { id: 'chime', inst: 'bell', gain: 0.3, pan: 0.3, notes: [[0.5, 2, r + 31, 0.6]] },
          { id: 'chords', inst: f.chords === 'guitar' ? 'pad-warm' : f.chords, gain: 0.35, notes: chord(0.5, 2, r - 12, [0, third, 7, 12], 0.6) },
          { id: 'drums', inst: f.kit, gain: 0.5, notes: kit([[0.5, DRUM.tambourine, 0.7]]) },
        ],
      };
    case 'boss':
      return {
        beats: 6.5,
        tail: 2,
        parts: [
          {
            id: 'hits',
            inst: 'impact',
            gain: 0.5,
            notes: [
              [0, 1, 0, 0.8],
              [4.5, 1, 0, 1],
            ],
          },
          {
            id: 'drums',
            inst: f.kit === 'kit-tracker' || f.kit === 'kit-electro' ? f.kit : 'kit-horror',
            gain: 0.75,
            notes: kit([
              [0, DRUM.boom, 1],
              [1.5, DRUM.boom, 0.75],
              [3, DRUM.boom, 0.8],
              [3.75, DRUM.boom, 0.85],
              [4.125, DRUM.tomLow, 0.8],
              [4.25, DRUM.boom, 0.9],
              [4.5, DRUM.boom, 1],
              [4.5, DRUM.crash, 1],
            ]),
          },
          {
            id: 'brass',
            inst: f.lead === 'lead-square' ? 'lead-square' : 'brass',
            gain: 0.45,
            notes: [
              ...stab(chord(0, 0.6, r - 12, [0, 6], 0.75)),
              ...stab(chord(1.5, 0.6, r - 12, [0, 6], 0.85)),
              ...stab(chord(3, 0.6, r - 12, [0, 6], 0.95)),
              ...chord(4.5, 2, r - 12, [0, 3, 7, 13], 1),
            ],
          },
          { id: 'choir', inst: 'choir', gain: 0.3, notes: chord(0, 4.5, r, [0, 1], 0.6) },
          { id: 'riser', inst: 'riser', gain: 0.35, notes: [[1.5, 3, 0, 0.8]] },
          {
            id: 'bass',
            inst: f.bass,
            gain: 0.45,
            notes: [
              [0, 1.4, r - 24, 0.9],
              [1.5, 1.4, r - 24, 0.9],
              [3, 1.4, r - 24, 0.95],
              [4.5, 2, r - 24, 1],
            ],
          },
        ],
      };
    case 'level-start':
      return {
        beats: 4.5,
        tail: 1.5,
        parts: [
          { id: 'riser', inst: 'riser', gain: 0.35, notes: [[0, 2, 0, 0.7]] },
          { id: 'hit', inst: 'impact', gain: 0.45, notes: [[2, 1, 0, 0.85]] },
          {
            id: 'lead',
            inst: f.lead,
            gain: 0.5,
            notes: [
              [2, 0.45, r + 7, 0.85],
              [2.5, 2, r + 12, 0.95],
            ],
          },
          { id: 'chords', inst: f.chords, gain: 0.4, chordRoots: true, notes: chord(2, 2.5, r - 12, [0, third, 7, 12], 0.75) },
          { id: 'bass', inst: f.bass, gain: 0.45, notes: [[2, 2.5, r - 24, 0.9]] },
          {
            id: 'drums',
            inst: f.kit,
            gain: 0.7,
            notes: kit([
              [2, DRUM.kick, 1],
              [2, DRUM.crash, 0.9],
            ]),
          },
        ],
      };
    case 'danger':
      return {
        beats: 4.5,
        tail: 1.3,
        parts: [
          {
            id: 'stabs',
            inst: 'strings',
            gain: 0.45,
            notes: [0, 0.25, 0.5, 0.75].flatMap((t, i) => stab(chord(t, 0.2, r, [0, 1, 6], 0.6 + i * 0.12))),
          },
          { id: 'riser', inst: 'riser', gain: 0.35, notes: [[1, 2, 0, 0.75]] },
          {
            id: 'hit',
            inst: f.lead === 'lead-square' ? 'lead-square' : 'brass',
            gain: 0.45,
            notes: stab(chord(3, 0.5, r - 12, [0, 1, 6], 1)),
          },
          { id: 'boom', inst: 'impact', gain: 0.5, notes: [[3, 1, 0, 1]] },
          {
            id: 'drums',
            inst: f.kit,
            gain: 0.7,
            notes: kit([
              [0, DRUM.boom, 0.9],
              [1, DRUM.boom, 0.8],
              ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [2 + i * 0.125, DRUM.snare, 0.35 + i * 0.08] as [number, number, number]),
              [3, DRUM.crash, 1],
              [3, DRUM.kick, 1],
            ]),
          },
          { id: 'bass', inst: f.bass, gain: 0.45, notes: [[3, 1.5, r - 24, 1]] },
        ],
      };
  }
}

/**
 * Render a stinger in the key and tempo of `recipe` (and with its genre's
 * instruments). Without a recipe: C major, 120 bpm, orchestral.
 */
export function renderStinger(id: StingerId, recipe?: MusicRecipe, opts: { sampleRate?: number } = {}): MusicTrack {
  const base = compose(recipe ?? DEFAULT_RECIPE);
  const genre = (recipe?.genre && GENRE_DEFS[recipe.genre] ? recipe.genre : DEFAULT_RECIPE.genre) as GenreId;
  const f = FLAVOURS[genre];
  // Keep the stinger 2 … 6 s long: halve or double the tempo if needed (it still fits the beat).
  let bpm = base.bpm;
  while (bpm < 84) bpm *= 2;
  while (bpm > 168) bpm /= 2;
  let r = 60 + base.key;
  if (r > 66) r -= 12;
  const minor = scaleTonality(base.scale) === 'minor';
  const sk = sketch(STINGERS.some((s) => s.id === id) ? id : 'victory', r, minor, f);
  const parts: ScorePart[] = sk.parts.map((p) => {
    let notes: NoteEvent[] = p.notes.map(([t, d, pitch, v, a]) => ({ t, d, p: pitch, v: v ?? 0.8, a }));
    // A synth guitar plays power chords: one note per chord is enough.
    if (p.inst === 'guitar' && p.chordRoots) {
      const seen = new Set<number>();
      notes = notes.filter((n) => (seen.has(n.t) ? false : (seen.add(n.t), true))).map((n) => ({ ...n, p: n.p + 12, x: [7, 12] }));
    }
    return { id: p.id, role: 'lead', inst: p.inst, layers: [true, true, true], pan: p.pan ?? 0, gain: p.gain, rev: p.rev ?? 0.45, dly: 0, notes };
  });
  const g = GENRE_DEFS[genre];
  const seconds = Math.min(6, Math.max(2, (sk.beats * 60) / bpm + sk.tail));
  const score: Score = {
    bpm,
    beatsPerBar: 4,
    bars: Math.ceil(sk.beats / 4),
    key: base.key,
    scale: base.scale,
    form: 'A',
    chords: [],
    parts,
    reverb: { size: g.reverb.size, mix: g.reverb.mix * 0.85, damp: g.reverb.damp, rt60: Math.min(3, g.reverb.rt60) },
    delay: null,
    fullLevel: 2,
  };
  return runSync(renderScoreGen(score, { sampleRate: pickRate(opts.sampleRate), level: -1, loop: false, targetDb: -16, seconds, fadeOut: 0.4 }));
}
