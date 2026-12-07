// Checks every creature voice: every preset has every kind of sound, every
// variation plays, none clips, each sits at its loudness, pitch follows size,
// and the list in docs/catalog/claims/voice-presets.md matches the code.
//
//   SFM_AUDIO_CALIBRATE=1 npx vitest run src/runtime/voices.test.ts   re-measures the level trims
//   SFM_AUDIO_WAV=1 npx vitest run src/runtime/voices.test.ts         writes WAVs to tools/art/out/audio/voices/

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeWav } from '../music/wav';
import { seeded } from './sound';
import { OfflineRenderer, fingerprint, measure, renderOneShot } from './sound-offline';
import { VOICE_KINDS, VOICE_PRESETS, isClassicVariant, playVoice, playVoiceWith, voiceTarget, voiceVariants, type VoiceKind } from './voices';

const SR = 32000;
const CALIBRATE = !!process.env.SFM_AUDIO_CALIBRATE;
const WAV = !!process.env.SFM_AUDIO_WAV;
const LEVELS_FILE = join(__dirname, 'sound-levels.json');
const WAV_DIR = join(__dirname, '../../tools/art/out/audio/voices');
const WINDOW = 6;
const SLOW = 900_000;

type Render = { left: Float32Array; right: Float32Array; sampleRate: number };
const rs = (r: Render) => [r.left, r.right, r.sampleRate] as const;
const call = (preset: string, kind: VoiceKind, variant: number, seed = 1, pitch = 1, sr = SR) =>
  renderOneShot((ctx, d) => playVoiceWith(ctx, d, preset, kind, { rng: seeded(seed), variant, pitch }), sr, 3, 8);
const meanDb = (xs: number[]) => 10 * Math.log10(xs.reduce((a, x) => a + Math.pow(10, x / 10), 0) / Math.max(1, xs.length));

describe.runIf(CALIBRATE)('calibrate the voice trims', () => {
  it(
    'measures every kind of every preset and trims it to its loudness',
    () => {
      const l = JSON.parse(readFileSync(LEVELS_FILE, 'utf8')) as { voices?: Record<string, (number | number[])[]> };
      const voices = l.voices ?? {};
      for (const { id } of VOICE_PRESETS) {
        const old = voices[id] ?? [0, 0, 0, 0, 0, 0];
        // One trim per variation (they differ a lot: a short click and a long call are not equally loud).
        voices[id] = VOICE_KINDS.map((kind, k) => {
          const was = old[k];
          const per = Array.from({ length: voiceVariants(id, kind) }, (_, v) => {
            if (isClassicVariant(id, kind, v)) return 0;
            const got = (kind === 'step' ? [1, 2, 3] : [1]).map((seed) => measure(...rs(call(id, kind, v, seed))).loudDb);
            const before = (Array.isArray(was) ? was[v] : was) ?? 0;
            return Math.round(Math.max(-30, Math.min(30, before + voiceTarget(id, kind) - meanDb(got))) * 10) / 10;
          });
          return per.length === 1 ? per[0] : per;
        });
      }
      writeFileSync(LEVELS_FILE, JSON.stringify({ ...l, voices }, null, 1) + '\n');
    },
    SLOW,
  );
});

describe.runIf(WAV)('voice WAVs to listen to', () => {
  it(
    'writes every kind of every preset, all its variations one after another',
    () => {
      for (const { id } of VOICE_PRESETS) {
        mkdirSync(join(WAV_DIR, id), { recursive: true });
        for (const kind of VOICE_KINDS) {
          const parts = Array.from({ length: kind === 'step' ? 4 : voiceVariants(id, kind) }, (_, v) =>
            call(id, kind, kind === 'step' ? 0 : v, v + 1, 1, 44100),
          );
          const gap = Math.round(0.5 * 44100);
          const n = parts.reduce((a, p) => a + p.left.length + gap, 0);
          const left = new Float32Array(n);
          const right = new Float32Array(n);
          let at = 0;
          for (const p of parts) {
            left.set(p.left, at);
            right.set(p.right, at);
            at += p.left.length + gap;
          }
          writeFileSync(join(WAV_DIR, id, `${kind}.wav`), encodeWav({ sampleRate: 44100, left, right }));
        }
      }
    },
    SLOW,
  );
});

