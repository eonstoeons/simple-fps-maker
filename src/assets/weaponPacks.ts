/**
 * The built-in weapon library: every pack in src/assets/builtin/weapons/packs/
 * (made by tools/art/*.py; see docs/ASSET_PIPELINE.md). Each pack file lists
 * weapons (and sometimes ammunition pickups); its pictures are in the folder
 * named like the file.
 *
 * A pack weapon borrows how it works from one of the game's own weapons (its
 * `base`: a pistol, a shotgun, a bow, the knife…) and brings its own numbers,
 * pictures, firing animation, sound and pickup. src/runtime/weapons.ts makes its
 * WeaponDef from the base's; src/project/rules.ts gives its Game settings; the
 * pictures are WEAPON_FRAMES (src/assets/builtin.ts), so the game draws and
 * colours its hands exactly as it does the built-in weapons'.
 *
 * Nothing here imports the game's other modules (only types and the built-in
 * weapons' picture list), so every module can read the library.
 *
 * A weapon with a mistake (a bad base, a picture that is not there…) is left
 * out with a console warning, never a crash; it is listed in LEFT_OUT_WEAPONS so
 * a map that names it gets a clear problem. src/assets/weaponPacks.test.ts
 * checks every pack.
 *
 * Tests can add their own packs before the app starts, as for creatures
 * (src/assets/library.ts): `globalThis.__SFM_TEST_PACKS__ = { weapons: [{ json, files }] }`.
 */
import weaponManifest from './builtin/weapons/weapons.json';
import type { PackProblem } from './creatures';
import type { WeaponFrame } from './builtin';
import { soundPresetId, weaponId } from './renamed';
import type { FeelOverrides } from '../project/feel';

/** The game's own weapons (knife, pistol… crudexbow): a pack weapon's base is one of these. */
export const CLASSIC_WEAPON_IDS: readonly string[] = Object.keys((weaponManifest as { weapons: Record<string, unknown> }).weapons);

const MELEE_BASES = ['knife', 'axe'];
const BOW_BASES = ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow'];
const CROSSBOW_BASES = ['crossbow', 'heavyxbow', 'repeater', 'handxbow', 'medievalxbow', 'huntxbow', 'fantasyxbow', 'crudexbow'];

/** What kind of weapon it is (from its base and pack): how it is used and tested. */
export type PackWeaponKind = 'firearm' | 'shotgun' | 'launcher' | 'energy' | 'magic' | 'melee' | 'bow' | 'crossbow' | 'thrown';

/** One animation: picture names and how long each shows (seconds). */
export type PackAnim = [string, number][];

export interface PackWeaponStats {
  damage: number;
  shotsPerSecond: number;
  magazine: number;
  reload: number;
  range: number;
  /** Scoped rifles: how many times closer the scope shows (0: iron sights, aimed with its aim pictures). */
  scope?: number;
  /** Seconds the barrels spin before the first shot. */
  spinUp?: number;
  /** Shots in each burst (holding fire fires burst after burst). */
  burst?: number;
  /** Pellets in each shot (shotguns; 1: a slug). */
  pellets?: number;
  /** Melee: damage of the heavy attack. */
  heavyDamage?: number;
}

export interface PackWeapon {
  id: string;
  name: string;
  /** The game's own weapon it works like. */
  base: string;
  kind: PackWeaponKind;
  /** Its heading in the library ("Pistols", "Swords"…). */
  group: string;
  /** The pack file it comes from ("firearms-pistols"). */
  pack: string;
  /** Themes it suits ("military", "horror"…), for the library's filters. */
  packs: string[];
  tags: string[];
  stats: PackWeaponStats;
  /** First-person pictures by name (idle, fire1…, reload1…, aim, aimfire, draw1…, light1…), placed on a 640 × 400 screen. */
  frames: Record<string, WeaponFrame>;
  /** The firing animation (the base's when absent). */
  anim?: PackAnim;
  /** Melee weapons with a profile: their animations (light, heavy, block, inspect). */
  anims?: Record<string, PackAnim>;
  /** Melee weapons with a profile: the pictures each attack lands on (light, heavy; two for a dual weapon's two hands). */
  hits?: { light?: string[]; heavy?: string[] };
  /** Melee weapons: how they swing ("knife", "sword"…). */
  profile?: string;
  /** The 64 × 64 pickup picture. */
  pickupUrl: string;
  /**
   * A weapon sound preset (src/runtime/sound.ts WEAPON_SOUNDS) and its pitch. `recording`: the game's own
   * sound whose recording it plays when a creator has replaced that sound with one (kept for a weapon whose
   * preset was changed, so a project that gave it its own recording still hears it).
   */
  sound: { preset: string; pitch: number; recording?: string };
  notes: string;
  /** Thrown weapons: the kind of ammunition they use up (rocks, javelins…). */
  ammo?: string;
  /** Thrown weapons: a picture of a pickup of their ammunition alone (the blowgun's darts). */
  ammoPickupUrl?: string;
  /** Thrown weapons: the pictures of what flies (one, or several that turn), lies on the floor, or sticks in a wall; its size in metres. */
  projectile?: { flying: string[]; rest?: string; stuck?: string; size: number };
  /** Makes no noise that wakes enemies (a blowgun). */
  quiet?: boolean;
  /** Works under water. */
  underwater?: boolean;
  /** A weapon made in this project's Weapon Studio (src/weaponstudio): what it sets beyond a pack weapon's numbers. */
  studio?: StudioWeaponExtras;
}

