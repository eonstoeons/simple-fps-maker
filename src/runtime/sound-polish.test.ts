/**
 * The weapon sound, explosion and reload polish (owner, 2026-12-10): measured as the game plays them, on the
 * offline renderer. Peaks stay under a ceiling (one shot, two seconds of held fire, four explosions at once,
 * every reload), no sound got louder to fake power, neighbouring weapons stay apart, every library weapon's
 * sound exists, every weapon that reloads has a reload that fits inside its reload time, a reload cut short
 * goes quiet, and the game's long noise bursts play to their end.
 */
import { describe, expect, it } from 'vitest';
import { PACK_WEAPON_LIST, getPackWeapon } from '../assets/weaponPacks';
import { isSoundId, type SoundId } from '../project/media';
import { OfflineRenderer } from './sound-offline';
import { Sounds, blastSize, isSoundPreset, isWeaponSound, reloadCue, type ReloadCue, type ReloadStyle } from './sound';
import {
  SUSTAINED,
  distance,
  profile,
  reloadingWeapons,
  renderBlasts,
  renderGame,
  renderReload,
  renderSustained,
  renderWeapon,
  withSeed,
  type Render,
} from './sound-polish-measure';
import { WEAPONS } from './weapons';
import type { WeaponId } from '../project/types';

const SLOW = 600_000;
/** Below full scale with room to spare: nothing the polish touched may come near clipping. */
const CEILING = 0.98;
/** A single shot, reload or handling sound stays well under it. */
const ONE_CEILING = 0.9;

/**
 * Active loudness (dBFS) of the game's own sounds before the polish (seed 1, as measured on 2026-12-10 with
 * sound-polish.measure.test.ts): a polished sound may not be more than 1.5 dB louder (no faking power with
 * level) nor much quieter (its place in the mix kept).
 */
const BEFORE: Partial<Record<SoundId, number>> = {
  pistol: -23.7,
  magnum: -20.4,
  shotgun: -23.4,
  double: -20.0,
  rifle: -23.8,
  smg: -30.2,
  minigun: -29.0,
  sniper: -21.0,
  rocket: -32.2,
  grenade: -24.1,
  plasma: -32.8,
  explosion: -21.6,
  spin: -41.2,
  reload: -29.8,
  empty: -34.9,
  switch: -41.8,
};

/** RMS (dBFS) of a stretch of a render. */
function windowDb(r: Render, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from * r.sampleRate));
  const b = Math.min(r.left.length, Math.floor(to * r.sampleRate));
  let e = 0;
  for (let i = a; i < b; i++) e += (r.left[i] * r.left[i] + r.right[i] * r.right[i]) / 2;
  return 10 * Math.log10(e / Math.max(1, b - a) + 1e-20);
}

