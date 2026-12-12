/**
 * The composer: turns a recipe into a score (notes for each part).
 *
 * A track is built from 4-bar phrases labelled by section (e.g. AABB). Each
 * section gets a chord progression from the mood, and each melodic part gets
 * a short motif per section that it repeats, moves with the chords, varies
 * and ends with a cadence. Bass follows the chord roots, drums play the
 * genre's grooves with fills at phrase ends. Timing and loudness are nudged a
 * little by the seeded random numbers so it doesn't sound mechanical.
 */
import { Rng } from './rng';
import { DRUM_STYLES, GENRE_DEFS, MOOD_DEFS, type DrumStyleId, type GenreDef, type Groove, type MoodDef, type PartPlan } from './styles';
import { DRUM } from './synth';
import { chordPcs, nearestPc, parseChord, parseKey, scalePcs, scaleTonality, SCALES, voiceLead, type Chord } from './theory';
import type { MusicRecipe, NoteEvent, PartRole, ScaleId, Score, ScorePart } from './types';
import { arrange, familyInstrument, makeForm, makeRiff, mutateGroove, varyFork, walkProgression } from './variety';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const mod = (x: number, m: number) => ((x % m) + m) % m;

/** A recipe with every field filled in and in range. */
export function cleanRecipe(r: MusicRecipe): MusicRecipe {
  const mood = MOOD_DEFS[r.mood] ? r.mood : 'tense';
  const genre = GENRE_DEFS[r.genre] ? r.genre : 'horror';
  const out: MusicRecipe = {
    ...r,
    v: 1,
    name: typeof r.name === 'string' ? r.name : 'Untitled',
    seed: Math.floor(Math.abs(num(r.seed, 1))) % 4294967296,
    mood,
    genre,
    intensity: clamp(num(r.intensity, 0.5), 0, 1),
  };
  // VARY: 1 or nothing.
  if (out.vary !== 1) delete out.vary;
  return out;
}

interface Slot {
  t: number;
  d: number;
  chord: Chord;
  pcs: number[];
  /** Pitch class of the chord root. */
  root: number;
  letter: string;
}

interface Phrase {
  t: number;
  bar: number;
  letter: string;
  /** How many phrases with this letter came before. */
  occurrence: number;
  /** Is the next phrase a different section (or the loop end)? */
  sectionEnd: boolean;
  /** Is this the first phrase of its section? */
  sectionStart: boolean;
}

interface Ctx {
  bpm: number;
  bpb: number;
  bars: number;
  total: number;
  key: number;
  scale: ScaleId;
  pcs: number[];
  mood: MoodDef;
  genre: GenreDef;
  intensity: number;
  swing: number;
  slots: Slot[];
  phrases: Phrase[];
  /** Seconds per beat. */
  spb: number;
  seed: number;
  /** VARY: the variety forks' root (variety.ts), or null: as before. */
  vary: Rng | null;
}

const FORMS: Record<number, string> = { 2: 'AB', 3: 'AAB', 4: 'AABB', 5: 'AABBC', 6: 'AABBCC', 7: 'AABBCCB', 8: 'AABBCCAB' };