/** What a Weapon Studio weapon sets that a pack weapon takes from its base (see src/weaponstudio/engine.ts). */
export interface StudioWeaponExtras {
  /** The player has it from the start. */
  start: boolean;
  /** How far shots stray, in radians (its base's when absent). */
  spread?: number;
  /** One shot a press of fire (holding fire does not keep shooting). */
  semi?: boolean;
  /** Seconds a reload from an empty magazine takes (it chambers a round too); the tactical reload is stats.reload. */
  reloadEmpty?: number;
  /** Headshots, critical hits, damage falling off with distance, knockback, stagger and damage over time (bullets, pellets, swings and energy shots). */
  hit?: { headshot: number; crit: number; critMult: number; falloff?: { start: number; end: number; min: number }; knockback?: number; stagger?: number; dot?: { dps: number; seconds: number; kind: 'fire' | 'poison' | 'shock' } };
  /** Rounds each shot uses (more than 1). */
  ammoPerShot?: number;
  /** It never runs out and never reloads. */
  infinite?: boolean;
  /** Melee: seconds from the start of a swing to when it lands. */
  hitAt?: number;
  /** Melee: seconds a heavy attack takes. */
  heavyTime?: number;
  /** Bows and crossbows: how they shoot (its base's arrows or bolts). */
  archery?: { draw: number; minPower: number; speed: number; drop: number; spread: number; headshot: number; crit: number; critMult: number; pierce: number; recover: number };
  /** Aiming down the sights: on, its style and how much closer. */
  aim: { on: boolean; style: string; zoom: number };
  /** How much the muzzle flash lights the room (0: none). */
  flash: number;
  /** Spent cases and tracers: the game weapon whose it shows, or null for none. */
  fx: string | null;
  /** It has its own first-person pictures (else it shows its base's). */
  ownFrames: boolean;
  /** Its Weapon Studio kind (pistol, revolver, assault-rifle…): the category its feel starts from. */
  category?: string;
  /** Its recoil, cases and handling as the design changed them from its category's (src/project/feel.ts). */
  feel?: FeelOverrides;
}

/** An ammunition pickup from a pack: it refills one of the game's own kinds of ammunition. */
export interface PackAmmo {
  id: string;
  name: string;
  url: string;
  refills: string;
  /** The weapons it is meant for (its tooltip). */
  for: string[];
  tags: string[];
  pack: string;
}

