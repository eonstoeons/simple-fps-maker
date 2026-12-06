/**
 * Music theory for the generator: keys, scales and modes, chords written as
 * Roman numerals ('i', 'bVI', 'V7', 'iv°'), and voice leading (moving each
 * chord note as little as possible to the next chord).
 */
import type { ScaleId } from './types';

/** Semitone steps of each scale, from the key note. */
export const SCALES: Record<ScaleId, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  'phrygian-dominant': [0, 1, 4, 5, 7, 8, 10],
  'pentatonic-major': [0, 2, 4, 7, 9],
  'pentatonic-minor': [0, 3, 5, 7, 10],
  'whole-tone': [0, 2, 4, 6, 8, 10],
};

export const SCALE_NAMES: Record<ScaleId, string> = {
  major: 'Major',
  minor: 'Minor',
  dorian: 'Dorian',
  phrygian: 'Phrygian',
  lydian: 'Lydian',
  mixolydian: 'Mixolydian',
  locrian: 'Locrian',
  'harmonic-minor': 'Harmonic minor',
  'phrygian-dominant': 'Phrygian dominant',
  'pentatonic-major': 'Major pentatonic',
  'pentatonic-minor': 'Minor pentatonic',
  'whole-tone': 'Whole tone',
};

/** Is the scale's home chord major or minor? (Picks which chord progressions fit.) */
export function scaleTonality(scale: ScaleId): 'major' | 'minor' {
  return SCALES[scale].includes(4) && scale !== 'phrygian-dominant' ? 'major' : 'minor';
}

const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** 'C#' → 1, 'Bb' → 10. Unknown → null. */
export function parseKey(name: string | undefined): number | null {
  if (!name) return null;
  const m = /^\s*([A-Ga-g])([#b♯♭]?)/.exec(name);
  if (!m) return null;
  let pc = NOTE_PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc++;
  if (m[2] === 'b' || m[2] === '♭') pc--;
  return (pc + 12) % 12;
}

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** A chord: its root (semitones from the key) and its notes (semitones from the root). */
export interface Chord {
  symbol: string;
  root: number;
  tones: number[];
}

const NUMERALS = ['VII', 'III', 'VI', 'IV', 'II', 'V', 'I'];
const NUMERAL_STEP: Record<string, number> = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };

/**
 * Read a Roman-numeral chord. Upper case is major, lower case minor; 'b'/'#'
 * before it shifts the root; after it: '°' (or 'o') diminished, '+' augmented,
 * '5' power chord, 'sus2', 'sus4', '7', 'maj7', 'add9', 'b9' (an added flat
 * ninth, for horror).
 */
export function parseChord(symbol: string): Chord {
  let s = symbol.trim();
  let shift = 0;
  while (s[0] === 'b' || s[0] === '#') {
    shift += s[0] === 'b' ? -1 : 1;
    s = s.slice(1);
  }
  let numeral = '';
  for (const n of NUMERALS) {
    if (s.toUpperCase().startsWith(n)) {
      numeral = s.slice(0, n.length);
      s = s.slice(n.length);
      break;
    }
  }
  if (!numeral) return { symbol, root: 0, tones: [0, 4, 7] };
  const minor = numeral === numeral.toLowerCase();
  const root = (NUMERAL_STEP[numeral.toUpperCase()] + shift + 12) % 12;
  let tones = minor ? [0, 3, 7] : [0, 4, 7];
  const has = (t: string) => s.includes(t);
  if (has('°') || /^o/.test(s)) tones = [0, 3, 6];
  if (has('+')) tones = [0, 4, 8];
  if (s.startsWith('5')) tones = [0, 7];
  if (has('sus2')) tones = [0, 2, 7];
  if (has('sus4')) tones = [0, 5, 7];
  if (has('maj7')) tones = [...tones, 11];
  else if (has('7')) tones = [...tones, tones[1] === 3 && tones[2] === 6 ? 9 : 10];
  if (has('add9')) tones = [...tones, 14];
  if (has('b9')) tones = [...tones, 13];
  return { symbol, root, tones };
}

/** The chord's pitch classes, given the key (0 = C). */
export function chordPcs(chord: Chord, key: number): number[] {
  return chord.tones.map((t) => (key + chord.root + t) % 12);
}

/** Scale notes as pitch classes in the key. */
export function scalePcs(scale: ScaleId, key: number): number[] {
  return SCALES[scale].map((s) => (key + s) % 12);
}

/** All MIDI notes from lo to hi whose pitch class is in `pcs`. */
export function notesInRange(pcs: readonly number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) out.push(m);
  return out;
}

/** The MIDI note with pitch class `pc` nearest to `near`. */
export function nearestPc(pc: number, near: number): number {
  const base = near - ((((near - pc) % 12) + 12) % 12);
  return near - base > 6 ? base + 12 : base;
}

/**
 * Voice a chord near the previous voicing: each candidate is a stack of chord
 * notes inside [lo, hi]; the one that moves the voices least wins.
 */
export function voiceLead(pcs: readonly number[], prev: readonly number[] | null, count: number, lo: number, hi: number): number[] {
  const unique = [...new Set(pcs)];
  const pool = notesInRange(unique, lo, hi);
  if (pool.length === 0) return [lo];
  const candidates: number[][] = [];
  for (let start = 0; start < pool.length; start++) {
    // A close stack upward from pool[start], cycling through the chord notes.
    const v: number[] = [];
    let i = start;
    while (v.length < count && i < pool.length) {
      v.push(pool[i]);
      i++;
    }
    if (v.length < count) continue;
    // Every chord note should appear when there is room for it.
    const seen = new Set(v.map((m) => m % 12));
    if (seen.size < Math.min(unique.length, count)) continue;
    candidates.push(v);
    // A spread version: the second voice up an octave (open voicing).
    if (count >= 3 && v[1] + 12 <= hi) {
      const open = [v[0], ...v.slice(2), v[1] + 12].sort((a, b) => a - b);
      candidates.push(open);
    }
  }
  if (candidates.length === 0) return pool.slice(0, count);
  const centre = (lo + hi) / 2;
  let best = candidates[0];
  let bestCost = Infinity;
  for (const c of candidates) {
    let cost = 0;
    if (prev && prev.length === c.length) for (let i = 0; i < c.length; i++) cost += Math.abs(c[i] - prev[i]);
    else cost += Math.abs(c[0] + c[c.length - 1] - 2 * centre) * 0.5;
    // Keep away from the edges of the range.
    const mid = (c[0] + c[c.length - 1]) / 2;
    cost += Math.abs(mid - centre) * 0.25;
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  return best;
}