describe('voice presets', () => {
  it('match the list in docs/catalog/claims/voice-presets.md', () => {
    const doc = readFileSync(join(__dirname, '../../docs/catalog/claims/voice-presets.md'), 'utf8');
    const listed = [...doc.matchAll(/^\| `([a-z-]+)` +\|/gm)].map((m) => m[1]).sort();
    expect(VOICE_PRESETS.map((v) => v.id).sort()).toEqual(listed);
  });

  it('every kind has variations to choose from', () => {
    for (const { id } of VOICE_PRESETS)
      for (const kind of VOICE_KINDS) {
        if (kind === 'step') continue;
        expect(voiceVariants(id, kind), `${id} ${kind}`).toBeGreaterThanOrEqual(2);
      }
  });

  it(
    'every variation of every kind plays, never clips and ends',
    () => {
      for (const { id } of VOICE_PRESETS)
        for (const kind of VOICE_KINDS)
          for (let v = 0; v < voiceVariants(id, kind); v++) {
            const m = measure(...rs(call(id, kind, v)));
            const what = `${id} ${kind} #${v}`;
            expect(m.bad, what).toBe(false);
            expect(m.peak, what).toBeGreaterThan(0.005);
            expect(m.peak, what).toBeLessThan(0.98);
            expect(m.length, what).toBeLessThan(7.5);
            expect(Math.abs(m.dc), what).toBeLessThan(0.01);
          }
    },
    SLOW,
  );

  it(
    'every made-in-code variation sits at its loudness',
    () => {
      const off: string[] = [];
      for (const { id } of VOICE_PRESETS)
        for (const kind of VOICE_KINDS)
          for (let v = 0; v < voiceVariants(id, kind); v++) {
            if (isClassicVariant(id, kind, v)) continue;
            const got = measure(...rs(call(id, kind, v))).loudDb;
            if (Math.abs(got - voiceTarget(id, kind)) > WINDOW) off.push(`${id} ${kind} #${v}: ${got.toFixed(1)} dB, wants ${voiceTarget(id, kind)}`);
          }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'no two presets give the same call',
    () => {
      for (const kind of ['alert', 'idle'] as const) {
        const prints = VOICE_PRESETS.map(({ id }) => ({ id, f: fingerprint(...rs(call(id, kind, 0))) }));
        for (let i = 0; i < prints.length; i++)
          for (let j = i + 1; j < prints.length; j++) {
            const [a, b] = [prints[i].f, prints[j].f];
            const same = Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.002 && Math.abs(a[2] - b[2]) < 1;
            expect(same, `${kind}: ${prints[i].id} = ${prints[j].id}`).toBe(false);
          }
      }
    },
    SLOW,
  );

  it('pitch follows size: a big one is lower and slower than a small one', () => {
    for (const id of ['wolf', 'big-cat', 'theropod', 'songbird', 'zombie']) {
      const big = fingerprint(...rs(call(id, 'alert', 0, 1, 0.7)));
      const small = fingerprint(...rs(call(id, 'alert', 0, 1, 1.4)));
      expect(big[1], `${id} longer`).toBeGreaterThan(small[1]);
      expect(big[2], `${id} lower`).toBeLessThan(small[2]);
    }
  });

  it('plays vary, and an unknown preset still makes a sound', () => {
    const a = call('wolf', 'pain', 0, 1).left;
    const b = call('wolf', 'pain', 0, 2).left;
    let diff = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
    expect(diff).toBeGreaterThan(0.005);
    expect(measure(...rs(call('no-such-beast', 'alert', 0))).peak).toBeGreaterThan(0.01);
  });

  it('playVoice plays with just a preset and a kind', () => {
    const r = new OfflineRenderer(SR);
    const ctx = r.asContext;
    playVoice(ctx, ctx.destination, 'dog', 'alert');
    playVoice(ctx, ctx.destination, 'elephant', 'step', 0.8, 0.5);
    expect(measure(...rs(r.render(3))).peak).toBeGreaterThan(0.01);
  });
});
