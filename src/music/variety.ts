/**
 * VARY (owner, 2026-12-11: "genuine infinite procedural music variation using the same underlying system"): what a
 * recipe with `vary: 1` changes from tune to tune, on top of the melodies the seed already wrote. The mood and genre
 * still say what it is (their scales, chord vocabulary, tempo range, drum style and instrument families); the seed now
 * also writes its form, its chord progressions (new ones, walked from the mood's own chords), how fast the chords
 * change, its drum grooves and guitar riffs, which instrument of each family plays, and its arrangement (a breakdown, a
 * hook that comes in late). A recipe without `vary` composes exactly as before, so saved tunes sound the same.
 *
 * And so pressing New tune again does not come back to something close to a recent tune: a tune's fingerprint (its
 * form, chords, groove, opening melody, instruments and speed), how alike two are, and the recent ones remembered on
 * this computer (freshSeed tries seeds until one is unlike all of them).
 */
import { Rng } from "./rng";
import type { Groove } from "./styles";
import { DRUM } from "./synth";
import type {
  InstrumentId,
  MusicRecipe,
  NoteEvent,
  PartRole,
  Score,
  ScorePart,
} from "./types";

/** A form: one letter per 4-bar phrase, A B and C, at least two of them, never one letter all through. */
export function makeForm(rng: Rng, phrases: number): string {
  if (phrases <= 1) return "A";
  for (let tries = 0; tries < 24; tries++) {
    let f = "A";
    let used = 1;
    for (let i = 1; i < phrases; i++) {
      const roll = rng.next();
      if (roll < 0.34) f += f[i - 1];
      else if (used < 3 && roll < 0.74) f += "ABC"[used++];
      else f += "ABC"[rng.int(0, used - 1)];
    }
    if (new Set(f).size >= 2) return f;
  }
  return "A".repeat(phrases - 1) + "B";
}

/**
 * A new progression in a mood's own harmony: a walk along the moves its progressions make (which chord follows which,
 * the loop's return included), from one of their first chords. 2 to 8 chords.
 */
export function walkProgression(
  pool: readonly (readonly string[])[],
  rng: Rng,
): string[] {
  const next = new Map<string, string[]>();
  for (const p of pool)
    for (let i = 0; i < p.length; i++) {
      const list = next.get(p[i]) ?? [];
      list.push(p[(i + 1) % p.length]);
      next.set(p[i], list);
    }
  const starts = pool.map((p) => p[0]);
  const len = rng.weighted([2, 3, 4, 6, 8], [1, 1, 5, 1.5, 1.5]);
  for (let tries = 0; tries < 8; tries++) {
    const out = [rng.pick(starts)];
    while (out.length < len)
      out.push(rng.pick(next.get(out[out.length - 1]) ?? starts));
    if (new Set(out).size >= 2) return out;
  }
  return [...rng.pick(pool)];
}

const HATS = new Set<number>([
  DRUM.hat,
  DRUM.shaker,
  DRUM.ride,
  DRUM.tambourine,
  DRUM.rim,
  DRUM.pedalHat,
]);

/**
 * A groove of the genre's drum style, played another way: a few hits moved, added or left out (more when it is busier).
 * The kick and snare on the beat stay, so it is still the style's groove.
 */
export function mutateGroove(g: Groove, rng: Rng, intensity: number): Groove {
  const out: Groove = {};
  for (const key of Object.keys(g)) {
    const code = Number(key);
    const line = g[code].split("");
    const n = line.length;
    const hat = HATS.has(code);
    const edits = rng.int(0, 1 + Math.round(intensity * 3));
    for (let e = 0; e < edits; e++) {
      const k = rng.int(0, n - 1);
      if (k % 4 === 0 && !hat) continue;
      if (line[k] === ".")
        line[k] = code === DRUM.snare ? "g" : hat ? (k % 2 ? "-" : "x") : "x";
      else if (k % 2 === 1 || hat) line[k] = ".";
    }
    out[code] = line.join("");
  }
  return out;
}

/** A guitar riff of 16 steps in the composer's notation: x a palm-muted chug, O a ringing power chord, . a rest. */
export function makeRiff(rng: Rng, mode: string): string {
  for (let tries = 0; tries < 12; tries++) {
    const s: string[] = [];
    for (let k = 0; k < 16; k++) {
      if (mode === "chug")
        s.push(
          rng.chance(k % 4 === 0 ? 0.95 : k % 2 === 0 ? 0.7 : 0.45) ? "x" : ".",
        );
      else if (k === 0) s.push("O");
      else {
        const r = rng.next();
        s.push(k % 4 === 0 && r < 0.3 ? "O" : r < 0.55 ? "x" : ".");
      }
    }
    if (s.filter((ch) => ch !== ".").length >= 5) return s.join("");
  }
  return mode === "chug" ? "x.xxx.xxx.xxx.xx" : "O.....x.x.O.....";
}

