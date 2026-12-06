import { describe, expect, it, vi } from 'vitest';
import {
  analyse,
  compose,
  encodeWav,
  MOODS,
  MUSIC_GENRES,
  MUSIC_LIBRARY,
  renderStinger,
  renderTrack,
  renderTrackAsync,
  STINGERS,
  variation,
  type MusicRecipe,
  type MusicTrack,
} from './index';

// Rendering minutes of music is heavy: with every other test running at once it can take a while.
vi.setConfig({ testTimeout: 60_000 });

const SR = 22050;

/** A short, quick recipe for most tests. */
const quick: MusicRecipe = { v: 1, name: 'Test', seed: 42, mood: 'driving', genre: 'retro', intensity: 0.7, tempo: 140, bars: 8 };

function same(a: MusicTrack, b: MusicTrack): boolean {
  if (a.left.length !== b.left.length) return false;
  for (let i = 0; i < a.left.length; i++) if (a.left[i] !== b.left[i] || a.right[i] !== b.right[i]) return false;
  return true;
}

function expectHealthy(tr: MusicTrack) {
  const a = analyse(tr);
  expect(a.bad).toBe(false);
  expect(a.peak).toBeLessThanOrEqual(0.95);
  expect(Math.abs(a.dc)).toBeLessThan(0.01);
  return a;
}

describe('recipes are repeatable', () => {
  it('makes identical samples from the same recipe', () => {
    const a = renderTrack(quick, { sampleRate: SR, layer: 'combat' });
    const b = renderTrack(quick, { sampleRate: SR, layer: 'combat' });
    expect(same(a, b)).toBe(true);
  });

  it('makes different samples from a different seed', () => {
    const a = renderTrack(quick, { sampleRate: SR });
    const b = renderTrack({ ...quick, seed: 43 }, { sampleRate: SR });
    expect(same(a, b)).toBe(false);
  });

  it('renders the same asynchronously, and hands the thread back while it works', async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    const a = await renderTrackAsync(quick, { sampleRate: SR, layer: 'combat', yieldMs: 4 });
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(0);
    expect(same(a, renderTrack(quick, { sampleRate: SR, layer: 'combat' }))).toBe(true);
  });
});

describe('length and timing', () => {
  it('is exactly bars × beats per bar × 60 / bpm seconds', () => {
    for (const r of [quick, { ...quick, tempo: 97, bars: 12 }, { ...quick, genre: 'horror', mood: 'dread', tempo: undefined, bars: 16 } as MusicRecipe]) {
      const tr = renderTrack(r, { sampleRate: SR, layer: 'base' });
      const seconds = (tr.bars * tr.beatsPerBar * 60) / tr.bpm;
      expect(tr.seconds).toBeCloseTo(seconds, 9);
      expect(tr.left.length).toBe(Math.round(seconds * SR));
      expect(tr.right.length).toBe(tr.left.length);
    }
    const fixed = renderTrack({ ...quick, tempo: 120, bars: 8 }, { sampleRate: SR });
    expect(fixed.seconds).toBe(16);
    expect(fixed.left.length).toBe(16 * SR);
  });

  it('handles 3/4 time', () => {
    // Fantasy tracks are sometimes in 3/4: find a seed that is.
    let r: MusicRecipe | null = null;
    for (let seed = 1; seed < 200 && !r; seed++) {
      const c: MusicRecipe = { v: 1, name: 'Waltz', seed, mood: 'calm', genre: 'fantasy', intensity: 0.5, bars: 8 };
      if (compose(c).beatsPerBar === 3) r = c;
    }
    expect(r).not.toBeNull();
    const tr = renderTrack(r!, { sampleRate: SR });
    expect(tr.beatsPerBar).toBe(3);
    expect(tr.left.length).toBe(Math.round(((8 * 3 * 60) / tr.bpm) * SR));
    expectHealthy(tr);
  });

  it('works at 22.05, 32 and 44.1 kHz', () => {
    for (const sr of [22050, 32000, 44100]) {
      const tr = renderTrack({ ...quick, tempo: 120 }, { sampleRate: sr, layer: 'tension' });
      expect(tr.sampleRate).toBe(sr);
      expect(tr.left.length).toBe(16 * sr);
      expect(analyse(tr).loopJump).toBeLessThan(5);
      expectHealthy(tr);
    }
  });
});