interface TestPack {
  json: unknown;
  files: Record<string, string>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const ID = /^[a-z][a-z0-9_]*$/;
/** Pictures and animations the packs have that the game does not use (it has no block or inspect). */
const UNUSED_FRAME = /^(block|inspect)\d*$/;

/** The kind of a weapon, from its base and its pack. */
function kindOf(base: string, pack: string, thrown: boolean): PackWeaponKind {
  if (thrown) return 'thrown';
  if (MELEE_BASES.includes(base)) return 'melee';
  if (BOW_BASES.includes(base)) return 'bow';
  if (CROSSBOW_BASES.includes(base)) return 'crossbow';
  if (/magic/.test(pack)) return 'magic';
  if (/energy|scifi/.test(pack)) return 'energy';
  if (base === 'shotgun' || base === 'double') return 'shotgun';
  if (base === 'rocket' || base === 'grenade') return 'launcher';
  return 'firearm';
}

/**
 * Read one pack file. `url(file)` finds a picture in the pack's folder ('' when it is not there).
 * `reserved`: ids that may not be used (the game's own weapons, and weapons already read).
 */
export function parseWeaponPack(
  json: unknown,
  source: string,
  url: (file: string) => string,
  reserved: ReadonlySet<string> = new Set(CLASSIC_WEAPON_IDS),
): { weapons: PackWeapon[]; ammo: PackAmmo[]; problems: PackProblem[]; leftOut: { id: string; name: string; message: string }[] } {
  const weapons: PackWeapon[] = [];
  const ammo: PackAmmo[] = [];
  const problems: PackProblem[] = [];
  const leftOut: { id: string; name: string; message: string }[] = [];
  if (!isObj(json)) return { weapons, ammo, problems: [{ pack: source, message: 'the file is not a pack (an object with "weapons")' }], leftOut };
  const pack = typeof json.pack === 'string' && json.pack ? json.pack : source;
  const list = isObj(json.weapons) ? json.weapons : {};
  for (const [id, raw] of Object.entries(list)) {
    const bad = (message: string) => {
      problems.push({ pack: source, id, message });
      leftOut.push({ id, name: isObj(raw) && typeof raw.name === 'string' ? raw.name : id, message });
    };
    if (!ID.test(id)) {
      bad('its id must be lower-case letters, digits and _');
      continue;
    }
    if (reserved.has(id)) {
      bad(CLASSIC_WEAPON_IDS.includes(id) ? 'the id is one of the game’s own weapons' : 'the id is already used by another pack weapon');
      continue;
    }
    if (!isObj(raw)) {
      bad('it is not an object');
      continue;
    }
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) {
      bad('it has no name');
      continue;
    }
    const base = typeof raw.base === 'string' ? raw.base : '';
    if (!CLASSIC_WEAPON_IDS.includes(base)) {
      bad(`its base "${base}" is not one of the game’s own weapons (${CLASSIC_WEAPON_IDS.join(', ')})`);
      continue;
    }
    const st = isObj(raw.stats) ? raw.stats : {};
    const missing = (['damage', 'shotsPerSecond', 'magazine', 'reload', 'range'] as const).filter((k) => !num(st[k]));
    if (missing.length) {
      bad(`its stats have no ${missing.join(', ')}`);
      continue;
    }
    const stats: PackWeaponStats = {
      damage: st.damage as number,
      shotsPerSecond: st.shotsPerSecond as number,
      magazine: st.magazine as number,
      reload: st.reload as number,
      range: st.range as number,
    };
    for (const k of ['scope', 'spinUp', 'burst', 'pellets', 'heavyDamage'] as const) if (num(st[k])) stats[k] = st[k] as number;
    if (stats.shotsPerSecond <= 0) {
      bad('its shotsPerSecond must be more than 0');
      continue;
    }
    // Pictures: every one named must be in the pack's folder (block and inspect pictures are not used, nor loaded).
    const frames: Record<string, WeaponFrame> = {};
    let frameProblem = '';
    for (const [fname, f] of Object.entries(isObj(raw.frames) ? raw.frames : {})) {
      if (UNUSED_FRAME.test(fname)) continue;
      if (!isObj(f) || typeof f.file !== 'string' || ![f.x, f.y, f.w, f.h].every(num) || !Array.isArray(f.muzzle) || !f.muzzle.every(num)) {
        frameProblem = `its picture "${fname}" needs file, x, y, w, h and muzzle`;
        break;
      }
      const u = url(f.file);
      if (!u) {
        frameProblem = `its picture "${fname}" (${f.file}) is not in the pack’s folder`;
        break;
      }
      const aim = Array.isArray(f.aim) && f.aim.length === 2 && f.aim.every(num) ? { aim: [f.aim[0], f.aim[1]] as [number, number] } : {};
      frames[fname] = {
        url: u,
        x: f.x as number,
        y: f.y as number,
        w: f.w as number,
        h: f.h as number,
        muzzle: [f.muzzle[0] as number, f.muzzle[1] as number],
        ...aim,
      };
    }
    if (frameProblem) {
      bad(frameProblem);
      continue;
    }
    if (!frames.idle) {
      bad('it has no "idle" picture');
      continue;
    }
    // Animations may only show pictures it has.
    const readAnim = (v: unknown, what: string): PackAnim | null | undefined => {
      if (v === undefined) return undefined;
      if (!Array.isArray(v) || !v.length) return null;
      const out: PackAnim = [];
      for (const step of v) {
        if (!Array.isArray(step) || typeof step[0] !== 'string' || !num(step[1]) || step[1] <= 0) return null;
        if (!frames[step[0]]) {
          frameProblem = `its ${what} shows "${step[0]}", a picture it does not have`;
          return null;
        }
        out.push([step[0], step[1]]);
      }
      return out;
    };
    const anim = readAnim(raw.anim, 'anim');
    if (anim === null) {
      bad(frameProblem || 'its anim must be a list of [picture, seconds]');
      continue;
    }
    let anims: Record<string, PackAnim> | undefined;
    if (isObj(raw.anims)) {
      anims = {};
      for (const [k, v] of Object.entries(raw.anims)) {
        if (UNUSED_FRAME.test(k)) continue;
        const a = readAnim(v, `anims.${k}`);
        if (!a) {
          frameProblem ||= `its anims.${k} must be a list of [picture, seconds]`;
          break;
        }
        anims[k] = a;
      }
      if (frameProblem) {
        bad(frameProblem);
        continue;
      }
    }
    let hits: PackWeapon['hits'];
    if (isObj(raw.hits)) {
      hits = {};
      for (const k of ['light', 'heavy'] as const) {
        const h = raw.hits[k];
        if (h === undefined) continue;
        // One picture, or a list (a dual weapon strikes with each hand). Weapons with one attack use the same swing for
        // both: the hit pictures must be its own.
        const list = typeof h === 'string' ? [h] : Array.isArray(h) ? h : [];
        const wrong = list.find((n) => typeof n !== 'string' || !frames[n]);
        if (!list.length || wrong !== undefined) {
          frameProblem = `its hits.${k} "${String(wrong ?? h)}" is not one of its pictures`;
          break;
        }
        hits[k] = list as string[];
      }
      if (frameProblem) {
        bad(frameProblem);
        continue;
      }
    }
    const pickupUrl = typeof raw.pickup === 'string' ? url(`${raw.pickup}.png`) : '';
    if (!pickupUrl) {
      bad(`its pickup picture (${String(raw.pickup)}.png) is not in the pack’s folder`);
      continue;
    }
    const sound = isObj(raw.sound) && typeof raw.sound.preset === 'string' ? raw.sound : {};
    const w: PackWeapon = {
      id,
      name,
      base,
      kind: 'firearm',
      group: typeof raw.group === 'string' && raw.group ? raw.group : 'Weapons',
      pack,
      packs: strs(raw.packs),
      tags: strs(raw.tags),
      stats,
      frames,
      pickupUrl,
      sound: {
        preset: typeof sound.preset === 'string' ? soundPresetId(sound.preset) : base,
        pitch: num(sound.pitch) ? Math.max(0.25, Math.min(4, sound.pitch)) : 1,
        ...(typeof sound.recording === 'string' && sound.recording ? { recording: sound.recording } : {}),
      },
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      ...(anim ? { anim } : {}),
      ...(anims ? { anims } : {}),
      ...(hits ? { hits } : {}),
      ...(typeof raw.profile === 'string' ? { profile: raw.profile } : {}),
      ...(raw.quiet === true ? { quiet: true } : {}),
      ...(raw.underwater === true ? { underwater: true } : {}),
    };
    // Thrown weapons: their own ammunition, and the pictures of what flies.
    if (raw.projectile !== undefined || raw.ammo !== undefined) {
      const pr = isObj(raw.projectile) ? raw.projectile : null;
      const flyingFiles = pr ? (typeof pr.flying === 'string' ? [pr.flying] : strs(pr.flying)) : [];
      if (!pr || !flyingFiles.length || !num(pr.size) || pr.size <= 0) {
        bad('a thrown weapon needs projectile.flying (one picture or a list) and projectile.size');
        continue;
      }
      if (typeof raw.ammo !== 'string' || !ID.test(raw.ammo)) {
        bad('a thrown weapon needs "ammo": the kind of ammunition it uses (rocks, javelins…)');
        continue;
      }
      const flying = flyingFiles.map(url);
      const rest = typeof pr.rest === 'string' ? url(pr.rest) : undefined;
      const stuck = typeof pr.stuck === 'string' ? url(pr.stuck) : undefined;
      const lost = [...flyingFiles.filter((_, i) => !flying[i]), ...(rest === '' ? [pr.rest] : []), ...(stuck === '' ? [pr.stuck] : [])];
      if (lost.length) {
        bad(`its projectile picture ${String(lost[0])} is not in the pack’s folder`);
        continue;
      }
      w.ammo = raw.ammo;
      w.projectile = { flying, size: pr.size, ...(rest ? { rest } : {}), ...(stuck ? { stuck } : {}) };
      if (typeof raw.ammoPickup === 'string') {
        const u = url(`${raw.ammoPickup}.png`);
        if (!u) {
          bad(`its ammo pickup picture (${raw.ammoPickup}.png) is not in the pack’s folder`);
          continue;
        }
        w.ammoPickupUrl = u;
      }
    }
    w.kind = kindOf(base, pack, !!w.projectile);
    weapons.push(w);
  }
  // Ammunition pickups (they refill one of the game's own kinds).
  for (const [id, raw] of Object.entries(isObj(json.ammo) ? json.ammo : {})) {
    if (!ID.test(id) || !id.startsWith('ammo_')) {
      problems.push({ pack: source, id, message: 'an ammunition pickup’s id must start with ammo_ and be lower-case letters, digits and _' });
      continue;
    }
    if (!isObj(raw) || typeof raw.name !== 'string' || typeof raw.file !== 'string' || typeof raw.refills !== 'string') {
      problems.push({ pack: source, id, message: 'an ammunition pickup needs name, file and refills' });
      continue;
    }
    const u = url(raw.file);
    if (!u) {
      problems.push({ pack: source, id, message: `its picture (${raw.file}) is not in the pack’s folder` });
      continue;
    }
    ammo.push({ id, name: raw.name, url: u, refills: raw.refills, for: strs(raw.for), tags: strs(raw.tags), pack });
  }
  return { weapons, ammo, problems, leftOut };
}