/** Instruments that can take a part's place without leaving its family (a pad for a pad, a bass for a bass). */
const FAMILY: Partial<Record<InstrumentId, InstrumentId[]>> = {
  "pad-warm": ["pad-dark", "pad-glass", "strings", "choir", "organ"],
  "pad-dark": ["pad-warm", "choir", "strings", "organ"],
  "pad-glass": ["pad-warm", "bell", "strings", "choir"],
  strings: ["pad-warm", "choir", "brass", "organ"],
  choir: ["strings", "pad-dark", "organ"],
  organ: ["pad-dark", "strings", "choir"],
  drone: ["pad-dark", "organ", "choir"],
  keys: ["bell", "harp", "music-box", "arp-pluck"],
  bell: ["music-box", "keys", "harp", "pad-glass"],
  "music-box": ["bell", "harp", "keys"],
  harp: ["lute", "keys", "music-box"],
  lute: ["harp", "keys"],
  flute: ["lead-square", "strings", "bell"],
  brass: ["strings", "lead-saw", "choir"],
  "lead-saw": ["lead-square", "guitar-lead", "brass"],
  "lead-square": ["lead-saw", "arp-square", "flute"],
  "guitar-lead": ["lead-saw", "lead-square"],
  "bass-sub": ["bass-synth", "bass-pulse", "bass-pluck"],
  "bass-synth": ["bass-sub", "bass-dist", "bass-pulse", "bass-pluck"],
  "bass-pulse": ["bass-synth", "bass-sub", "bass-pluck"],
  "bass-dist": ["bass-synth", "bass-pulse"],
  "bass-pluck": ["bass-synth", "bass-sub"],
  "arp-pluck": ["arp-square", "bell", "keys"],
  "arp-square": ["arp-pluck", "lead-square"],
};

/** The instrument a part plays: its own, or about half the time another of its family. Drums and effects keep theirs. */
export function familyInstrument(inst: InstrumentId, rng: Rng): InstrumentId {
  const alts = FAMILY[inst];
  return alts?.length && rng.chance(0.5) ? rng.pick(alts) : inst;
}

/** The family an instrument belongs to (itself and those that may take its place), for the tests. */
export function familyOf(inst: InstrumentId): InstrumentId[] {
  return [inst, ...(FAMILY[inst] ?? [])];
}

const RHYTHM: readonly PartRole[] = ["drums", "perc", "bass", "pulse"];
const TUNE: readonly PartRole[] = ["lead", "melody"];

/**
 * The arrangement: with four phrases or more, sometimes a breakdown (one phrase after the first without the drums, bass
 * and pulse) and sometimes a late hook (the first phrase without the lead, the rest of the band setting it up). Never
 * every phrase of a part, so no part goes silent. Notes are taken out, none added.
 */
export function arrange(
  parts: ScorePart[],
  phrases: readonly { t: number }[],
  beatsPerPhrase: number,
  rng: Rng,
): string[] {
  const did: string[] = [];
  if (phrases.length < 4) return did;
  const cut = (roles: readonly PartRole[], from: number) => {
    for (const p of parts)
      if (roles.includes(p.role))
        p.notes = p.notes.filter(
          (n: NoteEvent) => n.t < from || n.t >= from + beatsPerPhrase,
        );
  };
  if (rng.chance(0.45)) {
    const k = rng.int(1, phrases.length - 2);
    cut(RHYTHM, phrases[k].t);
    did.push(`breakdown in phrase ${k + 1}`);
  }
  if (
    rng.chance(0.4) &&
    parts.some((p) => TUNE.includes(p.role)) &&
    parts.some((p) => !TUNE.includes(p.role))
  ) {
    cut(TUNE, phrases[0].t);
    did.push("the tune comes in on phrase 2");
  }
  return did;
}

// ---------------------------------------------------------------------------- fingerprints and history

/** What a tune is made of, compactly: enough to tell two tunes apart by their music, not their names or seeds. */
export interface MusicPrint {
  form: string;
  /** The chord symbols in order. */
  chords: string[];
  /** Kick and snare hits in the first 4 bars (beats x 4, rounded). */
  drums: string[];
  /** The opening melody's steps: semitones between its first 24 notes. */
  tune: number[];
  insts: string[];
  bpm: number;
}

