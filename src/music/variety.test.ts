/**
 * VARY (owner, 2026-12-11: "genuine infinite procedural music variation using the same underlying system"): the same
 * mood and genre, many genuinely different tunes, compared by their music (form, chords, groove, melody, instruments),
 * never by their seeds or names; tunes saved before sound exactly the same; and New tune steers clear of recent ones.
 */
import { describe, expect, it } from "vitest";
import { cleanRecipe, compose } from "./composer";
import { MUSIC_LIBRARY } from "./library";
import { Rng } from "./rng";
import { GENRE_DEFS, MOOD_DEFS } from "./styles";
import type { GenreId, MoodId, MusicRecipe } from "./types";
import {
  familyOf,
  fingerprint,
  freshSeed,
  makeForm,
  mutateGroove,
  similarity,
  TOO_ALIKE,
  walkProgression,
} from "./variety";

const STYLES: [MoodId, GenreId][] = [
  ["dread", "industrial"],
  ["driving", "retro"],
  ["frantic", "action"],
  ["eerie", "scifi"],
  ["heroic", "fantasy"],
  ["tense", "horror"],
];
const recipe = (
  mood: MoodId,
  genre: GenreId,
  seed: number,
  vary: boolean,
): MusicRecipe => ({
  v: 1,
  name: "t",
  seed,
  mood,
  genre,
  intensity: 0.6,
  ...(vary ? { vary: 1 as const } : {}),
});
const N = 24;
const seeds = Array.from({ length: N }, (_, i) => 1000 + i * 7919);

/** How varied N tunes are: distinct forms, chord sequences, grooves, openings and instrument sets; their mean likeness. */
function spread(mood: MoodId, genre: GenreId, vary: boolean) {
  const prints = seeds.map((s) =>
    fingerprint(compose(recipe(mood, genre, s, vary))),
  );
  const distinct = (f: (p: (typeof prints)[number]) => unknown) =>
    new Set(prints.map((p) => JSON.stringify(f(p)))).size;
  let sum = 0;
  let pairs = 0;
  let close = 0;
  for (let i = 0; i < prints.length; i++)
    for (let j = i + 1; j < prints.length; j++) {
      const s = similarity(prints[i], prints[j]);
      sum += s;
      pairs++;
      if (s >= TOO_ALIKE) close++;
    }
  return {
    forms: distinct((p) => p.form),
    chords: distinct((p) => p.chords),
    drums: distinct((p) => p.drums),
    tunes: distinct((p) => p.tune),
    insts: distinct((p) => p.insts),
    mean: sum / pairs,
    close,
  };
}

describe("VARY: the same mood and genre, a different piece each time", () => {
  it("tunes saved before (no vary) compose exactly as before: the library is untouched", () => {
    for (const t of MUSIC_LIBRARY.slice(0, 12)) {
      const r = t.recipe;
      expect(r.vary).toBeUndefined();
      // The library's own tests pin their sound; here: vary is what changes them, and nothing else does.
      expect(JSON.stringify(compose(r))).toBe(
        JSON.stringify(compose(cleanRecipe({ ...r, vary: undefined }))),
      );
      expect(JSON.stringify(compose({ ...r, vary: 1 }))).not.toBe(
        JSON.stringify(compose(r)),
      );
    }
  });

  it("a varied tune is the same every time from the same seed (saved tunes keep their sound)", () => {
    const r = recipe("dread", "industrial", 4242, true);
    expect(JSON.stringify(compose(r))).toBe(JSON.stringify(compose({ ...r })));
    expect(cleanRecipe(r).vary).toBe(1);
    expect(cleanRecipe({ ...r, vary: 7 as never }).vary).toBeUndefined();
  });

  for (const [mood, genre] of STYLES)
    it(`${mood} ${genre}: ${N} tunes differ in form, harmony, groove, melody and instruments`, () => {
      const before = spread(mood, genre, false);
      const after = spread(mood, genre, true);
      console.log(
        `VARY ${mood}/${genre} before ${JSON.stringify(before)} after ${JSON.stringify(after)}`,
      );
      // Melodies already differed by seed; now the rest does too.
      expect(after.tunes).toBe(N);
      expect(after.chords).toBeGreaterThanOrEqual(
        Math.min(N - 2, 2 * before.chords),
      );
      expect(after.chords).toBeGreaterThan(before.chords);
      expect(after.forms).toBeGreaterThanOrEqual(4);
      expect(after.forms).toBeGreaterThan(before.forms);
      if (GENRE_DEFS[genre].parts.some((p) => p.role === "drums"))
        expect(after.drums).toBeGreaterThan(before.drums);
      expect(after.insts).toBeGreaterThan(before.insts);
      // Less alike on average, and hardly any pair too alike.
      expect(after.mean).toBeLessThan(before.mean);
      expect(after.close).toBeLessThanOrEqual(
        Math.floor((N * (N - 1)) / 2 / 50),
      );
    });

  it("still its mood and genre: tempo in the genre range, a mood scale, the genre parts, instruments of the same family", () => {
    for (const [mood, genre] of STYLES)
      for (const s of seeds.slice(0, 10)) {
        const sc = compose(recipe(mood, genre, s, true));
        const g = GENRE_DEFS[genre];
        expect(sc.bpm).toBeGreaterThanOrEqual(g.tempo[0]);
        expect(sc.bpm).toBeLessThanOrEqual(g.tempo[1]);
        expect(MOOD_DEFS[mood].scales).toContain(sc.scale);
        expect(sc.parts.map((p) => p.id)).toEqual(g.parts.map((p) => p.id));
        for (const p of sc.parts)
          expect(familyOf(g.parts.find((q) => q.id === p.id)!.inst)).toContain(
            p.inst,
          );
        // No part goes silent (an arrangement only rests it for a phrase).
        for (const p of sc.parts)
          if (g.parts.find((q) => q.id === p.id)!.gen !== "timpani")
            expect(p.notes.length, `${genre} ${p.id}`).toBeGreaterThan(0);
        // Chords only from the mood's own vocabulary (or its turnaround).
        const vocab = new Set([
          ...Object.values(MOOD_DEFS[mood].prog).flat(2),
          MOOD_DEFS[mood].turn.major,
          MOOD_DEFS[mood].turn.minor,
        ]);
        for (const c of sc.chords)
          expect(
            vocab.has(c.symbol) ||
              [...vocab].some((v) => c.symbol.startsWith(v)),
            c.symbol,
          ).toBe(true);
      }
  });

  it("a creator’s own choices still win: instruments, layers, key, speed and length", () => {
    const r: MusicRecipe = {
      ...recipe("driving", "retro", 77, true),
      tempo: 133,
      key: "E",
      bars: 16,
      instruments: { lead: "bell" },
      layers: { drums: false },
    };
    const sc = compose(r);
    expect(sc.bpm).toBe(133);
    expect(sc.bars).toBe(16);
    expect(sc.key).toBe(4);
    expect(sc.parts.find((p) => p.role === "lead")?.inst).toBe("bell");
    expect(sc.parts.some((p) => p.role === "drums")).toBe(false);
  });
});

