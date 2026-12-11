/**
 * An exported game carries only the built-in pictures it can show.
 *
 * The app holds every built-in picture (textures, sprites, enemies, library
 * creatures and props, weapons) as a data: URL in its script. An exported game
 * is a copy of the app, so each picture the game never shows is swapped for a
 * tiny see-through one (LEFT_OUT_URL) in that copy: the lists stay whole, and
 * the game file shrinks by megabytes.
 *
 * What counts as used, across every map, episode and campaign of the project:
 * - every string anywhere in the project (maps, story, dialogues, documents,
 *   campaigns, settings) that names a built-in texture, sprite, prop, creature
 *   (enemy_<id>, creature:<id> or its id) or weapon (weapon_<id> or its id; the
 *   weapon library's too: its pictures, pickup and what it throws), or a weapon
 *   library ammunition pickup:
 *   things placed (enemies, pickups, decorations, signs, documents, artifacts,
 *   people) and their settings, painted cells and doors (room styles applied
 *   are painted cells and placed things), story events that give weapons;
 * - what the game shows by itself: the default textures, every sprite that is
 *   not a placed-only decoration (pickups, effects, drops, documents...), the
 *   start weapons (the knife when there are none);
 * - multiplayer, when it is on: the horde's creatures (and the boss, and the
 *   zombie the horde falls back to) and the fighters' sheet; the fighters' sheet
 *   also when people (NPCs) are placed. (Only the player's own weapon is drawn
 *   in first person: bots and other players are fighters.)
 * Built-in sounds and music are made in code, so there is nothing to leave out.
 * Pictures this file does not know about (a list added later) are never left out.
 */
import { endlessOf } from '../project/endlessSettings';
import { allThemes, placeKit, themeKit } from '../project/generator/catalog';
import { placeKindsFor } from '../project/generator/places';
import { generateMap } from '../project/generator';
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, WEAPON_FRAMES, enemySheetUrl, getSprite, packWeaponSprites } from '../assets/builtin';
import { CLASSIC_ENEMY_IDS, CREATURE_LIST, PROP_LIST, getCreature, getProp } from '../assets/library';
import { LEFT_OUT_URL } from '../assets/leftOut';
import { PACK_AMMO, PACK_PICTURE_URLS, PACK_WEAPON_LIST, getPackWeapon, packWeaponUrls } from '../assets/weaponPacks';
import { DEFAULT_TEXTURES } from '../project/defaults';
import { mapTypesOf } from '../project/mapTypes';
import { MATCH_MODES, type MatchMode } from '../project/multiplayer';
import { ALL_WEAPON_IDS } from '../project/rules';
import { thingInfo } from '../project/things';
import type { Project, ThingType } from '../project/types';
import { ENEMY_SHEETS } from '../runtime/enemies';
import { FIGHTER_SHEET_URL } from '../runtime/fighters';
import { placedOnly } from '../runtime/textures';

export interface UsedBuiltins {
  textures: Set<string>;
  sprites: Set<string>;
  /** Classic enemy ids and library creature ids. */
  creatures: Set<string>;
  props: Set<string>;
  weapons: Set<string>;
  /** The multiplayer fighters' sheet (also people without a creature look). */
  fighters: boolean;
}

const textureIds = new Set(BUILTIN_TEXTURES.map((t) => t.id));
const spriteIds = new Set(BUILTIN_SPRITES.map((s) => s.id));
const classicIds = new Set<string>(CLASSIC_ENEMY_IDS);
const weaponIds = new Set<string>(ALL_WEAPON_IDS);
/** A weapon library picture shown in the world: a pack ammunition pickup (ammo_revolver, ammo_rocks…). */
const isPackSprite = (s: string) => /^(ammo_|weapon_|thrown_)/.test(s) && !spriteIds.has(s) && !!getSprite(s);
const isCreature = (id: string) => classicIds.has(id) || !!getCreature(id);