describe('adaptive layers', () => {
  const r: MusicRecipe = { v: 1, name: 'Layers', seed: 7, mood: 'tense', genre: 'scifi', intensity: 0.5, bars: 8 };
  const base = renderTrack(r, { sampleRate: SR, layer: 'base' });
  const tension = renderTrack(r, { sampleRate: SR, layer: 'tension' });
  const combat = renderTrack(r, { sampleRate: SR, layer: 'combat' });

  it('are the same length and tempo, so they line up beat for beat', () => {
    expect(tension.left.length).toBe(base.left.length);
    expect(combat.left.length).toBe(base.left.length);
    expect(tension.bpm).toBe(base.bpm);
    expect(combat.bpm).toBe(base.bpm);
  });

  it('get louder and busier from base to combat', () => {
    const [b, t, c] = [base, tension, combat].map((x) => analyse(x).rms);
    expect(t).toBeGreaterThan(b);
    expect(c).toBeGreaterThan(t);
    const score = compose(r);
    const notes = (level: number) => score.parts.filter((p) => p.layers[level]).reduce((n, p) => n + p.notes.length, 0);
    expect(notes(2)).toBeGreaterThan(notes(0) * 1.5);
    // Drums only in combat; percussion from tension up.
    expect(score.parts.find((p) => p.role === 'drums')!.layers).toEqual([false, false, true]);
    expect(score.parts.some((p) => p.role === 'perc' && p.layers[1])).toBe(true);
  });

  it("'full' is the layer the recipe's intensity picks", () => {
    expect(same(renderTrack(r, { sampleRate: SR }), tension)).toBe(true);
    expect(same(renderTrack({ ...r, intensity: 0.1 }, { sampleRate: SR }), renderTrack({ ...r, intensity: 0.1 }, { sampleRate: SR, layer: 'base' }))).toBe(
      true,
    );
  });
});

describe('mix quality', () => {
  it('sits in the loudness window with safe peaks and no DC', () => {
    for (const layer of ['base', 'tension', 'combat'] as const) {
      const a = expectHealthy(renderTrack(quick, { sampleRate: SR, layer }));
      expect(a.rmsDb).toBeGreaterThan(-19);
      expect(a.rmsDb).toBeLessThan(-13);
    }
  });

  it('loops without a click', () => {
    expect(analyse(renderTrack(quick, { sampleRate: SR, layer: 'combat' })).loopJump).toBeLessThan(5);
  });

  it('notices a click at the loop point', () => {
    const n = 10000;
    // A sine that stops at its peak, a quarter of the way through a cycle: a jump at the join.
    const bad = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 10.25 * i) / n));
    const good = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 10 * i) / n));
    expect(analyse({ left: bad, right: bad }).loopJump).toBeGreaterThan(50);
    expect(analyse({ left: good, right: good }).loopJump).toBeLessThan(1.5);
  });

  it('keeps horror dark and retro drums punchy', () => {
    const hf = (tr: MusicTrack) => {
      // Share of the signal's change that is fast (a rough high-frequency measure).
      let d = 0;
      let s = 0;
      for (let i = 1; i < tr.left.length; i++) {
        d += (tr.left[i] - tr.left[i - 1]) ** 2;
        s += tr.left[i] ** 2;
      }
      return d / s;
    };
    const horror = renderTrack({ v: 1, name: 'H', seed: 3, mood: 'dread', genre: 'horror', intensity: 0.2, bars: 8 }, { sampleRate: SR, layer: 'base' });
    const retro = renderTrack(quick, { sampleRate: SR, layer: 'combat' });
    expect(hf(retro)).toBeGreaterThan(hf(horror) * 3);
  });
});

describe('recipe options', () => {
  it('swaps instruments and switches parts off', () => {
    const plain = compose(quick);
    expect(plain.parts.find((p) => p.role === 'lead')!.inst).toBe('lead-square');
    const swapped = compose({ ...quick, instruments: { lead: 'bell' }, layers: { drums: false } });
    expect(swapped.parts.find((p) => p.role === 'lead')!.inst).toBe('bell');
    expect(swapped.parts.some((p) => p.role === 'drums')).toBe(false);
  });

  it('uses the key, scale, swing and reverb it is given', () => {
    const s = compose({ ...quick, key: 'F#', scale: 'dorian' });
    expect(s.key).toBe(6);
    expect(s.scale).toBe('dorian');
    const dry = renderTrack({ ...quick, reverb: 0 }, { sampleRate: SR });
    const wet = renderTrack({ ...quick, reverb: 1 }, { sampleRate: SR });
    expect(same(dry, wet)).toBe(false);
    expect(same(renderTrack({ ...quick, swing: 0.6 }, { sampleRate: SR }), renderTrack(quick, { sampleRate: SR }))).toBe(false);
  });

  it('copes with nonsense', () => {
    const odd = { v: 1, name: 'Odd', seed: -5.5, mood: 'grumpy', genre: 'polka', intensity: 9, tempo: 1000, bars: 3 } as unknown as MusicRecipe;
    const tr = renderTrack(odd, { sampleRate: SR });
    expect(tr.bpm).toBeLessThanOrEqual(220);
    expect(tr.bars).toBe(8);
    expectHealthy(tr);
  });
});