export function fingerprint(score: Score): MusicPrint {
  const lead =
    score.parts.find((p) => p.role === "lead") ??
    score.parts.find((p) => p.role === "melody") ??
    score.parts.find((p) => p.role === "arp");
  const notes = (lead?.notes ?? [])
    .slice()
    .sort((a, b) => a.t - b.t)
    .slice(0, 25);
  const tune = notes.slice(1).map((n, i) => n.p - notes[i].p);
  const kit = score.parts.find((p) => p.role === "drums");
  const span = 4 * score.beatsPerBar;
  const drums = (kit?.notes ?? [])
    .filter((n) => n.t < span && (n.p === DRUM.kick || n.p === DRUM.snare))
    .map((n) => `${n.p}@${Math.round(n.t * 4)}`);
  return {
    form: score.form,
    chords: score.chords.map((c) => c.symbol),
    drums,
    tune,
    insts: score.parts.map((p) => `${p.role}:${p.inst}`).sort(),
    bpm: score.bpm,
  };
}

const jaccard = (a: readonly string[], b: readonly string[]) => {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size && !B.size) return 1;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both);
};
/** Share of positions that match, over the longer of the two. */
const sameAt = <T>(a: readonly T[], b: readonly T[]) => {
  const n = Math.max(a.length, b.length);
  if (!n) return 1;
  let same = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] === b[i]) same++;
  return same / n;
};
const pairs = (list: readonly string[]) =>
  list.map((x, i) => `${x}>${list[(i + 1) % list.length]}`);

/** How alike two tunes are, 0 (nothing in common) … 1 (the same music): chords and melody count most. */
export function similarity(a: MusicPrint, b: MusicPrint): number {
  const chords =
    0.5 * sameAt(a.chords, b.chords) +
    0.5 * jaccard(pairs(a.chords), pairs(b.chords));
  const tune = sameAt(a.tune, b.tune);
  const drums = jaccard(a.drums, b.drums);
  const form = a.form === b.form ? 1 : 0;
  const insts = jaccard(a.insts, b.insts);
  const bpm = Math.max(0, 1 - Math.abs(a.bpm - b.bpm) / 30);
  return (
    0.3 * chords +
    0.3 * tune +
    0.15 * drums +
    0.1 * form +
    0.1 * insts +
    0.05 * bpm
  );
}

/** Too alike: a tune this close to a recent one is not used when New tune can find another. */
export const TOO_ALIKE = 0.55;
const HISTORY_KEY = "sfm.music.recent";
const HISTORY_MAX = 40;

/** The recent tunes' fingerprints remembered on this computer (newest last). */
export function recentPrints(): MusicPrint[] {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(HISTORY_KEY)
        : null;
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? (list.filter(
          (x) =>
            x &&
            typeof x === "object" &&
            Array.isArray((x as MusicPrint).chords),
        ) as MusicPrint[])
      : [];
  } catch {
    return [];
  }
}

export function rememberPrint(p: MusicPrint): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([...recentPrints(), p].slice(-HISTORY_MAX)),
    );
  } catch {
    // (Storage full or switched off: New tune still works, it just cannot remember.)
  }
}

/**
 * A seed for a new tune of this recipe's mood and genre that is unlike the recent ones: up to `tries` seeds, the first
 * under TOO_ALIKE to every recent tune, else the least alike of them. Its fingerprint and how alike it is come back too.
 */
export function freshSeed(
  base: MusicRecipe,
  recent: readonly MusicPrint[],
  compose: (r: MusicRecipe) => Score,
  newSeed: () => number,
  tries = 10,
): { seed: number; print: MusicPrint; alike: number; tried: number } {
  let best: {
    seed: number;
    print: MusicPrint;
    alike: number;
    tried: number;
  } | null = null;
  for (let t = 1; t <= tries; t++) {
    const seed = newSeed();
    const print = fingerprint(compose({ ...base, seed, vary: 1 }));
    const alike = recent.reduce((m, p) => Math.max(m, similarity(print, p)), 0);
    if (!best || alike < best.alike) best = { seed, print, alike, tried: t };
    if (alike < TOO_ALIKE) break;
  }
  return best!;
}

/** The genre's own rng labels, so a vary fork never draws from the forks the composer already had. */
export const varyFork = (root: Rng, label: string) =>
  root.fork("vary:" + label);