/** The built-in pictures a project's game can show (see the top of this file). */
export function usedBuiltins(project: Project): UsedBuiltins {
  const u: UsedBuiltins = {
    textures: new Set(Object.values(DEFAULT_TEXTURES)),
    sprites: new Set(BUILTIN_SPRITES.filter((s) => !placedOnly(s)).map((s) => s.id)),
    creatures: new Set(),
    props: new Set(),
    weapons: new Set(),
    fighters: false,
  };
  const seen = new Set<string>();
  const name = (s: string) => {
    if (seen.has(s)) return;
    seen.add(s);
    if (textureIds.has(s)) u.textures.add(s);
    if (spriteIds.has(s) || isPackSprite(s)) u.sprites.add(s);
    if (getProp(s)) u.props.add(s);
    if (isCreature(s)) u.creatures.add(s);
    if (weaponIds.has(s)) u.weapons.add(s);
    const m = /^(enemy_|creature:|weapon_|hand_)(.+)$/.exec(s);
    if (m && (m[1] === 'weapon_' || m[1] === 'hand_') && weaponIds.has(m[2])) u.weapons.add(m[2]);
    if (m && (m[1] === 'enemy_' || m[1] === 'creature:') && isCreature(m[2])) u.creatures.add(m[2]);
    // A thing type: its own picture (and the weapon a pickup gives).
    const info = thingInfo(s as ThingType) as ReturnType<typeof thingInfo> | undefined;
    if (info?.sprite) name(info.sprite);
    if (info?.weapon) u.weapons.add(info.weapon);
    if (info?.enemy && isCreature(info.enemy)) u.creatures.add(info.enemy);
    if (s === 'npc') u.fighters = true;
  };
  const walk = (v: unknown): void => {
    if (typeof v === 'string') name(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  const { settings, assets: _own, ...rest } = project;
  const { multiplayer, weapons, ...otherSettings } = settings;
  walk(rest);
  walk(otherSettings);
  // The start weapons (the knife when none is set).
  const start = ALL_WEAPON_IDS.filter((w) => weapons?.[w]?.start);
  for (const w of start.length ? start : ['knife']) u.weapons.add(w);
  // STARTW: the starting weapon is always carried.
  if (settings.player?.startWeapon) u.weapons.add(settings.player.startWeapon);
  // Only the multiplayer modes the game shows (on, offered, and with a map for them: spec 1 §6.1) need their pictures.
  const offered = (m: MatchMode) => !!multiplayer?.enabled && multiplayer.modes?.[m] !== false && project.levels.some((l) => mapTypesOf(l)[m]);
  if (MATCH_MODES.some(offered)) u.fighters = true;
  if (offered('horde')) {
    walk(multiplayer);
    // The horde sends zombies when it has no classic enemy, and the boss every few waves.
    u.creatures.add('zombie');
    if ((multiplayer.horde?.bossEvery ?? 0) > 0) u.creatures.add('boss');
  }
  // Endless mode and Random map make maps in the game: everything their themes can use is kept.
  if (endlessOf(settings).on) for (const v of endlessPictures(project)) walk(v);
  return u;
}

/** What Endless maps can show: each allowed theme's kit (looks, rooms, creatures, weapons, props), its places' kits and a sample map of it. */
function endlessPictures(project: Project): unknown[] {
  const e = endlessOf(project.settings);
  const all = allThemes();
  const themes = e.themes.length ? all.filter((t) => e.themes.includes(t.id)) : all;
  // LVL: and each of the theme's places (their own rooms, landmarks and scene pieces: places.ts).
  return themes.flatMap((t) => [
    themeKit(t),
    ...placeKindsFor(t.id).map((pl) => placeKit(themeKit(t), pl)),
    generateMap({ theme: t.id, size: 'small', complexity: 3, music: false, code: 'KEEP-0001' }).level,
  ]);
}

/** Every built-in picture this file can leave out, with what it is ("texture:wall_concrete"). */
function knownPictures(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (key: string, url: string | undefined) => {
    if (url && !out.has(url)) out.set(url, key);
  };
  for (const t of BUILTIN_TEXTURES) add(`texture:${t.id}`, t.url);
  for (const s of BUILTIN_SPRITES) add(`sprite:${s.id}`, s.url);
  for (const [id, sheet] of Object.entries(ENEMY_SHEETS)) add(`creature:${id}`, enemySheetUrl(sheet.file));
  for (const c of CREATURE_LIST) add(`creature:${c.id}`, c.url);
  for (const p of PROP_LIST) add(`prop:${p.id}`, p.url);
  for (const [w, frames] of Object.entries(WEAPON_FRAMES)) for (const f of Object.values(frames)) add(`weapon:${w}`, f.url);
  // The weapon library: each weapon's pickup and what it throws, the ammunition pickups, and pictures no weapon uses.
  for (const w of PACK_WEAPON_LIST) for (const url of packWeaponUrls(w)) add(`weapon:${w.id}`, url);
  for (const a of PACK_AMMO.values()) add(`sprite:${a.id}`, a.url);
  for (const url of PACK_PICTURE_URLS) add('weapon-library', url);
  add('fighters', FIGHTER_SHEET_URL);
  return out;
}

/** The picture URLs the game uses. */
function keptUrls(u: UsedBuiltins): Set<string> {
  const keep = new Set<string>();
  for (const t of BUILTIN_TEXTURES) if (u.textures.has(t.id)) keep.add(t.url);
  for (const s of BUILTIN_SPRITES) if (u.sprites.has(s.id)) keep.add(s.url);
  for (const id of u.creatures) {
    const classic = (ENEMY_SHEETS as Record<string, { file: string } | undefined>)[id];
    keep.add(classic ? enemySheetUrl(classic.file) : (getCreature(id)?.url ?? ''));
  }
  for (const id of u.props) keep.add(getProp(id)?.url ?? '');
  for (const w of u.weapons) for (const f of Object.values(WEAPON_FRAMES[w] ?? {})) keep.add(f.url);
  // A weapon library weapon: also its pickup, its ammunition and what it throws; and pack ammunition pickups placed.
  for (const w of u.weapons) {
    const p = getPackWeapon(w);
    if (p) for (const url of [...packWeaponUrls(p), ...packWeaponSprites(w).map((id) => getSprite(id)?.url ?? '')]) keep.add(url);
  }
  for (const id of u.sprites) if (!spriteIds.has(id)) keep.add(getSprite(id)?.url ?? '');
  if (u.fighters) keep.add(FIGHTER_SHEET_URL);
  keep.delete('');
  return keep;
}

/** The built-in picture URLs a project's game never shows (each with what it is). */
export function unusedPictures(project: Project): Map<string, string> {
  const keep = keptUrls(usedBuiltins(project));
  const out = new Map<string, string>();
  // A URL shared by a used and an unused picture (the same picture twice) is kept.
  for (const [url, key] of knownPictures()) if (!keep.has(url) && url !== LEFT_OUT_URL) out.set(url, key);
  return out;
}

/** Every built-in picture data: URL in the app's page (PNG or WebP). */
const DATA_URL = /data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*/g;

/**
 * The app's page with the pictures in `unused` swapped for LEFT_OUT_URL: what an
 * exported game is made from. `removed`: how many were swapped, `saved`: characters saved.
 */
export function leaveOutPictures(html: string, unused: ReadonlyMap<string, string>): { html: string; removed: number; saved: number } {
  let removed = 0;
  let saved = 0;
  if (!unused.size) return { html, removed, saved };
  const out = html.replace(DATA_URL, (m) => {
    if (!unused.has(m)) return m;
    removed++;
    saved += m.length - LEFT_OUT_URL.length;
    return LEFT_OUT_URL;
  });
  return { html: out, removed, saved };
}