/** Compose a recipe into a score. */
export function compose(recipe: MusicRecipe): Score {
  const r = cleanRecipe(recipe);
  const root = new Rng(r.seed);
  const mood = MOOD_DEFS[r.mood];
  const genre = GENRE_DEFS[r.genre];
  const energy = clamp(0.5 * mood.energy + 0.5 * r.intensity, 0, 1);
  // VARY: the seed writes more than the melodies (variety.ts); without it, exactly as before.
  const vary = r.vary === 1;

  const tr = root.fork('tempo');
  const bpm =
    r.tempo !== undefined
      ? Math.round(clamp(num(r.tempo, 100), 40, 220))
      : Math.round(
          genre.tempo[0] +
            (genre.tempo[1] - genre.tempo[0]) * clamp(energy + (vary ? varyFork(root, 'tempo').range(-0.3, 0.3) : tr.range(-0.12, 0.12)), 0, 1),
        );
  const bpb = root.fork('meter').chance(genre.waltz * (1 - mood.energy)) ? 3 : 4;
  const bars = clamp(Math.round(num(r.bars, genre.bars) / 4) * 4, 8, 32);
  const key = parseKey(r.key) ?? parseKey(root.fork('key').pick(genre.keys)) ?? 0;
  const scale: ScaleId =
    r.scale && SCALES[r.scale]
      ? r.scale
      : (() => {
          const both = mood.scales.filter((s) => genre.scales.includes(s));
          const list = both.length ? both : mood.scales;
          // Earlier scales in the mood's list fit it best (VARY: any of them as often).
          if (vary) return varyFork(root, 'scale').pick(list);
          return root.fork('scale').weighted(
            list,
            list.map((_, i) => 1 / (i + 1)),
          );
        })();
  const tonality = scaleTonality(scale);

  // Form: one letter per 4-bar phrase.
  const form = vary ? makeForm(varyFork(root, 'form'), bars / 4) : (FORMS[bars / 4] ?? 'AABB');
  const letters = [...new Set(form)];
  const progPool = mood.prog[tonality].length ? mood.prog[tonality] : mood.prog[tonality === 'major' ? 'minor' : 'major'];
  const pr = root.fork('progressions');
  const order = [...progPool.keys()];
  // Shuffle the progression list (seeded) and give each section its own.
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(pr.next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const progs: Record<string, string[]> = {};
  // VARY: most sections walk a new progression from the mood's own chord moves.
  const vp = vary ? varyFork(root, 'progressions') : null;
  letters.forEach((l, i) => (progs[l] = vp && vp.chance(0.7) ? walkProgression(progPool, vp) : progPool[order[i % order.length]]));

  // Harmonic rhythm: bars per chord.
  let hr = genre.hr;
  if (vary && varyFork(root, 'hr').chance(0.35)) hr = hr >= 2 ? 1 : 2;
  if (bpm >= 150 && hr < 2) hr = 2;
  if (bpm < 75 && hr > 1 && root.fork('hr').chance(0.5)) hr = 1;
  if (r.mood === 'frantic' && hr > 1) hr = 1;

  const slots: Slot[] = [];
  const phrases: Phrase[] = [];
  const seen: Record<string, number> = {};
  const counter: Record<string, number> = {};
  for (let p = 0; p < form.length; p++) {
    const letter = form[p];
    const occurrence = seen[letter] ?? 0;
    seen[letter] = occurrence + 1;
    const next = form[(p + 1) % form.length];
    const prev = form[(p - 1 + form.length) % form.length];
    phrases.push({
      t: p * 4 * bpb,
      bar: p * 4,
      letter,
      occurrence,
      sectionEnd: next !== letter || p === form.length - 1,
      sectionStart: prev !== letter || p === 0,
    });
    const prog = progs[letter];
    for (let b = 0; b < 4; b += hr) {
      const k = counter[letter] ?? 0;
      counter[letter] = k + 1;
      const chord = parseChord(prog[k % prog.length]);
      slots.push({ t: (p * 4 + b) * bpb, d: hr * bpb, chord, pcs: chordPcs(chord, key), root: (key + chord.root) % 12, letter });
    }
    // Restart the progression at each new section.
    if (next !== letter) counter[letter] = 0;
  }
  // Lead back to the top: the last chord becomes the turnaround (half of it, when chords are long).
  const last = slots[slots.length - 1];
  if (last.chord.root === 0) {
    const turn = parseChord(mood.turn[tonality]);
    const slot = { ...last, chord: turn, pcs: chordPcs(turn, key), root: (key + turn.root) % 12 };
    if (last.d >= 2 * bpb) {
      last.d /= 2;
      slots.push({ ...slot, t: last.t + last.d, d: last.d });
    } else slots[slots.length - 1] = slot;
  }

  const total = bars * bpb;
  const c: Ctx = {
    bpm,
    bpb,
    bars,
    total,
    key,
    scale,
    pcs: scalePcs(scale, key),
    mood,
    genre,
    intensity: r.intensity,
    swing: clamp(num(r.swing, genre.swing), 0, 1),
    slots,
    phrases,
    spb: 60 / bpm,
    seed: r.seed,
    vary: vary ? varyFork(root, 'parts') : null,
  };
  if (vary) {
    // VARY: the same mood, its melodies a little busier or sparser, higher or lower, its chord colours more or less often.
    const vm = varyFork(root, 'mood');
    c.mood = { ...mood, density: mood.density * vm.range(0.75, 1.3), register: mood.register + vm.int(-3, 3), colorProb: clamp(mood.colorProb * vm.range(0.6, 1.5), 0, 1) };
    if (r.swing === undefined && genre.swing > 0) c.swing = clamp(genre.swing + varyFork(root, 'swing').range(-0.12, 0.15), 0, 1);
  }

  const parts: ScorePart[] = [];
  for (const plan of genre.parts) {
    const role = plan.role as PartRole;
    if (r.layers && r.layers[role] === false) continue;
    const inst = r.instruments?.[role] ?? (vary ? familyInstrument(plan.inst, varyFork(root, 'inst:' + plan.id)) : plan.inst);
    const rng = root.fork('part:' + plan.id);
    const notes = generate(c, plan, rng, root.fork('pattern:' + plan.gen + ':' + String(plan.opt?.mode ?? '')));
    finish(c, plan, notes, rng);
    const layers: [boolean, boolean, boolean] = [plan.layers.includes('b'), plan.layers.includes('t'), plan.layers.includes('c')];
    parts.push({ id: plan.id, role, inst, layers, pan: plan.pan, gain: plan.gain, rev: plan.rev, dly: plan.dly, notes });
  }
  // VARY: the arrangement (a breakdown, a hook that comes in late).
  if (vary) arrange(parts, phrases, 4 * bpb, varyFork(root, 'arrange'));

  const rv = r.reverb;
  const reverb =
    rv === undefined
      ? { size: genre.reverb.size, mix: genre.reverb.mix, damp: genre.reverb.damp, rt60: genre.reverb.rt60 }
      : { size: clamp(rv, 0, 1), mix: 0.08 + 0.55 * clamp(rv, 0, 1), damp: genre.reverb.damp, rt60: 0.7 + 5 * clamp(rv, 0, 1) };
  return {
    bpm,
    beatsPerBar: bpb,
    bars,
    key,
    scale,
    form,
    chords: slots.map((s) => ({ t: s.t, d: s.d, symbol: s.chord.symbol })),
    parts,
    reverb,
    delay: genre.delay ? { beats: genre.delay.beats, feedback: genre.delay.fb, mix: genre.delay.mix } : null,
    fullLevel: r.intensity < 0.34 ? 0 : r.intensity < 0.67 ? 1 : 2,
  };
}

// ---------------------------------------------------------------------------
// Helpers

function slotAt(c: Ctx, t: number): Slot {
  const tt = mod(t, c.total);
  for (let i = c.slots.length - 1; i >= 0; i--) if (c.slots[i].t <= tt + 1e-6) return c.slots[i];
  return c.slots[0];
}

function phraseAt(c: Ctx, bar: number): Phrase {
  return c.phrases[Math.min(c.phrases.length - 1, Math.floor(bar / 4))];
}

/** Notes allowed over a chord: the scale, minus notes a half-step above a chord note, plus the chord notes. */
function allowed(c: Ctx, s: Slot): number[] {
  const out = c.pcs.filter((pc) => s.pcs.includes(pc) || !s.pcs.some((ct) => mod(pc - ct, 12) === 1));
  for (const ct of s.pcs) if (!out.includes(ct)) out.push(ct);
  return out;
}

/** The chord-tone MIDI note nearest `m`, preferring direction `dir` on ties. */
function nearestChordTone(pcs: number[], m: number, dir = 0): number {
  let best = m;
  let bestD = Infinity;
  for (const pc of pcs) {
    for (const cand of [nearestPc(pc, m), nearestPc(pc, m) + 12, nearestPc(pc, m) - 12]) {
      const d = Math.abs(cand - m) + (dir !== 0 && Math.sign(cand - m) === -dir ? 0.1 : 0);
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
  }
  return best;
}

/** The next note above (dir 1) or below (dir -1) `from` whose pitch class is in `pcs`. */
function stepBeyond(pcs: number[], from: number, dir: number): number {
  for (let k = 1; k <= 12; k++) {
    const m = from + dir * k;
    if (pcs.includes(mod(m, 12))) return m;
  }
  return from;
}

function snapAllowed(pcsAllowed: number[], m: number): number {
  if (pcsAllowed.includes(mod(Math.round(m), 12))) return Math.round(m);
  for (let k = 1; k < 6; k++) {
    if (pcsAllowed.includes(mod(Math.round(m) + k, 12))) return Math.round(m) + k;
    if (pcsAllowed.includes(mod(Math.round(m) - k, 12))) return Math.round(m) - k;
  }
  return Math.round(m);
}

function fitRange(m: number, lo: number, hi: number): number {
  while (m > hi) m -= 12;
  while (m < lo) m += 12;
  return m;
}

/** Root note of a slot in a register, near `centre`. */
function rootIn(s: Slot, lo: number, hi: number, centre = (lo + hi) / 2): number {
  return fitRange(nearestPc(s.root, centre), lo, hi);
}

/** How strong a position in the bar is (1 downbeat … 0.25 sixteenths). */
function metric(pos: number, bpb: number): number {
  const frac = mod(pos, 1);
  const beat = Math.floor(mod(pos, bpb));
  if (frac < 1e-6) return beat === 0 ? 1 : bpb === 4 && beat === 2 ? 0.85 : 0.7;
  if (Math.abs(frac - 0.5) < 1e-6) return 0.45;
  return 0.25;
}

// ---------------------------------------------------------------------------
// Generators

function generate(c: Ctx, plan: PartPlan, rng: Rng, pattern: Rng): NoteEvent[] {
  const o = plan.opt ?? {};
  switch (plan.gen) {
    case 'pad':
      return genPad(c, o, rng);
    case 'drone':
      return genDrone(c, o);
    case 'bass':
      return genBass(c, o, rng);
    case 'melody':
      return genMelody(c, o, rng);
    case 'arp':
      return genArp(c, o, rng);
    case 'pulse':
      return genPulse(c, o);
    case 'guitar':
      return genGuitar(c, o, pattern);
    case 'drums':
      return genDrums(c, o, pattern);
    case 'timpani':
      return genTimpani(c);
    case 'fx':
      return genFx(c, o, rng);
  }
}

type Opt = NonNullable<PartPlan['opt']>;

function genPad(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 50);
  const hi = num(o.hi, 72);
  const voices = num(o.voices, 4);
  const out: NoteEvent[] = [];
  let prev: number[] | null = null;
  let held: NoteEvent[] = [];
  for (const s of c.slots) {
    const pcs = [...s.pcs];
    if (c.mood.color.length && rng.chance(c.mood.colorProb) && pcs.length < voices) pcs.push((s.root + rng.pick(c.mood.color)) % 12);
    const v = voiceLead(pcs, prev, voices, lo, hi);
    const same = prev && held.length && v.length === prev.length && v.every((m, i) => m === prev![i]);
    if (same) {
      for (const n of held) n.d += s.d;
    } else {
      held = v.map((m) => ({ t: s.t, d: s.d, p: m, v: 0.6 + rng.range(-0.05, 0.05) }));
      out.push(...held);
    }
    prev = v;
  }
  return out;
}

function genDrone(c: Ctx, o: Opt): NoteEvent[] {
  const out: NoteEvent[] = [];
  const base = fitRange(c.key + 36, 33, 45);
  const barB = 4 * c.bpb;
  // One long note per section, on the key note (or the section's first chord root).
  let start = 0;
  let pitch = base;
  const flush = (end: number) => {
    out.push({ t: start - 0.5, d: end - start + 1, p: pitch, v: 0.7 });
    if (o.fifth) out.push({ t: start - 0.5, d: end - start + 1, p: pitch + 7, v: 0.45 });
  };
  for (const ph of c.phrases) {
    const s = slotAt(c, ph.t);
    const want = ph.letter === 'A' ? base : fitRange(nearestPc(s.root, base), 33, 45);
    if (ph.t === 0) {
      pitch = want;
      continue;
    }
    if (want !== pitch) {
      flush(ph.t);
      start = ph.t;
      pitch = want;
    }
  }
  flush(c.total);
  // Horror: a second, clashing voice (a half-step or a tritone up) in the later sections.
  if (o.dissonant && c.mood.dissonance > 0.3) {
    for (const ph of c.phrases) {
      if (ph.letter === 'A') continue;
      out.push({ t: ph.t, d: barB, p: base + (c.mood.dissonance > 0.6 ? 13 : 6), v: 0.35 });
    }
  }
  return out;
}

function genBass(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const style = String(o.style ?? 'roots');
  const lo = 28;
  const hi = 45;
  const out: NoteEvent[] = [];
  const synco = rng.pick(['x..x..x...x..x..', 'x.x..x.x..x.x...', 'x..x.x..x..x.x..', 'x...x.xx..x.x...']);
  for (let si = 0; si < c.slots.length; si++) {
    const s = c.slots[si];
    const next = c.slots[(si + 1) % c.slots.length];
    const r0 = rootIn(s, lo, hi, 36);
    const fifth = r0 + 7 <= hi + 2 ? r0 + 7 : r0 - 5;
    const nextRoot = rootIn(next, lo, hi, 36);
    const end = s.t + s.d;
    const push = (t: number, d: number, p: number, v: number, a?: number) => {
      if (t < end - 1e-6) out.push({ t, d: Math.min(d, end - t), p, v, a });
    };
    if (style === 'roots') {
      push(s.t, s.d * 0.98, r0, 0.8);
    } else if (style === 'pulse8' || style === 'octave') {
      for (let t = s.t; t < end - 1e-6; t += 0.5) {
        const onBeat = mod(t, 1) < 1e-6;
        let p = r0;
        if (style === 'octave' && !onBeat) p = r0 + 12;
        else if (style === 'pulse8' && c.intensity > 0.6 && !onBeat && rng.chance(0.15)) p = r0 + 12;
        push(t, 0.45, p, onBeat ? 0.9 : 0.7);
      }
    } else if (style === 'march') {
      for (let t = s.t; t < end - 1e-6; t += 1) {
        const beat = Math.round(mod(t, c.bpb));
        if (c.bpb === 3) push(t, 0.8, beat === 0 ? r0 : fifth, beat === 0 ? 0.9 : 0.6);
        else if (beat === 0 || beat === 2) push(t, 1.6, beat === 0 ? r0 : fifth, beat === 0 ? 0.9 : 0.75);
      }
    } else if (style === 'synco') {
      for (let bar = s.t; bar < end - 1e-6; bar += c.bpb) {
        for (let k = 0; k < c.bpb * 4; k++) {
          if (synco[k % 16] !== 'x') continue;
          const t = bar + k * 0.25;
          let p = r0;
          if (k > 8 && rng.chance(0.2)) p = rng.chance(0.5) ? r0 + 12 : fifth;
          push(t, 0.4, p, k % 4 === 0 ? 0.9 : 0.7);
        }
      }
    }
    // A walking note into the next chord.
    if (style !== 'roots' && nextRoot !== r0 && rng.chance(0.5)) {
      const t = end - 0.5;
      const approach = nextRoot + (nextRoot > r0 ? -1 : 1) * (rng.chance(0.5) ? 1 : 2);
      for (let i = out.length - 1; i >= 0 && out[i].t >= t - 1e-6; i--) out.splice(i, 1);
      push(t, 0.45, approach, 0.75);
    }
  }
  return out;
}

interface Motif {
  rhythm: { o: number; d: number }[];
  steps: number[];
}

function makeRhythm(rng: Rng, beats: number, grid: number, density: number, legato: number, bpb: number): { o: number; d: number }[] {
  const steps = Math.round(beats / grid);
  const onsets: number[] = [];
  for (let k = 0; k < steps; k++) {
    const pos = k * grid;
    const p = k === 0 ? 0.9 : clamp(density * metric(pos, bpb) * 1.3, 0, 0.95);
    if (rng.chance(p)) onsets.push(pos);
  }
  if (onsets.length === 0) onsets.push(0);
  return onsets.map((o, i) => {
    const next = i + 1 < onsets.length ? onsets[i + 1] : beats;
    return { o, d: Math.max(grid * 0.5, (next - o) * legato) };
  });
}

function makeMotif(rng: Rng, beats: number, grid: number, density: number, legato: number, bpb: number): Motif {
  const rhythm = makeRhythm(rng, beats, grid, density, legato, bpb);
  const shape = rng.pick(['arch', 'rise', 'fall', 'wave']);
  const steps: number[] = [0];
  let prev = 0;
  for (let i = 1; i < rhythm.length; i++) {
    let dir = shape === 'rise' ? 1 : shape === 'fall' ? -1 : shape === 'arch' ? (i < rhythm.length / 2 ? 1 : -1) : i % 2 ? 1 : -1;
    if (rng.chance(0.3)) dir = -dir;
    let size = rng.weighted([0, 1, 2, 3, 4], [0.1, 0.5, 0.25, 0.1, 0.05]);
    // After a leap, step back the other way.
    if (Math.abs(prev) >= 3) {
      dir = -Math.sign(prev);
      size = 1;
    }
    prev = size * dir;
    steps.push(prev);
  }
  return { rhythm, steps };
}

/**
 * A melody: per section, a motif of 1 or 2 bars. Each 4-bar phrase states it,
 * repeats it moved to the new chord, varies it, then ends on a long note
 * (a chord tone; the home note at the end of a section).
 */
function genMelody(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 60) + c.mood.register;
  const hi = num(o.hi, 84) + c.mood.register;
  const sparse = !!o.sparse;
  const density = clamp(num(o.density, 0.5) * c.mood.density + (sparse ? 0 : 0.2 * (c.intensity - 0.5)), 0.1, 0.95);
  const grid = sparse ? 1 : c.bpm > 150 ? 0.5 : rng.chance(0.25 + 0.3 * c.intensity) ? 0.25 : 0.5;
  const legato = num(o.legato, sparse ? 1 : rng.range(0.7, 0.95));
  const detune = num(o.detune, 0) * c.mood.dissonance;
  const bends = !!o.bends;
  const bpb = c.bpb;
  const motifs: Record<string, Motif & { bars: number }> = {};
  const out: NoteEvent[] = [];
  let last = Math.round((lo + hi) / 2);

  const place = (t: number, d: number, m: number, v: number, strong: boolean, dir: number) => {
    const s = slotAt(c, t);
    const ok = allowed(c, s);
    let p = strong ? nearestChordTone(s.pcs, m, dir) : snapAllowed(ok, m);
    // A moving line shouldn't stall on the note it just played: go on to the next note that fits.
    if (dir !== 0 && p === last) p = stepBeyond(strong ? s.pcs : ok, last, dir);
    p = fitRange(p, lo, hi);
    const ev: NoteEvent = { t, d, p, v };
    if (detune) ev.p += rng.range(-detune, detune);
    if (bends && d >= 1 && rng.chance(0.35)) ev.a = 2;
    out.push(ev);
    last = p;
  };

  for (const ph of c.phrases) {
    let m = motifs[ph.letter];
    if (!m) {
      const bars = sparse ? 2 : rng.chance(0.5) ? 1 : 2;
      const mm = makeMotif(rng, bars * bpb, grid, density, legato, bpb);
      m = motifs[ph.letter] = { ...mm, bars };
    }
    const second = ph.occurrence % 2 === 1;
    const lift = ph.occurrence >= 2 && hi - last > 7 ? 12 : 0;
    // Statements: bar offsets and how each is varied.
    const plan: { at: number; kind: 'orig' | 'seq' | 'var' | 'cad' }[] =
      m.bars === 1
        ? [
            { at: 0, kind: 'orig' },
            { at: 1, kind: 'seq' },
            { at: 2, kind: 'var' },
            { at: 3, kind: 'cad' },
          ]
        : [
            { at: 0, kind: 'orig' },
            { at: 2, kind: 'cad' },
          ];
    for (const st of plan) {
      const t0 = ph.t + st.at * bpb;
      const s = slotAt(c, t0);
      // Start on a chord tone near where the tune is now (a little higher for a sequence).
      let start = nearestChordTone(s.pcs, last + (st.kind === 'seq' ? 2 : 0), 0);
      if (st.kind === 'orig' && ph.occurrence === 0 && ph.t === 0) start = nearestChordTone(s.pcs, Math.round((lo * 2 + hi) / 3), 0);
      start = fitRange(start + (st.kind === 'orig' ? lift : 0), lo, hi);
      if (st.kind === 'cad') {
        // Cadence: the first notes of the motif, then a long note on a chord tone.
        const span = m.bars === 1 ? bpb : 2 * bpb;
        const take = m.rhythm.filter((r) => r.o < span * 0.5);
        let deg = start;
        for (let i = 0; i < take.length; i++) {
          deg = stepScale(c, deg, m.steps[i] ?? 0);
          place(t0 + take[i].o, take[i].d, deg, 0.7, metric(take[i].o, bpb) >= 0.7, Math.sign(m.steps[i] ?? 0));
        }
        const tEnd = t0 + span * 0.5;
        const sEnd = slotAt(c, tEnd);
        const home = ph.sectionEnd || second;
        const targetPc = home ? (rng.chance(0.7) ? c.key : sEnd.root) : rng.pick(sEnd.pcs.slice(1).length ? sEnd.pcs.slice(1) : sEnd.pcs);
        const target = fitRange(nearestPc(targetPc, last), lo, hi);
        const dLong = ph.t + 4 * bpb - tEnd - (sparse ? 0 : 0.5);
        if (dLong > 0.2) {
          out.push({ t: tEnd, d: dLong, p: target + (detune ? rng.range(-detune, detune) : 0), v: 0.72, a: bends && rng.chance(0.4) ? 2 : undefined });
          last = target;
        }
        continue;
      }
      let deg = start;
      for (let i = 0; i < m.rhythm.length; i++) {
        let step = m.steps[i];
        if (st.kind === 'var' && i >= m.rhythm.length - 2) step = rng.pick([-2, -1, 1, 2]);
        if (st.kind === 'var' && i === 0) step = 0;
        deg = i === 0 ? start : stepScale(c, deg, step);
        const ro = m.rhythm[i];
        // A variation sometimes drops or splits a note.
        if (st.kind === 'var' && i > 0 && rng.chance(0.15)) continue;
        const strong = metric(ro.o, bpb) >= 0.7 || ro.d >= 1;
        const accent = metric(ro.o, bpb) >= 0.85 ? 0.12 : 0;
        place(t0 + ro.o, ro.d, deg, 0.62 + accent + rng.range(-0.05, 0.05), strong, Math.sign(step));
      }
    }
  }
  return out;
}

