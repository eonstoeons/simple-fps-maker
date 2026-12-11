/**
 * Measuring tools for the weapon and explosion sounds (tests and the polish
 * notes): render a sound exactly as the game plays it (through `Sounds`, the
 * game's own player, or `playWeapon` for library presets), then read its peak,
 * loudness, length, attack, decay and how its energy splits between the low,
 * middle and high bands. Plain JavaScript on the offline renderer, so it runs
 * in node.
 */
import { Sounds, playWeapon, seeded, type ReloadCue } from './sound';
import { OfflineRenderer, measure } from './sound-offline';
import type { SoundId } from '../project/media';
import { createProject } from '../project/defaults';
import { ALL_WEAPON_IDS, WEAPON_AMMO, isMelee, weaponSettingsOf } from '../project/rules';
import { WEAPONS, type WeaponDef } from './weapons';

export type Render = { left: Float32Array; right: Float32Array; sampleRate: number };

/** A second-order filter (Audio EQ Cookbook), run over a mono signal. */
function biquad(x: Float32Array, sr: number, type: 'lowpass' | 'highpass', f: number, q = Math.SQRT1_2): Float32Array {
  const w = (2 * Math.PI * f) / sr;
  const cw = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = (type === 'lowpass' ? (1 - cw) / 2 : (1 + cw) / 2) / a0;
  const b1 = (type === 'lowpass' ? 1 - cw : -(1 + cw)) / a0;
  const b2 = b0;
  const a1 = (-2 * cw) / a0;
  const a2 = (1 - alpha) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

const energy = (x: Float32Array) => x.reduce((a, v) => a + v * v, 0);
const mono = (r: Render) => {
  const m = new Float32Array(r.left.length);
  for (let i = 0; i < m.length; i++) m[i] = (r.left[i] + r.right[i]) / 2;
  return m;
};

/** Band edges (Hz) of the six-band print: sub, low, low-mid, mid, presence, air. */
export const BANDS = [100, 300, 1000, 3000, 8000] as const;

export interface Profile {
  peak: number;
  /** Active loudness (dBFS, as the level tests read it) and the loudest 100 ms RMS. */
  loudDb: number;
  maxRmsDb: number;
  /** Seconds until below −60 dBFS for good. */
  length: number;
  /** Milliseconds from the first sound to the loudest 5 ms. */
  attackMs: number;
  /** Milliseconds from the loudest 5 ms until the level has fallen 20 dB. */
  decay20Ms: number;
  /** Share of the energy below 200 Hz, 200 Hz … 2 kHz and above 2 kHz (dB relative to the whole). */
  lowDb: number;
  midDb: number;
  highDb: number;
  /** Share of the energy (0 … 1) in each band of BANDS (six numbers, summing to about 1). */
  bands: number[];
}

/** Everything about one render. */
export function profile(r: Render): Profile {
  const m = measure(r.left, r.right, r.sampleRate);
  const x = mono(r);
  const sr = r.sampleRate;
  const total = Math.max(1e-12, energy(x));
  const low = energy(biquad(x, sr, 'lowpass', 200));
  const high = energy(biquad(x, sr, 'highpass', 2000));
  const mid = Math.max(1e-12, energy(biquad(biquad(x, sr, 'highpass', 200), sr, 'lowpass', 2000)));
  const db = (e: number) => 10 * Math.log10(Math.max(1e-12, e) / total);
  // Six bands from a ladder of low-passes (each band = the next low-pass minus this one, by energy).
  const cum = BANDS.map((f) => energy(biquad(biquad(x, sr, 'lowpass', f), sr, 'lowpass', f)) / total);
  const bands: number[] = [];
  let prev = 0;
  for (const c of cum) {
    bands.push(Math.max(0, c - prev));
    prev = Math.max(prev, c);
  }
  bands.push(Math.max(0, 1 - prev));
  // The envelope in 5 ms blocks.
  const win = Math.max(1, Math.round(0.005 * sr));
  const env: number[] = [];
  for (let s = 0; s + win <= x.length; s += win) {
    let a = 0;
    for (let i = s; i < s + win; i++) a += x[i] * x[i];
    env.push(Math.sqrt(a / win));
  }
  let top = 0;
  for (let i = 1; i < env.length; i++) if (env[i] > env[top]) top = i;
  const first = env.findIndex((v) => v > env[top] * 0.01);
  let fall = top;
  while (fall < env.length && env[fall] > env[top] * 0.1) fall++;
  return {
    peak: m.peak,
    loudDb: m.loudDb,
    maxRmsDb: m.maxRmsDb,
    length: m.length,
    attackMs: (top - Math.max(0, first)) * 5,
    decay20Ms: (fall - top) * 5,
    lowDb: db(low),
    midDb: db(mid),
    highDb: db(high),
    bands,
  };
}

/** How far apart two sounds are: the band print (sum of differences, 0 … 2) plus the decay (relative difference). */
export function distance(a: Profile, b: Profile): number {
  let d = 0;
  for (let i = 0; i < a.bands.length; i++) d += Math.abs(a.bands[i] - b.bands[i]);
  const dec = Math.abs(a.decay20Ms - b.decay20Ms) / Math.max(20, a.decay20Ms, b.decay20Ms);
  return d + dec;
}

/** Math.random made repeatable while `fn` runs (the game's own sounds use it). */
export function withSeed<T>(seed: number, fn: () => T): T {
  const was = Math.random;
  Math.random = seeded(seed);
  try {
    return fn();
  } finally {
    Math.random = was;
  }
}

/** One of the game's own sounds, played the way the game plays it (Sounds.play, the effects output at 0.5). */
export function renderGame(id: SoundId, seed = 1, seconds = 3, sr = 32000, size?: number): Render {
  return withSeed(seed, () => {
    const r = new OfflineRenderer(sr);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    if (size === undefined) s.play(id);
    else s.play(id, 0, undefined, { size });
    return r.render(seconds);
  });
}

/** A weapon preset at a pitch, as a weapon library weapon plays it (Sounds.weapon). */
export function renderWeapon(preset: string, pitch = 1, seed = 1, seconds = 3, sr = 32000): Render {
  return withSeed(seed, () => {
    const r = new OfflineRenderer(sr);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    s.weapon(preset, { pitch });
    return r.render(seconds);
  });
}

/** A weapon preset straight from playWeapon with a seeded random source (for library presets in tests). */
export function renderPreset(preset: string, pitch = 1, seed = 1, seconds = 3, sr = 32000): Render {
  const r = new OfflineRenderer(sr);
  const out = r.createGain();
  out.gain.value = 0.5;
  out.connect(r.destination);
  playWeapon(r.asContext, out as unknown as AudioNode, preset, { pitch, rng: seeded(seed) });
  return r.render(seconds);
}

/**
 * Held fire: `seconds` of shots every `every` seconds, each as the game plays it (a game sound id, or a
 * library preset at a pitch). Rendered a little longer so the last shot dies away.
 */
export function renderSustained(sound: { id: SoundId } | { preset: string; pitch: number }, every: number, seconds = 2, seed = 1, sr = 32000): Render {
  return withSeed(seed, () => {
    const r = new OfflineRenderer(sr);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    for (let t = 0; t < seconds - 1e-9; t += every)
      r.at(t, () => {
        if ('id' in sound) s.play(sound.id);
        else s.weapon(sound.preset, { pitch: sound.pitch });
      });
    return r.render(seconds + 1);
  });
}

/** Several explosions at once (or a few hundredths of a second apart: `gaps`), as a chain of barrels sets them off. */
export function renderBlasts(gaps: readonly number[], seed = 1, seconds = 4, sr = 32000, size?: number): Render {
  return withSeed(seed, () => {
    const r = new OfflineRenderer(sr);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    for (const g of gaps)
      r.at(g, () => {
        if (size === undefined) s.play('explosion');
        else s.play('explosion', 0, undefined, { size });
      });
    return r.render(seconds);
  });
}

/** A reload as the game starts it: the game's reload sound with its cue (reloadCue), for `seconds` plus a little. */
export function renderReload(id: 'reload' | 'crossbow_reload', cue: ReloadCue, seed = 1, sr = 32000): Render {
  return withSeed(seed, () => {
    const r = new OfflineRenderer(sr);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    s.play(id, 0, undefined, { reload: cue });
    return r.render(cue.seconds + 0.6);
  });
}

/**
 * Every weapon that reloads with a sound, as a new game has it (the game's own and the weapon library's,
 * with their settings: reload time, magazine, and a crossbow's archery), the way game.ts weaponDefs makes them.
 */
export function reloadingWeapons(): WeaponDef[] {
  const settings = createProject('Reloads').settings;
  const out: WeaponDef[] = [];
  for (const w of ALL_WEAPON_IDS) {
    const s = weaponSettingsOf(settings, w);
    const d: WeaponDef = { ...WEAPONS[w], magazine: isMelee(w) ? 0 : s.magazine, reload: isMelee(w) ? 0 : s.reload };
    if (s.archery && d.projectile) {
      if (s.archery.draw > 0) d.magazine = 1;
      d.archery = s.archery;
    }
    // As game.ts startReload: no magazine or ammunition, a bow nocking its next arrow, a thrown weapon taking the next one: no reload sound.
    if (!d.magazine || !WEAPON_AMMO[w] || d.archery?.draw || (d.thrown && d.reload < 0.3)) continue;
    out.push(d);
  }
  return out;
}

/** Held fire: [name, sound, seconds between shots] (the game's own and weapon library weapons, at their rates). */
export const SUSTAINED: [string, { id: SoundId } | { preset: string; pitch: number }, number][] = [
  ['rifle', { id: 'rifle' }, 0.1],
  ['smg', { id: 'smg' }, 0.075],
  ['minigun', { id: 'minigun' }, 0.055],
  ['plasma', { id: 'plasma' }, 0.11],
  ['dual_smgs', { preset: 'smg', pitch: 1.05 }, 1 / 22],
  ['light_smg', { preset: 'smg', pitch: 1.15 }, 1 / 15],
  ['rotary_cannon', { preset: 'minigun', pitch: 0.7 }, 1 / 14],
  ['gatling', { preset: 'minigun', pitch: 0.6 }, 1 / 9],
  ['lmg', { preset: 'rifle', pitch: 0.9 }, 1 / 11],
  ['gpmg', { preset: 'rifle', pitch: 0.78 }, 1 / 10],
  ['hmg', { preset: 'rifle', pitch: 0.6 }, 1 / 8],
  ['military_rifle', { preset: 'rifle', pitch: 0.95 }, 1 / 10],
  ['scifi_rifle', { preset: 'pulse', pitch: 0.9 }, 1 / 9],
  ['laser_rifle', { preset: 'laser', pitch: 0.9 }, 1 / 8],
  ['energy_cannon', { preset: 'particle', pitch: 0.9 }, 1 / 10],
  ['alien_rifle', { preset: 'bio', pitch: 1 }, 1 / 8],
  ['nail_gun', { preset: 'nailgun', pitch: 1 }, 1 / 10],
  ['freeze_gun', { preset: 'freeze', pitch: 1 }, 1 / 9],
  ['shock_gun', { preset: 'tesla', pitch: 1 }, 1 / 6],
  ['heavy_shotgun', { preset: 'auto-shotgun', pitch: 0.85 }, 1 / 3.5],
  ['drum_shotgun', { preset: 'auto-shotgun', pitch: 0.95 }, 1 / 3],
  ['suppressed_smg', { preset: 'suppressed', pitch: 1.22 }, 1 / 13],
  ['suppressed_rifle', { preset: 'suppressed', pitch: 0.88 }, 1 / 10],
  ['lmg-preset', { preset: 'lmg', pitch: 1 }, 1 / 11],
  ['hmg-preset', { preset: 'hmg', pitch: 1 }, 1 / 8],
];
