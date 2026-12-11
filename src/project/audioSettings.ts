/**
 * Environmental audio settings (the owner's spatial audio spec, 2026-12-10): the game's (Game settings → Sounds), a
 * map's acoustic overrides (Map properties → Sound of this map) and per-sound or per-weapon tweaks. Everything is
 * optional and kept only when set, so projects saved before it load, save and play exactly as they did, with the
 * automatic environmental audio. The runtime side (geometry, materials, the reverb) is src/runtime/acoustics.ts and
 * src/runtime/envaudio.ts.
 */
import type { AcousticMaterialId, AcousticRoom, AudioQuality, AudioSettings, GameSettings, MapAcoustics, SoundTweak } from './types';

/** The kinds of place, with what each sounds like (manual room types; the automatic detection uses the same). */
export const ACOUSTIC_ROOMS: readonly { id: AcousticRoom; name: string; hint: string }[] = [
  { id: 'small-room', name: 'Small room', hint: 'Close walls: short, dense reflections.' },
  { id: 'room', name: 'Room', hint: 'An ordinary room.' },
  { id: 'hall', name: 'Large hall', hint: 'A big room: a longer, more spacious decay.' },
  { id: 'warehouse', name: 'Warehouse', hint: 'Huge and hard: a long decay and late echoes.' },
  { id: 'hangar', name: 'Hangar', hint: 'Enormous and tall: the longest decay.' },
  { id: 'industrial', name: 'Industrial (metal)', hint: 'Metal walls and machines: bright, ringing reflections.' },
  { id: 'corridor', name: 'Corridor', hint: 'Narrow: reflections from the walls on both sides, echoes along it.' },
  { id: 'long-hallway', name: 'Long hallway', hint: 'A long, narrow hall: a delayed echo from the far end.' },
  { id: 'stairwell', name: 'Stairwell', hint: 'Tall and narrow: sound rises and lingers.' },
  { id: 'tunnel', name: 'Tunnel', hint: 'Underground: dark, booming, a long decay.' },
  { id: 'basement', name: 'Basement', hint: 'Below ground: close and boomy.' },
  { id: 'container', name: 'Metal container', hint: 'A small metal box: sharp, bright, ringing.' },
  { id: 'courtyard', name: 'Courtyard', hint: 'Open to the sky between walls: a little reverb and slapback.' },
  { id: 'outdoor', name: 'Outdoors', hint: 'Open air: almost no reverb, echoes only from buildings nearby.' },
];

/** What surfaces can be made of, for the sound. */
export const ACOUSTIC_MATERIALS: readonly { id: AcousticMaterialId; name: string }[] = [
  { id: 'concrete', name: 'Concrete' },
  { id: 'brick', name: 'Brick' },
  { id: 'stone', name: 'Stone' },
  { id: 'rock', name: 'Rock (cave)' },
  { id: 'tile', name: 'Tile' },
  { id: 'plaster', name: 'Plaster' },
  { id: 'metal', name: 'Metal or steel' },
  { id: 'grate', name: 'Metal grate' },
  { id: 'wood', name: 'Wood' },
  { id: 'glass', name: 'Glass' },
  { id: 'carpet', name: 'Carpet' },
  { id: 'fabric', name: 'Fabric or soft' },
  { id: 'dirt', name: 'Dirt' },
  { id: 'grass', name: 'Grass' },
  { id: 'sand', name: 'Sand' },
  { id: 'snow', name: 'Snow' },
  { id: 'ice', name: 'Ice' },
  { id: 'water', name: 'Water' },
  { id: 'flesh', name: 'Flesh' },
  { id: 'neutral', name: 'Other' },
];

export const AUDIO_QUALITIES: readonly { id: AudioQuality; name: string; hint: string }[] = [
  { id: 'low', name: 'Low', hint: 'Fewer reflections and a shorter reverb, for slow computers and phones.' },
  { id: 'medium', name: 'Medium', hint: 'The usual.' },
  { id: 'high', name: 'High', hint: 'The most reflections and the longest reverb.' },
];

/**
 * Kinds of sound. Each kind has its own reverb, echo and muffling (src/runtime/acoustics.ts CATEGORY), so a footstep is
 * not drenched like an explosion; the creator can change a whole kind ('cat:<id>' in AudioSettings.sounds).
 */
export type SoundCategory =
  | 'gunshot'
  | 'heavy'
  | 'explosion'
  | 'energy'
  | 'bow'
  | 'melee'
  | 'impact'
  | 'casing'
  | 'footstep'
  | 'voice'
  | 'door'
  | 'machine'
  | 'handling'
  | 'player'
  | 'ambience'
  | 'ui';