const packJson = import.meta.glob('./builtin/weapons/packs/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
// Not the block and inspect pictures: the game has no block or inspect (they would add 2.7 MB to every app and export).
const packPng = import.meta.glob(
  ['./builtin/weapons/packs/**/*.png', '!./builtin/weapons/packs/**/*_block.png', '!./builtin/weapons/packs/**/*_inspect[0-9].png'],
  {
    eager: true,
    query: '?url',
    import: 'default',
  },
) as Record<string, string>;

const testPacks = (globalThis as { __SFM_TEST_PACKS__?: { weapons?: TestPack[] } }).__SFM_TEST_PACKS__ ?? {};

/** Every problem found in the weapon packs. */
export const WEAPON_PACK_PROBLEMS: PackProblem[] = [];
/** Pack weapons left out because of a problem, by id: a map naming one gets a clear problem. */
export const LEFT_OUT_WEAPONS = new Map<string, { name: string; pack: string; message: string }>();

const weapons = new Map<string, PackWeapon>();
const ammoPickups = new Map<string, PackAmmo>();
{
  const reserved = new Set(CLASSIC_WEAPON_IDS);
  const sources = [
    ...Object.entries(packJson)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, json]) => {
        const base = path.replace(/^.*\//, '').replace(/\.json$/, '');
        const pack = typeof (json as { pack?: unknown })?.pack === 'string' ? (json as { pack: string }).pack : base;
        return {
          source: `weapons/packs/${base}.json`,
          json,
          url: (file: string) => packPng[`./builtin/weapons/packs/${base}/${file}`] ?? packPng[`./builtin/weapons/packs/${pack}/${file}`] ?? '',
        };
      }),
    ...(testPacks.weapons ?? []).map((t, i) => ({ source: `test weapons ${i + 1}`, json: t.json, url: (file: string) => t.files[file] ?? '' })),
  ];
  for (const s of sources) {
    const r = parseWeaponPack(s.json, s.source, s.url, reserved);
    for (const p of r.problems) {
      WEAPON_PACK_PROBLEMS.push(p);
      console.warn(`Simple FPS Maker - Retro: ${p.pack}${p.id ? `, "${p.id}"` : ''}: ${p.message}. It is left out.`);
    }
    for (const l of r.leftOut) if (!reserved.has(l.id)) LEFT_OUT_WEAPONS.set(l.id, { name: l.name, pack: s.source, message: l.message });
    for (const w of r.weapons) {
      reserved.add(w.id);
      weapons.set(w.id, w);
    }
    for (const a of r.ammo) if (!ammoPickups.has(a.id)) ammoPickups.set(a.id, a);
  }
}