/** Move `steps` scale degrees from MIDI note m (snapping m to the scale first). */
function stepScale(c: Ctx, m: number, steps: number): number {
  const scale = SCALES[c.scale];
  const L = scale.length;
  // Find the scale degree at or just below m.
  let base = Math.round(m);
  for (let k = 0; k < 12; k++) {
    if (c.pcs.includes(mod(base, 12))) break;
    base--;
  }
  const rel = mod(base - c.key, 12);
  let idx = scale.indexOf(rel);
  if (idx < 0) idx = 0;
  const octave = Math.floor((base - c.key - rel) / 12);
  const deg = octave * L + idx + steps;
  return c.key + Math.floor(deg / L) * 12 + scale[mod(deg, L)];
}

function genArp(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 57);
  const hi = num(o.hi, 81);
  const chip = !!o.chip;
  const rate = num(o.rate, 0.5) * (chip && c.bpm > 140 ? 2 : 1);
  const pattern = String(o.pattern ?? 'up');
  const out: NoteEvent[] = [];
  const shuffles: Record<string, number[]> = {};
  for (const s of c.slots) {
    const base = nearestChordTone(s.pcs, lo + 2, 1);
    const tones: number[] = [];
    for (let m = base; m <= Math.min(hi, base + (chip ? 12 : 19)); m++) if (s.pcs.includes(mod(m, 12))) tones.push(m);
    if (tones.length === 0) continue;
    let seq = tones;
    if (pattern === 'down') seq = [...tones].reverse();
    else if (pattern === 'updown') seq = [...tones, ...tones.slice(1, -1).reverse()];
    else if (pattern === 'random') {
      const order = (shuffles[s.letter] ??= Array.from({ length: 8 }, () => rng.int(0, 7)));
      seq = order.map((i) => tones[i % tones.length]);
    }
    let k = 0;
    for (let t = s.t; t < s.t + s.d - 1e-6; t += rate, k++) {
      const pos = mod(t, c.bpb);
      // Restart the pattern each bar so it locks to the beat.
      if (pos < 1e-6) k = 0;
      const p = seq[k % seq.length];
      const v = (metric(pos, c.bpb) >= 0.7 ? 0.72 : 0.55) + rng.range(-0.04, 0.04);
      out.push({ t, d: rate * (chip ? 0.9 : 0.8), p, v, a: chip && k % 4 === 0 ? 2 : undefined });
    }
  }
  return out;
}