export const SOUND_CATEGORIES: readonly { id: SoundCategory; name: string; hint: string }[] = [
  { id: 'gunshot', name: 'Gunshots', hint: 'Pistols, revolvers, shotguns, rifles, SMGs, machine guns, miniguns and sniper rifles.' },
  { id: 'heavy', name: 'Heavy weapons', hint: 'Rocket and grenade launchers.' },
  { id: 'explosion', name: 'Explosions', hint: 'Explosions, rocket impacts and grenades.' },
  { id: 'energy', name: 'Energy and magic', hint: 'Energy, alien, futuristic and magic weapons.' },
  { id: 'bow', name: 'Bows and crossbows', hint: 'Bows, crossbows and slings.' },
  { id: 'melee', name: 'Melee', hint: 'Knives, axes, swords and other swings.' },
  { id: 'impact', name: 'Impacts', hint: 'Bullets, arrows and bolts hitting things, ricochets, breaking glass.' },
  { id: 'casing', name: 'Shell casings', hint: 'Spent cases and shells hitting the floor.' },
  { id: 'footstep', name: 'Footsteps', hint: 'Footsteps and landings, by what the floor is made of.' },
  { id: 'voice', name: 'Creatures', hint: 'Enemy and creature voices: sighting, attacks, pain, death.' },
  { id: 'door', name: 'Doors', hint: 'Doors, locks and gates.' },
  { id: 'machine', name: 'Machines and switches', hint: 'Lifts, switches, buttons, teleporters, stations, alarms and machinery.' },
  { id: 'handling', name: 'Weapon handling', hint: 'Reloads, weapon changes and empty clicks.' },
  { id: 'player', name: 'Player', hint: 'The player getting hurt, breathing, splashing.' },
  { id: 'ambience', name: 'Ambience', hint: 'Rain, weather and other background sounds.' },
  { id: 'ui', name: 'Pickups and messages', hint: 'Picking things up, secrets, the end of a map: always clear, never echoed.' },
];

/** The defaults of the game's environmental audio (a project without settings.audio plays with these). */
export const AUDIO_DEFAULTS = {
  environment: true,
  reverb: 100,
  spatial: true,
  occlusion: true,
  footsteps: true,
  doors: true,
  ambience: 100,
  quality: 'medium' as AudioQuality,
};

export type FullAudioSettings = typeof AUDIO_DEFAULTS & { sounds: Readonly<Record<string, SoundTweak>> };

/** The game's environmental audio settings with the defaults filled in. */
export function audioOf(s: Pick<GameSettings, 'audio'> | null | undefined): FullAudioSettings {
  const a = s?.audio;
  return {
    environment: a?.environment ?? AUDIO_DEFAULTS.environment,
    reverb: a?.reverb ?? AUDIO_DEFAULTS.reverb,
    spatial: a?.spatial ?? AUDIO_DEFAULTS.spatial,
    occlusion: a?.occlusion ?? AUDIO_DEFAULTS.occlusion,
    footsteps: a?.footsteps ?? AUDIO_DEFAULTS.footsteps,
    doors: a?.doors ?? AUDIO_DEFAULTS.doors,
    ambience: a?.ambience ?? AUDIO_DEFAULTS.ambience,
    quality: a?.quality ?? AUDIO_DEFAULTS.quality,
    sounds: a?.sounds ?? {},
  };
}

/** The ranges the settings are kept within. */
export const AUDIO_LIMITS = {
  reverb: [0, 200],
  ambience: [0, 200],
  tweak: { volume: [0, 200], reverb: [0, 300], range: [2, 96], occlusion: [0, 200], pitchVar: [0, 20], width: [0, 100] },
  map: { size: [25, 400], decay: [25, 300], reflections: [0, 200], absorption: [0, 300] },
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numIn = (v: unknown, [lo, hi]: readonly [number, number]): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v)) * 10) / 10 : undefined;
const ROOM_IDS = new Set<string>(ACOUSTIC_ROOMS.map((r) => r.id));
const MATERIAL_IDS = new Set<string>(ACOUSTIC_MATERIALS.map((m) => m.id));
const QUALITY_IDS = new Set<string>(AUDIO_QUALITIES.map((q) => q.id));
const CATEGORY_IDS = new Set<string>(SOUND_CATEGORIES.map((c) => c.id));

export const isAcousticRoom = (v: unknown): v is AcousticRoom => typeof v === 'string' && ROOM_IDS.has(v);
export const isAcousticMaterial = (v: unknown): v is AcousticMaterialId => typeof v === 'string' && MATERIAL_IDS.has(v);
export const isSoundCategory = (v: unknown): v is SoundCategory => typeof v === 'string' && CATEGORY_IDS.has(v);