/** Every pack weapon, by id (and the open project's Weapon Studio weapons). */
export const PACK_WEAPONS: ReadonlyMap<string, PackWeapon> = weapons;
/** Every pack weapon of the weapon library, in pack-file order (as the packs list them). Never the project's own. */
export const PACK_WEAPON_LIST: readonly PackWeapon[] = [...weapons.values()];

// ---------------------------------------------------------------- the open project's own weapons (Weapon Studio)

/** The open project's Weapon Studio weapons, in project order (ids "ws_…"). Changed only by setProjectWeapons. */
export const PROJECT_WEAPON_LIST: readonly PackWeapon[] = [];
type ProjectWeaponsListener = (now: readonly PackWeapon[], gone: readonly string[]) => void;
const projectListeners: ProjectWeaponsListener[] = [];
let projectWeaponsVersion = 0;
/** Goes up each time the project's weapons change (for lists that are worked out once). */
export const projectWeaponsRevision = (): number => projectWeaponsVersion;

/**
 * The modules that keep tables of weapons (WEAPONS, WEAPON_FRAMES, WEAPON_AMMO, things…) put the project's
 * weapons in theirs here: called at once with the weapons there are, then on every change.
 */
export function onProjectWeapons(fn: ProjectWeaponsListener): void {
  projectListeners.push(fn);
  if (PROJECT_WEAPON_LIST.length) fn(PROJECT_WEAPON_LIST, []);
}