const PULSE_PATTERNS: Record<string, string> = {
  straight: 'xxxxxxxx',
  '332': 'x..x..x.',
  march: 'x.xxx.xx',
  offbeat: '.x.x.x.x',
};

function genPulse(c: Ctx, o: Opt): NoteEvent[] {
  const lo = num(o.lo, 43);
  const hi = num(o.hi, 55);
  const grid = num(o.grid, 0.5);
  const pat = PULSE_PATTERNS[String(o.pattern ?? 'straight')] ?? PULSE_PATTERNS.straight;
  const notes = String(o.notes ?? 'root');
  const out: NoteEvent[] = [];
  for (const s of c.slots) {
    const r0 = rootIn(s, lo, hi, lo + 5);
    let k = 0;
    for (let t = s.t; t < s.t + s.d - 1e-6; t += grid, k++) {
      if (mod(t, c.bpb) < 1e-6) k = 0;
      const ch = pat[k % pat.length];
      if (ch === '.') continue;
      let p = r0;
      if (notes === 'root5' && k % 4 === 2) p = r0 + 7 <= hi + 3 ? r0 + 7 : r0 - 5;
      if (notes === 'octave' && k % 2 === 1) p = r0 + 12;
      const accent = k % pat.length === 0 ? 0.85 : 0.6;
      out.push({ t, d: grid * 0.55, p, v: accent, a: 1 });
    }
  }
  return out;
}

