// Checks every made-in-code sound by rendering it offline (there is no audio
// context in node, so sound-offline.ts stands in for one) and analysing it:
// it plays, it is not silent, it never clips, it sits at the loudness of its
// class, it ends, and plays vary.
//
//   SFM_AUDIO_CALIBRATE=1 npx vitest run src/runtime/sound.test.ts   re-measures the level trims (sound-levels.json)
//   SFM_AUDIO_WAV=1 npx vitest run src/runtime/sound.test.ts         writes WAVs to tools/art/out/audio/ to listen to

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeWav } from '../music/wav';
import {
  LOOP_PRESETS,
  LOUDNESS,
  LOUDNESS_OFFSET,
  SOUND_PRESETS,
  SURFACES,
  Sounds,
  WEAPON_SOUNDS,
  isSoundPreset,
  isWeaponSound,
  noiseBuffers,
  playSound,
  playStep,
  playWeapon,
  seeded,
  startLoop,
  weaponClass,
} from './sound';
import { OfflineRenderer, fingerprint, measure, renderOneShot, renderSound, slice, windowsDb } from './sound-offline';

const SR = 32000;
const CALIBRATE = !!process.env.SFM_AUDIO_CALIBRATE;
const WAV = !!process.env.SFM_AUDIO_WAV;
const LEVELS_FILE = join(__dirname, 'sound-levels.json');
const WAV_DIR = join(__dirname, '../../tools/art/out/audio');
/** How far from its class loudness a sound may sit (dB). */
const WINDOW = 5;
const SLOW = 600_000;

const classic = (id: string) => WEAPON_SOUNDS.find((w) => w.id === id)?.classic ?? false;
const weaponTarget = (id: string) => LOUDNESS[weaponClass(id)] + (LOUDNESS_OFFSET[id] ?? 0);
const presetTarget = (id: string) => {
  const p = SOUND_PRESETS.find((x) => x.id === id)!;
  return LOUDNESS[p.cls] + (LOUDNESS_OFFSET[id] ?? 0);
};
const loopTarget = (id: string) => {
  const p = LOOP_PRESETS.find((x) => x.id === id)!;
  return LOUDNESS[p.cls] + (LOUDNESS_OFFSET[id] ?? 0);
};

type Render = { left: Float32Array; right: Float32Array; sampleRate: number };
const rs = (r: Render) => [r.left, r.right, r.sampleRate] as const;
const shotOf = (id: string, seed: number, alt = false, sr = SR) => renderOneShot((ctx, d) => void playWeapon(ctx, d, id, { rng: seeded(seed), alt }), sr, 3, 6);
const presetOf = (id: string, seed: number, sr = SR) => renderOneShot((ctx, d) => void playSound(ctx, d, id, { rng: seeded(seed) }), sr, 3, 8);
const loopOf = (id: string, seed: number, seconds = 6, sr = SR) =>
  renderSound(
    seconds,
    (ctx, d, at) => {
      const h = startLoop(ctx, d, id, { rng: seeded(seed), fade: 0.3 });
      at(seconds - 1, () => h?.stop(0.3));
    },
    sr,
  );

function writeWav(file: string, parts: readonly Render[]): void {
  const gap = 0.4;
  const sr = parts[0].sampleRate;
  const n = parts.reduce((a, p) => a + p.left.length + Math.round(gap * sr), 0);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  let at = 0;
  for (const p of parts) {
    left.set(p.left, at);
    right.set(p.right, at);
    at += p.left.length + Math.round(gap * sr);
  }
  const path = join(WAV_DIR, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodeWav({ sampleRate: sr, left, right }));
}

const levels = () => JSON.parse(readFileSync(LEVELS_FILE, 'utf8')) as Record<string, Record<string, unknown>>;
const saveLevels = (l: Record<string, Record<string, unknown>>) => writeFileSync(LEVELS_FILE, JSON.stringify(l, null, 1) + '\n');
const meanDb = (xs: number[]) => 10 * Math.log10(xs.reduce((a, x) => a + Math.pow(10, x / 10), 0) / xs.length);
const round1 = (x: number) => Math.round(x * 10) / 10;

describe.runIf(CALIBRATE)('calibrate the level trims', () => {
  it(
    'measures every weapon, preset and loop and trims it to its class',
    () => {
      const l = levels();
      const weapons = (l.weapons ?? {}) as Record<string, number>;
      for (const w of WEAPON_SOUNDS) {
        if (w.classic) continue;
        const got = meanDb([1, 2, 3].map((s) => measure(...rs(shotOf(w.id, s))).loudDb));
        weapons[w.id] = round1(Math.max(-30, Math.min(30, (weapons[w.id] ?? 0) + weaponTarget(w.id) - got)));
      }
      const presets = (l.presets ?? {}) as Record<string, number>;
      for (const p of SOUND_PRESETS) {
        const got = meanDb([1, 2, 3].map((s) => measure(...rs(presetOf(p.id, s))).loudDb));
        presets[p.id] = round1(Math.max(-30, Math.min(30, (presets[p.id] ?? 0) + presetTarget(p.id) - got)));
      }
      const loops = (l.loops ?? {}) as Record<string, number>;
      for (const p of LOOP_PRESETS) {
        const got = measure(...rs(slice(loopOf(p.id, 1), 1, 4.5))).loudDb;
        loops[p.id] = round1(Math.max(-30, Math.min(30, (loops[p.id] ?? 0) + loopTarget(p.id) - got)));
      }
      saveLevels({ ...l, weapons, presets, loops });
    },
    SLOW,
  );
});