/**
 * The open project's Weapon Studio weapons become weapons of the game everywhere (placing, starting with, playing,
 * exporting) until the next call: the editor calls it when the project changes, a game before it starts. Weapons with
 * an id that is not "ws_…" or that the game or its library already has are left out.
 */
export function setProjectWeapons(list: readonly PackWeapon[]): void {
  const mine = PROJECT_WEAPON_LIST as PackWeapon[];
  const before = mine.map((p) => p.id);
  for (const id of before) weapons.delete(id);
  mine.length = 0;
  const reserved = new Set(CLASSIC_WEAPON_IDS);
  for (const p of list) {
    if (!/^ws_[\w-]+$/.test(p.id) || reserved.has(p.id) || weapons.has(p.id)) continue;
    weapons.set(p.id, p);
    mine.push(p);
  }
  const now = new Set(mine.map((p) => p.id));
  projectWeaponsVersion++;
  for (const fn of projectListeners) fn(mine, before.filter((id) => !now.has(id)));
}
/** A pack weapon by id (undefined for the game's own weapons and unknown ids; an old id of a renamed one finds it: src/assets/renamed.ts). */
export const getPackWeapon = (id: string): PackWeapon | undefined => weapons.get(weaponId(id));
/** Every pack ammunition pickup, by id (ammo_revolver…). */
export const PACK_AMMO: ReadonlyMap<string, PackAmmo> = ammoPickups;
/** Every picture URL of every pack (also pictures no weapon uses), to leave unused ones out of exported games. */
export const PACK_PICTURE_URLS: readonly string[] = Object.values(packPng);

/** The game's own weapon a weapon works like: its base for a pack weapon, itself otherwise. */
export const weaponBase = (id: string): string => weapons.get(id)?.base ?? id;

/** Every picture of one pack weapon (first-person, pickup, thrown), for exports. */
export function packWeaponUrls(w: PackWeapon): string[] {
  return [
    ...Object.values(w.frames).map((f) => f.url),
    w.pickupUrl,
    ...(w.ammoPickupUrl ? [w.ammoPickupUrl] : []),
    ...(w.projectile ? [...w.projectile.flying, w.projectile.rest ?? '', w.projectile.stuck ?? ''] : []),
  ].filter(Boolean);
}

/** Pack weapons matching a search (name, id, group, tags, notes), a group, a theme (packs) and tags. */
export function findPackWeapons(
  filter: { search?: string; group?: string; pack?: string; tags?: readonly string[]; kind?: PackWeaponKind; base?: string } = {},
): PackWeapon[] {
  const q = (filter.search ?? '').trim().toLowerCase();
  const words = q ? q.split(/\s+/) : [];
  return PACK_WEAPON_LIST.filter((w) => {
    if (filter.group && w.group.toLowerCase() !== filter.group.toLowerCase()) return false;
    if (filter.pack && !w.packs.includes(filter.pack) && w.pack !== filter.pack) return false;
    if (filter.kind && w.kind !== filter.kind) return false;
    if (filter.base && w.base !== filter.base) return false;
    if (filter.tags?.length && !filter.tags.every((t) => w.tags.includes(t))) return false;
    if (!words.length) return true;
    const text = [w.id, w.name, w.group, w.pack, ...w.tags, ...w.packs, w.notes].join(' ').toLowerCase();
    return words.every((x) => text.includes(x));
  });
}