describe("VARY: the building blocks", () => {
  it("forms: two or three sections, never one letter all through, many shapes", () => {
    const rng = new Rng(5);
    const forms = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const f = makeForm(rng, 4);
      expect(f).toMatch(/^A[ABC]{3}$/);
      expect(new Set(f).size).toBeGreaterThanOrEqual(2);
      forms.add(f);
    }
    expect(forms.size).toBeGreaterThanOrEqual(12);
  });
  it("progressions walk the mood’s own chord moves and are mostly new", () => {
    const pool = MOOD_DEFS.tense.prog.minor;
    const rng = new Rng(9);
    const known = new Set(pool.map((p) => p.join(" ")));
    let fresh = 0;
    for (let i = 0; i < 100; i++) {
      const p = walkProgression(pool, rng);
      expect(p.length).toBeGreaterThanOrEqual(2);
      for (const c of p) expect(pool.flat()).toContain(c);
      if (!known.has(p.join(" "))) fresh++;
    }
    expect(fresh).toBeGreaterThan(60);
  });
  it("a groove played another way keeps the kick and snare on the beat", () => {
    const g = {
      36: "X...x...X...x...",
      38: "....X.......X...",
      42: "x.x.x.x.x.x.x.x.",
    };
    const rng = new Rng(3);
    for (let i = 0; i < 50; i++) {
      const m = mutateGroove(g, rng, 1);
      for (const k of [0, 4, 8, 12]) {
        expect(m[36][k]).toBe(g[36][k]);
        expect(m[38][k]).toBe(g[38][k]);
      }
    }
  });
});

describe("VARY: New tune steers clear of recent tunes", () => {
  it("a seed unlike every recent tune is found, and a repeat is recognised by its music", () => {
    const base = recipe("dread", "industrial", 1, true);
    const a = fingerprint(compose({ ...base, seed: 111 }));
    // The same music under another name and a nudged speed is still the same music.
    expect(similarity(a, { ...a, bpm: a.bpm + 6 })).toBeGreaterThan(TOO_ALIKE);
    let n = 500;
    const recent = Array.from({ length: 30 }, (_, i) =>
      fingerprint(compose({ ...base, seed: 5000 + i })),
    );
    const got = freshSeed(base, recent, compose, () => n++);
    expect(got.alike).toBeLessThan(TOO_ALIKE);
    expect(
      Math.max(...recent.map((p) => similarity(got.print, p))),
    ).toBeCloseTo(got.alike, 6);
    // Offered only seeds that repeat a recent tune, it keeps trying and reports the least alike.
    const same = freshSeed(base, [a], compose, () => 111, 4);
    expect(same.alike).toBeGreaterThan(TOO_ALIKE);
    expect(same.tried).toBe(1);
  });
});