describe('weapon sound polish: levels', () => {
  it(
    'every polished game sound stays under the ceiling and at its old loudness (no louder by more than 1.5 dB)',
    () => {
      const off: string[] = [];
      for (const [id, before] of Object.entries(BEFORE) as [SoundId, number][]) {
        for (const seed of [1, 2, 3]) {
          const p = profile(renderGame(id, seed, id === 'explosion' ? 3 : 2));
          if (p.peak >= ONE_CEILING) off.push(`${id} (seed ${seed}) peaks at ${p.peak.toFixed(3)}`);
          if (seed === 1 && p.loudDb > before + 1.5) off.push(`${id} is ${(p.loudDb - before).toFixed(1)} dB louder than before`);
          if (seed === 1 && p.loudDb < before - 3.5) off.push(`${id} is ${(before - p.loudDb).toFixed(1)} dB quieter than before`);
        }
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'two seconds of held fire from every automatic weapon stays under the ceiling',
    () => {
      const off: string[] = [];
      for (const [name, sound, every] of SUSTAINED) {
        const p = profile(renderSustained(sound, every, 2, 1));
        if (p.peak >= CEILING) off.push(`${name}: ${p.peak.toFixed(3)}`);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'four explosions at once (any size) and a chain of them stay under the ceiling',
    () => {
      const off: string[] = [];
      for (const size of [0.5, 1, 1.5, 2])
        for (const seed of [1, 2, 3, 4]) {
          const p = renderBlasts([0, 0, 0, 0], seed, 2.5, 32000, size);
          const peak = profile(p).peak;
          if (peak >= CEILING) off.push(`four of size ${size} (seed ${seed}): ${peak.toFixed(3)}`);
        }
      for (const gaps of [
        [0, 0.12, 0.21, 0.33],
        [0, 0.02, 0.05, 0.08, 0.3, 0.31],
      ]) {
        const peak = profile(renderBlasts(gaps, 1, 3)).peak;
        if (peak >= CEILING) off.push(`chain ${gaps.join(',')}: ${peak.toFixed(3)}`);
      }
      // Before the polish four at once reached 2.45 (clipped hard).
      expect(off).toEqual([]);
    },
    SLOW,
  );
});

describe('weapon sound polish: character', () => {
  it(
    'neighbouring weapons stay apart (band balance and decay), more than a shot differs from the next',
    () => {
      const g = (id: SoundId) => profile(renderGame(id, 1, 2));
      const w = (preset: string, pitch: number) => profile(renderWeapon(preset, pitch, 1, 2));
      const pairs: [string, ReturnType<typeof g>, string, ReturnType<typeof g>][] = [];
      const near: [SoundId, SoundId][] = [
        ['pistol', 'smg'],
        ['pistol', 'magnum'],
        ['pistol', 'rifle'],
        ['rifle', 'smg'],
        ['rifle', 'minigun'],
        ['smg', 'minigun'],
        ['rifle', 'sniper'],
        ['magnum', 'sniper'],
        ['shotgun', 'double'],
        ['shotgun', 'rocket'],
        ['double', 'rocket'],
        ['rocket', 'grenade'],
        ['grenade', 'plasma'],
      ];
      const cache = new Map<SoundId, ReturnType<typeof g>>();
      const of = (id: SoundId) => cache.get(id) ?? (cache.set(id, g(id)), cache.get(id)!);
      for (const [a, b] of near) pairs.push([a, of(a), b, of(b)]);
      // The weapon library's suppressed weapons (one preset at four pitches) and the self-loading shotguns.
      const sp = w('suppressed', 1);
      const ss = w('suppressed', 1.22);
      const sr = w('suppressed', 0.88);
      const sn = w('suppressed', 0.72);
      pairs.push(['suppressed pistol', sp, 'suppressed smg', ss], ['suppressed smg', ss, 'suppressed rifle', sr], ['suppressed rifle', sr, 'suppressed sniper', sn]);
      pairs.push(['suppressed pistol', sp, 'pistol', of('pistol')], ['auto-shotgun', w('auto-shotgun', 1), 'shotgun', of('shotgun')]);
      const off = pairs.map(([a, pa, b, pb]) => ({ a, b, d: distance(pa, pb) })).filter((x) => x.d < 0.2);
      expect(off.map((x) => `${x.a} ~ ${x.b}: ${x.d.toFixed(2)}`)).toEqual([]);
    },
    SLOW,
  );

  it(
    'a held trigger never repeats one shot exactly, but the variation is subtle',
    () => {
      for (const id of ['pistol', 'rifle', 'shotgun', 'sniper', 'magnum'] as SoundId[]) {
        const a = renderGame(id, 1, 1);
        const b = renderGame(id, 2, 1);
        let diff = 0;
        for (let i = 0; i < a.left.length; i++) diff += Math.abs(a.left[i] - b.left[i]);
        expect(diff, id).toBeGreaterThan(0);
        const [pa, pb] = [profile(a), profile(b)];
        expect(Math.abs(pa.loudDb - pb.loudDb), `${id} loudness from shot to shot`).toBeLessThan(1.5);
      }
    },
    SLOW,
  );

  it(
    'an explosion is bigger with its blast: longer and deeper, not much louder at its peak',
    () => {
      const [s, m, l] = [0.5, 1, 2].map((size) => profile(renderBlasts([0], 1, 3, 32000, size)));
      expect(s.length).toBeLessThan(m.length);
      expect(m.length).toBeLessThan(l.length);
      expect(s.lowDb).toBeLessThan(m.lowDb);
      expect(m.lowDb).toBeLessThan(l.lowDb);
      expect(l.peak).toBeLessThan(0.8);
      expect(l.peak - m.peak).toBeLessThan(0.15);
      // The game's sizes: a rocket and a grenade near 1, a barrel a little more, bad numbers a plain blast.
      expect(blastSize(90, 1.8)).toBeCloseTo(0.98, 1);
      expect(blastSize(80, 2.2)).toBeCloseTo(1.02, 1);
      expect(blastSize(80, 2.5)).toBeGreaterThan(blastSize(80, 2.2));
      expect(blastSize(Number.NaN, -1)).toBe(1);
      expect(blastSize(1e6, 50)).toBe(2);
      expect(blastSize(1, 0.1)).toBe(0.4);
    },
    SLOW,
  );

  it('the game\'s long noise bursts play to their end (the one-second noise loops; an explosion is not cut short)', () => {
    const r = new OfflineRenderer(16000);
    const made: { loop: boolean; buffer: { duration: number } | null }[] = [];
    const make = r.createBufferSource.bind(r);
    r.createBufferSource = () => {
      const s = make();
      made.push(s as unknown as { loop: boolean; buffer: { duration: number } | null });
      return s;
    };
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    s.play('explosion');
    s.play('boss_death');
    const short = made.filter((m) => m.buffer && m.buffer.duration <= 1.01);
    expect(short.length).toBeGreaterThan(0);
    expect(short.every((m) => m.loop)).toBe(true);
    expect(profile(renderGame('explosion', 1, 3)).length).toBeGreaterThan(0.8);
  });
});

describe('weapon sound polish: the weapon library', () => {
  it('every library weapon plays a sound that exists (and a recording it keeps is one of the game\'s own sounds)', () => {
    const off: string[] = [];
    for (const p of PACK_WEAPON_LIST) {
      if (!isWeaponSound(p.sound.preset) && !isSoundPreset(p.sound.preset)) off.push(`${p.id}: ${p.sound.preset}`);
      if (p.sound.recording !== undefined && !isSoundId(p.sound.recording)) off.push(`${p.id} keeps ${p.sound.recording}`);
      const d = WEAPONS[p.id as WeaponId];
      if (d?.sound?.preset !== p.sound.preset || d.sound.recording !== p.sound.recording) off.push(`${p.id}: its def plays another sound`);
    }
    expect(off).toEqual([]);
  });

  it('suppressed weapons sound suppressed and self-loading shotguns do not pump after every shot', () => {
    for (const [id, was] of [
      ['suppressed_pistol', 'pistol'],
      ['suppressed_smg', 'smg'],
      ['suppressed_rifle', 'rifle'],
      ['suppressed_sniper', 'sniper'],
    ])
      expect(getPackWeapon(id)?.sound, id).toMatchObject({ preset: 'suppressed', recording: was });
    for (const id of ['combat_shotgun', 'semi_shotgun', 'heavy_shotgun', 'drum_shotgun']) expect(getPackWeapon(id)?.sound, id).toMatchObject({ preset: 'auto-shotgun', recording: 'shotgun' });
    expect(getPackWeapon('flare_pistol')?.sound).toMatchObject({ preset: 'flare', recording: 'grenade' });
    // Pump-action shotguns keep the pump.
    expect(getPackWeapon('tactical_shotgun')?.sound.preset).toBe('shotgun');
  });

  it('a creator\'s recording of the sound a weapon used to play still plays for it', () => {
    const r = new OfflineRenderer(16000);
    const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
    s.weapon('auto-shotgun', { pitch: 1, recording: 'shotgun' });
    expect(s.last).toBeNull();
    s.custom.set('shotgun', r.createBuffer(1, 1600, 16000) as unknown as AudioBuffer);
    s.weapon('auto-shotgun', { pitch: 1, recording: 'shotgun' });
    expect(s.last).toEqual({ id: 'shotgun', custom: true });
  });
});

describe('weapon sound polish: reloads', () => {
  it('every weapon that reloads has a reload sound fitted to it', () => {
    const ws = reloadingWeapons();
    // The game's own and the weapon library's (melee weapons, bows and thrown weapons have no reload sound).
    expect(ws.length).toBeGreaterThan(100);
    const styles = new Set<ReloadStyle>();
    for (const d of ws) {
      const c = reloadCue(d, d.reload, d.magazine, true);
      expect(c.seconds, d.id).toBe(d.reload);
      styles.add(c.style);
    }
    const style = (id: string) => {
      const d = ws.find((w) => w.id === id)!;
      return reloadCue(d, d.reload, d.magazine, true).style;
    };
    expect(style('pistol')).toBe('pistol');
    expect(style('smg')).toBe('smg');
    expect(style('rifle')).toBe('rifle');
    expect(style('shotgun')).toBe('pump');
    expect(style('double')).toBe('break');
    expect(style('magnum')).toBe('revolver');
    expect(style('sniper')).toBe('bolt');
    expect(style('minigun')).toBe('minigun');
    expect(style('rocket')).toBe('rocket');
    expect(style('grenade')).toBe('grenade');
    expect(style('plasma')).toBe('energy');
    expect(style('crossbow')).toBe('crossbow');
    expect(style('combat_shotgun')).toBe('autoshotgun');
    expect(style('lever_rifle')).toBe('lever');
    expect(style('flintlock_pistol')).toBe('flintlock');
    expect(style('lmg')).toBe('lmg');
    expect(style('magic_staff')).toBe('magic');
    expect(styles.size).toBeGreaterThanOrEqual(18);
  });

  it(
    'every reload stays under the ceiling and is over before the reload is (empty and part-empty)',
    () => {
      const seen = new Map<string, { cue: ReloadCue; id: 'reload' | 'crossbow_reload'; who: string }>();
      for (const d of reloadingWeapons())
        for (const empty of [true, false]) {
          const cue = reloadCue(d, d.reload, empty ? d.magazine : 1, empty);
          const key = JSON.stringify({ ...cue, rounds: Math.min(4, cue.rounds), eject: cue.eject && Math.round(cue.eject * 20) });
          if (!seen.has(key)) seen.set(key, { cue, id: d.archery ? 'crossbow_reload' : 'reload', who: d.id });
        }
      const off: string[] = [];
      for (const { cue, id, who } of seen.values()) {
        const p = profile(renderReload(id, cue, 1, 16000));
        if (p.peak >= ONE_CEILING) off.push(`${who} (${cue.style}): peak ${p.peak.toFixed(3)}`);
        if (p.length > cue.seconds) off.push(`${who} (${cue.style}, ${cue.seconds} s): sounds for ${p.length.toFixed(2)} s`);
        if (p.loudDb > -29) off.push(`${who} (${cue.style}): ${p.loudDb.toFixed(1)} dB, louder than the old reload`);
        if (p.length < 0.05) off.push(`${who} (${cue.style}): silent`);
      }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it(
    'a quick reload (a creator\'s short reload time) still fits inside its time',
    () => {
      const styles: ReloadStyle[] = ['pistol', 'smg', 'rifle', 'lmg', 'minigun', 'pump', 'autoshotgun', 'break', 'revolver', 'grenade', 'auto-grenade', 'bolt', 'lever', 'flintlock', 'rocket', 'energy', 'magic', 'crossbow', 'repeater'];
      const off: string[] = [];
      for (const style of styles)
        for (const seconds of [0.35, 0.6]) {
          const cue: ReloadCue = { style, seconds, rounds: 6, empty: true, eject: seconds * 0.3 };
          const p = profile(renderReload(style === 'crossbow' || style === 'repeater' ? 'crossbow_reload' : 'reload', cue, 1, 16000));
          if (p.length > seconds) off.push(`${style} in ${seconds} s: sounds for ${p.length.toFixed(2)} s`);
          if (p.peak >= ONE_CEILING) off.push(`${style} in ${seconds} s: peak ${p.peak.toFixed(3)}`);
        }
      expect(off).toEqual([]);
    },
    SLOW,
  );

  it('a reload cut short (the weapon changed, the player died) goes quiet; the old reload sound still plays without a cue', () => {
    const render = (cut: 'switch' | 'death' | null) =>
      withSeed(1, () => {
        const r = new OfflineRenderer(16000);
        const s = new Sounds(r.asContext as unknown as AudioContext, r.asContext.destination);
        s.play('reload', 0, undefined, { reload: { style: 'pump', seconds: 2, rounds: 4, empty: true } });
        if (cut) r.at(0.3, () => s.play(cut));
        return r.render(2.4);
      });
    const whole = render(null);
    expect(windowDb(whole, 0.8, 1.9)).toBeGreaterThan(-60);
    expect(windowDb(render('switch'), 0.6, 2.4)).toBeLessThan(-80);
    // After the death sound itself has died away.
    const death = profile(renderGame('death', 1, 3)).length;
    expect(death).toBeLessThan(1.5);
    expect(windowDb(render('death'), 0.35 + death, 2.4)).toBeLessThan(-80);
    // A switch while nothing reloads is harmless; the game's own reload sound with no cue is as it was (two bursts and its clicks).
    const plain = profile(renderGame('reload', 1, 1));
    expect(plain.length).toBeGreaterThan(0.2);
    expect(plain.length).toBeLessThan(0.6);
  });
});
