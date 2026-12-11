/** Help for the map generator's calls (src/api/generatorApi.ts), merged into HELP in help.ts. */
import type { HelpArg, HelpEntry } from './help';

const G = 'Map generator';
const opt = (name: string, type: string, about: string, def?: string): HelpArg =>
  def === undefined ? { name, type, about, optional: true } : { name, type, about, default: def };

/** Every generator option, each with a plain explanation (sfm.generator.options().explain says the same). */
const GEN_FIELDS: HelpArg[] = [
  opt('theme', 'string', "A theme id from sfm.generator.themes(), or 'random'.", "'horror'"),
  opt(
    'mode',
    "'campaign' | 'coop' | 'horde' | 'deathmatch' | 'team'",
    'What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue.',
    "'campaign'",
  ),
  opt('setting', "'random' | 'indoor' | 'town' | 'wilderness' | 'caves' | 'fortress' | 'ruins' | 'arena' | 'mixed'", 'The kind of place.', "'random'"),
  opt('size', "'small' | 'medium' | 'large' | 'huge'", 'How big, and how long it plays (about 4, 10, 20 and 25+ minutes).', "'medium'"),
  opt('complexity', 'integer', '1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets).', '3'),
  opt('difficulty', "'easy' | 'medium' | 'hard' | 'insane'", 'How many and how tough the enemies are (supplies follow).', "'medium'"),
  opt('weapons', "'theme' | 'game' | 'any'", "Weapons that fit the theme, only your game's, or any.", "'theme'"),
  opt('mixIn', 'string | null', 'A second theme for one part of the map, or null.', 'null'),
  opt('boss', 'boolean', 'Campaign and co-op: a boss fight before the exit.', 'false'),
  opt('monsters', 'boolean', 'Deathmatch and team: monsters as well.', 'false'),
  opt('hybrid', 'boolean', 'Horde and deathmatch: one map for both modes.', 'false'),
  opt('weather', 'string', "A weather kind ('storm', 'snow', 'mist'…) or 'auto'.", "'auto'"),
  opt('mood', "'auto' | 'day' | 'dusk' | 'night' | 'dark'", 'The light.', "'auto'"),
  opt('maze', 'boolean', 'Campaign: more corridors and turns.', 'false'),
  opt('code', 'string', 'The map code ("K7QM-29XA"): the same code and options make the same map.', 'a fixed code'),
  opt('music', 'boolean', 'Add music that fits the map (a built-in tune if one fits, else one made from the code).', 'true'),
  opt('musicMood', 'string', "A mood from sfm.musicStyles(), or 'auto' (fitted to the map).", "'auto'"),
  opt('chaos', 'integer', 'randomMap only: 0 (sensible) to 100 (wild).', '20'),
  opt(
    'layout',
    "'auto' | 'branching' | 'hub' | 'ring' | 'horseshoe' | 'grid' | 'lanes' | 'line' | 'straightforward' | 'exploring' | 'complex'",
    "How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map.",
    "'auto'",
  ),
  opt('personality', 'string', "'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'.", "'auto'"),
  opt('sketch', 'string[] | null', "Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none).", 'null'),
  opt('place', 'string', "What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena.", "'auto'"),
  opt('placeName', 'string', "Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name.", 'none'),
  opt(
    'route',
    "'straightforward' | 'exploring' | 'complex'",
    'Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking.',
    "'straightforward'",
  ),
  opt('breadcrumbs', 'boolean', 'Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same.', 'false'),
  opt(
    'checkpoints',
    "'off' | 'few' | 'normal' | 'many'",
    'Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde.',
    "'normal'",
  ),
  opt(
    'enemyDensity',
    "'sparse' | 'normal' | 'increased' | 'heavy'",
    "How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same.",
    "'normal'",
  ),
  opt(
    'powerups',
    "'15' | '30' | '60' | 'round' | 'game' | false",
    "Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones.",
    'false (off)',
  ),
  opt('form', 'string', "Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'.", "'auto'"),
  opt(
    'hordeStyle',
    "'auto' | 'arena' | 'laststand' | 'barricade' | 'stages' | 'boss'",
    'Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss).',
    "'auto'",
  ),
];
/** CKGEN (checkpoint spec Blocks 5-6): the checkpoint behavior, for the calls that add campaign or co-op maps. */
const RESPAWN_OPT = opt(
  'checkpointRespawn',
  "'normal' | 'persistent'",
  "Campaign and co-op: how a player comes back at a checkpoint after dying, for the whole game (Game settings, Checkpoint behavior): 'normal' (Normal Checkpoints: the world as it was at the checkpoint) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Not for deathmatch, team or horde. Checkpoints themselves are the same either way.",
);
const OPTS = (about: string, extra: HelpArg[] = []): HelpArg => ({ name: 'opts', type: '{ … }', default: '{}', about, fields: [...GEN_FIELDS, ...extra] });
const MAP_REPORT =
  '{ mapId, ok, simplified, summary, score: { total, parts }, notes, failures, warnings, resolved, music, options, ms } (null when it cannot: sfm.lastError() says why). notes: plain words on the weak parts. resolved: what random and auto became. simplified: a note when the map had to be made simpler than asked so it can surely be finished, else null.';

