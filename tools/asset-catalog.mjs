#!/usr/bin/env node
/**
 * Asset catalog checklist: writes docs/ASSET_CATALOG.md.
 *
 *   node tools/asset-catalog.mjs
 *
 * It reads two things and never changes either:
 *
 * 1. docs/catalog/catalog.json, kept by hand: every item of the owner's master
 *    catalog (category, subcategory, name, where it is listed), what in the
 *    project covers it ("covers", all of which must exist), close relatives that
 *    do not count ("partly"), a reason when it cannot be built yet ("blocked"),
 *    its kind (decorative, interactive, destructible, collectible, animated,
 *    combat, or n/a), and the list of things someone has looked at in the game
 *    ("verified").
 *
 * 2. The project's own registries, read as text or JSON (no TypeScript is run):
 *    - src/runtime/weapons.ts        WEAPONS: `id: '…', name: '…', slot:`
 *    - src/project/things.ts         THINGS: each `{ type, name, tab, sprite, weapon?, enemy? }` block,
 *                                    plus `...POWERS.map(` (power-ups, from src/project/powers.ts)
 *    - src/runtime/enemies.ts        ENEMY_DEFS: `  <key>: {\n    id: '…',\n    name: '…'`
 *    - src/assets/builtin/**         weapons.json (first-person frames), enemies.json (sheets),
 *                                    sprites.json (decorations, effects, pickups), textures.json,
 *                                    players.json, and the PNG files in each folder
 *    - src/project/media.ts          GAME_SOUNDS (literal entries, plus each enemy × sight/attack/pain/death/idle)
 *    - src/runtime/sound.ts          the built-in sound recipes (`case '…':` and ARCHERY_SOUNDS)
 *    - src/project/skies.ts          SKY_IDS and their names
 *    - src/project/story.ts          SIGN_TEMPLATES, DOC_KINDS, ARTIFACT_ARTS
 *    - src/project/types.ts          LIGHT_FX, HAZARD_KINDS, WATER_COLORS, and engine features (FEATURES below)
 *    - src/runtime/game.ts           the effect kinds the game draws as `fx_${kind}` pictures
 *    - src/runtime, player, project  whether game code names an effect picture or player look
 *    - src/editor/**                 that the editor lists BUILTIN_DECORATIONS and BUILTIN_TEXTURES
 *    - src/**\/*.tsx                 data-testid values, for HUD and menu items (ui:<test id>)
 *    - tests/e2e/*.spec.ts, src/**\/*.test.ts   which ids the tests name (see testHits)
 *
 * Status of a catalog entry:
 *   Planned            nothing in the project covers it
 *   Blocked            it has a "blocked" reason and nothing covers it
 *   Created            every covering item exists as a file, but at least one is not offered by the editor and game
 *   Integrated         every covering item is offered by the editor and used by the game
 *   Verified           integrated, and every covering item is in catalog.json "verified"
 *   Tested and passed  integrated, and a test names every covering item (assumes the last full test run passed)
 * A covering id that is not found anywhere makes the entry Planned and is reported as a mapping error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = 'docs/catalog/catalog.json';
const OUT = 'docs/ASSET_CATALOG.md';

const abs = (p) => path.join(ROOT, p);
const exists = (p) => fs.existsSync(abs(p));
const read = (p) => fs.readFileSync(abs(p), 'utf8');
const readJson = (p) => JSON.parse(read(p));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const problems = [];
const warn = (msg) => {
  problems.push(msg);
  console.warn(`warning: ${msg}`);
};

/** Read one registry; if it fails, note why and carry on with an empty one. */
function attempt(what, fn, fallback) {
  try {
    const v = fn();
    if (v && typeof v === 'object' && (v instanceof Map ? v.size === 0 : Array.isArray(v) ? v.length === 0 : false)) warn(`${what}: read, but found nothing`);
    return v;
  } catch (e) {
    warn(`${what}: could not be read (${e.message})`);
    return fallback;
  }
}