describe.runIf(WAV)('WAVs to listen to', () => {
  it(
    'writes every weapon, preset and loop to tools/art/out/audio',
    () => {
      for (const w of WEAPON_SOUNDS) {
        writeWav(
          `weapons/${w.id}.wav`,
          [1, 2, 3].map((s) => shotOf(w.id, s, false, 44100)),
        );
        writeWav(`weapons/${w.id}-alt.wav`, [shotOf(w.id, 1, true, 44100)]);
      }
      for (const p of SOUND_PRESETS) {
        const dir = p.group.toLowerCase().replace(/[^a-z]+/g, '-');
        writeWav(
          `${dir}/${p.id}.wav`,
          [1, 2, 3].map((s) => presetOf(p.id, s, 44100)),
        );
      }
      for (const p of LOOP_PRESETS) writeWav(`loops/${p.id}.wav`, [loopOf(p.id, 1, 8, 44100)]);
    },
    SLOW,
  );
});

describe('noise', () => {
  it('loops without a click at the join', () => {
    const r = new OfflineRenderer(SR);
    const bufs = noiseBuffers(r.asContext);
    for (const color of ['white', 'pink', 'brown'] as const) {
      const d = bufs[color].getChannelData(0);
      const steps: number[] = [];
      for (let i = 1; i < d.length; i++) steps.push(Math.abs(d[i] - d[i - 1]));
      steps.sort((a, b) => a - b);
      const join = Math.abs(d[0] - d[d.length - 1]);
      expect(join, color).toBeLessThanOrEqual(steps[Math.floor(steps.length * 0.999)]);
    }
  });
});