describe('variation', () => {
  it('changes the seed but keeps the style', () => {
    const r = MUSIC_LIBRARY[0].recipe;
    const v1 = variation(r, 1);
    const v2 = variation(r, 2);
    expect(v1.seed).not.toBe(r.seed);
    expect(v2.seed).not.toBe(v1.seed);
    expect(variation(r, 1)).toEqual(v1);
    for (const v of [v1, v2]) {
      expect(v.mood).toBe(r.mood);
      expect(v.genre).toBe(r.genre);
      expect(v.key).toBe(r.key);
      expect(v.scale).toBe(r.scale);
      expect(Number.isInteger(v.seed)).toBe(true);
    }
    expect(same(renderTrack({ ...v1, bars: 8 }, { sampleRate: SR }), renderTrack({ ...r, bars: 8 }, { sampleRate: SR }))).toBe(false);
  });
});

describe('stingers', () => {
  it('has the moments a game needs', () => {
    const ids = STINGERS.map((s) => s.id);
    for (const id of ['victory', 'death', 'secret', 'item', 'boss', 'level-start', 'danger']) expect(ids).toContain(id);
  });

  it('render 2 to 6 seconds of healthy sound, in the recipe key', () => {
    const recipe = MUSIC_LIBRARY.find((t) => t.id === 'blast-radius')!.recipe;
    for (const s of STINGERS) {
      for (const r of [undefined, recipe]) {
        const tr = renderStinger(s.id, r, { sampleRate: SR });
        expect(tr.seconds).toBeGreaterThanOrEqual(2);
        expect(tr.seconds).toBeLessThanOrEqual(6);
        expect(tr.left.length).toBe(Math.round(tr.seconds * SR));
        const a = expectHealthy(tr);
        expect(a.rmsDb).toBeGreaterThan(-26);
        // Rings out to silence.
        expect(Math.abs(tr.left[tr.left.length - 1])).toBeLessThan(0.01);
      }
    }
    const inC = renderStinger('victory', { ...recipe, key: 'C' }, { sampleRate: SR });
    const inE = renderStinger('victory', { ...recipe, key: 'E' }, { sampleRate: SR });
    expect(same(inC, inE)).toBe(false);
  });
});

describe('WAV files', () => {
  it('writes a valid 16-bit stereo RIFF header', () => {
    const tr = renderTrack(quick, { sampleRate: SR });
    const wav = encodeWav(tr);
    const dv = new DataView(wav.buffer);
    const text = (at: number) => String.fromCharCode(...wav.slice(at, at + 4));
    expect(text(0)).toBe('RIFF');
    expect(dv.getUint32(4, true)).toBe(wav.length - 8);
    expect(text(8)).toBe('WAVE');
    expect(text(12)).toBe('fmt ');
    expect(dv.getUint16(20, true)).toBe(1);
    expect(dv.getUint16(22, true)).toBe(2);
    expect(dv.getUint32(24, true)).toBe(SR);
    expect(dv.getUint32(28, true)).toBe(SR * 4);
    expect(dv.getUint16(34, true)).toBe(16);
    expect(text(36)).toBe('data');
    expect(dv.getUint32(40, true)).toBe(tr.left.length * 4);
    expect(wav.length).toBe(44 + tr.left.length * 4);
  });
});

describe('choices and library', () => {
  it('lists every mood and genre with a description', () => {
    const moods = MOODS.map((m) => m.id);
    for (const id of ['dread', 'tense', 'eerie', 'sad', 'calm', 'heroic', 'driving', 'frantic', 'mysterious', 'triumphant']) expect(moods).toContain(id);
    expect(MUSIC_GENRES.map((g) => g.id).sort()).toEqual(['action', 'fantasy', 'horror', 'industrial', 'menu', 'military', 'retro', 'scifi', 'survival']);
    for (const c of [...MOODS, ...MUSIC_GENRES]) expect(c.description.length).toBeGreaterThan(20);
  });

  it('has 30 to 40 small, JSON-safe tracks covering every mood and genre', () => {
    expect(MUSIC_LIBRARY.length).toBeGreaterThanOrEqual(30);
    expect(MUSIC_LIBRARY.length).toBeLessThanOrEqual(40);
    expect(new Set(MUSIC_LIBRARY.map((t) => t.id)).size).toBe(MUSIC_LIBRARY.length);
    for (const m of MOODS) expect(MUSIC_LIBRARY.some((t) => t.recipe.mood === m.id)).toBe(true);
    for (const g of MUSIC_GENRES) expect(MUSIC_LIBRARY.some((t) => t.recipe.genre === g.id)).toBe(true);
    for (const place of ['hospital', 'demon base', 'bunker', 'space station', 'keep', 'outpost', 'title', 'boss']) {
      expect(MUSIC_LIBRARY.some((t) => t.tags.includes(place))).toBe(true);
    }
    for (const t of MUSIC_LIBRARY) {
      const json = JSON.stringify(t.recipe);
      expect(JSON.parse(json)).toEqual(t.recipe);
      expect(json.length).toBeLessThan(250);
      expect(t.recipe.v).toBe(1);
    }
  });
});