const CHUGS = ['x.xxx.xxx.xxx.xx', 'xxx.xxx.xx.xxx.x', 'x.x.xxx.x.x.xxxx', 'xx.xx.x.xx.xx.x.'];
const RIFFS = ['O.....x.x.O.....', 'Oxx.xx.xOxx.xx.x', 'O..xx.x.O..xx.xx', 'O.......Oxxxxxxx', 'Oxxx..xxOxxx..x.'];

/** Synth guitar: palm-muted chugs (x) and ringing power chords (O). */
function genGuitar(c: Ctx, o: Opt, pattern: Rng): NoteEvent[] {
  const mode = String(o.mode ?? 'full');
  const out: NoteEvent[] = [];
  const pats: Record<string, string> = {};
  const gr = c.vary ? c.vary.fork('guitar:' + mode) : null;
  const steps = c.bpb * 4;
  for (let bar = 0; bar < c.bars; bar++) {
    const ph = phraseAt(c, bar);
    // (VARY: most riffs are written new, in the same notation.)
    const pat = (pats[ph.letter + (bar % 2)] ??= gr && gr.chance(0.65) ? makeRiff(gr, mode) : mode === 'chug' ? pattern.pick(CHUGS) : pattern.pick(RIFFS));
    const t0 = bar * c.bpb;
    for (let k = 0; k < steps; k++) {
      const ch = pat[k % 16];
      if (ch === '.') continue;
      const t = t0 + k * 0.25;
      const root = rootIn(slotAt(c, t), 40, 51, 45);
      if (ch === 'O') out.push({ t, d: 0.25, p: root, v: 0.9, x: [7, 12] });
      else out.push({ t, d: 0.2, p: root, v: k % 4 === 0 ? 0.85 : 0.7, a: 1, x: [7, 12] });
    }
  }
  // Ringing chords last until the next hit (or the end of the bar).
  for (let i = 0; i < out.length; i++) {
    const n = out[i];
    if (n.a === 1) continue;
    const barEnd = (Math.floor(n.t / c.bpb) + 1) * c.bpb;
    const end = Math.min(barEnd, i + 1 < out.length ? out[i + 1].t : barEnd);
    n.d = Math.max(0.25, end - n.t - 0.05);
  }
  return out;
}