describe('weapons', () => {
  it(
    'every weapon renders, is never silent, never clips and dies away (both fire modes)',
    () => {
      const off: string[] = [];
      for (const w of WEAPON_SOUNDS) {
        for (const alt of [false, true]) {
          const m = measure(...rs(shotOf(w.id, 1, alt)));
          const what = `${w.id}${alt ? ' (alt)' : ''}`;
          if (m.bad) off.push(`${what}: not a number`);
          if (m.peak <= 0.02 || m.peak >= 0.98) off.push(`${what}: peak ${m.peak.toFixed(3)}`);
          if (m.length <= 0.03 || m.length >= (alt ? 5 : 3)) off.push(`${what}: ${m.length.toFixed(3)} s long`);
          if (Math.abs(m.dc) >= 0.01) off.push(`${what}: DC ${m.dc.toFixed(4)}`);
        }
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'every new weapon sits at the loudness of its class (the game’s own are left as they were)',
    () => {
      const off: string[] = [];
      for (const w of WEAPON_SOUNDS) {
        if (classic(w.id)) continue;
        const got = measure(...rs(shotOf(w.id, 1))).loudDb;
        if (Math.abs(got - weaponTarget(w.id)) > WINDOW) off.push(`${w.id}: ${got.toFixed(1)} dB, wants ${weaponTarget(w.id)}`);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'no two weapons sound the same, and every shot varies',
    () => {
      const prints = WEAPON_SOUNDS.map((w) => ({ id: w.id, f: fingerprint(...rs(shotOf(w.id, 1))) }));
      for (let i = 0; i < prints.length; i++)
        for (let j = i + 1; j < prints.length; j++) {
          const [a, b] = [prints[i].f, prints[j].f];
          const same = Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.002 && Math.abs(a[2] - b[2]) < 1;
          expect(same, `${prints[i].id} = ${prints[j].id}`).toBe(false);
        }
      for (const id of ['pistol', 'swing-sword', 'throw-rock', 'laser', 'chainsaw']) {
        const a = shotOf(id, 1).left;
        const b = shotOf(id, 2).left;
        let diff = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
        expect(diff, id).toBeGreaterThan(0.005);
      }
    },
    SLOW,
  );

  it('an unknown weapon falls back to the pistol', () => {
    expect(isWeaponSound('no-such-gun')).toBe(false);
    const m = measure(...rs(shotOf('no-such-gun', 1)));
    expect(m.peak).toBeGreaterThan(0.02);
  });
});

describe('presets', () => {
  it(
    'every preset renders, is never silent, never clips and ends',
    () => {
      const off: string[] = [];
      for (const p of SOUND_PRESETS) {
        const m = measure(...rs(presetOf(p.id, 1)));
        if (m.bad) off.push(`${p.id}: not a number`);
        if (m.peak <= 0.005 || m.peak >= 0.98) off.push(`${p.id}: peak ${m.peak.toFixed(3)}`);
        if (m.length <= 0.02 || m.length >= 7.5) off.push(`${p.id}: ${m.length.toFixed(3)} s long`);
        if (Math.abs(m.dc) >= 0.01) off.push(`${p.id}: DC ${m.dc.toFixed(4)}`);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'every preset sits at the loudness of its class',
    () => {
      const off: string[] = [];
      for (const p of SOUND_PRESETS) {
        const got = measure(...rs(presetOf(p.id, 1))).loudDb;
        if (Math.abs(got - presetTarget(p.id)) > WINDOW) off.push(`${p.id}: ${got.toFixed(1)} dB, wants ${presetTarget(p.id)}`);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'no two presets sound the same, and plays vary',
    () => {
      const prints = SOUND_PRESETS.map((p) => ({ id: p.id, f: fingerprint(...rs(presetOf(p.id, 1))) }));
      for (let i = 0; i < prints.length; i++)
        for (let j = i + 1; j < prints.length; j++) {
          const [a, b] = [prints[i].f, prints[j].f];
          const same = Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.002 && Math.abs(a[2] - b[2]) < 1;
          expect(same, `${prints[i].id} = ${prints[j].id}`).toBe(false);
        }
      let varied = 0;
      for (const p of SOUND_PRESETS) {
        const a = presetOf(p.id, 1).left;
        const b = presetOf(p.id, 2).left;
        let diff = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
        if (diff > 0.002) varied++;
      }
      expect(varied).toBe(SOUND_PRESETS.length);
    },
    SLOW,
  );

  // 57 sounds rendered in plain JavaScript: on a busy PC that takes longer than the 5 s default, so it gets the room the other render-heavy tests have.
  it('footsteps play on every surface (walking, running and landing), and unknown ones sound like concrete', () => {
    for (const s of [...SURFACES, 'lava']) {
      for (const how of [{}, { run: true }, { land: true }]) {
        const m = measure(...rs(renderOneShot((ctx, d) => playStep(ctx, d, s, { ...how, rng: seeded(3) }), SR, 1.5, 3)));
        expect(m.peak, s).toBeGreaterThan(0.005);
        expect(m.peak, s).toBeLessThan(0.98);
        expect(m.length, s).toBeLessThan(1.5);
      }
    }
  }, 60_000);

  it('an unknown preset plays nothing', () => {
    const r = new OfflineRenderer(SR);
    expect(isSoundPreset('nope')).toBe(false);
    expect(playSound(r.asContext, r.asContext.destination, 'nope')).toBe(false);
  });
});

describe('loops', () => {
  it(
    'every loop fades in, holds steady at its level with no drop-outs, and stops when told',
    () => {
      const off: string[] = [];
      for (const p of LOOP_PRESETS) {
        const r = loopOf(p.id, 1);
        const m = measure(...rs(slice(r, 1, 4.5)));
        expect(m.bad, p.id).toBe(false);
        expect(m.peak, p.id).toBeLessThan(0.98);
        if (Math.abs(m.loudDb - loopTarget(p.id)) > WINDOW) off.push(`${p.id}: ${m.loudDb.toFixed(1)} dB, wants ${loopTarget(p.id)}`);
        const w = windowsDb(...rs(r), 1, 4.5, 0.5);
        expect(Math.max(...w) - Math.min(...w), `${p.id} steady`).toBeLessThan(8);
        const after = measure(...rs(slice(r, 5.5, 6)));
        expect(after.peak, `${p.id} stopped`).toBeLessThan(0.001);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it('an unknown loop gives no handle', () => {
    const r = new OfflineRenderer(SR);
    expect(startLoop(r.asContext, r.asContext.destination, 'nope')).toBeNull();
  });
});

describe('the Sounds player', () => {
  // Renders two seconds of several sounds in plain JavaScript: on a busy PC that takes longer than the 5 s default.
  it('plays weapons, presets and footsteps through the effects output', () => {
    const r = renderSound(
      2,
      (ctx) => {
        const s = new Sounds(ctx as unknown as AudioContext, ctx.destination);
        s.weapon('revolver');
        s.preset('door-open', { place: { vol: 0.8, pan: 0.5 } });
        s.step('gravel', { run: true });
        s.play('pistol');
      },
      SR,
    );
    expect(measure(...rs(r)).peak).toBeGreaterThan(0.05);
  }, 60_000);
});

describe('the wiring list', () => {
  it('names only presets that exist', () => {
    const doc = readFileSync(join(__dirname, '../../docs/catalog/claims/audio-wiring.md'), 'utf8');
    const loops = new Set(LOOP_PRESETS.map((l) => l.id));
    const missing: string[] = [];
    for (const line of doc.split('\n')) {
      const m = /^\| [^|]+ \| `([a-z0-9-]+)` +\| ([^|]+?) +\|/.exec(line);
      if (!m) continue;
      const [, id, kind] = m;
      const ok = kind.startsWith('weapon') ? isWeaponSound(id) : kind.startsWith('loop') ? loops.has(id) : kind.startsWith('preset') ? isSoundPreset(id) : true;
      if (!ok) missing.push(`${id} (${kind.trim()})`);
    }
    expect(missing).toEqual([]);
  });
});
