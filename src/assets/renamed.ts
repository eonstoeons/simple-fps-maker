/**
 * Built-in assets that were given new ids (so they do not borrow other games' names),
 * old id → new id. Old projects, imports and the sfm API still work with the old ids:
 *
 * - renameOldIds() rewrites them when a project is opened or imported (normalizeProject);
 * - lookups by id (getCreature, getPackWeapon, voice and weapon sound presets) map them.
 *
 * Add a line here whenever a built-in id changes, and never give an old id to something new.
 * Pure data and helpers with no imports, so every module (and tools) can use it.
 */

/** Library creatures (placed as enemy_<id>). */
export const RENAMED_CREATURES: Readonly<Record<string, string>> = {
  undead_shambler: 'undead_lost_clerk',
  undead_revenant: 'undead_rustbound_knight',
  demon_imp: 'demon_cinderling',
  demon_bomb_imp: 'demon_bomb_cinderling',
  demon_imp_swarm: 'demon_cinder_swarm',
};

/** Weapon library weapons (placed as weapon_<id>; Game settings → Weapons by id). */
export const RENAMED_WEAPONS: Readonly<Record<string, string>> = {
  gravity_gun: 'implosion_projector',
};

/** Creature voice presets (src/runtime/voices.ts; a creature's "voice": { "preset" }). */
export const RENAMED_VOICES: Readonly<Record<string, string>> = {
  imp: 'cinderling',
};

/** Weapon sound presets (src/runtime/sound.ts WEAPON_SOUNDS; a weapon's "sound": { "preset" }). */
export const RENAMED_SOUNDS: Readonly<Record<string, string>> = {
  gravity: 'implosion',
};

const from = (table: Readonly<Record<string, string>>, id: unknown): string | undefined =>
  typeof id === 'string' && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : undefined;

/** A creature id with an old one changed to its new id (others as they are). */
export const creatureId = (id: string): string => from(RENAMED_CREATURES, id) ?? id;
/** A weapon id with an old one changed to its new id (others as they are). */
export const weaponId = (id: string): string => from(RENAMED_WEAPONS, id) ?? id;
/** A voice preset with an old id changed to its new id (others as they are). */
export const voicePresetId = (id: string): string => from(RENAMED_VOICES, id) ?? id;
/** A weapon sound preset with an old id changed to its new id (others as they are). */
export const soundPresetId = (id: string): string => from(RENAMED_SOUNDS, id) ?? id;

/** An object type that names a renamed creature or weapon (enemy_<old id>, weapon_<old id>), with the new id; others as they are. */
export function thingTypeId(type: string): string {
  if (type.startsWith('enemy_')) {
    const n = from(RENAMED_CREATURES, type.slice(6));
    if (n) return `enemy_${n}`;
  } else if (type.startsWith('weapon_')) {
    const n = from(RENAMED_WEAPONS, type.slice(7));
    if (n) return `weapon_${n}`;
  }
  return type;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A list with `fix` applied to each item: the same list when nothing changed. */
function mapList(list: unknown[], fix: (v: unknown) => unknown): unknown[] {
  let out: unknown[] | null = null;
  list.forEach((v, i) => {
    const n = fix(v);
    if (n !== v) (out ??= list.slice())[i] = n;
  });
  return out ?? list;
}

/** An object whose keys are ids, with old ids changed to new ones (a new id already there wins): the same object when nothing changed. */
function renameKeys(o: Obj, rename: (id: string) => string): Obj {
  if (!Object.keys(o).some((k) => rename(k) !== k)) return o;
  const out: Obj = {};
  for (const [k, v] of Object.entries(o)) {
    const n = rename(k);
    if (n === k || !(n in o)) out[n] = v;
  }
  return out;
}

function renameThing(t: unknown): unknown {
  if (!isObj(t)) return t;
  let out = t;
  if (typeof t.type === 'string') {
    const type = thingTypeId(t.type);
    if (type !== t.type) out = { ...out, type };
  }
  // A person to talk to who looks like a library creature: art "creature:<id>".
  const props = t.props;
  if (isObj(props) && typeof props.art === 'string' && props.art.startsWith('creature:')) {
    const art = `creature:${creatureId(props.art.slice(9))}`;
    if (art !== props.art) out = { ...out, props: { ...props, art } };
  }
  return out;
}

function renameFloor(f: unknown): unknown {
  if (!isObj(f) || !Array.isArray(f.things)) return f;
  const things = mapList(f.things, renameThing);
  return things === f.things ? f : { ...f, things };
}

function renameLevel(l: unknown): unknown {
  if (!isObj(l)) return l;
  // The oldest saves keep a map's things on the map itself, not on its floors.
  let out = renameFloor(l) as Obj;
  if (Array.isArray(l.floors)) {
    const floors = mapList(l.floors, renameFloor);
    if (floors !== l.floors) out = { ...out, floors };
  }
  return out;
}

function renameSettings(s: Obj): Obj {
  let out = s;
  if (isObj(s.weapons)) {
    const weapons = renameKeys(s.weapons, weaponId);
    if (weapons !== s.weapons) out = { ...out, weapons };
  }
  if (isObj(s.enemies)) {
    const enemies = renameKeys(s.enemies, creatureId);
    if (enemies !== s.enemies) out = { ...out, enemies };
  }
  const mp = s.multiplayer;
  if (isObj(mp) && isObj(mp.horde) && Array.isArray(mp.horde.enemies)) {
    const enemies = mapList(mp.horde.enemies, (e) => (typeof e === 'string' ? creatureId(e) : e));
    if (enemies !== mp.horde.enemies) out = { ...out, multiplayer: { ...mp, horde: { ...mp.horde, enemies } } };
  }
  return out;
}

/**
 * Project data (as read from a file or storage, before it is checked) with every old id
 * changed to its new one: objects' types, the Game settings' numbers for creatures and
 * weapons, horde creatures, people who look like a library creature. The data passed in
 * is never changed: what changes is copied, and data with no old ids comes back as it is.
 */
export function renameOldIds(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  let out = raw;
  if (Array.isArray(raw.levels)) {
    const levels = mapList(raw.levels, renameLevel);
    if (levels !== raw.levels) out = { ...out, levels };
  }
  if (isObj(raw.settings)) {
    const settings = renameSettings(raw.settings);
    if (settings !== raw.settings) out = { ...out, settings };
  }
  return out;
}

/** A Game settings patch (sfm.setGameSettings) with old creature and weapon ids changed to new ones. */
export function renameSettingsPatch<T>(patch: T): T {
  return isObj(patch) ? (renameSettings(patch) as T) : patch;
}

/** A carried kit (Continue saves: owned weapons, magazines, the weapon in hand) with old weapon ids changed to new ones. */
export function renameCarry<T>(carry: T): T {
  if (!isObj(carry)) return carry;
  let out: Obj = carry;
  if (Array.isArray(carry.owned)) {
    const owned = mapList(carry.owned, (w) => (typeof w === 'string' ? weaponId(w) : w));
    if (owned !== carry.owned) out = { ...out, owned };
  }
  if (isObj(carry.mags)) {
    const mags = renameKeys(carry.mags, weaponId);
    if (mags !== carry.mags) out = { ...out, mags };
  }
  if (typeof carry.weapon === 'string' && weaponId(carry.weapon) !== carry.weapon) out = { ...out, weapon: weaponId(carry.weapon) };
  return out as T;
}
