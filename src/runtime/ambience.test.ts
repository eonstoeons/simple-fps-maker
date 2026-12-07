// Checks every ambience: it fades in, holds at its level without drop-outs or
// clipping, its spots happen, and it fades out when stopped.
//
//   SFM_AUDIO_CALIBRATE=1 npx vitest run src/runtime/ambience.test.ts   re-measures the level trims
//   SFM_AUDIO_WAV=1 npx vitest run src/runtime/ambience.test.ts         writes WAVs to tools/art/out/audio/ambience/

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeWav } from '../music/wav';
import { MUSIC_LIBRARY } from '../music/library';
import { STINGERS } from '../music/stingers';
import { GAME_SOUNDS } from '../project/media';
import { AMBIENCE_PRESETS, ambienceTarget, startAmbience } from './ambience';
import { LOOP_PRESETS, SOUND_PRESETS, WEAPON_SOUNDS, seeded } from './sound';
import { VOICE_PRESETS } from './voices';
import { OfflineRenderer, measure, renderSound, slice, windowsDb } from './sound-offline';

const SR = 32000;
const CALIBRATE = !!process.env.SFM_AUDIO_CALIBRATE;
const WAV = !!process.env.SFM_AUDIO_WAV;
const LEVELS_FILE = join(__dirname, 'sound-levels.json');
const WAV_DIR = join(__dirname, '../../tools/art/out/audio/ambience');
const WINDOW = 5;
const SLOW = 900_000;

type Render = { left: Float32Array; right: Float32Array; sampleRate: number };
const rs = (r: Render) => [r.left, r.right, r.sampleRate] as const;

/** Run an ambience as the game would: ticked every 100 ms, stopped near the end. */
function run(id: string, seconds: number, seed = 1, sr = SR, stopAt = seconds - 1.5): Render {
  return renderSound(
    seconds,
    (ctx, d, at) => {
      const h = startAmbience(ctx, d, id, { rng: seeded(seed), fade: 1 });
      for (let t = 0.1; t < seconds; t += 0.1) at(t, () => h?.tick());
      at(stopAt, () => h?.stop(1));
    },
    sr,
  );
}

describe.runIf(CALIBRATE)('calibrate the ambience trims', () => {
  it(
    'measures every ambience and trims it to its level',
    () => {
      const l = JSON.parse(readFileSync(LEVELS_FILE, 'utf8')) as { ambience?: Record<string, number> };
      const amb = l.ambience ?? {};
      for (const { id } of AMBIENCE_PRESETS) {
        const got = [1, 2].map((s) => measure(...rs(slice(run(id, 16, s), 2, 14))).loudDb);
        const mean = 10 * Math.log10(got.reduce((a, x) => a + Math.pow(10, x / 10), 0) / got.length);
        amb[id] = Math.round(Math.max(-30, Math.min(30, (amb[id] ?? 0) + ambienceTarget(id) - mean)) * 10) / 10;
      }
      writeFileSync(LEVELS_FILE, JSON.stringify({ ...l, ambience: amb }, null, 1) + '\n');
    },
    SLOW,
  );
});

describe.runIf(WAV)('ambience WAVs to listen to', () => {
  it(
    'writes 20 seconds of every ambience',
    () => {
      mkdirSync(WAV_DIR, { recursive: true });
      for (const { id } of AMBIENCE_PRESETS) writeFileSync(join(WAV_DIR, `${id}.wav`), encodeWav(run(id, 20, 1, 32000, 30)));
    },
    SLOW,
  );
});

describe('ambience', () => {
  it(
    'every ambience holds steady at its level, never clips, and fades out when stopped',
    () => {
      const off: string[] = [];
      for (const { id } of AMBIENCE_PRESETS) {
        const r = run(id, 12);
        const body = slice(r, 2, 10);
        const m = measure(...rs(body));
        expect(m.bad, id).toBe(false);
        expect(m.peak, id).toBeLessThan(0.98);
        expect(Math.abs(m.dc), id).toBeLessThan(0.01);
        if (Math.abs(m.loudDb - ambienceTarget(id)) > WINDOW) off.push(`${id}: ${m.loudDb.toFixed(1)} dB, wants ${ambienceTarget(id)}`);
        // No drop-outs: every second has the bed in it.
        const w = windowsDb(...rs(r), 2, 10, 1);
        expect(Math.min(...w), `${id} drop-out`).toBeGreaterThan(Math.max(...w) - 24);
        expect(measure(...rs(slice(r, 11.6, 12))).peak, `${id} stopped`).toBeLessThan(0.002);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it('the spots happen: a ticked ambience is its bed plus calls you can hear', () => {
    // The same seed builds the same bed, so what is left after taking the bed away is the spots.
    const ticked = run('forest', 10, 4, SR, 99);
    const bed = renderSound(10, (ctx, d) => void startAmbience(ctx, d, 'forest', { rng: seeded(4), fade: 1, spots: false }), SR);
    const spots = { left: ticked.left.map((x, i) => x - bed.left[i]), right: ticked.right.map((x, i) => x - bed.right[i]), sampleRate: SR };
    const bedDb = measure(...rs(slice(bed, 1, 10))).loudDb;
    const spotsDb = measure(...rs(slice(spots, 1, 10))).loudDb;
    expect(spotsDb).toBeGreaterThan(bedDb - 15);
    expect(spotsDb).toBeLessThan(bedDb + 15);
    // ...and between calls nothing is left (the bed really was the same).
    expect(Math.min(...windowsDb(...rs(spots), 1, 10, 0.25))).toBeLessThan(bedDb - 30);
  });

  it('every claim in docs/catalog/claims/audio.json names a real sound, voice, loop, ambience, tune or stinger', () => {
    const claims = JSON.parse(readFileSync(join(__dirname, '../../docs/catalog/claims/audio.json'), 'utf8')) as { name: string; covers?: string[] }[];
    const known = new Set([
      ...GAME_SOUNDS.map((s) => s.id),
      ...SOUND_PRESETS.map((s) => s.id),
      ...WEAPON_SOUNDS.map((s) => s.id),
      ...LOOP_PRESETS.map((s) => s.id),
      ...VOICE_PRESETS.map((s) => s.id),
      ...AMBIENCE_PRESETS.map((s) => s.id),
    ]);
    const music = new Set(MUSIC_LIBRARY.map((t) => t.id));
    const stingers = new Set(STINGERS.map((s) => s.id as string));
    const bad: string[] = [];
    for (const c of claims)
      for (const ref of c.covers ?? []) {
        const [kind, id] = ref.split(':');
        const ok =
          kind === 'sound'
            ? id.includes('*')
              ? GAME_SOUNDS.some((s) => new RegExp(`^${id.replace('*', '.*')}$`).test(s.id))
              : known.has(id)
            : kind === 'music'
              ? music.has(id)
              : kind === 'stinger' && stingers.has(id);
        if (!ok) bad.push(`${c.name}: ${ref}`);
      }
    expect(bad).toEqual([]);
  });

  it('an unknown ambience gives no handle', () => {
    const r = new OfflineRenderer(SR);
    expect(startAmbience(r.asContext, r.asContext.destination, 'nope')).toBeNull();
  });
});