function walk(dir, test) {
  const out = [];
  if (!exists(dir)) return out;
  for (const ent of fs.readdirSync(abs(dir), { withFileTypes: true })) {
    const p = `${dir}/${ent.name}`;
    if (ent.isDirectory()) {
      if (ent.name !== 'node_modules') out.push(...walk(p, test));
    } else if (test(p)) out.push(p);
  }
  return out;
}
const pngs = (dir) => new Set(exists(dir) ? fs.readdirSync(abs(dir)).filter((f) => f.endsWith('.png')) : []);
/** The text between `start` and the first `end` after it. */
function block(text, start, end = '\n];') {
  const i = text.indexOf(start);
  if (i < 0) throw new Error(`"${start}" not found`);
  const j = text.indexOf(end, i);
  return text.slice(i, j < 0 ? undefined : j);
}
const listLiteral = (text, re) => {
  const m = text.match(re);
  if (!m) throw new Error(`${re} not found`);
  return [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
};

// ---------------------------------------------------------------- the catalog
let catalog;
try {
  catalog = readJson(CATALOG);
} catch (e) {
  console.error(`Cannot read ${CATALOG}: ${e.message}`);
  process.exit(1);
}

// ---------------------------------------------------------------- claims (docs/catalog/claims/*.json)
// Whoever makes assets says which catalog entries they fulfil in a claims file (see
// docs/ASSET_PIPELINE.md): [{ name, cat?, sub?, covers?: [refs], blocked?: reason, notes? }].
// Claims are laid over catalog.json here, so the hand-kept catalog and the makers' claims
// never get out of step. A claim whose name is in no catalog entry adds a new entry (the
// owner's later lists name things the first catalog did not).
const CLAIMS_DIR = 'docs/catalog/claims';
const claimFiles = exists(CLAIMS_DIR) ? fs.readdirSync(abs(CLAIMS_DIR)).filter((f) => f.endsWith('.json')) : [];
const ADDED_SUB = 'Added from the owner’s later lists';
let claimCount = 0;
const claimsBy = {};
const knownCats = new Set(catalog.entries.map((e) => e.cat));
for (const f of claimFiles) {
  let list;
  try {
    list = readJson(`${CLAIMS_DIR}/${f}`);
    if (!Array.isArray(list)) throw new Error('not a list');
  } catch (e) {
    warn(`claims ${f}: could not be read (${e.message})`);
    continue;
  }
  const who = f.replace(/\.json$/, '');
  const matchedCats = [];
  const unmatched = [];
  for (const raw of list) {
    const show = JSON.stringify(raw)?.slice(0, 120);
    if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name.trim()) {
      warn(`claims ${f}: an item without a name: ${show}`);
      continue;
    }
    // "covers" is a list of references such as "creature:orc"; anything else in it is skipped with a warning.
    if (raw.covers !== undefined && !Array.isArray(raw.covers)) warn(`claims ${f}: "covers" of "${raw.name}" should be a list, like ["creature:orc"]`);
    const listed = Array.isArray(raw.covers) ? raw.covers : [];
    const covers = listed.filter((x) => typeof x === 'string' && /^[a-z]+:.+/.test(x));
    if (covers.length < listed.length)
      warn(
        `claims ${f}: "${raw.name}" has covers that are not references like "creature:orc": ${JSON.stringify(listed.filter((x) => !covers.includes(x))).slice(0, 80)}`,
      );
    const blocked = typeof raw.blocked === 'string' && raw.blocked.trim() ? raw.blocked : undefined;
    if (!covers.length && !blocked) {
      warn(`claims ${f}: "${raw.name}" has neither usable "covers" nor a "blocked" reason: ${show}`);
      continue;
    }
    if (raw.cat !== undefined && !knownCats.has(raw.cat)) {
      warn(`claims ${f}: "${raw.name}" names a category the catalog does not have: "${raw.cat}" (one of: ${[...knownCats].join(', ')})`);
      continue;
    }
    const c = { ...raw, covers, blocked };
    // Matched by name and category; the claim's sub only picks between several entries of the same name.
    let hits = catalog.entries.filter((e) => e.name === c.name && (!c.cat || e.cat === c.cat));
    if (c.sub && hits.length > 1) {
      const narrow = hits.filter((e) => e.sub === c.sub);
      if (narrow.length) hits = narrow;
    }
    if (!c.cat && new Set(hits.map((e) => e.cat)).size > 1) {
      warn(`claims ${f}: "${c.name}" is in more than one category (${[...new Set(hits.map((e) => e.cat))].join(', ')}): add "cat" to say which`);
      continue;
    }
    claimCount++;
    claimsBy[who] = (claimsBy[who] ?? 0) + 1;
    if (!hits.length) {
      unmatched.push(c);
      continue;
    }
    for (const e of hits) {
      matchedCats.push(e.cat);
      if (covers.length) {
        e.covers = [...new Set([...(e.covers ?? []), ...covers])];
        delete e.blocked;
      } else if (!e.covers?.length) e.blocked = blocked;
      if (c.notes && !(e.notes ?? '').includes(c.notes)) e.notes = e.notes ? `${e.notes} ${c.notes}` : c.notes;
      e._claimedBy = [...new Set([...(e._claimedBy ?? []), who])];
    }
  }
  // New entries: in the category the claim names, else the one most of this file's claims are in.
  const usual = Object.entries(matchedCats.reduce((m, c) => ((m[c] = (m[c] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const c of unmatched) {
    const cat = c.cat ?? usual;
    if (!cat) {
      warn(`claims ${f}: "${c.name}" matches no catalog entry, and no "cat" says where it belongs`);
      continue;
    }
    catalog.entries.push({
      cat,
      sub: c.sub ?? ADDED_SUB,
      name: c.name,
      src: ['D'],
      kind: c.kind ?? (cat === 'Audio and music' ? 'n/a' : 'decorative'),
      covers: c.covers,
      ...(c.blocked && !c.covers.length ? { blocked: c.blocked } : {}),
      ...(c.notes ? { notes: c.notes } : {}),
      _claimedBy: [who],
    });
  }
}

// ---------------------------------------------------------------- registries
const weapons = attempt(
  'weapons (src/runtime/weapons.ts)',
  () => new Map([...read('src/runtime/weapons.ts').matchAll(/\bid: '([a-z0-9_]+)', name: '([^']+)', slot:/g)].map((m) => [m[1], { name: m[2] }])),
  new Map(),
);

const thingsSrc = attempt('things (src/project/things.ts)', () => read('src/project/things.ts'), '');
const things = attempt(
  'things (src/project/things.ts)',
  () => {
    const map = new Map();
    for (const m of thingsSrc.matchAll(/\{([^{}]*?\btype: '[a-z_]+'[^{}]*)\}/g)) {
      const b = m[1];
      const f = (k) => b.match(new RegExp(`\\b${k}: '([^']*)'`))?.[1];
      const tab = b.match(/\btab: (null|'([a-z]+)')/);
      if (!tab) continue;
      map.set(f('type'), { name: f('name'), tab: tab[2] ?? null, sprite: f('sprite') ?? '', weapon: f('weapon'), enemy: f('enemy') });
    }
    if (thingsSrc.includes('...POWERS.map(')) {
      for (const m of read('src/project/powers.ts').matchAll(/thing: '(power_[a-z_]+)',\s*name: '([^']+)'/g))
        map.set(m[1], { name: m[2], tab: 'powerups', sprite: m[1] });
    }
    return map;
  },
  new Map(),
);

const enemyDefs = attempt(
  'enemies (src/runtime/enemies.ts)',
  () =>
    new Map(
      [...read('src/runtime/enemies.ts').matchAll(/^ {2}([a-z]+): \{\s*\n\s*id: '([a-z]+)',\s*\n\s*name: '([^']+)'/gm)].map((m) => [m[2], { name: m[3] }]),
    ),
  new Map(),
);

const B = 'src/assets/builtin';
const weaponFrames = attempt(`first-person weapon frames (${B}/weapons/weapons.json)`, () => readJson(`${B}/weapons/weapons.json`).weapons, {});
const enemySheets = attempt(`enemy sheets (${B}/enemies/enemies.json)`, () => readJson(`${B}/enemies/enemies.json`).enemies, {});
const sprites = attempt(`sprites (${B}/sprites/sprites.json)`, () => readJson(`${B}/sprites/sprites.json`).sprites, {});
const textures = attempt(`textures (${B}/textures/textures.json)`, () => new Map(readJson(`${B}/textures/textures.json`).map((t) => [t.id, t])), new Map());
const players = attempt(`players (${B}/players/players.json)`, () => readJson(`${B}/players/players.json`).players, {});
const files = {
  weapons: pngs(`${B}/weapons`),
  enemies: pngs(`${B}/enemies`),
  sprites: pngs(`${B}/sprites`),
  textures: pngs(`${B}/textures`),
};

/**
 * Packs: src/assets/builtin/<kind>/<pack>.json with its pictures in <kind>/<pack>/ (see
 * docs/ASSET_PIPELINE.md). Returns id -> { ...entry, pack, dir }.
 */
function readPacks(dir, key) {
  const out = new Map();
  if (!exists(dir)) return out;
  for (const f of fs.readdirSync(abs(dir)).filter((x) => x.endsWith('.json'))) {
    let data;
    try {
      data = readJson(`${dir}/${f}`);
    } catch (e) {
      warn(`${dir}/${f}: could not be read (${e.message})`);
      continue;
    }
    const base = f.replace(/\.json$/, '');
    for (const [id, entry] of Object.entries(data[key] ?? {})) {
      if (out.has(id)) warn(`${dir}/${f}: "${id}" is also in ${out.get(id).pack}`);
      out.set(id, { ...entry, pack: data.pack ?? base, dir: `${dir}/${base}` });
    }
  }
  return out;
}
const creatures = readPacks(`${B}/creatures`, 'creatures');
const props = readPacks(`${B}/props`, 'props');
const packWeapons = readPacks(`${B}/weapons/packs`, 'weapons');
/** Sweep results (tests/e2e/sweep.spec.ts and the like): id -> passed. Copied to docs/catalog/sweep after a full run. */
function readSweep(name) {
  for (const p of [`test-results/sweep/${name}.json`, `docs/catalog/sweep/${name}.json`]) {
    if (!exists(p)) continue;
    try {
      const raw = readJson(p);
      const items = Array.isArray(raw) ? raw.map((r) => [r.id, r]) : Object.entries(raw.results ?? raw);
      return new Map(items.map(([id, r]) => [id, r === true || r?.ok === true || r?.passed === true || r?.status === 'pass']));
    } catch (e) {
      warn(`${p}: could not be read (${e.message})`);
    }
  }
  return new Map();
}
const sweep = {
  creatures: readSweep('creatures'),
  props: readSweep('props'),
  weapons: readSweep('weapons'),
  textures: readSweep('textures'),
  rooms: readSweep('rooms'),
};
const roomPresets = attempt(
  'room styles (src/project/presets.ts ROOM_PRESETS)',
  () =>
    new Map(
      [...block(read('src/project/presets.ts'), 'export const ROOM_PRESETS').matchAll(/\n {4}id: '([a-z0-9_]+)',\s*\n\s*name: '([^']+)'/g)].map((m) => [
        m[1],
        { name: m[2] },
      ]),
    ),
  new Map(),
);
const voicesSrc = exists('src/runtime/voices.ts') ? read('src/runtime/voices.ts') : '';
const voicePresets = new Map(
  voicesSrc
    ? [...(voicesSrc.split('export const VOICE_PRESETS')[1] ?? '').matchAll(/\bid: '([a-z0-9_-]+)',\s*name: '([^']+)'/g)].map((m) => [m[1], { name: m[2] }])
    : [],
);

const sounds = attempt(
  'game sounds (src/project/media.ts GAME_SOUNDS)',
  () => {
    const text = read('src/project/media.ts');
    const list = block(text, 'export const GAME_SOUNDS');
    const map = new Map([...list.matchAll(/\{ id: '([a-z_]+)', name: '([^']+)', group: '([^']+)' \}/g)].map((m) => [m[1], { name: m[2], group: m[3] }]));
    if (/ALL_ENEMIES\.flatMap/.test(list)) {
      const enemies = listLiteral(text, /const ALL_ENEMIES = \[([^\]]+)\]/);
      const names = Object.fromEntries([...block(text, 'const ENEMY_NAMES', '};').matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
      const kinds = Object.fromEntries([...block(text, 'const ENEMY_SOUND_NAMES', '}').matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
      for (const e of enemies)
        for (const [k, v] of Object.entries(kinds)) map.set(`${e}_${k}`, { name: `${names[e] ?? e} ${v}`, group: names[e] ?? e, kind: k });
    }
    return map;
  },
  new Map(),
);
const soundKindNames = attempt(
  'enemy sound kinds (src/project/media.ts)',
  () => Object.fromEntries([...block(read('src/project/media.ts'), 'const ENEMY_SOUND_NAMES', '}').matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]])),
  {},
);
const recipes = attempt(
  'sound recipes (src/runtime/sound.ts)',
  () => {
    const text = read('src/runtime/sound.ts');
    const set = new Set([...text.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]));
    for (const m of block(text, 'const ARCHERY_SOUNDS', '};').matchAll(/^ {2}([a-z]+): \{/gm)) set.add(m[1]);
    return set;
  },
  new Set(),
);

const skies = attempt(
  'skies (src/project/skies.ts)',
  () => {
    const text = read('src/project/skies.ts');
    const ids = listLiteral(text, /SKY_IDS[^=]*= \[([^\]]+)\]/);
    const names = Object.fromEntries([...text.matchAll(/id: '([a-z]+)',\s*\n\s*name: '([^']+)'/g)].map((m) => [m[1], m[2]]));
    return new Map(ids.map((id) => [id, { name: names[id] ?? id }]));
  },
  new Map(),
);

// The map weather kinds (storm, snow, sandstorm…), from WEATHER_KINDS in src/project/types.ts.
const weatherKinds = attempt(
  'weather (src/project/types.ts)',
  () => new Set(listLiteral(read('src/project/types.ts'), /WEATHER_KINDS[^=]*= \[([^\]]+)\]/).filter((k) => k !== 'none')),
  new Set(),
);

// Tunes in the music library (`t('id', 'Name', …)`) and the short stingers (victory, death, boss…).
const tunes = attempt(
  'music (src/music/library.ts, src/music/stingers.ts)',
  () => {
    const lib = read('src/music/library.ts');
    const music = new Map([...lib.matchAll(/\bt\(\s*'([a-z0-9-]+)',\s*'([^']+)'/g)].map((m) => [m[1], { name: m[2] }]));
    const st = read('src/music/stingers.ts');
    const stingers = new Map([...st.matchAll(/\{ id: '([a-z0-9-]+)', name: '([^']+)'/g)].map((m) => [m[1], { name: m[2] }]));
    return { music, stingers };
  },
  { music: new Map(), stingers: new Map() },
);

const storySrc = attempt('story (src/project/story.ts)', () => read('src/project/story.ts'), '');
const signs = attempt(
  'sign templates (src/project/story.ts SIGN_TEMPLATES)',
  () => new Map([...block(storySrc, 'export const SIGN_TEMPLATES').matchAll(/\{ id: '([a-z]+)', name: '([^']+)', style:/g)].map((m) => [m[1], { name: m[2] }])),
  new Map(),
);
const docKinds = attempt(
  'document kinds (src/project/story.ts DOC_KINDS)',
  () =>
    new Map(
      [...block(storySrc, 'export const DOC_KINDS').matchAll(/\{ id: '([a-z]+)', name: '([^']+)', style: '[a-z]+', art: '([a-z_]+)' \}/g)].map((m) => [
        m[1],
        { name: m[2], art: m[3] },
      ]),
    ),
  new Map(),
);
const artifactArts = attempt(
  'artifact pictures (src/project/story.ts ARTIFACT_ARTS)',
  () => new Map([...block(storySrc, 'export const ARTIFACT_ARTS').matchAll(/\{ id: '([a-z_]+)', name: '([^']+)' \}/g)].map((m) => [m[1], { name: m[2] }])),
  new Map(),
);

const typesSrc = attempt('types (src/project/types.ts)', () => read('src/project/types.ts'), '');
const lightFx = attempt('light effects (types.ts LIGHT_FX)', () => listLiteral(typesSrc, /LIGHT_FX: readonly LightFx\[\] = \[([^\]]+)\]/), []);
const hazardKinds = attempt('floor hazards (types.ts HAZARD_KINDS)', () => listLiteral(typesSrc, /HAZARD_KINDS: readonly HazardKind\[\] = \[([^\]]+)\]/), []);
const hazardNames = attempt(
  'hazard names (src/project/powers.ts)',
  () => Object.fromEntries([...read('src/project/powers.ts').matchAll(/\{ id: '([a-z]+)', name: '([^']+)', texture:/g)].map((m) => [m[1], m[2]])),
  {},
);
const waterColors = attempt('water colours (types.ts WATER_COLORS)', () => listLiteral(typesSrc, /WATER_COLORS: readonly WaterColor\[\] = \[([^\]]+)\]/), []);

/** Engine features that are not files: where each is defined, and how a test shows it is used. */
const FEATURES = {
  door: { name: 'Door tool', file: 'src/project/types.ts', re: /export interface Door\b/, test: /placeDoor\(/ },
  door_key: { name: 'Locked door (keycard)', file: 'src/project/types.ts', re: /key: KeyColor \| null/, test: /placeDoor\([^\n]*\bkey\b/ },
  door_remote: { name: 'Door worked by a switch or button', file: 'src/project/types.ts', re: /remote\?: boolean/, test: /linkSwitch\(|remote: true/ },
  window: { name: 'Window tool', file: 'src/project/types.ts', re: /window\?: boolean/, test: /placeWindow\(/ },
  lift: { name: 'Lift (moving floor)', file: 'src/project/types.ts', re: /lift\?: Lift/, test: /setLift\(/ },
  secret: { name: 'Secret area', file: 'src/project/types.ts', re: /secret\?: boolean/, test: /setSecret\(/ },
  heights: { name: 'Floor and ceiling heights', file: 'src/project/types.ts', re: /floorHeight: number/, test: /setHeights\(/ },
  floors: { name: 'Several floors', file: 'src/project/types.ts', re: /MAX_FLOORS/, test: /switchFloor\(/ },
  stairs: { name: 'Stairs', file: 'src/api/automation.ts', re: /createStairs/, test: /createStairs\(/ },
  room_tool: { name: 'Room tool', file: 'src/api/automation.ts', re: /createRoom/, test: /createRoom\(/ },
  texture_search: { name: 'Texture search by surface, tag and pack (sfm.textures)', file: 'src/project/surfaces.ts', re: /export function searchTextures/, test: /sfm\.textures\(\{/ },
  restyle_rooms: { name: 'Restyle existing rooms (sfm.applyRoomStyle)', file: 'src/project/surfaces.ts', re: /export function restyleRooms/, test: /applyRoomStyle\(/ },
  replace_texture: { name: 'Replace a texture everywhere, or repair missing ones (sfm.replaceTexture)', file: 'src/project/surfaces.ts', re: /export function replaceTextures/, test: /replaceTexture\(/ },
  reset_textures: { name: 'Reset room textures to the defaults (sfm.resetRoomTextures)', file: 'src/api/automation.ts', re: /resetRoomTextures/, test: /resetRoomTextures\(/ },
  texture_filters: { name: 'Condition and kind filters with one-line descriptions on texture cards (editor)', file: 'src/editor/textureFilters.ts', re: /export function textureBlurb/, test: /Kind of floor|Condition|textureFilters/ },
  apply_rooms: { name: 'Add rooms to the selection and apply a texture to every selected room (editor)', file: 'src/editor/components/SurfaceTools.tsx', re: /export function RoomTextureActions/, test: /Apply to selected rooms/ },
  replace_everywhere: { name: 'Replace a texture everywhere (editor dialog)', file: 'src/editor/components/SurfaceTools.tsx', re: /export function ReplaceTextureDialog/, test: /Replace everywhere/ },
  restyle_dialog: { name: 'Restyle rooms and Reset to default (editor)', file: 'src/editor/components/SurfaceTools.tsx', re: /export function RestyleRoomsDialog/, test: /Restyle/ },
  water: { name: 'Water (wade or swim)', file: 'src/project/types.ts', re: /export interface Water\b/, test: /setWater\(/ },
  water_current: { name: 'Water current', file: 'src/project/types.ts', re: /current\?: \{/, test: /current: \{/ },
  water_splash: { name: 'Water splashes', file: 'src/runtime/water.ts', re: /fx_splash_/, test: /fx_splash|kind: 'splash'/ },
  water_bubbles: { name: 'Underwater bubbles', file: 'src/runtime/water.ts', re: /fx_bubble/, test: /fx_bubble|kind: 'bubble'/ },
  rain: { name: 'Rain', file: 'src/project/types.ts', re: /rain: boolean/, test: /rain: true|play-rain|\.rain\)/ },
  fog: { name: 'Fog', file: 'src/project/types.ts', re: /fogDensity: number/, test: /fogDensity/ },
  flashlight: { name: 'Flashlight', file: 'src/project/flashlight.ts', re: /export /, test: /\.flashlight\(\)|play-torch/ },
  events: { name: 'Story events', file: 'src/project/story.ts', re: /export const TRIGGERS/, test: /addEvent\(/ },
  sequences: { name: 'Story slides', file: 'src/project/story.ts', re: /StorySequence/, test: /addSequence\(/ },
  enemy_death: { name: 'Enemy death frames', file: `${B}/enemies/enemies.json`, re: /"death0"/, test: /\.toBe\('dead'\)/ },
  gamepad: { name: 'Game controller support', file: 'src/player/gamepad.ts', re: /export /, test: /gamepad|play-pad/i },
  voice: { name: 'Spoken dialogue (device voice or recording)', file: 'src/player/voice.ts', re: /export /, test: /narration/ },
  sights: { name: 'Aim sights and scopes', file: 'src/project/aiming.ts', re: /export /, test: /play-sight|play-scope/ },
};
const featureOk = Object.fromEntries(
  Object.entries(FEATURES).map(([id, f]) => {
    try {
      return [id, f.re.test(read(f.file))];
    } catch {
      return [id, false];
    }
  }),
);

// What the editor offers, and what the game's code uses.
const editorSrc = walk('src/editor', (p) => p.endsWith('.tsx') || p.endsWith('.ts'))
  .map(read)
  .join('\n');
const editorOffers = {
  decorations: editorSrc.includes('BUILTIN_DECORATIONS'),
  textures: editorSrc.includes('BUILTIN_TEXTURES') || editorSrc.includes('texturesFor('),
};
if (!editorOffers.decorations) warn('the editor does not seem to list BUILTIN_DECORATIONS: built-in decorations count as Created');
if (!editorOffers.textures) warn('the editor does not seem to list BUILTIN_TEXTURES: built-in textures count as Created');
const isTestFile = (p) => /\.(test|spec)\.tsx?$/.test(p);
const gameSrc = ['src/runtime', 'src/player', 'src/project']
  .flatMap((d) => walk(d, (p) => /\.tsx?$/.test(p) && !isTestFile(p)))
  .map(read)
  .join('\n');
const uiSrc = walk('src', (p) => p.endsWith('.tsx') && !isTestFile(p))
  .map(read)
  .join('\n');
const SOUND_FILES = ['src/runtime/sound.ts', 'src/runtime/voices.ts', 'src/runtime/ambience.ts'];
const srcFiles = walk('src', (p) => /\.tsx?$/.test(p) && !isTestFile(p));
const allSrc = srcFiles.map(read).join('\n');
/** Code that plays sounds (everything but the files that define them). */
const callerSrc = srcFiles
  .filter((p) => !SOUND_FILES.includes(p))
  .map(read)
  .join('\n');
/** Whether the game and the editor load each kind of pack (docs/ASSET_PIPELINE.md). */
const engine = {
  creatures: /builtin\/creatures\//.test(allSrc) && /assets\/creatures['"]/.test(editorSrc + gameSrc),
  // Props load through assets/library.ts (PROP_LIST, getProp), which the editor and the game use.
  props: /builtin\/props\//.test(allSrc) && /assets\/(props|library)['"]/.test(editorSrc + gameSrc) && /\b(PROP_LIST|getProp)\b/.test(editorSrc + gameSrc),
  weapons: /builtin\/weapons\/packs\//.test(allSrc),
};
/** Sound and voice presets made in code (case labels and preset ids in the sound files). */
const soundPresets = new Set(
  SOUND_FILES.filter(exists).flatMap((p) => [...read(p).matchAll(/case '([a-z0-9_-]+)':|\bid: '([a-z0-9_-]+)'/g)].map((m) => m[1] ?? m[2])),
);
/** Width and height of a PNG file, from its header. */
/** A PNG's width and height from its header; null when the file is not a PNG (or is cut short). */
function pngSize(p) {
  try {
    const b = fs.readFileSync(abs(p));
    if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch {
    return null;
  }
}
// The game draws effects as `fx_${kind}<frame>` for each kind in its effect union (src/runtime/game.ts).
const effectKinds = attempt(
  'effect kinds (src/runtime/game.ts)',
  () => {
    const text = read('src/runtime/game.ts');
    if (!text.includes('`fx_${e.kind}')) throw new Error('`fx_${e.kind}` not found');
    const union = [...text.matchAll(/kind: ((?:'[a-z]+' \| )+'[a-z]+');/g)].map((m) => m[1]).find((u) => u.includes("'boom'") && u.includes("'puff'"));
    if (!union) throw new Error('effect kind list not found');
    return [...union.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  },
  [],
);

// The tests.
const testFiles = [...walk('tests/e2e', (p) => p.endsWith('.spec.ts')), ...walk('src', (p) => /\.test\.tsx?$/.test(p))].map((p) => ({
  name: path.basename(p),
  text: read(p),
}));
/** Test files that match any of these patterns. */
function testHits(patterns) {
  return testFiles.filter((f) => patterns.some((re) => re.test(f.text))).map((f) => f.name);
}
const quoted = (id) => new RegExp(`['"\`]${esc(id)}['"\`]`);

// ---------------------------------------------------------------- resolving one reference
const LEVEL = { missing: 0, created: 1, integrated: 2 };
const CREATURE_TEMPERS = ['hostile', 'defensive', 'skittish', 'passive', 'friendly'];
const CREATURE_MOVES = ['walk', 'fly', 'swim', 'static'];
const PROP_MOUNTS = ['stand', 'wall', 'floor', 'ceiling', 'ceiling_flat'];
const TAB_LABEL = {
  weapons: 'weapon',
  objects: 'object',
  powerups: 'power-up',
  enemies: 'enemy',
  decorations: 'decoration',
  story: 'story object',
  multiplayer: 'marker',
};
const uiLabels = catalog.uiLabels ?? {};
const spriteName = (id) => (sprites[id]?.name ?? id).replace(/ \d+$/, '');

function resolve(ref) {
  const i = ref.indexOf(':');
  const type = ref.slice(0, i);
  const id = ref.slice(i + 1);
  const r = { ref, type, id, level: LEVEL.missing, name: id, tests: [] };
  switch (type) {
    case 'creature': {
      const c = creatures.get(id);
      r.name = `${c?.name ?? id} (${c?.group ?? 'creature'})`;
      if (!c) break;
      const sheet = c.sheet ?? {};
      const png = !!sheet.file && exists(`${c.dir}/${sheet.file}`);
      const have = new Set(sheet.frames ?? []);
      const views = [0, 1, 2, 3, 4];
      const need = [
        ...views.map((v) => `idle_r${v}`),
        ...[0, 1, 2, 3].flatMap((f) => views.map((v) => `walk${f}_r${v}`)),
        'attack0',
        'pain',
        ...[0, 1, 2, 3, 4].map((d) => `death${d}`),
      ];
      const animation = need.filter((f) => have.has(f)).length / need.length;
      const data =
        c.def && Array.isArray(c.def.attacks) && c.stats && CREATURE_TEMPERS.includes(c.temper ?? 'hostile') && CREATURE_MOVES.includes(c.moves ?? 'walk')
          ? 1
          : 0;
      const tested = sweep.creatures.get(id) === true;
      r.parts = {
        picture: png ? 1 : 0,
        animation,
        data,
        sound: voicePresets.has(c.voice?.preset) ? 1 : 0,
        'in game': engine.creatures && png ? 1 : 0, // the game skips a creature whose picture is missing
        tested: tested ? 1 : 0,
      };
      r.level = !png ? LEVEL.missing : animation === 1 && data && engine.creatures ? LEVEL.integrated : LEVEL.created;
      r.tests = tested ? ['sweep.spec.ts'] : testHits([quoted(id), quoted(`enemy_${id}`)]);
      if (png && animation < 1)
        r.note = `missing frames: ${need
          .filter((f) => !have.has(f))
          .slice(0, 4)
          .join(', ')}…`;
      break;
    }
    case 'prop': {
      const p = props.get(id);
      r.name = `${p?.name ?? id} (${(p?.group ?? 'prop').toLowerCase()})`;
      if (!p) break;
      const size = p.file && exists(`${p.dir}/${p.file}`) ? pngSize(`${p.dir}/${p.file}`) : null;
      const png = !!size;
      if (p.file && exists(`${p.dir}/${p.file}`) && !size) r.note = `${p.file} is not a readable PNG`;
      let views = png ? 1 : 0;
      if (png && p.views === 5) {
        views = Math.abs(size.w / size.h - 5) < 0.02 ? 1 : 0;
        if (!views) r.note = `a 5-view strip should be 5 times as wide as high (it is ${size.w} x ${size.h})`;
      }
      const data = p.name && p.group && PROP_MOUNTS.includes(p.mount ?? 'stand') ? 1 : 0;
      const tested = sweep.props.get(id) === true;
      r.parts = { picture: png ? 1 : 0, views, data, 'in game': engine.props && png ? 1 : 0, tested: tested ? 1 : 0 };
      r.level = !png ? LEVEL.missing : views && data && engine.props ? LEVEL.integrated : LEVEL.created;
      r.tests = tested ? ['sweep.spec.ts'] : testHits([quoted(id)]);
      break;
    }
    case 'room': {
      const p = roomPresets.get(id);
      r.name = `${p?.name ?? id} (room style)`;
      r.level = p ? LEVEL.integrated : LEVEL.missing;
      r.tests = sweep.rooms.get(id) ? ['sweep.spec.ts'] : testHits([quoted(id)]);
      break;
    }
    case 'weapon': {
      if (!weapons.has(id) && packWeapons.has(id)) {
        // A weapon variant from a pack: its own pictures on a weapon the game knows how to run.
        const w = packWeapons.get(id);
        const frames = Object.values(w.frames ?? {}).filter((f) => f && typeof f.file === 'string');
        const onDisk = frames.filter((f) => exists(`${w.dir}/${f.file}`)).length;
        const names = Object.keys(w.frames ?? {});
        const melee = ['knife', 'axe'].includes(w.base) || !!w.profile || /melee|blade|blunt/i.test(w.group ?? '');
        // An attack frame: fire1, or a melee profile's light1, or a chainsaw's cut0.
        const attack = ['fire1', 'light1', 'cut0'].find((n) => names.includes(n)) ?? 'fire1';
        const needs = ['idle', attack, ...(melee ? [] : ['aim'])];
        const set = needs.filter((n) => names.includes(n)).length / needs.length;
        const pickup = !!w.pickup && exists(`${w.dir}/${w.pickup}.png`);
        const tested = sweep.weapons.get(id) === true;
        r.name = `${w.name ?? id} (weapon)`;
        r.parts = {
          frames: frames.length ? (onDisk / frames.length) * set : 0,
          pickup: pickup ? 1 : 0,
          sound: w.sound?.preset ? 1 : 0,
          'in game': engine.weapons && onDisk === frames.length && frames.length ? 1 : 0,
          tested: tested ? 1 : 0,
        };
        r.level = !onDisk ? LEVEL.missing : onDisk === frames.length && set === 1 && pickup && engine.weapons ? LEVEL.integrated : LEVEL.created;
        r.tests = tested ? ['sweep'] : testHits([quoted(id), quoted(`weapon_${id}`)]);
        if (set < 1) r.note = `missing frames: ${needs.filter((n) => !names.includes(n)).join(', ')}`;
        break;
      }
      const def = weapons.get(id);
      const thing = [...things.values()].find((t) => t.weapon === id && t.tab === 'weapons');
      const art = !!weaponFrames[id] || files.weapons.has(`${id}_idle.png`) || !!sprites[`pickup_${id}`];
      r.name = `${def?.name ?? id} (weapon)`;
      r.level = def && thing && weaponFrames[id] ? LEVEL.integrated : def || art ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id), quoted(`weapon_${id}`)]);
      break;
    }
    case 'enemy': {
      const def = enemyDefs.get(id);
      const thing = things.get(`enemy_${id}`);
      r.name = `${thing?.name ?? def?.name ?? id} (enemy)`;
      r.level =
        def && thing?.tab && enemySheets[id] ? LEVEL.integrated : def || enemySheets[id] || files.enemies.has(`${id}.png`) ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id), quoted(`enemy_${id}`)]);
      break;
    }
    case 'thing': {
      const t = things.get(id);
      r.name = `${t?.name ?? id} (${TAB_LABEL[t?.tab] ?? 'object'})`;
      r.level = t && (t.tab || id === 'player_start') ? LEVEL.integrated : t ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'deco': {
      const s = sprites[id];
      r.name = `${s?.name ?? id} (decoration)`;
      r.level =
        s?.kind === 'decoration' && things.has('decoration') && editorOffers.decorations
          ? LEVEL.integrated
          : s || files.sprites.has(`${id}.png`)
            ? LEVEL.created
            : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'sprite': {
      const ids = Object.keys(sprites).filter((s) => s === id || new RegExp(`^${esc(id)}\\d+$`).test(s));
      const onDisk = [...files.sprites].some((f) => f === `${id}.png` || new RegExp(`^${esc(id)}\\d+\\.png$`).test(f));
      r.name = `${ids.length ? spriteName(ids[0]) : id} (effect picture)`;
      const used = gameSrc.includes(id) || effectKinds.includes(id.replace(/^fx_/, ''));
      r.level = ids.length && used ? LEVEL.integrated : ids.length || onDisk ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id), ...ids.map(quoted)]);
      break;
    }
    case 'texture': {
      const t = textures.get(id);
      r.name = `${t?.name ?? id} (texture)`;
      r.level = t && editorOffers.textures ? LEVEL.integrated : t || files.textures.has(`${id}.png`) ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'sound': {
      if (!id.includes('*') && !sounds.has(id) && (soundPresets.has(id) || voicePresets.has(id))) {
        // A preset made in code (sound.ts, voices.ts, ambience.ts) rather than one of the game's named sounds.
        const voice = voicePresets.has(id);
        r.name = `${voicePresets.get(id)?.name ?? id} (${voice ? 'creature voice' : 'sound'})`;
        const used = voice
          ? /playVoice\(/.test(callerSrc) && [...creatures.values()].some((c) => c.voice?.preset === id)
          : new RegExp(`['"\`]${esc(id)}['"\`]`).test(callerSrc) || [...packWeapons.values()].some((w) => w.sound?.preset === id);
        r.level = used ? LEVEL.integrated : LEVEL.created;
        if (!used) r.note = voice ? 'no creature uses this voice yet' : 'nothing in the game plays this sound yet';
        r.tests = testHits([quoted(id), ...(voice ? [/VOICE_PRESETS/] : [])]);
        break;
      }
      const ids = id.includes('*') ? [...sounds.keys()].filter((s) => new RegExp(`^${id.split('*').map(esc).join('.*')}$`).test(s)) : [id];
      const known = ids.filter((s) => sounds.has(s));
      const kind = id.match(/^\*_([a-z]+)$/)?.[1];
      r.name = id.includes('*') ? `${known.length} enemy sounds: "${soundKindNames[kind] ?? id}" (sound)` : `${sounds.get(id)?.name ?? id} (sound)`;
      if (!ids.length || known.length < ids.length) r.level = LEVEL.missing;
      else r.level = ids.every((s) => recipes.has(s)) ? LEVEL.integrated : LEVEL.created;
      if (r.level === LEVEL.created) r.note = 'no built-in sound recipe found';
      // A test plays it and checks the sound, or sets it in Game settings → Sounds.
      const per = ids.map((s) =>
        testHits([new RegExp(`\\{ id: '${esc(s)}', custom:`), new RegExp(`gs-sound-${esc(s)}\\b`), new RegExp(`recent\\)\\.toContain\\(['"]${esc(s)}['"]\\)`)]),
      );
      r.tests = per.every((h) => h.length) ? [...new Set(per.flat())] : [];
      break;
    }
    case 'weather': {
      r.name = `${id} (weather)`;
      r.level = weatherKinds.has(id) ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'music':
    case 'stinger': {
      const m = (type === 'music' ? tunes.music : tunes.stingers).get(id);
      r.name = `${m?.name ?? id} (${type === 'music' ? 'tune' : 'stinger'})`;
      r.level = m ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'sky': {
      const s = skies.get(id);
      r.name = `${s?.name ?? id} (sky)`;
      r.level = s ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'sign': {
      const s = signs.get(id);
      r.name = `"${s?.name ?? id}" sign`;
      r.level = s && things.get('sign')?.tab ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`template:\\s*['"]${esc(id)}['"]`)]);
      break;
    }
    case 'doc': {
      const d = docKinds.get(id);
      r.name = `${d?.name ?? id} (document)`;
      r.level = d && things.get('document')?.tab ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`kind:\\s*['"]${esc(id)}['"]`)]);
      break;
    }
    case 'artifact': {
      const a = artifactArts.get(id);
      r.name = `Artifact: ${a?.name ?? id}`;
      r.level = a && sprites[id] && things.get('artifact')?.tab ? LEVEL.integrated : a || sprites[id] ? LEVEL.created : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    case 'lightfx':
      r.name = `Light effect: ${id}`;
      r.level = lightFx.includes(id) ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`setLightEffect\\([^)]*['"]${esc(id)}['"]|lightFx:\\s*['"]${esc(id)}['"]`)]);
      break;
    case 'hazard':
      r.name = `${hazardNames[id] ?? id} floor (hurts)`;
      r.level = hazardKinds.includes(id) ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`setHazard\\([^)]*['"]${esc(id)}['"]|hazard:\\s*['"]${esc(id)}['"]`)]);
      break;
    case 'water':
      r.name = `${id} water`;
      r.level = waterColors.includes(id) ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`colou?r:\\s*['"]${esc(id)}['"]`)]);
      break;
    case 'feature': {
      const f = FEATURES[id];
      r.name = `${f?.name ?? id} (feature)`;
      r.level = f && featureOk[id] ? LEVEL.integrated : LEVEL.missing;
      r.tests = f ? testHits([f.test]) : [];
      break;
    }
    case 'ui': {
      r.name = `${uiLabels[id] ?? id} (screen)`;
      const re = new RegExp(`(data-testid|testId)=(["'])${esc(id)}\\2|(data-testid|testId)=\\{\`${esc(id)}`);
      r.level = re.test(uiSrc) ? LEVEL.integrated : LEVEL.missing;
      r.tests = testHits([new RegExp(`['"\`]${esc(id)}`)]);
      break;
    }
    case 'player': {
      const p = players[id];
      r.name = `${p?.name ?? id} (player look)`;
      r.level = p ? (gameSrc.includes('players.json') || gameSrc.includes(p.file) ? LEVEL.integrated : LEVEL.created) : LEVEL.missing;
      r.tests = testHits([quoted(id)]);
      break;
    }
    default:
      r.name = ref;
  }
  return r;
}

const resolved = new Map();
const res = (ref) => {
  if (!resolved.has(ref)) resolved.set(ref, resolve(ref));
  return resolved.get(ref);
};

// ---------------------------------------------------------------- statuses
const STATUSES = ['Planned', 'Blocked', 'Created', 'Integrated', 'Verified', 'Tested and passed'];
const verified = new Map((catalog.verified ?? []).map((v) => [v.ref, v.seen ?? '']));
const mappingErrors = [];

for (const e of catalog.entries) {
  const covers = (e.covers ?? []).map(res);
  e._covers = covers;
  e._partly = (e.partly ?? []).map(res);
  e._tests = [];
  e._seen = [];
  for (const r of [...covers, ...e._partly]) if (r.level === LEVEL.missing) mappingErrors.push(`${e.cat} / ${e.name}: ${r.ref} was not found in the project`);
  if (!covers.length) {
    e._status = e.blocked ? 'Blocked' : 'Planned';
    continue;
  }
  const level = Math.min(...covers.map((r) => r.level));
  if (level === LEVEL.missing) {
    e._status = 'Planned';
    continue;
  }
  if (level === LEVEL.created) {
    e._status = 'Created';
    continue;
  }
  const tested = covers.every((r) => r.tests.length);
  const seen = covers.every((r) => verified.has(r.ref));
  if (seen) e._seen = [...new Set(covers.map((r) => verified.get(r.ref)).filter(Boolean))];
  if (tested) e._tests = [...new Set(covers.flatMap((r) => r.tests))];
  e._status = tested ? 'Tested and passed' : seen ? 'Verified' : 'Integrated';
}
for (const m of mappingErrors) warn(`mapping: ${m}`);

// ---------------------------------------------------------------- how complete (percent)
// Each covering asset scores 0-100. Pack assets (creatures, props, weapon variants) are scored
// from their parts: picture, animation frames, data, sound, whether the game offers them, and a
// passing sweep test. Everything else from its level: made 50, offered by the game 75, seen in
// the game 90, named by a test 100. An entry scores the mean of what covers it (0 when nothing
// does, blocked included: blocked is not done).
const PART_WEIGHTS = { picture: 30, frames: 35, animation: 20, views: 10, data: 10, pickup: 10, sound: 10, 'in game': 20, tested: 20 };
function refScore(r) {
  if (r.parts) {
    let sum = 0;
    let weight = 0;
    for (const [k, v] of Object.entries(r.parts)) {
      sum += (PART_WEIGHTS[k] ?? 10) * v;
      weight += PART_WEIGHTS[k] ?? 10;
    }
    return weight ? (sum / weight) * 100 : 0;
  }
  if (r.level === LEVEL.missing) return 0;
  if (r.level === LEVEL.created) return 50;
  return r.tests.length ? 100 : verified.has(r.ref) ? 90 : 75;
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
for (const e of catalog.entries) e._pct = e._covers.length ? mean(e._covers.map(refScore)) : 0;
const pctOf = (list) => mean(list.map((e) => e._pct));
const pctText = (list) => `${Math.floor(pctOf(list))}%`;
for (const v of catalog.verified ?? []) if (res(v.ref).level !== LEVEL.integrated) warn(`verified list: ${v.ref} is not integrated`);

// ---------------------------------------------------------------- what is in the game but not in the catalog
const referenced = new Set(catalog.entries.flatMap((e) => [...(e.covers ?? []), ...(e.partly ?? [])]));
const refAny = (prefix) => [...referenced].some((r) => r.startsWith(prefix));
const soundRefs = [...referenced].filter((r) => r.startsWith('sound:'));
const soundMatched = (id) => soundRefs.some((r) => new RegExp(`^${r.slice(6).split('*').map(esc).join('.*')}$`).test(id));
const unmatched = [
  ['Weapons', [...weapons].filter(([id]) => !referenced.has(`weapon:${id}`)).map(([, w]) => w.name)],
  ['Enemies', [...enemyDefs].filter(([id]) => !referenced.has(`enemy:${id}`)).map(([id, d]) => things.get(`enemy_${id}`)?.name ?? d.name)],
  [
    'Objects (library)',
    [...things]
      .filter(([type, t]) => {
        if (!t.tab || t.tab === 'multiplayer' || referenced.has(`thing:${type}`)) return false;
        if (t.weapon && referenced.has(`weapon:${t.weapon}`)) return false;
        if (t.enemy && referenced.has(`enemy:${t.enemy}`)) return false;
        if (type === 'document' && refAny('doc:')) return false;
        if (type === 'sign' && refAny('sign:')) return false;
        if (type === 'artifact' && refAny('artifact:')) return false;
        if (type === 'decoration' && refAny('deco:')) return false;
        return true;
      })
      .map(([, t]) => t.name),
  ],
  [
    'Decorations',
    Object.entries(sprites)
      .filter(([id, s]) => s.kind === 'decoration' && !referenced.has(`deco:${id}`))
      .map(([, s]) => s.name),
  ],
  ['Textures', [...textures].filter(([id]) => !referenced.has(`texture:${id}`)).map(([, t]) => t.name)],
  [
    'Effect pictures',
    [
      ...new Set(
        Object.entries(sprites)
          .filter(([, s]) => s.kind === 'effect')
          .map(([id]) => id.replace(/\d+$/, '')),
      ),
    ]
      .filter((p) => !referenced.has(`sprite:${p}`))
      .map((p) => spriteName(Object.keys(sprites).find((id) => id.replace(/\d+$/, '') === p))),
  ],
  ['Game sounds', [...sounds].filter(([id]) => !soundMatched(id)).map(([, s]) => s.name)],
  ['Skies', [...skies].filter(([id]) => !referenced.has(`sky:${id}`)).map(([, s]) => s.name)],
  ['Sign templates', [...signs].filter(([id]) => !referenced.has(`sign:${id}`)).map(([, s]) => s.name)],
  ['Document kinds', [...docKinds].filter(([id]) => !referenced.has(`doc:${id}`)).map(([, d]) => d.name)],
  ['Artifact pictures', [...artifactArts].filter(([id]) => !referenced.has(`artifact:${id}`)).map(([, a]) => a.name)],
  ['Light effects', lightFx.filter((id) => !referenced.has(`lightfx:${id}`))],
  ['Water colours', waterColors.filter((id) => !referenced.has(`water:${id}`))],
  [
    'Player looks',
    Object.entries(players)
      .filter(([id]) => !referenced.has(`player:${id}`))
      .map(([, p]) => p.name),
  ],
];

// ---------------------------------------------------------------- passes
// `node tools/asset-catalog.mjs --pass "Pass 2: creation"` records where things stand after a
// pass in docs/catalog/passes.json; the document lists every recorded pass.
const PASSES = 'docs/catalog/passes.json';
let passes = [];
if (exists(PASSES)) {
  try {
    passes = readJson(PASSES);
  } catch (e) {
    warn(`${PASSES}: could not be read (${e.message}); starting a new list`);
  }
  if (!Array.isArray(passes)) {
    warn(`${PASSES}: should be a list of passes; starting a new list`);
    passes = [];
  }
}
const passArg = process.argv.indexOf('--pass');
if (passArg >= 0 && !(process.argv[passArg + 1] ?? '').trim()) warn('--pass needs a label, like --pass "Pass 2: creation" (nothing recorded)');
if (passArg >= 0 && (process.argv[passArg + 1] ?? '').trim()) {
  const label = process.argv[passArg + 1];
  const done = catalog.entries.filter((e) => ['Integrated', 'Verified', 'Tested and passed'].includes(e._status)).length;
  const row = {
    label,
    date: new Date().toISOString().slice(0, 10),
    complete: Math.floor(pctOf(catalog.entries) * 10) / 10,
    entries: catalog.entries.length,
    inGame: done,
    tested: catalog.entries.filter((e) => e._status === 'Tested and passed').length,
    blocked: catalog.entries.filter((e) => e._status === 'Blocked').length,
    byCategory: Object.fromEntries(
      [...new Set(catalog.entries.map((e) => e.cat))].map((c) => [c, Math.floor(pctOf(catalog.entries.filter((e) => e.cat === c)))]),
    ),
  };
  const i = passes.findIndex((x) => x.label === label);
  if (i >= 0) passes[i] = row;
  else passes.push(row);
  fs.writeFileSync(abs(PASSES), `${JSON.stringify(passes, null, 1)}\n`);
}

// ---------------------------------------------------------------- writing the document
const cell = (s) =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '0%');
const cats = [...new Set([...(catalog.categories ?? []), ...catalog.entries.map((e) => e.cat)])];
const count = (list) => Object.fromEntries(STATUSES.map((s) => [s, list.filter((e) => e._status === s).length]));
const all = count(catalog.entries);
const real = (c) => c.Integrated + c.Verified + c['Tested and passed'];

const out = [];
const w = (s = '') => out.push(s);
w('# Asset catalog checklist');
w();
w(
  "Every item of the owner's master asset catalog, and whether it exists in Simple FPS Maker - Retro. Made by `node tools/asset-catalog.mjs` from `docs/catalog/catalog.json` and the project's own source; do not edit this file by hand. Change the JSON (or the game) and run the tool again.",
);
w();
w(
  `**Complete: ${pctText(catalog.entries)}** (every entry scored 0–100% from what covers it; see "How complete" below). ${real(all)} of ${catalog.entries.length} catalog entries (${pct(real(all), catalog.entries.length)}) are real and offered in the game; ${all['Tested and passed']} of those are used by an automated test. ${all.Planned} are planned and not started, ${all.Blocked} are blocked, ${all.Created} are made but not yet offered. The full catalog is **not** complete.`,
);
w();
w('## How to read this');
w();
w('| Status | Meaning |');
w('| --- | --- |');
w("| Planned | In the owner's catalog. Nothing in the project covers it yet. |");
w('| Blocked | Cannot be built yet; the reason is in Notes. |');
w('| Created | The art or code exists, but the editor and the game do not offer it yet. |');
w('| Integrated | The editor offers it and the game uses it. |');
w('| Verified | Integrated, and someone has looked at it in the game (the "verified" list in catalog.json). |');
w('| Tested and passed | Integrated, and an automated test uses it (the test files are named in Notes). This assumes the last full test run passed. |');
w();
w('- **In the game** names what covers the entry. Everything named there must exist for the entry to count.');
w('- **partly:** in Notes names close relatives that do *not* count; the entry stays Planned.');
w(
  '- A test "uses" an asset when a test file names its id (for example `weapon_shotgun` or `enemy_zombie`), or for sounds when a test checks that sound plays. This is a text search: it shows a test touches the asset, not that every detail of it is checked.',
);
w(
  '- Verified and Tested are separate checks. The status shows Tested and passed when both apply; the **Seen** column of the summary counts every entry someone has looked at.',
);
w(
  '- **Kind** says what the item is or would be: decorative, interactive, destructible, collectible, animated or combat (combat-capable). "n/a" means it is not a single object (a sound, a screen, a whole place or a pack). For Planned items it is the intended kind.',
);
w(
  '- **Source:** `P1-n` is part 1 of the catalog ("complete weapon, character & creature coverage", section n); `Mx.y` is the master built-in asset library, section x.y; `D` is an item from the owner’s later lists, added by a claim. An item listed in both, or twice, appears once with every source.',
);
w(
  '- Sections of the catalog that describe behaviour or requirements rather than assets (weapon presentation, animation sets, AI behaviour, library organisation, quality and testing rules) are not listed here.',
);
w();
w('## How complete');
w();
w(
  'Each asset that covers an entry scores 0–100%. Creatures, props and weapon variants from packs are scored from their parts: picture (30), animation frames or first-person frames (20 / 35), the five views of a 5-view prop (10), data (10), pickup picture (10), sound (10), offered by the editor and the game (20), and a passing sweep test (20). Everything else scores 50% when made, 75% when the game offers it, 90% when someone has seen it in the game, and 100% when a test uses it. An entry scores the mean of what covers it; an entry nothing covers scores 0%, blocked ones too.',
);
w();
if (passes.length) {
  w('### Passes');
  w();
  w('| Pass | Date | Complete | In the game | Tested | Blocked |');
  w('| --- | --- | ---: | ---: | ---: | ---: |');
  for (const x of passes) w(`| ${cell(x.label)} | ${x.date} | ${x.complete}% | ${x.inGame} of ${x.entries} | ${x.tested} | ${x.blocked} |`);
  w();
}
if (claimFiles.length) {
  w(
    `Claims read from ${CLAIMS_DIR}: ${
      Object.entries(claimsBy)
        .map(([k, v]) => `${k} (${v})`)
        .join(', ') || 'none yet'
    }.`,
  );
  w();
}

w('## Summary');
w();
w('| Category | Entries | Complete | Planned | Blocked | Created | Integrated | Verified | Tested and passed | Seen |');
w('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const c of cats) {
  const list = catalog.entries.filter((e) => e.cat === c);
  const n = count(list);
  w(
    `| [${c}](#${c
      .toLowerCase()
      .replace(/[^a-z0-9 -]/g, '')
      .replace(/ /g, '-')}) | ${list.length} | ${pctText(list)} | ${STATUSES.map((s) => n[s]).join(' | ')} | ${list.filter((e) => e._seen.length).length} |`,
  );
}
w(
  `| **All** | **${catalog.entries.length}** | **${pctText(catalog.entries)}** | ${STATUSES.map((s) => `**${all[s]}**`).join(' | ')} | **${catalog.entries.filter((e) => e._seen.length).length}** |`,
);
w();

w('## What the project has today');
w();
w('Read from the source when this file was made.');
w();
w('| Kind of asset | Count | Where it is defined |');
w('| --- | ---: | --- |');
const placeable = [...things.values()].filter((t) => t.tab && t.tab !== 'multiplayer');
const decoCount = Object.values(sprites).filter((s) => s.kind === 'decoration').length;
w(`| Weapons | ${weapons.size} | src/runtime/weapons.ts |`);
w(`| Enemies | ${enemyDefs.size} | src/runtime/enemies.ts |`);
w(`| Objects in the editor library (all tabs except multiplayer markers) | ${placeable.length} | src/project/things.ts, powers.ts |`);
w(`| Built-in decorations | ${decoCount} | src/assets/builtin/sprites/sprites.json |`);
w(`| Built-in textures | ${textures.size} | src/assets/builtin/textures/textures.json |`);
w(
  `| Effect pictures (groups) | ${
    new Set(
      Object.entries(sprites)
        .filter(([, s]) => s.kind === 'effect')
        .map(([id]) => id.replace(/\d+$/, '')),
    ).size
  } | sprites.json |`,
);
w(`| Game sounds (made in code) | ${sounds.size} | src/project/media.ts, src/runtime/sound.ts |`);
w(`| Skies | ${skies.size} | src/project/skies.ts |`);
w(`| Sign templates / document kinds / artifact pictures | ${signs.size} / ${docKinds.size} / ${artifactArts.size} | src/project/story.ts |`);
w(`| Light effects / floor hazards / water colours | ${lightFx.length} / ${hazardKinds.length} / ${waterColors.length} | src/project/types.ts |`);
w(`| Built-in music | 0 | (creators import their own) |`);
const packs = [...new Set([...textures.values(), ...Object.values(sprites)].flatMap((x) => x.packs ?? []))].sort();
w();
w(`Theme filters in the library (they group textures and decorations only): ${packs.join(', ') || 'none'}.`);
w();

w('## In the game, but not matched to any catalog entry');
w();
w('Real assets that no catalog entry points to (not even as "partly"). They are not counted above.');
w();
w('| Type | Items |');
w('| --- | --- |');
for (const [type, items] of unmatched) if (items.length) w(`| ${type} (${items.length}) | ${cell(items.join(', '))} |`);
w();

w('## Problems found while reading');
w();
if (problems.length) for (const p of problems) w(`- ${p}`);
else w('None: every registry was read and every catalog mapping points at something that exists.');
w();

w('## Details');
for (const c of cats) {
  const list = catalog.entries.filter((e) => e.cat === c);
  if (!list.length) continue;
  const n = count(list);
  w();
  w(`### ${c}`);
  w();
  if (catalog.catNotes?.[c]) (w(`*${catalog.catNotes[c]}*`), w());
  w(STATUSES.map((s) => `${s}: ${n[s]}`).join(' · '));
  const subs = [...new Set(list.map((e) => e.sub))];
  for (const sub of subs) {
    w();
    w(`#### ${sub}`);
    w();
    const note = catalog.subNotes?.[`${c}|${sub}`];
    if (note) (w(`*${note}*`), w());
    w('| Item | Status | Done | In the game | Kind | Source | Notes |');
    w('| --- | --- | ---: | --- | --- | --- | --- |');
    for (const e of list.filter((x) => x.sub === sub)) {
      const notes = [];
      if (e.notes) notes.push(e.notes);
      if (e.blocked) notes.push(e._status === 'Blocked' ? `Blocked: ${e.blocked}` : `Was blocked: ${e.blocked}`);
      if (e._partly.length) notes.push(`partly: ${e._partly.map((r) => r.name).join('; ')}`);
      if (e._tests.length) notes.push(`tests: ${e._tests.slice(0, 3).join(', ')}${e._tests.length > 3 ? ` +${e._tests.length - 3}` : ''}`);
      if (e._seen.length) notes.push(`seen: ${e._seen.map((s) => path.basename(s)).join(', ')}`);
      for (const r of e._covers) if (r.level === LEVEL.missing) notes.push(`mapping error: ${r.ref} not found`);
      for (const r of e._covers) if (r.note) notes.push(`${r.ref}: ${r.note}`);
      for (const r of e._covers)
        if (r.parts && Object.values(r.parts).some((v) => v < 1))
          notes.push(
            `${r.ref} still needs: ${Object.entries(r.parts)
              .filter(([, v]) => v < 1)
              .map(([k, v]) => (v > 0 ? `${k} (${Math.round(v * 100)}%)` : k))
              .join(', ')}`,
          );
      if (e._claimedBy?.length) notes.push(`claimed by: ${e._claimedBy.join(', ')}`);
      const inGame = e._covers.length ? e._covers.map((r) => r.name).join('; ') : '—';
      const text = notes.map((n) => (/[.!?)]$/.test(n) ? n : `${n}.`)).join(' ');
      w(`| ${cell(e.name)} | ${e._status} | ${Math.floor(e._pct)}% | ${cell(inGame)} | ${e.kind ?? ''} | ${e.src.join(', ')} | ${cell(text)} |`);
    }
  }
}
w();

fs.writeFileSync(abs(OUT), out.join('\n'));

// ---------------------------------------------------------------- console summary
const pad = (s, n) => String(s).padEnd(n);
console.log(`Wrote ${OUT}: ${catalog.entries.length} entries.`);
console.log(pad('Category', 38) + pad('Complete', 10) + STATUSES.map((s) => pad(s, 11)).join(''));
for (const c of cats) {
  const list = catalog.entries.filter((e) => e.cat === c);
  const n = count(list);
  console.log(pad(c, 38) + pad(pctText(list), 10) + STATUSES.map((s) => pad(n[s], 11)).join(''));
}
console.log(pad('All', 38) + pad(pctText(catalog.entries), 10) + STATUSES.map((s) => pad(all[s], 11)).join(''));
if (claimCount) console.log(`${claimCount} claims read from ${CLAIMS_DIR}.`);
if (problems.length) console.log(`${problems.length} problem(s); see "Problems found while reading" in ${OUT}.`);