export const GENERATOR_HELP: Record<string, HelpEntry> = {
  'generator.themes': {
    group: G,
    about: 'The themes the generator can use (the ones of the installed asset packs).',
    args: [],
    returns: '{ id, name, description, settings }[]',
    example: 'sfm.generator.themes().map((t) => t.id)',
  },
  'generator.settings': {
    group: G,
    about: 'The kinds of place a map can be (indoor complex, town, caves…).',
    args: [],
    returns: '{ id, name, hint }[]',
    example: 'sfm.generator.settings()',
  },
  'generator.options': {
    group: G,
    about: 'Every option, its default and a plain explanation, with the modes, sizes, complexity steps, layouts, personalities, encounters and room kinds.',
    args: [],
    returns: '{ defaults, explain, modes, sizes, complexity, layouts, personalities, encounters, rooms, locks, score }',
    example: 'sfm.generator.options().explain.personality',
  },
  'generator.preview': {
    group: G,
    about: 'The map some options make, checked and scored, without adding it.',
    args: [OPTS('The options (all optional).')],
    returns: MAP_REPORT.replace('mapId, ', '').replace(' (null when it cannot: sfm.lastError() says why)', ''),
    example: "sfm.generator.preview({ theme: 'scifi', mode: 'deathmatch', size: 'small', code: 'K7QM-29XA' }).summary.line",
    notes:
      'Cheap: nothing is added or saved. Every map has passed the checks (reachable exit and keys, the mode’s markers, supplies, frame budget) unless ok is false.',
  },
  'generator.candidates': {
    group: G,
    about: 'Several maps for the same options (codes one after another), best hand-made feel score first, none added.',
    args: [OPTS('The options (all optional).'), opt('count', 'integer', 'How many, 1 to 12.', '4')],
    returns: '{ code, ok, score, line, notes }[]',
    example:
      "const best = sfm.generator.candidates({ theme: 'fantasy', size: 'medium' }, 6)[0]; sfm.generateMap({ theme: 'fantasy', size: 'medium', code: best.code })",
  },
  'generator.plan': {
    group: G,
    about: 'The plan behind a map before its rooms are built: areas (job, archetype, zone, height), links (open, locked, shortcut), zones and keys.',
    args: [OPTS('The options (all optional).')],
    returns:
      '{ nodes: { id, kind, role, archetype, zone, depth, floorHeight, rect }[], links: { from, to, type, key, width, length, rise, traversal }[], zones, start, exit, problems }',
    example: "sfm.generator.plan({ mode: 'team', layout: 'lanes' }).links.length",
    notes: 'problems is empty for a plan that passed: every area reachable in key order, no key behind its own door, no dead ends in versus maps.',
  },
  generateMap: {
    group: G,
    about: 'Generate a whole map and add it to the project (one undo step), then open it.',
    args: [OPTS('The options (all optional).', [RESPAWN_OPT])],
    returns: MAP_REPORT,
    example: "sfm.generateMap({ theme: 'horror', mode: 'campaign', size: 'small', complexity: 3, code: 'K7QM-29XA' })",
    notes: 'Its notes become story documents and its music a made tune in the project. Change anything after: it is an ordinary map.',
    fails: 'null',
  },
  generateRun: {
    group: G,
    about: 'Generate a run of maps as a new episode, in order, harder as it goes.',
    args: [
      OPTS('The options for every map, and the run’s own.', [
        opt('count', 'integer', 'How many maps, 2 to 20.', '4'),
        opt('varyThemes', 'boolean', 'A different theme on each map.', 'false'),
        opt('sameMusic', 'boolean', 'One music style across the run.', 'true'),
        opt('name', 'string', 'The episode name.', "'Generated run <code>'"),
        RESPAWN_OPT,
      ]),
    ],
    returns: '{ episodeId, mapIds, summaries } (null when it cannot: sfm.lastError() says why)',
    example: "sfm.generateRun({ theme: 'military', count: 5, varyThemes: true })",
    notes: "Difficulty and complexity climb over the run; no tune plays on two maps in a row. A run is an episode: mode 'campaign' (the default) or 'coop'; Horde, Deathmatch and Team are refused (use generateMap or generatePack for those).",
    fails: 'null',
  },
  randomMap: {
    group: G,
    about: 'A random map, always right for its mode, with any options locked to values you give.',
    args: [
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'What to keep.',
        fields: [
          opt('mode', "'campaign' | 'coop' | 'horde' | 'deathmatch' | 'team'", 'Lock the mode.'),
          opt('locks', '{ … }', "Options to keep as given, e.g. { theme: 'zombie', size: 'small' }."),
          opt('chaos', 'integer', '0 (random but sensible) to 100 (wild mixes, still playable).', '30'),
          opt('code', 'string', 'A code, for the same random map again.'),
          opt('music', 'boolean', 'Music on or off.'),
          opt('route', "'straightforward' | 'exploring' | 'complex'", 'Campaign and co-op: how easy the way round is; never left to chance.', "'straightforward'"),
          opt('layout', "'straightforward' | 'exploring' | 'complex'", 'The same as route (the word the owner spec uses).'),
          opt('checkpoints', "'off' | 'few' | 'normal' | 'many'", 'Campaign and co-op: how many checkpoints, kept as given (left out: the random choice may pick Few, Normal or Many).'),
          opt('enemyDensity', "'sparse' | 'normal' | 'increased' | 'heavy'", 'How many enemies, kept as given (never left to chance).', "'normal'"),
          opt('powerups', "'15' | '30' | '60' | 'round' | 'game' | false", 'Power-ups placed where they help, each lasting this long, kept as given (never left to chance).', 'false (off)'),
          RESPAWN_OPT,
        ],
      },
    ],
    returns: MAP_REPORT,
    example: "sfm.randomMap({ mode: 'horde', locks: { theme: 'zombie' }, chaos: 60 })",
    fails: 'null',
  },
  setEndless: {
    group: 'Game settings',
    about:
      'Endless mode (Game settings → Endless): an Endless button on the title screen that plays generated maps one after another, harder as the run goes on, and an optional Random map button. Only what is given changes. One undo step.',
    args: [
      {
        name: 'patch',
        type: '{ … }',
        about: 'What to change.',
        fields: [
          opt('on', 'boolean', 'The Endless button on the title screen.'),
          opt('randomMap', 'boolean', 'Also a Random map button: one random map, then back.'),
          opt('themes', 'string[]', 'The themes maps are made in (sfm.generator.themes()); empty: any.'),
          opt('size', "'small' | 'medium' | 'large' | 'huge'", 'The size of the first maps; it grows every 3 steps.'),
          opt('complexity', 'integer', 'The complexity of the first maps, 1 to 5.'),
          opt('climb', '0 | 1 | 2', 'How fast it gets harder: 0 every 5 maps, 1 every 3, 2 every 2.'),
          opt('keepWeapons', 'boolean', 'Keep weapons, ammunition and health between maps.'),
          opt('music', 'boolean', 'Music that fits each map.'),
          opt('route', "'straightforward' | 'exploring' | 'complex'", 'How easy the way round each map is (straightforward: the default).'),
          opt('layout', "'straightforward' | 'exploring' | 'complex'", 'The same as route.'),
          opt('checkpoints', "'off' | 'few' | 'normal' | 'many'", "How many checkpoints each map has ('normal': the default). How a player comes back at one is the game's Checkpoint behavior (sfm.setGameSettings({ checkpointRespawn }))."),
          opt('enemyDensity', "'sparse' | 'normal' | 'increased' | 'heavy'", "How many enemies each map has ('normal': the default), apart from how tough they are."),
          opt('powerups', "'15' | '30' | '60' | 'round' | 'game' | false", 'Power-ups placed where they help on each map, each lasting this long (false: off, the default). Ones that last the entire game come along to every later map of the run.'),
        ],
      },
    ],
    returns: '{ on, randomMap, themes, size, complexity, climb, keepWeapons, music, route?, checkpoints?, enemyDensity?, powerups? }',
    example: "sfm.setEndless({ on: true, themes: ['zombie', 'hell'], climb: 2 })",
    fails: 'null',
  },
};