const VEL: Record<string, number> = { X: 1, x: 0.8, '-': 0.55, g: 0.35, o: 0.75, r: 0.7 };

function genDrums(c: Ctx, o: Opt, pattern: Rng): NoteEvent[] {
  let styleId = String(o.style ?? 'rock') as DrumStyleId;
  if (styleId === 'rock' && (c.intensity > 0.78 || c.mood.id === 'frantic')) styleId = 'metal';
  const style = DRUM_STYLES[styleId] ?? DRUM_STYLES.rock;
  const kind = String(o.kind ?? 'main');
  const steps = c.bpb * 4;
  const out: NoteEvent[] = [];
  if (kind === 'sparse') {
    for (const ph of c.phrases) {
      out.push({ t: ph.t, d: 0.25, p: DRUM.metal, v: 0.7 });
      if (pattern.chance(0.6)) out.push({ t: ph.t + 2 * c.bpb + pattern.int(0, c.bpb - 1), d: 0.25, p: DRUM.metal, v: 0.5 });
    }
    return out;
  }
  const list = (c.bpb === 3 ? (kind === 'main' ? style.main3 : style.perc3) : undefined) ?? (kind === 'main' ? style.main : style.perc);
  const dv = c.vary ? c.vary.fork('drums:' + kind) : null;
  // (VARY: the style's next groove up or down, and each section's played its own way.)
  const base = Math.max(0, Math.min(list.length - 1, Math.floor(c.intensity * list.length) + (dv ? dv.int(-1, 1) : 0)));
  const grooves: Record<string, Groove> = {};
  for (const l of 'ABC') grooves[l] = list[l === 'A' ? base : Math.min(list.length - 1, base + (pattern.chance(0.6) ? 1 : 0))];
  if (dv) for (const l of 'ABC') grooves[l] = mutateGroove(grooves[l], dv, c.intensity);
  const fillEvery = c.intensity > 0.6 ? 1 : 2;
  for (let bar = 0; bar < c.bars; bar++) {
    const ph = phraseAt(c, bar);
    const g = grooves[ph.letter] ?? grooves.A;
    const lastBar = bar % 4 === 3;
    const fill = kind === 'main' && style.fill !== 'none' && lastBar && (ph.sectionEnd || (ph.occurrence + 1) % fillEvery === 0);
    const fillBeats = fill ? (c.intensity > 0.7 ? 2 : 1) : 0;
    const t0 = bar * c.bpb;
    for (const key of Object.keys(g)) {
      const code = Number(key);
      const line = g[code];
      for (let k = 0; k < steps; k++) {
        const ch = line[k % line.length];
        if (ch === '.' || ch === undefined) continue;
        const pos = k * 0.25;
        if (fillBeats && pos >= c.bpb - fillBeats) continue;
        let p = code;
        if (ch === 'o') p = DRUM.openHat;
        const isHat = code === DRUM.hat || code === DRUM.shaker || code === DRUM.ride || code === DRUM.tambourine || code === DRUM.rim;
        let v = VEL[ch] ?? 0.8;
        if (isHat) v *= metric(pos, c.bpb) >= 0.7 ? 1 : 0.8;
        if (ch === 'r') {
          out.push({ t: t0 + pos, d: 0.12, p, v: 0.5 });
          out.push({ t: t0 + pos + 0.125, d: 0.12, p, v: 0.65 });
        } else out.push({ t: t0 + pos, d: 0.25, p, v });
      }
    }
    if (fill) out.push(...fillNotes(style.fill, t0 + c.bpb - fillBeats, fillBeats));
    if (kind === 'main' && bar % 4 === 0 && (ph.sectionStart || c.intensity > 0.5)) {
      out.push({ t: t0, d: 0.25, p: style.crash, v: 0.85 });
      if (style.crash === DRUM.crash && !Object.keys(g).includes(String(DRUM.kick))) out.push({ t: t0, d: 0.25, p: DRUM.boom, v: 0.7 });
    }
  }
  return out;
}

