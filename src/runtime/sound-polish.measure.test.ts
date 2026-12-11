// Measures the weapon and explosion sounds as the game plays them and writes the numbers to a JSON file
// (peak, loudness, length, attack, decay, band balance), so a change can be compared before and after.
//
//   SFM_AUDIO_MEASURE=out.json npx vitest run src/runtime/sound-polish.measure.test.ts

import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { SoundId } from '../project/media';
import { SUSTAINED, profile, reloadingWeapons, renderBlasts, renderGame, renderPreset, renderReload, renderSustained, renderWeapon, type Profile } from './sound-polish-measure';
import { reloadCue } from './sound';

const OUT = process.env.SFM_AUDIO_MEASURE;

/** The game's own weapon and weapon-related sounds. */
export const GAME_IDS: SoundId[] = ['pistol', 'magnum', 'shotgun', 'double', 'rifle', 'smg', 'minigun', 'sniper', 'rocket', 'grenade', 'plasma', 'explosion', 'spin', 'reload', 'empty', 'switch', 'knife', 'axe', 'fireball_hit', 'zap'];
/** Library presets (the Weapon Studio list and the weapon library). */
export const FAMILY_IDS = [
  'heavy-pistol',
  'revolver',
  'machine-pistol',
  'suppressed',
  'carbine',
  'battle-rifle',
  'lmg',
  'hmg',
  'auto-shotgun',
  'sawed-off',
  'bolt-rifle',
  'lever-rifle',
  'anti-materiel',
  'musket',
  'flare',
  'nailgun',
  'missile',
  'mortar',
  'flak',
  'laser',
  'pulse',
  'railgun',
  'tesla',
  'freeze',
  'sonic',
  'implosion',
  'particle',
  'bio',
];

const round = (p: Profile) =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => Math.round(x * 1000) / 1000) : Math.round((v as number) * 1000) / 1000]));

describe.runIf(!!OUT)('measure the weapon and explosion sounds', () => {
  it('writes every profile', () => {
    const out: Record<string, Record<string, unknown>> = { game: {}, family: {}, sustained: {}, blasts: {}, variation: {}, reload: {} };
    for (const id of GAME_IDS) {
      const ps = [1, 2, 3].map((s) => profile(renderGame(id, s, id === 'explosion' ? 4 : 3)));
      out.game[id] = { ...round(ps[0]), peakMax: Math.max(...ps.map((p) => p.peak)), loudSpread: Math.max(...ps.map((p) => p.loudDb)) - Math.min(...ps.map((p) => p.loudDb)) };
    }
    for (const id of FAMILY_IDS) out.family[id] = round(profile(renderPreset(id, 1, 1)));
    for (const [name, s, every] of SUSTAINED) out.sustained[name] = round(profile(renderSustained(s, every, 2, 1)));
    out.blasts.one = round(profile(renderBlasts([0], 1)));
    out.blasts.fourTogether = round(profile(renderBlasts([0, 0, 0, 0], 1)));
    out.blasts.fourChain = round(profile(renderBlasts([0, 0.12, 0.21, 0.33], 1)));
    // Pack weapons on the game's own sounds, as Sounds.weapon plays them.
    for (const [name, preset, pitch] of [
      ['heavy_pistol', 'pistol', 0.78],
      ['compact_pistol', 'pistol', 1.15],
      ['heavy_revolver', 'magnum', 0.8],
      ['anti_materiel', 'sniper', 0.7],
      ['sawed_off', 'double', 1.1],
      ['recoilless', 'rocket', 0.8],
    ] as const)
      out.variation[name] = round(profile(renderWeapon(preset, pitch, 1)));
    for (const size of [0.5, 1, 1.4, 2]) out.blasts[`size${size}`] = round(profile(renderBlasts([0], 1, 4, 32000, size)));
    out.blasts.fourTogetherBig = round(profile(renderBlasts([0, 0, 0, 0], 2, 4, 32000, 2)));
    for (const size of [0.5, 1, 1.5, 2]) {
      let peak = 0;
      for (let seed = 1; seed <= 8; seed++) peak = Math.max(peak, profile(renderBlasts([0, 0, 0, 0], seed, 3, 32000, size)).peak);
      out.blasts[`fourTogetherMaxPeak${size}`] = { peak: Math.round(peak * 1000) / 1000 };
    }
    // A reload of each style, the first weapon that has it (an empty reload, and a tactical one).
    const seen = new Set<string>();
    for (const d of reloadingWeapons()) {
      const w = d.id;
      const cue = reloadCue(d, d.reload, d.magazine, true);
      if (seen.has(cue.style)) continue;
      seen.add(cue.style);
      const id = d.archery ? 'crossbow_reload' : 'reload';
      out.reload[`${cue.style} (${w}, ${d.reload}s)`] = { ...round(profile(renderReload(id, cue))), seconds: d.reload };
      out.reload[`${cue.style} tactical`] = round(profile(renderReload(id, { ...cue, empty: false, rounds: 1 })));
    }
    writeFileSync(OUT!, JSON.stringify(out, null, 1));
  }, 900_000);
});