/** A key of AudioSettings.sounds: 'cat:<kind>', or a sound or preset id. */
export function isTweakKey(k: string): boolean {
  if (k.startsWith('cat:')) return isSoundCategory(k.slice(4));
  return /^[a-z0-9][a-z0-9_-]{0,47}$/.test(k);
}

/** A sound tweak read from a file: only known fields within range (undefined when nothing is set). */
export function normalizeSoundTweak(raw: unknown): SoundTweak | undefined {
  if (!isObj(raw)) return undefined;
  const L = AUDIO_LIMITS.tweak;
  const out: SoundTweak = {};
  for (const k of ['volume', 'reverb', 'range', 'occlusion', 'pitchVar', 'width'] as const) {
    const v = numIn(raw[k], L[k]);
    if (v !== undefined) out[k] = v;
  }
  if (typeof raw.spatial === 'boolean') out.spatial = raw.spatial;
  if (typeof raw.environment === 'boolean') out.environment = raw.environment;
  return Object.keys(out).length ? out : undefined;
}

/** The game's audio settings read from a file (undefined: none set, so a project without them stays without). */
export function normalizeAudioSettings(raw: unknown): AudioSettings | undefined {
  if (!isObj(raw)) return undefined;
  const out: AudioSettings = {};
  for (const k of ['environment', 'spatial', 'occlusion', 'footsteps', 'doors'] as const) if (typeof raw[k] === 'boolean') out[k] = raw[k] as boolean;
  const reverb = numIn(raw.reverb, AUDIO_LIMITS.reverb);
  if (reverb !== undefined) out.reverb = Math.round(reverb);
  const ambience = numIn(raw.ambience, AUDIO_LIMITS.ambience);
  if (ambience !== undefined) out.ambience = Math.round(ambience);
  if (typeof raw.quality === 'string' && QUALITY_IDS.has(raw.quality)) out.quality = raw.quality as AudioQuality;
  if (isObj(raw.sounds)) {
    const sounds: Record<string, SoundTweak> = {};
    let n = 0;
    for (const [k, v] of Object.entries(raw.sounds)) {
      if (n >= 400 || !isTweakKey(k)) continue;
      const t = normalizeSoundTweak(v);
      if (t) {
        sounds[k] = t;
        n++;
      }
    }
    if (n) out.sounds = sounds;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A map's acoustic overrides read from a file (undefined: all automatic). */
export function normalizeMapAcoustics(raw: unknown): MapAcoustics | undefined {
  if (!isObj(raw)) return undefined;
  const out: MapAcoustics = {};
  if (isAcousticRoom(raw.room)) out.room = raw.room;
  for (const k of ['size', 'decay', 'reflections', 'absorption'] as const) {
    const v = numIn(raw[k], AUDIO_LIMITS.map[k]);
    if (v !== undefined && v !== 100) out[k] = Math.round(v);
  }
  if (isObj(raw.materials)) {
    const materials: Record<string, AcousticMaterialId> = {};
    let n = 0;
    for (const [k, v] of Object.entries(raw.materials))
      if (n < 500 && k && k.length <= 120 && isAcousticMaterial(v)) {
        materials[k] = v;
        n++;
      }
    if (n) out.materials = materials;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A setting changed: drop what is back at its default, so only what the creator changed is kept. */
export function withAudio(settings: GameSettings, patch: Partial<AudioSettings>): GameSettings {
  const next: Record<string, unknown> = { ...(settings.audio ?? {}), ...patch };
  for (const [k, v] of Object.entries(next))
    if (v === undefined || (k in AUDIO_DEFAULTS && AUDIO_DEFAULTS[k as keyof typeof AUDIO_DEFAULTS] === v)) delete next[k];
  const audio = normalizeAudioSettings(next);
  const out = { ...settings };
  if (audio) out.audio = audio;
  else delete out.audio;
  return out;
}

/** One sound tweak changed (key: 'cat:<kind>' or a sound id); an empty tweak is dropped. */
export function withSoundTweak(settings: GameSettings, key: string, tweak: SoundTweak | null): GameSettings {
  const sounds = { ...(settings.audio?.sounds ?? {}) };
  const t = tweak ? normalizeSoundTweak(tweak) : undefined;
  if (t) sounds[key] = t;
  else delete sounds[key];
  return withAudio(settings, { sounds: Object.keys(sounds).length ? sounds : undefined });
}