function fillNotes(kind: string, t: number, beats: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  const n16 = beats * 4;
  const ramp = (i: number, n: number) => 0.5 + 0.5 * (i / Math.max(1, n - 1));
  if (kind === 'toms') {
    const seq = beats >= 2 ? [38, 38, 48, 48, 45, 45, 41, 41] : [38, 48, 45, 41];
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: seq[i % seq.length], v: ramp(i, n16) });
  } else if (kind === 'snare' || kind === 'tracker') {
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: DRUM.snare, v: 0.35 + 0.65 * (i / Math.max(1, n16 - 1)) });
    if (kind === 'tracker') out.push({ t, d: 0.25, p: DRUM.kick, v: 0.9 });
  } else if (kind === 'march') {
    for (let i = 0; i < n16 * 2; i++) out.push({ t: t + i * 0.125, d: 0.12, p: DRUM.snare, v: 0.25 + 0.7 * (i / Math.max(1, n16 * 2 - 1)) });
  } else if (kind === 'taiko') {
    for (let i = 0; i < beats * 2; i++) out.push({ t: t + i * 0.5, d: 0.5, p: DRUM.boom, v: 0.6 + 0.4 * (i / Math.max(1, beats * 2 - 1)) });
    for (let i = 0; i < 4; i++) out.push({ t: t + beats - 1 + i * 0.25, d: 0.25, p: i < 2 ? DRUM.tomMid : DRUM.tomLow, v: 0.7 + i * 0.08 });
  } else if (kind === 'metal') {
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: i % 2 ? DRUM.metal : DRUM.snare, v: ramp(i, n16) });
  }
  return out;
}

function genTimpani(c: Ctx): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const s of c.slots) {
    const r0 = rootIn(s, 40, 52, 45);
    out.push({ t: s.t, d: 1, p: r0, v: 0.85 });
    for (let t = s.t + c.bpb; t < s.t + s.d - 1e-6; t += c.bpb) out.push({ t, d: 1, p: r0, v: 0.6 });
  }
  // A roll into each new section.
  for (const ph of c.phrases) {
    if (!ph.sectionEnd) continue;
    const t = ph.t + 4 * c.bpb - 1;
    const s = slotAt(c, t);
    const r0 = rootIn(s, 40, 52, 45);
    for (let i = 0; i < 6; i++) out.push({ t: t + i / 6, d: 0.2, p: r0, v: 0.35 + i * 0.1 });
  }
  return out;
}

function genFx(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const kind = String(o.kind ?? 'risers');
  const out: NoteEvent[] = [];
  const bar = c.bpb;
  const ends = c.phrases.filter((p) => p.sectionEnd).map((p) => p.t + 4 * bar);
  if (kind === 'risers') {
    for (const e of ends) out.push({ t: e - bar * (c.bpm > 120 ? 2 : 1), d: bar * (c.bpm > 120 ? 2 : 1), p: 0, v: 0.7 });
  } else if (kind === 'swells') {
    for (const e of ends) {
      const s = slotAt(c, e);
      out.push({ t: e - bar, d: bar, p: fitRange(nearestPc(s.root, 52), 45, 57), v: 0.7 });
    }
  } else if (kind === 'impacts') {
    for (const e of ends) out.push({ t: mod(e, c.total), d: 1, p: 0, v: 0.85 });
  } else if (kind === 'wind') {
    // Long overlapping gusts of 8 bars.
    const len = 8 * bar;
    const centre = num(o.pitch, 72);
    for (let t = 0; t < c.total - 1e-6; t += len) out.push({ t: t - bar * 0.5, d: len + bar, p: centre + rng.range(-5, 5), v: 0.7 });
  } else if (kind === 'resonator') {
    for (const ph of c.phrases) {
      if (!rng.chance(0.75)) continue;
      const choices = [c.key, c.key + 1, c.key + 6, c.key + 7];
      const p = fitRange(rng.pick(choices) + 60, 57, 76);
      out.push({ t: ph.t + rng.int(0, 1) * bar, d: 2 * bar + rng.int(0, 1) * bar, p, v: 0.6 + rng.range(-0.1, 0.1) });
    }
  }
  return out;
}

/** Swing, humanise, and keep within the loop. */
function finish(c: Ctx, plan: PartPlan, notes: NoteEvent[], rng: Rng): void {
  const timed = plan.gen !== 'fx' && plan.gen !== 'drone' && plan.gen !== 'pad';
  const human = c.genre.human / c.spb;
  const swingGrid = c.genre.id === 'retro' || c.genre.id === 'industrial' ? 0.25 : 0.5;
  for (const n of notes) {
    if (c.swing > 0 && timed) {
      const frac = mod(n.t, 2 * swingGrid);
      if (Math.abs(frac - swingGrid) < 1e-3) n.t += (c.swing * swingGrid) / 3;
    }
    if (timed) {
      n.t += clamp(rng.gauss() * human, -2 * human, 2 * human);
      n.v = clamp(n.v * (1 + rng.gauss() * 0.05), 0.05, 1);
    }
    n.t = mod(n.t, c.total);
  }
}
