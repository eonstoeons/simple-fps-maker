/**
 * The reference for window.sfm, in one place: what every call does, its
 * arguments (with types, defaults and allowed values), what it returns, and an
 * example. sfm.help() prints it; docs/SFM_API.md's "Reference" section is made
 * from it (helpMarkdown); and the argument types are checked when a call is
 * made, so a wrong type throws an error that points here.
 *
 * Every function on window.sfm must have an entry, and every entry a function
 * (src/api/help.test.ts checks both, and that docs/SFM_API.md matches; run
 * `SFM_UPDATE_DOCS=1 npx vitest run src/api/help.test.ts` to rewrite the docs).
 *
 * Types are written like TypeScript. Simple ones are checked: string, number,
 * integer (a whole number), boolean, null, object ({ … }), arrays (T[]),
 * function, and quoted values ('top' | 'bottom'). Others (CellPos, Area…)
 * are described here and checked by the call itself.
 */
import { bad, didYouMean, isObject, shown, similar } from './errors';
import { TEMPLATES } from '../project/templates';
import { ROOM_PRESETS } from '../project/presets';
import { MOODS, MUSIC_GENRES } from '../music';
import { MAX_MAP_SIZE, MIN_MAP_SIZE } from '../project/types';
import { GENERATOR_HELP } from './generatorHelp';
import { PACK_HELP } from './packHelp';
import { BACKUPS_HELP } from './backupsHelp';
import { CHECKPOINT_HELP } from './checkpointHelp';
import { SPAWN_HELP } from './spawnHelp';
import { EXPORT_HELP } from './exportHelp';

export interface HelpArg {
  name: string;
  type: string;
  /** What it is when left out. Absent: it must be given (unless `optional`). */
  default?: string;
  optional?: boolean;
  about: string;
  /** An options object: the options it takes. Any other option is refused. */
  fields?: HelpArg[];
}

export interface HelpEntry {
  group: string;
  /** One line. */
  about: string;
  args: HelpArg[];
  returns: string;
  example: string;
  /** More to know (a few lines at most). */
  notes?: string;
  /** What it answers when it cannot do it here; the reason is in sfm.lastError(). */
  fails?: 'false' | 'null' | 'string';
}

const arg = (name: string, type: string, about: string, more: Partial<HelpArg> = {}): HelpArg => ({ name, type, about, ...more });
const opt = (name: string, type: string, about: string, def?: string): HelpArg =>
  def === undefined ? { name, type, about, optional: true } : { name, type, about, default: def };
/** An options object (the last argument): the options it takes. */
const optsArg = (about: string, fields: HelpArg[]): HelpArg => ({ name: 'opts', type: '{ … }', default: '{}', about, fields });

const X = arg('x', 'integer', 'Cell column, from 0 at the left.');
const Y = arg('y', 'integer', 'Cell row, from 0 at the top.');
const CELLS = arg('cells', 'CellPos[]', 'A list of cells [{ x, y }, …] on the floor being edited.');
const AREA = arg('area', '{ x, y, w, h } | CellPos[]', 'A rectangle { x, y, w, h } or a list of cells [{ x, y }, …].');
/** 'sky' (open to the sky) only goes on a ceiling and 'open' (a hole) only in a floor: said with each texture option. */
const TEX_SPECIAL: Record<string, string> = {
  floor: "; 'open' makes a hole down to the floor below, never 'sky'",
  wall: "; never 'open' or 'sky'",
  step: "; never 'open' or 'sky'",
};
const TEX = (name: string, what: string, def: string) =>
  opt(name, 'string', `${what} texture id (sfm.textures(), or your own from sfm.art())${TEX_SPECIAL[name] ?? ''}.`, `'${def}'`);
const HAZARD = "'slime' | 'acid' | 'lava'";
const templateIds = (group: 'start' | 'game') =>
  TEMPLATES.filter((t) => t.group === group)
    .map((t) => `'${t.id}'`)
    .join(', ');
/** What a template argument takes, read from the templates themselves so the list never drifts. */
const TEMPLATE_ABOUT = `A template id (sfm.templates() lists them). To start from: ${templateIds('start')}. The 'game' templates are small ready-to-play games in a style: ${templateIds('game')}.`;
const MOOD_IDS = MOODS.map((m) => `'${m.id}'`).join(' | ');
const GENRE_IDS = MUSIC_GENRES.map((g) => `'${g.id}'`).join(' | ');
const MUSIC_ID = arg(
  'id',
  'string | null',
  "One of the project's sounds or tunes (sfm.sounds()), a built-in tune id like 'hospital-ward' (sfm.musicLibrary(); it is added to the project's music first), or null for none.",
);
const FAILS = (what: string) => `boolean: true when done (or already so), false when it cannot ${what}; sfm.lastError() says why.`;

export const GROUPS = [
  'Help and undo',
  'Projects',
  'Releases (export and import)',
  'Maps and floors',
  'Map types and modes',
  'Building',
  'Selected cells',
  'Special cells',
  'Objects',
  'Game settings',
  'Pictures',
  'Music and sounds',
  'Dialogue',
  'Story (sfm.story)',
  'Editor view',
  'Play-testing (sfm.play)',
  'Title screens (sfm.shell)',
  'Map generator',
  'Version History (backups)', // RECOV
] as const;

/** Every code sfm.lastError() can give, and what it means (src/api/errors.test.ts checks the calls use no other). */
export const ERROR_CODES: readonly (readonly [string, string])[] = [
  ['off_map', 'the place is not on the map'],
  ['too_small', 'a room smaller than the smallest one'],
  ['empty_space', 'nothing is built there'],
  ['not_in_wall', 'it must go in a wall'],
  ['not_open_floor', 'it must go on open floor'],
  ['door_cell', 'an enemy in a doorway'],
  ['no_wall_beside', 'no wall next to it to go on'],
  ['no_wall_that_side', 'no wall on the side asked'],
  ['not_from_a_room', 'a corridor between two points of empty space'],
  ['same_point', 'from a place to itself'],
  ['exit_in_the_way', 'the exit is on that cell'],
  ['no_floor_above', 'there is no floor above'],
  ['no_such_floor', 'no floor with that id'],
  ['cannot_add_floor', 'no more floors fit on this map'],
  ['no_window_here', 'a window needs open floor on two opposite sides'],
  ['wrong_cell', 'the cell is not the kind the call starts from'],
  ['no_such_thing', 'no object with that id on this map'],
  ['not_a_switch', 'the object is not a switch'],
  ['not_a_door', 'the cell is not a door or lift'],
  ['nothing_selected', 'no cells are selected'],
  ['nothing_copied', 'nothing was copied to paste'],
  ['nothing_there', 'only empty space there'],
  ['nothing_given', 'an empty list was given'],
  ['no_such_problem', 'no problem with that id'],
  ['no_fix', 'that problem has no one-click fix'],
  ['cannot_fix', 'the fix could not be made here'],
  ['no_project', 'no project is open'],
  ['saving', 'a save is still going on'],
  ['import_failed', 'the file could not be read'],
  ['no_such_preset', 'no export preset with that name or id'],
  ['no_such_objective', 'no objective with that id'],
  ['not_ready', 'the game cannot start yet; the message says what to fix'],
  ['cannot_play', 'the game cannot start now'],
  ['already_playing', 'a game is running already'],
  ['timeout', 'the game did not answer in time'],
  ['not_here', 'not in this game or mode'],
  ['no_such_cutscene', 'no cutscene with that id on this map'],
  ['no_such_dialogue', 'no dialogue with that id'],
  ['no_dialogue', 'no dialogue is on screen'],
  ['no_choices', 'the line on screen has no choices'],
  ['no_such_choice', 'no choice with that number'],
  ['not_multiplayer', 'only in a multiplayer match'],
  ['not_dead', 'the player is alive'],
  ['too_soon', 'the player cannot come back yet'],
  // NET builder (spec §7): the online game calls (play.invite, acceptReply, kick, join).
  ['not_host', 'only the host of an online game can do that'],
  ['no_invite', 'the invite code could not be made'],
  ['not_connected', 'the reply code did not connect (the message says why)'],
  ['bad_slot', 'the host cannot kick themselves'],
  ['no_such_player', 'nobody is in that slot'],
  ['bad_invite', 'that invite code cannot be used (the message says why)'],
  ['cannot_save', 'the game cannot be saved now (the player is dead, the map is finished, or a cutscene or conversation is on)'],
  ['no_quick_save', 'there is no quick save to go back to'],
  ['nothing_to_skip', 'no story screen, document or artifact view is showing'],
  [
    'busy',
    "the owner is drawing on the map with the mouse (painting, or dragging out a room, corridor, selection or object), or using the map's right-click menu or a slider or number in Properties, or is being asked whether to recover unsaved changes: every call that changes something does nothing until they are done",
  ],
  [
    'project_changed',
    'a batch was still running when the project it began on was replaced (opened again, another copy, recovered changes, another project): every change is refused until its function ends',
  ],
  ['stopped', 'the owner pressed Stop while the batch ran: everything it changed was taken back, and every change is refused until its function ends'],
  ['held', 'the editor held that change back and did not make it: an AI batch is still working, or the map is a locked generated map (the message says which)'],
  ['already_there', 'the map is in that episode already'],
  ['not_there', 'the map is not in that episode'],
  ['not_campaign', 'only Campaign maps go in an episode'],
  ['failed', 'any other refusal; the message says why'],
  ['bad_input', 'wrong input: the call threw'],
  ['error', 'something else went wrong: the call threw'],
];

export const HELP: Record<string, HelpEntry> = {
  // ------------------------------------------------------------ help and undo
  help: {
    group: 'Help and undo',
    about: 'This reference: every call in one line, or one call in full.',
    args: [opt('name', 'string', "A call, such as 'createRoom', 'play.start' or 'story.addDocument'. Left out: list every call.")],
    returns: 'string: the text to read.',
    example: "console.log(sfm.help('createRoom'))",
  },
  lastError: {
    group: 'Help and undo',
    about: 'Why the last call could not do what it was asked, or null after a success.',
    args: [],
    returns: "{ code, message, hint } | null. code is a fixed word such as 'empty_space', 'off_map', 'not_open_floor' or 'bad_input'; the notes list them all.",
    example: 'if (!sfm.placeDoor(9, 4)) console.log(sfm.lastError().message)',
    notes:
      'Calls that cannot work here answer false or null and set this. Wrong input (an unknown texture, type, colour or option) throws an Error instead, and sets this too. ' +
      `The codes: ${ERROR_CODES.map(([code, why]) => `'${code}' (${why})`).join(', ')}.`,
  },
  batch: {
    group: 'Help and undo',
    about: 'Run fn; every change it makes becomes ONE undo step called label. If fn throws, its changes are undone.',
    args: [
      arg('label', 'string', 'The name of the undo step, e.g. "AI: build the hospital".'),
      arg('fn', 'function', 'Does the work: (sfm) => { … } or async (sfm) => { … }. It gets sfm as its argument.'),
    ],
    returns: 'What fn returns (a Promise of it when fn is async). If fn throws, the error is passed on after the undo.',
    example:
      "sfm.batch('AI: two rooms', () => {\n  sfm.createRoom(2, 2, 10, 8);\n  sfm.createRoom(14, 2, 10, 8);\n  sfm.connect({ x: 10, y: 5 }, { x: 15, y: 5 });\n});",
    notes:
      "One batch at a time: while an async batch waits, another batch that waits too (an async fn, or one returning a promise) is refused; wait for the first, or start it with the sfm fn is given (await s.batch(…)) to make it part of the first. One that does not wait, started meanwhile by other code (not with that sfm), is an undo step of its own, kept if the waiting batch fails. A batch inside a batch is part of the outer one's undo step; if it fails, only its own changes are undone. While an async batch waits, the owner's editing waits too (the editor shows 'AI script working… Stop'; their changes are refused with a short note). Stop ends it: everything it changed is taken back, and every change it asks for after that is refused (lastError 'stopped') until its function ends. A batch is bound to the project open when it began: if that project is replaced while it runs (opened again, another copy of it, recovered changes, another project, or closed), the batch ends there, nothing of it is in the project open now, and every change asked for is refused (lastError 'project_changed') until its function ends. So open or create the project before the batch, not inside it. undo() and redo() cannot be used inside a batch. sfm.changes() then tells what the batch changed.",
  },
  changes: {
    group: 'Help and undo',
    about: 'What the last few batches changed: maps, floors, cells and objects added, removed or changed.',
    args: [],
    returns:
      '{ label, time, ok, error?, maps: { added, removed }, floors: [{ map, mapName, floor, floorName, status, cells: { added, removed, changed, area }, things: { added, removed, changed } }], other }[], oldest first (up to 10).',
    example: 'sfm.changes().at(-1).floors[0].things.added',
  },
  undo: {
    group: 'Help and undo',
    about: 'Undo the last step, as Ctrl+Z does.',
    args: [],
    returns: 'void',
    example: 'sfm.undo()',
    notes: 'Throws inside sfm.batch (the batch is one step: throw inside it to undo all of it).',
  },
  redo: {
    group: 'Help and undo',
    about: 'Redo the last undone step, as Ctrl+Y does.',
    args: [],
    returns: 'void',
    example: 'sfm.redo()',
  },
  history: {
    group: 'Help and undo',
    about: 'The names of the steps Undo and Redo would take, oldest first.',
    args: [],
    returns: '{ undo: string[], redo: string[] }',
    example: 'sfm.history().undo.at(-1)   // "AI: two rooms"',
  },
  isDirty: {
    group: 'Help and undo',
    about: 'Whether the open project has changes that are not saved.',
    args: [],
    returns: 'boolean',
    example: 'if (sfm.isDirty()) await sfm.save()',
  },

  // ------------------------------------------------------------ projects
  newProject: {
    group: 'Projects',
    about: 'Make a new project from a template, save it and open it.',
    args: [arg('name', 'string', 'The project name.'), opt('template', 'string', `What the first map starts as. ${TEMPLATE_ABOUT}`, "'starter-room'")],
    returns: 'Promise<void>',
    example: "await sfm.newProject('Hospital', 'empty')",
  },
  openProject: {
    group: 'Projects',
    about: 'Open a project kept in this browser.',
    args: [arg('id', 'string', 'Its id, from sfm.listProjects().')],
    returns: 'Promise<void>',
    example: 'await sfm.openProject(sfm.listProjects()[0].id)',
  },
  listProjects: {
    group: 'Projects',
    about: 'The projects kept in this browser.',
    args: [],
    returns: '{ id, name, updatedAt, … }[]',
    example: 'sfm.listProjects().map((p) => p.name)',
  },
  save: {
    group: 'Projects',
    about: 'Save the open project in this browser.',
    args: [],
    returns:
      'Promise<boolean>: true when saved; false when it was not (no project, a save already running, it was saved in another tab or window meanwhile, or storage failed): sfm.lastError() says why.',
    example: 'await sfm.save()',
    notes: 'When another tab or window saved the project meanwhile, nothing is replaced: the owner is asked which version to keep.',
    fails: 'false',
  },
  backupFile: {
    group: 'Projects',
    about: 'The open project as a backup file (.sfm), for a script to write to disk. The owner opens it with Open → Import.',
    args: [],
    returns: 'Promise<{ name, base64, bytes }>',
    example: "const f = await sfm.backupFile();   // in Node: fs.writeFileSync('My Game.sfm', Buffer.from(f.base64, 'base64'))",
  },
  importBackup: {
    group: 'Projects',
    about: 'Add a project from a backup file (.sfm, or an exported game .html) given as base64, and open it.',
    args: [arg('base64', 'string', 'The file, base64-encoded.')],
    returns: 'Promise<string | null>: the new project id, or null when the file cannot be read (sfm.lastError() says why).',
    example: 'const id = await sfm.importBackup(base64)',
    notes: 'If this browser already has that project, the import is added as a copy.',
    fails: 'null',
  },
  importPreview: {
    group: 'Releases (export and import)',
    about: 'What importing from another project would bring in, without changing anything: the preview the Import window shows.',
    args: [
      arg('from', 'string', 'A project id from sfm.listProjects() (not the open one), or a backup file (.sfm, or an exported game .html) as base64.'),
      {
        name: 'pick',
        type: '{ … }',
        default: '{}',
        about: 'What to bring in, by ids in the other project (left out: everything). A campaign brings its episodes and maps, an episode its maps; what they use comes too.',
        fields: [
          opt('maps', 'string[]', 'Map ids.'),
          opt('campaigns', 'string[]', 'Campaign ids.'),
          opt('episodes', 'string[]', 'Episode ids.'),
          opt('sequences', 'string[]', 'Story sequence ids.'),
          opt('documents', 'string[]', 'Document ids.'),
        ],
      },
    ],
    returns:
      'Promise<{ from, maps, campaigns, episodes, story: { sequences, documents, dialogues, speakers }, assets, sameAssets, settings, conflicts: { what, from, to }[], unsupported, missing, notes, count } | null>: names as they will be here; conflicts are the renamed ones ("Hospital" → "Hospital (Imported)"); sameAssets are pictures and sounds already here byte for byte (not copied again).',
    example: "const other = sfm.listProjects().find((p) => p.name === 'Hospital Pack').id\nconst p = await sfm.importPreview(other)\np.conflicts   // [{ what: 'map', from: 'Hospital', to: 'Hospital (Imported)' }]",
    notes: 'Unknown ids are refused with the list of what the other project has.',
    fails: 'null',
  },
  importProject: {
    group: 'Releases (export and import)',
    about: 'Import from another project the same safe way as the Import window: nothing here is replaced, and it is one undo step.',
    args: [
      arg('from', 'string', 'A project id from sfm.listProjects() (not the open one), or a backup file (.sfm, or an exported game .html) as base64.'),
      {
        name: 'pick',
        type: '{ … }',
        default: '{}',
        about: 'What to bring in, by ids in the other project (left out: everything).',
        fields: [
          opt('maps', 'string[]', 'Map ids.'),
          opt('campaigns', 'string[]', 'Campaign ids.'),
          opt('episodes', 'string[]', 'Episode ids.'),
          opt('sequences', 'string[]', 'Story sequence ids.'),
          opt('documents', 'string[]', 'Document ids.'),
        ],
      },
    ],
    returns: 'Promise<{ …the preview (sfm.importPreview), imported: number } | null>: what came in; null when nothing did (the project is as it was).',
    example: "const r = await sfm.importProject(other, { campaigns: [campaignId] })\nr.imported   // maps, episodes, campaigns, sequences and documents added",
    notes:
      'A name already used here gets " (Imported)" (then " (Imported 2)"), and every reference inside what comes in is updated. A picture or sound is shared with one here only when its file is the same byte for byte; a matching file name never merges two. All or nothing: if it cannot finish, the files it stored are removed again.',
    fails: 'null',
  },
  'exportPreset.save': {
    group: 'Releases (export and import)',
    about: 'Save a named export preset in the project: what an exported game includes, by stable ids (a preset with that name is changed, keeping its id).',
    args: [
      arg('name', 'string', 'Its name, like "itch demo" (up to 60 letters).'),
      {
        name: 'selection',
        type: '{ … }',
        default: '{}',
        about:
          'What to include. Ticking a map or an episode brings what it belongs to (its episode, its campaign); ticking inside a campaign keeps only what is ticked in it. The story, pictures and sounds they use always come.',
        fields: [
          opt('campaigns', 'string[]', 'Campaign ids.'),
          opt('episodes', 'string[]', 'Episode ids.'),
          opt('maps', 'string[]', 'Map ids.'),
          opt('horde', 'boolean', 'Every Horde map.', 'false'),
          opt('arena', 'boolean', 'Every Deathmatch or Team map.', 'false'),
        ],
      },
    ],
    returns: '{ id, name, campaigns, episodes, maps, horde, arena } | null',
    example: "sfm.exportPreset.save('itch demo', { campaigns: [campaignId], maps: [firstMapId] })   // Campaign 1, first map only",
    notes: 'Saved with the project (one undo step). One-click Export, and sfm.exportGame() without a preset, still include everything.',
    fails: 'null',
  },
  'exportPreset.list': {
    group: 'Releases (export and import)',
    about: "The project's export presets, each with what it includes now and its problems (content it names that was deleted).",
    args: [],
    returns: '{ id, name, campaigns, episodes, maps, horde, arena, includes: { campaigns, episodes, maps } (names), problems: string[] }[]',
    example: "sfm.exportPreset.list().map((p) => p.name)   // ['itch demo']",
  },
  'exportPreset.delete': {
    group: 'Releases (export and import)',
    about: 'Delete an export preset.',
    args: [arg('preset', 'string', 'Its name or id.')],
    returns: FAILS('find that preset'),
    example: "sfm.exportPreset.delete('itch demo')",
    fails: 'false',
  },
  exportSummary: {
    group: 'Releases (export and import)',
    about: "What an export holds, as the Export window's summary shows it: everything, or what a preset includes; with the checks.",
    args: [opt('preset', 'string', 'A preset name or id (left out: everything).')],
    returns:
      '{ summary: { campaigns, episodes, campaignMaps, coopMaps, hordeMaps, deathmatchMaps, teamMaps, uniqueMaps, assets }, includes: { campaigns, episodes, maps } (names), plays, problems: { severity, message }[], stuck: { mapId, map, mode, reason }[] } | null. uniqueMaps counts each map once, whatever its types. stuck: the maps a player could not finish (the playability check; strict for the preset of a game pack).',
    example: "sfm.exportSummary('itch demo').summary.uniqueMaps   // 1",
    fails: 'null',
  },
  exportGame: {
    group: 'Releases (export and import)',
    about: 'Export the game as one web page (.html), as Export does: everything, or what a saved preset includes. For a script to write to disk.',
    args: [
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'Options.',
        fields: [opt('preset', 'string', 'A preset name or id (left out: everything).')],
      },
    ],
    returns:
      "Promise<{ name, base64, bytes, summary, stuck: { mapId, map, mode, reason }[] } | null>: null when a check stops the export (sfm.lastError() lists the problems). stuck: maps a player could not finish (the playability check); they do not stop an ordinary export, but a game pack's preset refuses them.",
    example: "const f = await sfm.exportGame({ preset: 'itch demo' })   // in Node: fs.writeFileSync(f.name, Buffer.from(f.base64, 'base64'))",
    notes: 'The page works offline on its own. Only the web page: for the other systems, the editable project (.sfm) or a ZIP package, several at once, use sfm.exportFormats.',
    fails: 'null',
  },
  getProject: {
    group: 'Projects',
    about: 'A copy of the open project (changing it does nothing).',
    args: [],
    returns: 'Project | null',
    example: 'sfm.getProject().levels.map((l) => l.name)',
  },
  templates: {
    group: 'Projects',
    about: "The templates a new project or map can start from. group 'start': a plain start; group 'game': a small ready-to-play game in a style.",
    args: [],
    returns: "{ id, name, description, group: 'start' | 'game' }[]",
    example: 'sfm.templates()',
  },

  // ------------------------------------------------------------ map types and game modes (spec 1)
  mapTypes: {
    group: 'Map types and modes',
    about: 'What a map is for: Campaign (story maps in episodes), Co-op, Deathmatch, Team deathmatch and Horde. A map can be for several.',
    args: [opt('mapId', 'string', 'The map (default: the current map).')],
    returns: '{ campaign, coop, deathmatch, team, horde }: each true or false.',
    example: 'sfm.mapTypes().horde',
  },
  setMapTypes: {
    group: 'Map types and modes',
    about: 'Change what a map is for (as Map properties → "This map is for" does). Types left out stay as they are. One undo step.',
    args: [
      arg('mapId', 'string', 'The map.'),
      arg('types', '{ … }', 'The types to change, e.g. { horde: true, campaign: false }: campaign, coop, deathmatch, team, horde.'),
    ],
    returns: "{ campaign, coop, deathmatch, team, horde }: the map's types now.",
    example: "sfm.setMapTypes(sfm.getLevel().id, { deathmatch: true, team: true })",
    notes:
      'Only Campaign maps go in episodes; taking Campaign off a map in an episode keeps it there and the checker says the campaign skips it. While multiplayer is off, the multiplayer types are kept, not used.',
  },
  mapsByType: {
    group: 'Map types and modes',
    about: 'The maps marked for a type, in the project order.',
    args: [arg('type', "'campaign' | 'coop' | 'deathmatch' | 'team' | 'horde'", 'The type.')],
    returns: '{ id, name }[]',
    example: "sfm.mapsByType('horde').map((m) => m.name)",
  },
  setMultiplayer: {
    group: 'Map types and modes',
    about: "MULTIPLAYER on or off (the switch at the top of Game settings). On adds Co-op, Horde and Deathmatch to the game's title screen; off hides them in the game and the editor. Nothing is deleted.",
    args: [arg('on', 'boolean', 'true: on.')],
    returns: 'boolean: the new state.',
    example: 'sfm.setMultiplayer(true)',
  },
  newMap: {
    group: 'Map types and modes',
    about: "A new map made for a type, with its starter markers, as the Maps panel's New map buttons make it. It becomes the current map.",
    args: [
      optsArg('What to make.', [
        opt('type', "'campaign' | 'coop' | 'horde' | 'arena'", "campaign: Campaign + Co-op, a player start. coop: Co-op only. horde: Horde, a player start and 2 Horde entries. arena: Deathmatch + Team, 4 Deathmatch starts.", "'campaign'"),
        opt('name', 'string', 'Its name (default: "Map 2" and so on).'),
        opt('template', 'string', `What it starts as. ${TEMPLATE_ABOUT}`, "'starter-room'"),
      ]),
    ],
    returns: '{ id, name, types, markers }: markers counts its objects by type, e.g. { player_start: 1, horde_spawn: 2 }.',
    example: "const pit = sfm.newMap({ type: 'arena', name: 'The Pit' })",
  },
  addMapToEpisode: {
    group: 'Map types and modes',
    about: 'Put a map in an episode. Only Campaign maps go in episodes; makeCampaign: true makes it one too (one undo step).',
    args: [
      arg('episodeId', 'string', 'The episode (sfm.story.episodes()).'),
      arg('mapId', 'string', 'The map.'),
      optsArg('Where.', [opt('index', 'integer', 'Its place, from 0 (default: at the end).'), opt('makeCampaign', 'boolean', 'Make it a Campaign map if it is not.', 'false')]),
    ],
    returns: "boolean: false if it is there already or is not a Campaign map (sfm.lastError() says why).",
    example: 'sfm.addMapToEpisode(ep, sfm.getLevel().id, { index: 0 })',
    fails: 'false',
  },
  removeMapFromEpisode: {
    group: 'Map types and modes',
    about: 'Take a map out of an episode. The map stays in the project.',
    args: [arg('episodeId', 'string', 'The episode.'), arg('mapId', 'string', 'The map.')],
    returns: 'boolean: false if it was not in the episode.',
    example: 'sfm.removeMapFromEpisode(ep, mapId)',
    fails: 'false',
  },
  moveMapInEpisode: {
    group: 'Map types and modes',
    about: 'Move a map to another place in its episode (the order players play them in).',
    args: [arg('episodeId', 'string', 'The episode.'), arg('mapId', 'string', 'The map.'), arg('index', 'integer', 'Its new place, from 0.')],
    returns: 'boolean: false if it is not in the episode.',
    example: 'sfm.moveMapInEpisode(ep, mapId, 0)',
    fails: 'false',
  },

  // ------------------------------------------------------------ maps and floors
  addMap: {
    group: 'Maps and floors',
    about: 'Add a map to the project and switch to it. Maps play in order.',
    args: [opt('template', 'string', `What it starts as. ${TEMPLATE_ABOUT}`, "'empty'"), opt('name', 'string', 'Its name (default: "Map 2" and so on).')],
    returns: 'string: the new map id.',
    example: "const second = sfm.addMap('empty', 'The Basement')",
  },
  switchMap: {
    group: 'Maps and floors',
    about: 'Edit another map of the project.',
    args: [arg('id', 'string', 'The map id (sfm.getProject().levels[i].id).')],
    returns: 'void',
    example: 'sfm.switchMap(sfm.getProject().levels[0].id)',
  },
  getLevel: {
    group: 'Maps and floors',
    about: 'A copy of the map being edited: size, floors, cells, objects, atmosphere, story.',
    args: [],
    returns: 'Level | null',
    example: 'const { width, height } = sfm.getLevel()',
  },
  floors: {
    group: 'Maps and floors',
    about: 'The floors (storeys) of the current map, bottom to top, and which one is being edited.',
    args: [],
    returns: '{ id, name, elevation, current }[]',
    example: 'sfm.floors().find((f) => f.current).id',
  },
  switchFloor: {
    group: 'Maps and floors',
    about: 'Edit another floor of the current map.',
    args: [arg('which', 'string | integer', 'A floor id, or its number from the bottom (0 = lowest).')],
    returns: FAILS('find that floor'),
    example: 'sfm.switchFloor(1)',
    fails: 'false',
  },
  addFloor: {
    group: 'Maps and floors',
    about: 'Add an empty floor on top of the building (or below it) and switch to it.',
    args: [opt('where', "'top' | 'bottom'", 'Where it goes.', "'top'")],
    returns: 'string | null: the new floor id, or null when no more floors fit (sfm.lastError() says why).',
    example: "const upstairs = sfm.addFloor('top')",
    fails: 'null',
  },
  setEnvironment: {
    group: 'Maps and floors',
    about: "The current map's atmosphere: sky, fog, darkness, light colour, music, rain. Only what is given changes.",
    args: [
      arg('patch', '{ … }', 'What to change.', {
        fields: [
          opt('sky', "'sunny' | 'cloudy' | 'dusk' | 'night'", 'The sky where ceilings are open (the fog colour follows it unless fogColor is given).'),
          opt('fogColor', 'string', "A colour '#rrggbb'."),
          opt('fogDensity', 'number', '0 (no fog) to 100 (very thick).'),
          opt('ambientLight', 'number', 'The darkest anything gets, 0 to 100.'),
          opt('lightTint', 'string', "A colour '#rrggbb' mixed into all light ('#ffffff': none)."),
          opt(
            'music',
            'string | null',
            "One of your own sounds (an asset id from sfm.sounds()), or null for none. For a built-in tune use setMapMusic('hospital-ward').",
          ),
          opt('rain', 'boolean', 'Rain falls wherever the ceiling is open to the sky.'),
          opt('weather', 'string', "Weather besides the rain: an id from sfm.weatherKinds() ('none' takes it away). A storm turns the rain on too."),
          opt('weatherStrength', 'number', 'How strong the weather is, 0 to 100 (50 when not set).'),
          opt(
            'acoustics',
            '{ … } | null',
            'How the map sounds (environmental audio), replacing what it had: { room, size, decay, reflections, absorption, materials }. room: a kind of place from sfm.audioSettings().rooms (missing: worked out from the map); size, decay, reflections and absorption in percent (100: as found); materials: texture id → material from sfm.audioSettings().materials. null: all automatic.',
          ),
        ],
      }),
    ],
    returns: 'boolean: true when done (or already so).',
    example: "sfm.setEnvironment({ sky: 'night', fogDensity: 30, rain: true })",
    notes:
      'Anything out of range (a sky that is not one of the four, fogDensity over 100, a music id that is not a sound of the project) throws, and nothing changes.',
  },
  setWeather: {
    group: 'Maps and floors',
    about:
      "The current map's weather: snow, a storm (lightning, thunder, wind and rain), a blizzard, hail, a sandstorm, falling ash… It shows wherever the ceiling is open to the sky.",
    args: [
      arg('kind', 'string', "An id from sfm.weatherKinds(), e.g. 'snow', 'storm', 'sandstorm'; 'none' for no weather."),
      opt('strength', 'number', 'How strong, 0 to 100.', '50'),
    ],
    returns: 'boolean: true when done (or already so).',
    example: "sfm.setWeather('snow', 70)",
    notes: 'A storm also turns the rain on. Rain stays its own switch (setEnvironment({ rain })).',
  },
  weatherKinds: {
    group: 'Maps and floors',
    about: 'Every kind of weather a map can have (for setWeather): id, name and what it does.',
    args: [],
    returns: '{ id, name, hint }[]',
    example: 'sfm.weatherKinds().map((w) => w.id)',
  },
  effects: {
    group: 'Objects',
    about:
      "The placeable effects: fires, a brazier, a fire barrel, smoke, steam vents, dripping water or blood, sparking wires, electrical arcs, dust motes, fireflies, flies, falling leaves, mist, toxic gas, embers, lava, spores, spell glows, portals, rune and summoning circles, a barrier, bleeding and breathing walls, a creature nest, dark mist, shadows, ghosts, wisps, a shaking (possessed) object and a fear zone. Place one with placeThing(x, y, 'decoration', { props: { art: id } }).",
    args: [],
    returns:
      "{ id, name, stands?, mount? }[]: stands: a brazier or barrel stands there too (solid); mount: 'wall' (drawn on the wall beside it) or 'flat' (on the floor).",
    example: "sfm.placeThing(5, 5, 'decoration', { props: { art: 'emit_brazier', size: 1.2 } })",
    notes:
      'props.size scales an effect (1: as made). A possessed object shakes the decorations next to it; near a fear zone the screen edges darken and the view sways.',
  },
  problems: {
    group: 'Maps and floors',
    about: 'The map checker: what is wrong with the current map (as in the Problems panel).',
    args: [],
    returns: "{ id, severity: 'error' | 'warning' | 'info', message, hint?, at?, floorId?, fix: string | null }[]",
    example: "sfm.problems().filter((p) => p.severity !== 'info')",
    notes: 'Fix every error and warning; an info is only a note. `fix` says what sfm.fixProblem(id) would do (null: fix it by hand).',
  },
  fixProblem: {
    group: 'Maps and floors',
    about: 'Fix a problem as the "Fix it" button in the Problems panel does, as one undo step.',
    args: [arg('problem', 'string | Problem', "The problem's id from sfm.problems() (e.g. 'no-start' or 'locked-no-key:204'), or the problem itself.")],
    returns:
      '{ problem, did } | null: the id and what was done, or null when it has no one-click fix or cannot be fixed here; sfm.lastError() says why (no_such_problem, no_fix, cannot_fix).',
    example: 'for (const p of sfm.problems()) if (p.fix) console.log(sfm.fixProblem(p.id)?.did)',
    notes:
      "Fixes: 'no-start' puts a player start in the first room, 'no-exit' an exit at the farthest spot the player can reach, 'locked-no-key' a key before the door, 'door-frame' removes a door not set in a wall. Problems with ids starting 'play-' (can the map be finished) are fixed as sfm.fixMap does, one at a time. It may switch to the floor it fixed.",
    fails: 'null',
  },
  // PROG: can a map be finished (src/api/playableApi.ts, src/project/playable).
  checkMap: {
    group: 'Maps and floors',
    about: 'Can this map be finished? The deep check of keys, switches, doors, story events, solid objects and drops with no way back, on every difficulty.',
    args: [arg('mapId', 'string', 'The map to check (from sfm.maps()).', { default: 'the open map' })],
    returns:
      "{ mapId, name, ok, finishable, modes: { mode, ok, finishable, failures: { code, message, at? }[], warnings: { code, message, at? }[] }[] } | null: ok false when it can't be finished (failures say why and where); warnings are advice; finishable false with ok true: the checker couldn't prove it (too many switches and story steps): play it through.",
    example: "const r = sfm.checkMap(); if (!r.ok) console.log(r.modes[0].failures.map((f) => f.message))",
    notes:
      "Checked in each mode the map is for (Campaign or Co-op, Deathmatch, Team, Horde). Jumping counts when the game allows it. Codes include key-behind-own-door, door-never-opens, switch-behind-door, blocked-by-object, trap (a place with no way out), door-to-nowhere, too-complex (it can't prove it: play it through).",
    fails: 'null',
  },
  fixMap: {
    group: 'Maps and floors',
    about: 'Check the map and repair what stops it being finished, as one undo step (the "Check and fix map" button).',
    args: [arg('mapId', 'string', 'The map to fix (from sfm.maps()).', { default: 'the open map' })],
    returns: '{ mapId, ok, finishable, fixed: string[], left: string[] } | null: what was done, one sentence each, and what is left to fix by hand.',
    example: 'console.log(sfm.fixMap().fixed)',
    notes:
      'Repairs: moves a key to before its door, puts in a switch for a door that has none (or moves one that is behind its door), takes away a solid object in the way, adds a teleporter out of a pit with no way back, puts a health pack in an empty sealed room, moves a start or item to where the player gets to. The map is not changed when there is nothing to fix. Ctrl+Z undoes it.',
    fails: 'null',
  },
  checkCampaign: {
    group: 'Maps and floors',
    about: 'Check every map of a campaign, in order, as it is played: which can\'t be finished.',
    args: [arg('campaignId', 'string', "The campaign's id (what sfm.story.addCampaign returned, or sfm.getProject().campaigns).", { default: 'the first campaign, else every episode, else the start map' })],
    returns:
      "{ ok, maps: { mapId, name, mode, ok, failures }[], problems: string[], unproven: string[] } | null: problems has one sentence for each map that can't be finished; unproven, one for each the checker couldn't prove either way.",
    example: 'const r = sfm.checkCampaign(); if (!r.ok) console.log(r.problems)',
    fails: 'null',
  },

  // ------------------------------------------------------------ building
  createRoom: {
    group: 'Building',
    about: 'A rectangular room with its walls. The floor inside runs from x+1 to x+w-2 and y+1 to y+h-2.',
    args: [
      arg('x', 'integer', 'Left edge (its wall), in cells.'),
      arg('y', 'integer', 'Top edge (its wall), in cells.'),
      arg('w', 'integer', 'Width with the walls, 3 or more.'),
      arg('h', 'integer', 'Height with the walls, 3 or more.'),
      optsArg('How it looks.', [
        TEX('wall', 'Wall', 'wall_concrete'),
        TEX('floor', 'Floor', 'floor_concrete'),
        TEX('ceiling', "Ceiling ('sky': open to the sky)", 'ceil_panels'),
        opt('floorHeight', 'number', 'Floor height in steps (8 steps = one wall).', '0'),
        opt('roomHeight', 'number', 'Floor to ceiling in steps (at least 6, the player).', '8'),
      ]),
    ],
    returns: FAILS('build there (too small, or not inside the map)'),
    example: "sfm.createRoom(2, 2, 12, 10, { roomHeight: 24, wall: 'wall_brick' })   // inside x 3..12, y 3..10",
    notes: "Rooms that overlap or touch join up (walls only go where the map was empty). Options left out use the defaults, never the editor's brush.",
    fails: 'false',
  },
  addRoomPreset: {
    group: 'Building',
    about: 'A furnished room in a style (office, lab, ward, bunker, cave…): its walls, floor, ceiling, light and furniture in one go.',
    args: [
      arg('x', 'integer', 'Left edge (its wall), in cells.'),
      arg('y', 'integer', 'Top edge (its wall), in cells.'),
      arg('w', 'integer', 'Width with the walls, 3 or more.'),
      arg('h', 'integer', 'Height with the walls, 3 or more.'),
      arg('preset', 'string', `The style: ${ROOM_PRESETS.map((p) => `'${p.id}'`).join(', ')}. sfm.roomPresets() describes them.`),
      optsArg('Changes to the style.', [
        opt('wall', 'string', "Wall texture id instead of the style's."),
        opt('floor', 'string', "Floor texture id instead of the style's."),
        opt('ceiling', 'string', "Ceiling texture id instead of the style's ('sky': open to the sky)."),
        opt('floorHeight', 'number', 'Floor height in steps (8 steps = one wall).', '0'),
        opt('roomHeight', 'number', 'Floor to ceiling in steps (at least 6, the player).', '8'),
      ]),
    ],
    returns: FAILS('build there (too small, or not inside the map)'),
    example: "sfm.addRoomPreset(2, 2, 12, 9, 'lab')",
    notes:
      'The furniture stands in the corners and along the walls, with the middle of each wall, the cell inside it and the cells in front of doorways left clear, so the room can be walked through. It is all ordinary objects: move or delete any of it. Some styles have a centre (see sfm.roomPresets()): in a room at least 4 × 4 inside, the middle, inside a one-cell ring along the walls, gets its own floor, raised (a dais), sunk (a pit, maybe of lava or acid, which hurt) or under water up to the ring. The ring stays dry and level.',
    fails: 'false',
  },
  roomPresets: {
    group: 'Building',
    about: 'The room styles addRoomPreset and buildLevel take.',
    args: [],
    returns:
      "{ id, name, group, description, wall, floor, ceiling, centre? }[]. group: the list it is shown in ('Modern', 'Nature'…). centre, for styles with one: { floor?, height?, water?: { depth, color }, side? }: the middle's floor texture, how many height steps it is raised (more than 0) or sunk (less than 0), the water filling it up to the ring, and the texture of the step.",
    example: 'sfm.roomPresets().filter((p) => p.centre?.water).map((p) => p.id)',
  },
  buildLevel: {
    group: 'Building',
    about:
      'A whole map from a short plan: named rooms, links between them (corridors, doors, locked doors with their keys), objects by room, a start and an exit.',
    args: [
      arg('plan', '{ … }', 'What to build.', {
        fields: [
          opt('name', 'string', 'The map name.', "'Map 1'"),
          opt('width', 'integer', `Map width in cells, ${MIN_MAP_SIZE} to ${MAX_MAP_SIZE}.`, '48'),
          opt('height', 'integer', `Map height in cells, ${MIN_MAP_SIZE} to ${MAX_MAP_SIZE}.`, '48'),
          opt('environment', '{ … }', 'Sky, fog, darkness, rain, as setEnvironment takes (and checked the same way).'),
          arg(
            'rooms',
            '{ … }[]',
            'Rooms: { id, x, y, w, h, preset?, wall?, floor?, ceiling?, light?, floorHeight?, ceilingHeight? }. x, y, w, h include the walls. Rooms may share a wall but not overlap. A preset (see sfm.roomPresets()) gives a room its look and furniture. light is 0 to 100; floorHeight -64 to 122 and ceilingHeight up to 128, at least 6 above the floor (in steps; 8 = one wall).',
          ),
          opt(
            'links',
            '{ … }[]',
            "Links: { from, to, door?, key?, width?, wall?, floor?, ceiling? }. A corridor from room `from` to room `to`, 1 to 3 cells wide; door: true (or a door texture id) puts a door where it meets `to`; key: 'red' | 'blue' | 'yellow' locks it and puts the key in `from`.",
          ),
          opt(
            'things',
            '{ … }[]',
            "Objects: { type, room, count?, props? }. count is 1 to 50. type is a thing type (enemy_zombie, weapon_shotgun, pickup_health…) or a decoration (deco_crate); they are spread over the room's free cells. Enemies face the start. props are the settings that type has (see setThingProps).",
          ),
          arg(
            'start',
            'string',
            'The room the player starts in (as near its middle as there is free, dry floor that does not hurt, facing the first link). Keys, objects and the exit also go only on such floor.',
          ),
          opt('exit', 'string', 'The room with the level exit (put at its spot farthest from the start).'),
        ],
      }),
      optsArg('Where it goes.', [opt('replace', 'boolean', 'true: replace the open map; false: add it as a new map and open it.', 'false')]),
    ],
    returns: "{ mapId, notes, problems }: notes say in plain words what in the plan could not be done; problems are the map checker's (as sfm.problems()).",
    example:
      "sfm.buildLevel({\n  rooms: [\n    { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },\n    { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },\n  ],\n  links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],\n  things: [{ type: 'enemy_zombie', room: 'lab', count: 3 }, { type: 'weapon_shotgun', room: 'lobby' }],\n  start: 'lobby',\n  exit: 'lab',\n})",
    notes:
      'One undo step. Corridors run straight between rooms that face each other, else with one bend; they use the default look unless a link gives one. Unknown textures, a misspelt key in a room, link or object, and a number out of its range throw; an unknown room, preset or object is left out and named in notes. Check notes and problems, then play-test.',
  },
  connect: {
    group: 'Building',
    about: 'A corridor between two points (an L shape). It cuts through walls on the way.',
    args: [
      arg('from', 'CellPos', 'Where it starts, { x, y }: in a room, or on its wall.'),
      arg('to', 'CellPos', 'Where it ends, { x, y }.'),
      optsArg('How it looks.', [
        opt('width', 'integer', 'Width in cells, 1 to 4.', '1'),
        opt('bend', "'horizontal-first' | 'vertical-first'", 'Which way it goes first.', "'horizontal-first'"),
        TEX('wall', 'Wall', 'wall_concrete'),
        TEX('floor', 'Floor', 'floor_concrete'),
        TEX('ceiling', 'Ceiling', 'ceil_panels'),
      ]),
    ],
    returns: FAILS('dig one there (both ends in empty space, or off the map)'),
    example: 'sfm.connect({ x: 12, y: 6 }, { x: 19, y: 6 }, { width: 2 })',
    notes: 'New floor takes the height of the room it starts in.',
    fails: 'false',
  },
  createStairs: {
    group: 'Building',
    about: 'Straight stairs from one point towards another, one stair per cell.',
    args: [
      arg('from', 'CellPos', 'The first stair, { x, y }. The stairs start from the floor height just before it.'),
      arg('to', 'CellPos', 'The last stair (it sets the direction and length).'),
      optsArg('How they rise and look.', [
        opt('direction', "'up' | 'down' | 'next-floor'", "'next-floor': climb exactly to the floor above (as many stairs as needed).", "'up'"),
        opt('stepHeight', '1 | 2', 'Height of each stair in steps (the player climbs up to 2).', '1'),
        opt('width', 'integer', 'Width in cells, 1 to 4.', '1'),
        TEX('step', 'Riser', 'trim_step'),
        TEX('wall', 'Wall (built beside the stairs)', 'wall_concrete'),
        TEX('floor', 'Floor', 'floor_concrete'),
        TEX('ceiling', 'Ceiling', 'ceil_panels'),
      ]),
    ],
    returns: FAILS('build them (the same point twice, off the map, or no floor above)'),
    example: 'sfm.createStairs({ x: 8, y: 5 }, { x: 15, y: 5 }, { stepHeight: 2 })',
    fails: 'false',
  },
  addStep: {
    group: 'Building',
    about:
      'One step, as a click with the Stairs tool\'s "One step at a time": a new step on open floor (it climbs east), or, right in front of the top step of a staircase, the next step of it.',
    args: [
      arg('at', 'CellPos', 'Where the step goes, { x, y }: open floor, or the cell just past the top step of a staircase.'),
      optsArg('How high and wide, and how it looks.', [
        opt('stepHeight', '1 | 2', 'How much higher than the floor (or the step before) it is, in height steps (the player climbs up to 2).', '1'),
        opt('width', 'integer', 'Width in cells, 1 to 4 (the next step of a staircase is as wide as it).', '1'),
        TEX('step', 'Riser', 'trim_step'),
        TEX('wall', 'Wall (built beside it)', 'wall_concrete'),
        TEX('floor', 'Floor', 'floor_concrete'),
        TEX('ceiling', 'Ceiling', 'ceil_panels'),
      ]),
    ],
    returns: FAILS(
      "put a step there (off the map, a wall, door, window, lift or opening there, another staircase's step, too little headroom, or the stairs already reach the floor in front)",
    ),
    example: 'sfm.addStep({ x: 8, y: 5 }); sfm.addStep({ x: 9, y: 5 }); sfm.addStep({ x: 10, y: 5 })',
    notes: 'Each call is one undo step. Steps that reach the floor above open it over them, as dragged stairs do.',
    fails: 'false',
  },
  placeDoor: {
    group: 'Building',
    about: 'A door in a doorway: across a corridor, or in a wall between two rooms.',
    args: [
      X,
      Y,
      optsArg('Lock and look.', [
        opt('key', "'red' | 'blue' | 'yellow' | null", 'The key it needs (null: none).', 'null'),
        opt('remote', 'boolean', 'true: it opens only with a linked switch or button (linkSwitch).', 'false'),
        TEX('texture', 'Door', 'door_metal'),
      ]),
    ],
    returns: FAILS('go there (empty space, off the map, or out in the open with no wall beside it)'),
    example: "sfm.placeDoor(15, 6, { key: 'red' })",
    fails: 'false',
  },
  placeWindow: {
    group: 'Building',
    about: 'Cut a window into a wall that has open floor on both sides.',
    args: [X, Y, opt('size', "'small' | 'large'", 'How tall it is.', "'small'")],
    returns: 'true, or a string saying why it cannot go there (also in sfm.lastError()).',
    example: 'sfm.placeWindow(13, 5)',
    fails: 'string',
  },
  paint: {
    group: 'Building',
    about: 'Paint cells as wall, floor or ceiling, or erase them to empty space.',
    args: [
      CELLS,
      arg('what', "'wall' | 'floor' | 'ceiling' | 'erase'", "What they become. 'ceiling' only repaints the ceiling of open cells."),
      opt('texture', 'string', "The texture (default: 'wall_concrete', 'floor_concrete' or 'ceil_panels', never the editor's brush)."),
    ],
    returns: FAILS('paint there (all the cells are off the map, or a ceiling with no open floor)'),
    example: "sfm.paint([{ x: 5, y: 3 }, { x: 5, y: 4 }], 'wall', 'wall_brick')",
    notes: 'Objects in cells that become wall or empty space are removed.',
    fails: 'false',
  },
  fill: {
    group: 'Building',
    about: 'Paint-bucket fill from a cell: the connected floor, wall run or ceiling with the same texture.',
    args: [
      X,
      Y,
      arg('layer', "'floor' | 'wall' | 'ceiling'", "What to fill. 'floor' on empty space fills the enclosed empty area with floor."),
      opt('texture', 'string', "The texture (default: 'floor_concrete', 'wall_concrete' or 'ceil_panels')."),
    ],
    returns: FAILS('fill from there (off the map, or the wrong kind of cell)'),
    example: "sfm.fill(5, 5, 'floor', 'floor_tile')",
    fails: 'false',
  },
  getCell: {
    group: 'Building',
    about: 'A copy of one cell of the floor being edited.',
    args: [X, Y],
    returns: "{ kind: 'empty' | 'wall' | 'floor', wall, floor, ceiling, floorHeight, ceilingHeight, light, door, … } | null (off the map)",
    example: 'sfm.getCell(4, 4).kind',
  },
  textures: {
    group: 'Building',
    about: 'The built-in textures, searchable: by words (name, tags such as cracked, rust or hospital, packs), category, the surface they suit, or pack.',
    args: [
      arg('filter', 'string | { … }', 'Words to search for (name, tags, packs), or the options below. Left out: every texture.', {
        optional: true,
        fields: [
          opt('search', 'string', "Words that must all appear in its id, name, category, tags or packs, e.g. 'cracked concrete'."),
          opt('category', "'wall' | 'floor' | 'ceiling' | 'door' | 'trim'", 'Its category.'),
          opt(
            'surface',
            "'wall' | 'floor' | 'ceiling' | 'step' | 'door'",
            "A surface it suits (as the editor's lists offer them): walls take wall, trim and door textures; steps (the faces of raised floors) take trim and wall ones.",
          ),
          opt(
            'pack',
            'string',
            "A genre pack: 'urban', 'industrial', 'military', 'classic', 'horror', 'scifi', 'nature', 'postapoc', 'medieval', 'fantasy', 'ancient', 'hunting', 'prehistoric'.",
          ),
          opt('match', "'all' | 'any'", "'all': every search word must match; 'any': at least one (those matching more words come first).", "'all'"),
        ],
      }),
    ],
    returns:
      '{ id, name, category, surfaces, packs, tags, avg }[], best matches first (whole words, and the words together in the name, count most): surfaces are the ones it suits; avg is its average colour. An empty list when nothing matches.',
    example: "sfm.textures({ surface: 'floor', search: 'cracked concrete' }).map((t) => t.id)",
    notes:
      "'sky' (a ceiling open to the sky) and 'open' (a floor with a hole) are allowed too, and your own from sfm.art(). Condition words (cracked, damaged, rust, worn, stained, broken, abandoned, clean…) are tags: search for them.",
  },
  replaceTexture: {
    group: 'Building',
    about:
      'Replace a texture wherever it is used: on one surface or all, in some rooms or everywhere, on this map or every map. With from null: every missing texture (a broken reference). One undo step.',
    args: [
      arg('from', 'string | null', 'The texture to replace, or null for every texture that does not exist.'),
      opt(
        'to',
        'string',
        'The texture to put in its place. Left out with from null: the default of each surface (wall_concrete, floor_concrete, ceil_panels, door_metal, trim_step).',
      ),
      optsArg('Where.', [
        opt(
          'surface',
          "'wall' | 'floor' | 'ceiling' | 'step' | 'door'",
          'Only this surface (step: the faces of steps, raised or sunken floors, holes and window frames). Left out: all.',
        ),
        opt(
          'rooms',
          "'selection' | { … } | { … }[]",
          "Only these rooms on the floor being edited: a cell in the room { x, y }, a rectangle { x, y, w, h } (walls on its edge), a list of them, or 'selection'. Their walls, doors and windows count too.",
        ),
        opt('map', 'string', "A map id, or 'all' for every map. Left out: the open map (all its floors)."),
      ]),
    ],
    returns:
      '{ replaced, surfaces: { wall, floor, ceiling, step, door }, maps: [{ id, name, replaced }] } (counts of uses changed; 0 when nothing used it; a floor cell counts as a step use only where its face shows, though flat cells take the new texture too, for steps made later), or null when the rooms are not there (sfm.lastError() says why).',
    example:
      "sfm.replaceTexture('floor_concrete', 'floor_tile_cracked', { surface: 'floor' })\nsfm.replaceTexture(null) // every missing texture back to the default",
    notes:
      "'sky' only goes on ceilings and 'open' only on floors (give surface). A from that is no texture and is used nowhere throws (a typo). Replacing floor_lava, floor_acid or floor_slime on a floor made to hurt with it (setHazard) takes the hurt with it: the floor then hurts only if its new picture does, so it never burns without looking like it.",
    fails: 'null',
  },
  applyRoomStyle: {
    group: 'Building',
    about:
      "Give existing rooms a room style's look (sfm.roomPresets()): floor, ceiling, walls and light, and its furniture only when asked; or a look of your own ({ floor, ceiling, wall, light }). One undo step.",
    args: [
      arg(
        'rooms',
        "'selection' | { … } | { … }[]",
        "A cell in the room { x, y } (the room round it, as selectRoom picks it: up to walls, doors, windows and openings or corridors one or two cells wide), a rectangle { x, y, w, h } (walls on its edge, like createRoom: good for one corridor), a list of them, or 'selection'.",
      ),
      arg('style', 'string | { … }', 'A room style id from sfm.roomPresets(), or a look of your own from the library (sfm.textures()).', {
        fields: [
          opt('floor', 'string', 'Floor texture id.'),
          opt('ceiling', 'string', "Ceiling texture id ('sky': open to the sky)."),
          opt('wall', 'string', 'Wall texture id.'),
          opt('light', 'number', 'Light level, 0 (dark) to 100.'),
          opt('lightFx', "'flicker' | 'pulse' | 'strobe' | 'fire' | null", 'A light effect, or null for steady light.'),
        ],
      }),
      optsArg('What to change.', [
        opt('surfaces', "('floor' | 'ceiling' | 'walls')[]", 'Which surfaces.', "['floor', 'ceiling', 'walls']"),
        opt(
          'light',
          'boolean',
          "The style's light level and light effect (flicker…; steady when it has none). Left out: true when surfaces is left out, false when it is given (so { surfaces: ['floor'] } changes only the floor). A look of your own's light and lightFx are used when you give them.",
        ),
        opt('furniture', 'boolean', "Add the style's furniture where it fits (corners and walls, wall middles kept clear).", 'false'),
      ]),
    ],
    returns:
      '{ style, rooms, cells, walls, furniture }: the style id (null for a look of your own), open floor cells and wall cells changed, objects added; or null when a room is not there (sfm.lastError() says why).',
    example: "sfm.applyRoomStyle({ x: 13, y: 2, w: 3, h: 10 }, 'abandoned_hospital') // a corridor, its walls on the rectangle's edge",
    notes:
      "A wall between two rooms is one cell: its other side changes too. The faces of steps and raised floors take the walls' texture, as in a room just built. Doors, windows, holes in the floor, floors that hurt (lava, acid, slime keep their look), heights, water and objects stay; a style's raised or sunken centre is only made by addRoomPreset. Furniture goes only inside the room (never in a corridor), keeps off doorways, lifts, water, hazards, holes and stairs, and a piece that would block a way through the room (to a door, an opening, the start, the exit or a key) is left out. A ceiling open to the sky gets the style's ceiling like any other (it is closed over): to keep it open, leave 'ceiling' out of opts.surfaces, or open it again with setTexture('ceiling', 'sky').",
    fails: 'null',
  },
  resetRoomTextures: {
    group: 'Building',
    about:
      "Put rooms' floor, ceiling and walls back to the default textures: the ones a new room gets (floor_concrete, ceil_panels, wall_concrete). One undo step.",
    args: [
      arg('rooms', "'selection' | { … } | { … }[]", 'The rooms, as applyRoomStyle takes them.'),
      optsArg('What to change.', [opt('surfaces', "('floor' | 'ceiling' | 'walls')[]", 'Which surfaces.', "['floor', 'ceiling', 'walls']")]),
    ],
    returns: '{ rooms, cells, walls }: cells changed; or null when a room is not there (sfm.lastError() says why).',
    example: 'sfm.resetRoomTextures({ x: 6, y: 6 })',
    notes:
      "Maps and templates have no textures of their own to go back to: the default is the built-in one every new room starts with (with walls, the faces of steps go back to wall_concrete too). A ceiling open to the sky is closed over with ceil_panels too: to keep it open, leave 'ceiling' out of opts.surfaces. Light, doors, objects and holes in the floor stay.",
    fails: 'null',
  },

  // ------------------------------------------------------------ selection
  select: {
    group: 'Selected cells',
    about: 'Select cells, for setHeights, setLight and setTexture.',
    args: [CELLS],
    returns: 'void',
    example: 'sfm.select([{ x: 4, y: 4 }, { x: 5, y: 4 }])',
  },
  selectRoom: {
    group: 'Selected cells',
    about:
      "Select the room around a cell: its open floor up to the walls, doors, windows and openings or corridors one or two cells wide round it (a corridor is an area of its own); rugs, pools, stairs and a room style's centre in it included.",
    args: [X, Y],
    returns: 'number: how many cells were selected.',
    example: 'sfm.selectRoom(6, 6)',
  },
  setHeights: {
    group: 'Selected cells',
    about: 'Set the floor and/or ceiling height of the selected cells.',
    args: [
      arg('h', '{ … }', 'The heights, in steps (8 steps = one wall).', {
        fields: [opt('floorHeight', 'number', 'Floor height.'), opt('ceilingHeight', 'number', 'Ceiling height.')],
      }),
    ],
    returns: FAILS('change them (nothing selected)'),
    example: 'sfm.select(cells); sfm.setHeights({ floorHeight: 16 })',
    fails: 'false',
  },
  setLight: {
    group: 'Selected cells',
    about: 'Set how bright the selected cells are.',
    args: [arg('light', 'number', '0 (dark) to 100 (bright).')],
    returns: FAILS('change them (nothing selected)'),
    example: 'sfm.selectRoom(6, 6); sfm.setLight(40)',
    fails: 'false',
  },
  setTexture: {
    group: 'Selected cells',
    about: 'Give the selected cells a wall, floor or ceiling texture (without changing what they are).',
    args: [
      arg('slot', "'wall' | 'floor' | 'ceiling'", 'Which texture.'),
      arg('texture', 'string', "A texture id ('sky', open to the sky, only for a ceiling; 'open', a hole, only for a floor)."),
    ],
    returns: FAILS('change them (nothing selected, or no open floor for a floor or ceiling texture)'),
    example: "sfm.selectRoom(6, 6); sfm.setTexture('floor', 'floor_tile')",
    fails: 'false',
  },

  // ------------------------------------------------------------ special cells
  setLift: {
    group: 'Special cells',
    about: 'Make floor cells a lift (null: stop being one). Joined lift cells with the same settings move together.',
    args: [
      CELLS,
      arg('lift', '{ … } | null', 'The lift, or null to remove it.', {
        default: '{}',
        fields: [
          opt('to', 'number', 'The other end of its trip, as a floor height in steps.', 'one wall (8) above where it rests'),
          opt('wait', 'number', 'Seconds it waits at the far end.', '3'),
          opt('speed', 'number', 'Steps per second.', '16'),
          opt('touch', 'boolean', 'true: it goes when stepped on (otherwise E, or a linked switch).', 'false'),
        ],
      }),
    ],
    returns: FAILS('make any of them a lift (none is open floor; doors and windows do not count)'),
    example: 'sfm.setLift([{ x: 10, y: 5 }, { x: 11, y: 5 }], { to: 16 })',
    notes: 'A lift needs headroom at the top: ceiling at least its top height + 6.',
    fails: 'false',
  },
  setSecret: {
    group: 'Special cells',
    about: 'Mark floor cells as a secret area (counted on the score screen when the player steps in).',
    args: [CELLS, opt('on', 'boolean', 'false: no longer secret.', 'true')],
    returns: FAILS('change any of them (none is open floor)'),
    example: 'sfm.setSecret([{ x: 20, y: 4 }, { x: 21, y: 4 }])',
    fails: 'false',
  },
  setHazard: {
    group: 'Special cells',
    about: 'Make floors hurt every second (null: stop). Enemies on them are hurt too.',
    args: [CELLS, arg('kind', `${HAZARD} | null`, 'What kind.'), opt('texture', 'boolean', 'Also paint the matching floor texture.', 'true')],
    returns: FAILS('change any of them (none is open floor)'),
    example: "sfm.setHazard(cells, 'lava')",
    notes:
      'A floor painted with floor_lava, floor_acid or floor_slime hurts by itself; null on one makes it harmless. With texture false the floor keeps its picture: sfm.problems() points out a built-in floor that hurts but looks harmless. A restyle or reset keeps the picture of a floor that hurts.',
    fails: 'false',
  },
  setLightEffect: {
    group: 'Special cells',
    about: 'Light that changes in floor cells (null: steady light). Neighbouring cells move together.',
    args: [CELLS, arg('fx', "'flicker' | 'pulse' | 'strobe' | 'fire' | null", 'The effect.')],
    returns: FAILS('change any of them (none is open floor)'),
    example: "sfm.setLightEffect(cells, 'flicker')",
    fails: 'false',
  },
  setWater: {
    group: 'Special cells',
    about: 'Water over floor cells (null instead of options: drain it). Only the options given change.',
    args: [
      AREA,
      arg('opts', '{ … } | null', 'The water, or null to drain it.', {
        default: '{}',
        fields: [
          opt('depth', "number | 'shallow' | 'deep'", "'shallow' (3, waded), 'deep' (16, swum) or steps 1 to 64 (more than 4 is swum in)."),
          opt('colour', "'clear' | 'murky' | 'sewer' | 'blood'", 'Its colour.'),
          opt('color', "'clear' | 'murky' | 'sewer' | 'blood'", 'The same as colour.'),
          opt(
            'current',
            '{ … } | null',
            "{ dir: 'north' | 'east' | 'south' | 'west', speed } or { angle, speed } (cells a second, up to 8; 2 if left out). null: none.",
          ),
          opt('hazard', `${HAZARD} | null`, 'The water hurts.'),
          opt('sink', 'boolean', 'Bodies and items sink instead of floating.'),
          opt('keepFloor', 'boolean', 'Leave the floor where it is (normally new water digs the floor down by its depth).'),
        ],
      }),
    ],
    returns: FAILS('change any of them (doors, windows and lifts never hold water)'),
    example: "sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep', colour: 'murky' })",
    fails: 'false',
  },
  getWater: {
    group: 'Special cells',
    about: 'The water in a cell of the floor being edited.',
    args: [X, Y],
    returns: '{ depth, color, current?, hazard?, sink? } | null (dry)',
    example: 'sfm.getWater(14, 5)',
  },
  copyArea: {
    group: 'Special cells',
    about: "Copy part of the floor being edited, with the objects in it (sfm keeps its own copy; the editor's Ctrl+C is not touched).",
    args: [AREA],
    returns: '{ w, h } | null: the size copied, or null when there is nothing there (sfm.lastError() says why).',
    example: 'sfm.copyArea({ x: 2, y: 2, w: 14, h: 10 })',
    fails: 'null',
  },
  pasteArea: {
    group: 'Special cells',
    about: 'Paste what copyArea copied, with its top-left corner at x, y (on any floor or map).',
    args: [X, Y],
    returns: FAILS('paste (nothing copied yet)'),
    example: 'sfm.pasteArea(2, 14)',
    notes: 'Links between copied switches and doors, and teleporters and their destinations, are kept.',
    fails: 'false',
  },

  // ------------------------------------------------------------ objects
  placePlayerStart: {
    group: 'Objects',
    about: 'Put the player start (there is one per map) on an open floor cell.',
    args: [X, Y, opt('angle', 'number', 'Which way the player faces: 0 east, 90 south, 180 west, 270 north.')],
    returns: FAILS('go there (not open floor)'),
    example: 'sfm.placePlayerStart(4, 6, 0)',
    fails: 'false',
  },
  placeThing: {
    group: 'Objects',
    about: 'Put an object on an open floor cell (one per cell: it replaces what is there).',
    args: [
      X,
      Y,
      arg(
        'type',
        'string',
        "The object type, e.g. 'weapon_shotgun', 'enemy_zombie', 'key_red', 'exit', 'switch' (sfm.thingTypes()), or 'enemy_' + a creature id from sfm.creatures().",
      ),
      optsArg('Facing and settings.', [
        opt('angle', 'number', 'Facing: 0 east, 90 south, 180 west, 270 north. Switches, buttons, signs and stations face the wall they hang on.'),
        opt(
          'props',
          '{ … }',
          "Its settings, e.g. { ambush: true }, { exit: true }: only ones that type has (see setThingProps). A 'decoration' needs art: a prop id from sfm.props() or your own sprite, e.g. { art: 'prop_id' }.",
        ),
      ]),
    ],
    returns: 'string | null: its id, or null when it cannot go there (a wall, empty space, no wall to hang on); sfm.lastError() says why.',
    example: "const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 })",
    notes:
      "Enemies face the player start unless angle is given. Wall objects (switch, button, sign, terminal, charger, medic_station…) need a wall beside the cell. A 'checkpoint' is numbered by itself in the order the player reaches it (props.order: 1, 2, 3…, across all floors; on a Campaign or Co-op map with a way to the exit the numbers follow the player's path about half a second after the change, see sfm.renumberCheckpoints); give props.order to put it at that number instead (the others move to make room, and the map then keeps its numbers as set until sfm.renumberCheckpoints()).",
    fails: 'null',
  },
  things: {
    group: 'Objects',
    about: 'The objects on the floor being edited.',
    args: [],
    returns: '{ id, type, x, y, angle }[] (x, y are the centre: cell + 0.5)',
    example: "sfm.things().filter((t) => t.type.startsWith('enemy_')).length",
  },
  thingTypes: {
    group: 'Objects',
    about: 'Everything placeThing can put down: type, name and library tab.',
    args: [],
    returns: '{ type, name, tab }[]',
    example: 'sfm.thingTypes().map((t) => t.type)',
    notes: 'Creatures from the library are in sfm.creatures(), and props in sfm.props().',
  },
  creatures: {
    group: 'Objects',
    about: "The creature library (monsters, animals, people from the creature packs). Place one with placeThing(x, y, 'enemy_' + id).",
    args: [
      arg('filter', 'string | { … }', 'Words to search for (name, family, group, tags, packs), or the options below.', {
        optional: true,
        fields: [
          opt('search', 'string', 'Words that must all appear in its name, family, group, tags or packs.'),
          opt(
            'group',
            'string',
            "A group id: 'undead', 'demons', 'insects', 'aliens', 'mutants', 'humans', 'robots', 'fantasy', 'bosses', 'animals', 'dinosaurs', 'people'.",
          ),
          opt('pack', 'string', "A genre pack, e.g. 'horror', 'boomer', 'military', 'scifi', 'fantasy', 'survival', 'ancient', 'prehistoric', 'urban'."),
          opt('temper', "'hostile' | 'defensive' | 'skittish' | 'passive' | 'friendly'", 'How it treats the player.'),
          opt('moves', "'walk' | 'fly' | 'swim' | 'static'", 'How it gets about.'),
        ],
      }),
    ],
    returns:
      '{ id, type, name, group, family, temper, moves, packs, tags, enemy, boss, size, radius, height, flyHeight, numbers }[]: type is what placeThing takes; enemy is false for creatures that do not count as enemies (animals, people); size is its picture in tiles (2 or 3 for big ones); radius in cells and height in steps (8 a wall); numbers are its starting health, damage, speed, aggression, sight',
    example: "sfm.creatures({ group: 'animals', temper: 'passive' }).map((c) => c.id)",
    notes:
      "hostile attacks on sight; defensive fights back when hurt or crowded; skittish runs away; passive wanders and grazes; friendly never attacks. Change one's numbers with setGameSettings({ enemies: { [id]: { health: 80 } } }).",
  },
  props: {
    group: 'Objects',
    about: "The prop library (furniture, machines, plants, lamps… from the prop packs). Place one with placeThing(x, y, 'decoration', { props: { art: id } }).",
    args: [
      arg('filter', 'string | { … }', 'Words to search for (name, group, tags, packs), or the options below.', {
        optional: true,
        fields: [
          opt('search', 'string', 'Words that must all appear in its name, group, tags or packs.'),
          opt('group', 'string', "Its group's name, e.g. 'Furniture'."),
          opt('pack', 'string', "A genre pack, e.g. 'horror', 'scifi', 'military'."),
          opt(
            'mount',
            "'stand' | 'wall' | 'floor' | 'ceiling' | 'ceiling_flat'",
            'Where it goes: standing up, flat on the wall beside it, flat on the floor, hanging from the ceiling, or flat on the ceiling.',
          ),
        ],
      }),
    ],
    returns:
      '{ id, name, group, mount, views, solid, size, light, packs, tags }[]: views is 5 when it looks different from each side; light is { color, radius, flicker } or null',
    example: "sfm.props({ mount: 'wall' }).map((p) => p.id)",
    notes: 'A wall prop hangs on the wall the angle points at (or the nearest one); solid props block the way unless props.solid is false.',
  },
  weapons: {
    group: 'Objects',
    about:
      "The weapon library: firearms, bows, melee, thrown, energy and magic weapons from the weapon packs. Place one with placeThing(x, y, 'weapon_' + id), give one in play with play.give(id).",
    args: [
      arg('filter', 'string | { … }', 'Words to search for (name, group, tags, packs, notes), or the options below.', {
        optional: true,
        fields: [
          opt('search', 'string', 'Words that must all appear in its name, id, group, tags, packs or notes.'),
          opt('group', 'string', "Its group's name, e.g. 'Pistols', 'Swords', 'Bows'."),
          opt('pack', 'string', "A theme, e.g. 'military', 'western', 'horror', 'scifi', 'fantasy', or a pack file, e.g. 'firearms-pistols'."),
          opt('tags', 'string[]', "Words it must have every one of, e.g. ['scope']."),
          opt('kind', "'firearm' | 'shotgun' | 'launcher' | 'energy' | 'magic' | 'melee' | 'bow' | 'crossbow' | 'thrown'", 'How it is used.'),
          opt('base', 'string', "The game's own weapon it works like, e.g. 'sniper'."),
        ],
      }),
    ],
    returns:
      "{ id, type, name, kind, base, group, pack, packs, tags, ammo, numbers, scope?, burst?, spinUp?, pellets?, heavyDamage?, notes }[]: type is what placeThing takes; base is the game's own weapon it works like (its number key); numbers are its damage, shots per second, magazine, reload, range and start in this project",
    example: "sfm.weapons({ group: 'Pistols' }).map((w) => w.id)",
    notes:
      'A pack weapon works like its base (a pistol, a bow, the knife…) with its own pictures, numbers and sound. Change its numbers or start with it: setGameSettings({ weapons: { [id]: { damage: 30, start: true } } }). Melee weapons with a heavy attack use it on the aim control (right mouse button). Thrown weapons use their own ammunition (rocks, javelins, stars, darts, blowdarts, harpoons): their pickups give some.',
  },
  setThingProps: {
    group: 'Objects',
    about: "Change an object's settings. undefined removes one.",
    args: [
      arg('id', 'string', 'The object id (placeThing returned it).'),
      arg('patch', '{ … }', 'Settings: strings, numbers or booleans, e.g. { health: 200, ambush: true, hard: false }.'),
    ],
    returns: FAILS('find that object on this floor'),
    example: "sfm.setThingProps(boss, { name: 'The Warden', boss: true })",
    notes:
      'Any object: easy, medium, hard, insane (false leaves it out on that difficulty), modes, hidden. Enemies: ambush, health, damage, speed, aggression, sight, boss, name, friendly (true: it never attacks, counts as no enemy, and the player can talk to it); a friendly one (made friendly, or a library person such as enemy_ppl_scientist) also dialogue: what it says when the player talks to it (E). Switch and button: exit. Teleporter: to. Teleport destination: name. Decoration: art, size, solid. Sign and sign post: template, text, fg, bg, border, font, icon, size, image. Document: doc, art. Terminal and computer: doc. Artifact: name, text, detail, art, image, collect, key, sequence, sound. Person (npc): name, dialogue, art, color. A setting that type does not have throws (with the ones it has); undefined removes any. A name over 40 letters throws (the boss bar and the words a person says show 40).',
    fails: 'false',
  },
  removeThing: {
    group: 'Objects',
    about: 'Remove an object from the floor being edited.',
    args: [arg('id', 'string', 'The object id.')],
    returns: FAILS('find that object on this floor'),
    example: 'sfm.removeThing(id)',
    fails: 'false',
  },
  linkSwitch: {
    group: 'Objects',
    about: 'Link (or unlink, if already linked) a door or lift cell to a switch or button.',
    args: [arg('switchId', 'string', 'The switch or button id.'), X, Y],
    returns: FAILS('link them (no such switch on this floor, or the cell is not a door or lift)'),
    example: 'sfm.linkSwitch(sw, 16, 4)',
    fails: 'false',
  },
  linkDoor: {
    group: 'Objects',
    about: 'The same as linkSwitch: link (or unlink) a door or lift cell to a switch or button.',
    args: [arg('switchId', 'string', 'The switch or button id.'), X, Y],
    returns: FAILS('link them'),
    example: 'sfm.linkDoor(sw, 16, 4)',
    fails: 'false',
  },
  placeTeleporter: {
    group: 'Objects',
    about: 'A teleporter pad at x, y and where it sends the player (destX, destY), in one undo step.',
    args: [
      X,
      Y,
      arg('destX', 'integer', 'Destination cell column.'),
      arg('destY', 'integer', 'Destination cell row.'),
      optsArg('Where and facing.', [
        opt('destFloor', 'string | integer', 'The destination floor (id or number from 0).', 'this floor'),
        opt('angle', 'number', 'Which way the player faces on arrival.', '0'),
      ]),
    ],
    returns:
      "{ teleporter, destination } | null: both ids, or null when either cannot go there (nothing is placed then; sfm.lastError() says why: `exit_in_the_way` when either would go on an exit's cell and replace it).",
    example: 'sfm.placeTeleporter(3, 9, 13, 18, { angle: 180 })',
    fails: 'null',
  },

  // ------------------------------------------------------------ game settings
  gameSettings: {
    group: 'Game settings',
    about: "A copy of the project's game settings: difficulty, weapons, enemies, player, power-ups, hands…",
    args: [],
    returns: 'GameSettings',
    example: 'sfm.gameSettings().enemies.zombie.health',
  },
  setGameSettings: {
    group: 'Game settings',
    about: 'Change game settings; the parts left out stay as they are. One undo step.',
    args: [
      arg(
        'patch',
        '{ … }',
        'Any of: difficulty, weapons, enemies, player, powerups, hazards, hazardEnemies, hands, barrels, multiplayer, flashlight, aim (the same shape as gameSettings()), stuckHelp (true or false: help for a player who is stuck, on unless turned off), and preventResourceSoftlocks (true or false: a player who dies alone in a campaign comes back, at a checkpoint or the start of the map, with at least half the start health, one pickup plus one magazine of ammo for each weapon they started the map with, and a knife if they have no melee weapon; it only tops up what is missing, so dying on purpose gains nothing; on for new projects and generated games, off for projects made before it; never in deathmatch, team or horde), and checkpointRespawn ("normal" or "persistent": what dying alone does in the whole game. "normal", the default, Normal Checkpoints: back to the latest checkpoint with the game as it was then. "persistent", Persistent World Respawn: back to the latest checkpoint, or the start of the map before one, with the world as it is now; enemies defeated stay defeated, doors opened stay open, items taken stay taken and objectives done stay done; health goes back to the start health, weapons, keys and ammo stay as they are; an arena or trap that shut the player in opens and shuts again when they go back in. Co-op always keeps the world; deathmatch, team and horde have no checkpoints. Players can switch it for their own game in the pause menu).',
      ),
    ],
    returns: 'void',
    example: "sfm.setGameSettings({ enemies: { zombie: { health: 40 } }, aim: { mode: 'hold' } })",
    notes:
      'player.startWeapon: the weapon in hand when the game starts (and after a respawn), always carried, e.g. setGameSettings({ player: { startWeapon: "shotgun" } }); null: automatic (the pistol, else the first gun it starts with). ' +
      'Unknown parts throw with the allowed names: enemies are soldier, zombie, demon, skitter, boss, alien, gunner, hound, bloater; weapons are the keys of gameSettings().weapons. A number out of its range (an enemy health of 0, a player speed of 500…) throws naming the range, and nothing changes; what is kept is what the game plays (whole numbers where it uses them). Multiplayer match rules (the game\'s defaults; the host can change them for one match on the setup screen): deathmatch and team { fragLimit (0: no limit), timeLimit (minutes, 0: no limit), respawnTime (s, at least 1.2), spawnProtection (0–3 s, firing ends it), startWith: \'start\' | \'pistol\' | \'all\', powerups, tie: \'sudden\' | \'draw\' }, team { autoBalance, goal: \'kills\' | \'hill\' | \'points\' | \'flag\' (King of the Hill: a team alone in the hill scores a point a second; Domination: each control point a team holds scores a point a second; Capture the Flag: bring the other team\'s flag to your own while yours is at home), hillScore, pointScore (points to win), flagScore (captures to win; 0: no limit for each) }, horde { waves (0: endless), refill: \'none\' | \'ammo\' | \'all\', toughen (% more health each wave), lives (0: unlimited), revive }, coop { revive, scaleEnemies, scaleHealth, scaleCount }. Example: sfm.setGameSettings({ multiplayer: { deathmatch: { fragLimit: 0, timeLimit: 0 } } }) plays until the host ends the match (Esc → End the match).',
  },
  powerUps: {
    group: 'Game settings',
    about:
      "Every power-up: its object type, what it does, and its settings. A timed one lasts its seconds, or (settings.lasts) 'round': until the end of the round (the map; Horde: the wave; deathmatch and team: the match) or 'game': the entire game (it comes along to every later map). Set it with setGameSettings({ powerups: { speed: { lasts: 'game' } } }), or seconds: setGameSettings({ powerups: { speed: { seconds: 15 } } }) (lasts: null goes back to the seconds). A placed one can have its own: setThingProps(id, { lasts: '60' }) ('15', '30', '60', 'round' or 'game').",
    args: [],
    returns: '{ id, type, name, hint, fields, settings }[]',
    example: 'sfm.powerUps().map((p) => p.type)',
  },
  hazards: {
    group: 'Game settings',
    about: 'Floors that hurt: slime, acid and lava, with their texture and damage per second.',
    args: [],
    returns: '{ id, name, texture, damage, … }[]',
    example: 'sfm.hazards()',
  },
  setAllowJump: {
    group: 'Game settings',
    about: 'The "Players can jump" setting for the whole game.',
    args: [arg('on', 'boolean', 'true: players can jump.')],
    returns: 'void',
    example: 'sfm.setAllowJump(true)',
  },
  hud: {
    group: 'Game settings',
    about: "The game's HUD: style, crosshair (style, colour, size), the helpers it shows, the boss bar's look and the end credits.",
    args: [],
    returns:
      '{ style, crosshair, crosshairColor, crosshairSize, hitMarkers, damageMarkers, warnings, compass, minimap, objectives, enemyHealth, collectibles, shake, bossBar, credits }',
    example: 'sfm.hud().style',
  },
  hudStyles: {
    group: 'Game settings',
    about: 'The HUD styles, crosshairs and boss bar looks there are (ids, names, what they look like), and the crosshair size limits.',
    args: [],
    returns: '{ styles, crosshairs, bossBars, crosshairSize }',
    example: 'sfm.hudStyles().styles.map((s) => s.id)',
  },
  setHud: {
    group: 'Game settings',
    about: 'Change the HUD (Game settings → HUD). Only what is given changes. One undo step.',
    args: [
      arg('patch', '{ … }', 'What to change.', {
        fields: [
          opt(
            'style',
            "'standard' | 'boomer' | 'pixel' | 'military' | 'minimal' | 'scifi' | 'horror' | 'fantasy'",
            'The look: the same numbers in different frames, colours and letters.',
          ),
          opt('crosshair', "'dot' | 'cross' | 'circle' | 'none'", 'The crosshair.'),
          opt('crosshairColor', 'string', "Its colour, '#rrggbb'."),
          opt('crosshairSize', 'number', 'Its size, 50 to 200 percent.'),
          opt('hitMarkers', 'boolean', 'A small cross on the crosshair when a shot hits (red when it kills).'),
          opt('damageMarkers', 'boolean', 'Red marks show which way an attack came from.'),
          opt('warnings', 'boolean', 'Low health and low ammunition warnings.'),
          opt('compass', 'boolean', 'A compass strip across the top (with objective markers).'),
          opt('minimap', 'boolean', 'A small round map in the top right corner (what the player has seen), turning with them.'),
          opt('objectives', 'boolean', "The map's objectives on screen, with a marker on the next."),
          opt('enemyHealth', 'boolean', 'A health bar over an enemy the player hits.'),
          opt('collectibles', 'boolean', 'The collectibles counter (artifacts that can be taken).'),
          opt('shake', 'boolean', 'The screen shakes a little when the player is hurt.'),
          opt('bossBar', "'auto' | 'classic' | 'segmented' | 'thin' | 'ornate'", "The boss bar's look ('auto': it follows the style)."),
          opt('credits', 'string', 'End credits rolled when the player finishes the game, one line per line (empty: none). Up to 6000 letters.'),
        ],
      }),
    ],
    returns: 'void',
    example: "sfm.setHud({ style: 'scifi', crosshair: 'cross', crosshairColor: '#7ff6ff', compass: true })",
  },
  audioSettings: {
    group: 'Game settings',
    about:
      'The environmental audio settings (Game settings → Sounds) with the defaults filled in, and what each can be: kinds of place, materials, kinds of sound, qualities and ranges.',
    args: [],
    returns: '{ environment, reverb, spatial, occlusion, footsteps, doors, ambience, quality, sounds, rooms, materials, categories, qualities, limits }',
    example: 'sfm.audioSettings().rooms',
  },
  setAudio: {
    group: 'Game settings',
    about:
      'The environmental audio: reverb, reflections and echoes from each map, walls and doors muffling sounds behind them, direction, footsteps, door sounds, ambience and quality. Only what is given changes; null puts a setting back to its default.',
    args: [
      arg('patch', '{ … }', 'What to change.', {
        fields: [
          opt('environment', 'boolean | null', 'Reverb, reflections and echoes worked out from each map (default true).'),
          opt('reverb', 'number | null', 'Their strength, 0 to 200 percent (default 100).'),
          opt('spatial', 'boolean | null', 'Direction: round corners from the opening, duller from behind, passing sounds change pitch (default true).'),
          opt('occlusion', 'boolean | null', 'Walls, floors and closed doors muffle sounds behind them (default true).'),
          opt('footsteps', 'boolean | null', "The player's footsteps and landings, by what the floor is made of (default true)."),
          opt('doors', 'boolean | null', 'Doors sound as they open and close (default true).'),
          opt('ambience', 'number | null', 'Rain, weather and other ambience, 0 to 200 percent (default 100).'),
          opt('quality', "'low' | 'medium' | 'high' | null", "Fewer reflections and a shorter reverb on 'low' (default 'medium'); players can change it."),
        ],
      }),
    ],
    returns: 'the environmental audio settings now (as audioSettings() without the lists)',
    example: 'sfm.setAudio({ reverb: 150, footsteps: false })',
  },
  setSoundTweak: {
    group: 'Game settings',
    about:
      "How one kind of sound or one sound plays in the environment: its volume, reverb, reach, muffling by walls, direction, pitch variation and stereo width. A weapon's own is in setGameSettings({ weapons: { pistol: { sound: { … } } } }).",
    args: [
      arg(
        'key',
        'string',
        "'cat:' and a kind from audioSettings().categories ('cat:gunshot', 'cat:footstep'…), or a sound id ('pistol', 'step-metal', 'door-open').",
      ),
      arg('tweak', '{ … } | null', 'How it plays; null: as it comes.', {
        fields: [
          opt('volume', 'number', '0 to 200 percent.'),
          opt('reverb', 'number', 'Its reverb, reflections and echoes, 0 to 300 percent.'),
          opt('range', 'number', 'How far it carries, 2 to 96 cells (the game: 24).'),
          opt('occlusion', 'number', 'How much walls muffle it, 0 to 200 percent.'),
          opt('spatial', 'boolean', 'false: plain distance and side, as the game always had.'),
          opt('environment', 'boolean', 'false: no reverb, reflections or echoes.'),
          opt('pitchVar', 'number', 'Random pitch change each time, 0 to 20 percent.'),
          opt('width', 'number', 'How wide its reflections spread, 0 to 100 percent.'),
        ],
      }),
    ],
    returns: 'boolean: true when done.',
    example: "sfm.setSoundTweak('cat:footstep', { volume: 80, reverb: 50 })",
  },
  handLooks: {
    group: 'Game settings',
    about: "The looks the player's hands can have: skins, gloves, sleeves, finishes, size limits, and the current hands.",
    args: [],
    returns: '{ skins, gloves, sleeves, finishes, size, current }',
    example: 'sfm.handLooks().skins.map((s) => s.id)',
  },
  setHands: {
    group: 'Game settings',
    about: "The player's hands in first person. Only what is given changes.",
    args: [
      arg('patch', '{ … }', 'The hands.', {
        fields: [
          opt('skin', 'string', "A skin id from handLooks().skins, or a colour '#rrggbb'."),
          opt('finish', "'skin' | 'metal' | 'matte'", 'How an own colour is shaded.'),
          opt('gloves', 'string', 'A glove id from handLooks().gloves.'),
          opt('sleeve', 'string', "A sleeve id from handLooks().sleeves, or '#rrggbb'."),
          opt('size', 'number', '60 to 140 percent.'),
          opt('left', 'boolean', 'Left-handed.'),
          opt('x', 'number', 'Move right on screen, −60 to 60.'),
          opt('y', 'number', 'Move down on screen, −60 to 60.'),
          opt('sway', 'number', '0 (steady) to 200 percent.'),
        ],
      }),
    ],
    returns: 'HandSettings: the hands now.',
    example: "sfm.setHands({ skin: 'skin7', gloves: 'tactical', sleeve: 'black' })",
  },

  // ------------------------------------------------------------ pictures
  art: {
    group: 'Pictures',
    about: "The project's own pictures (textures and sprites).",
    args: [],
    returns: 'AssetMeta[]',
    example: "sfm.art().filter((a) => a.kind === 'texture').map((a) => a.id)",
  },
  addArt: {
    group: 'Pictures',
    about: 'Make a square pixel-art picture from rows of colours, as a texture or a sprite.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg('kind', "'texture' | 'sprite'", 'A texture for walls and floors, or a sprite for objects and looks.'),
      arg(
        'rows',
        'string[][]',
        "Rows of colours '#rrggbb' ('' is see-through). As many rows as columns, every row the same (16 or 32 is usual; 4096 at most).",
      ),
      opt('category', "'wall' | 'floor' | 'ceiling'", 'For a texture: which library list it shows in.'),
    ],
    returns: 'Promise<string | null>: its id.',
    example: "const id = await sfm.addArt('Moss', 'texture', rows, 'wall')",
    notes: 'Original art only: no pictures from other games or asset sites.',
  },
  addSheet: {
    group: 'Pictures',
    about: 'Add a sprite sheet (a PNG data URL and its frames and animations) to the project.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg('png', 'string', "The picture: 'data:image/png;base64,…'."),
      arg('sheet', '{ … }', '{ frameW, frameH, animations: [{ name, frames, fps, loop }] } (docs/SPRITE_SHEETS.md). frameW and frameH: 4 to 512 pixels.'),
    ],
    returns: 'Promise<string>: its id.',
    notes: 'A picture over 4096 pixels across, or a frame bigger than the picture, throws saying so.',
    example: "const id = await sfm.addSheet('Stomper', png, { frameW: 32, frameH: 48, animations: [{ name: 'idle', frames: [0], fps: 4, loop: true }] })",
  },
  setLook: {
    group: 'Pictures',
    about: 'Use one of your sprites (or sheets) as the look of an enemy, a weapon in hand or an object.',
    args: [
      arg('look', 'string', "What gets the look: 'enemy_<id>', 'hand_<weapon>' or an object type (studio.looks() lists them)."),
      arg('assetId', 'string | null', 'Your sprite id, or null for the built-in look.'),
    ],
    returns: 'void',
    example: "sfm.setLook('enemy_zombie', id)",
  },

  // ------------------------------------------------------------ music and sounds
  sounds: {
    group: 'Music and sounds',
    about: "The project's sounds and music: imported files, and tunes made in the app (they have a recipe and no file).",
    args: [],
    returns: 'AssetMeta[]',
    example: 'sfm.sounds().filter((a) => a.recipe).map((a) => a.name)',
  },
  musicLibrary: {
    group: 'Music and sounds',
    about: 'The built-in tunes (made by the app, nothing recorded): use one as it is, or start your own from it.',
    args: [],
    returns: '{ id, name, genre, mood, energy, description, tags }[]',
    example: "sfm.musicLibrary().filter((t) => t.genre === 'horror').map((t) => t.id)",
  },
  musicStyles: {
    group: 'Music and sounds',
    about: 'The moods and styles makeMusic takes, each with a line on how it sounds.',
    args: [],
    returns: '{ moods: { id, name, description }[], genres: { id, name, description }[] }',
    example: 'sfm.musicStyles().genres.map((g) => g.id)',
  },
  makeMusic: {
    group: 'Music and sounds',
    about: "Make a tune and add it to the project's music (one undo step): from nothing, from a built-in tune, or from one of the project's tunes.",
    args: [
      optsArg('What the tune is like. Anything left out comes from "from", or is chosen for you.', [
        opt('from', 'string', "A built-in tune id (sfm.musicLibrary()) or one of the project's tunes to start from."),
        opt('mood', MOOD_IDS, 'How it feels.', "'tense'"),
        opt('genre', GENRE_IDS, 'Its style (sfm.musicStyles() says how each sounds).', "'horror'"),
        opt('energy', 'number', 'How much is going on, from 0 (sparse) to 100 (everything playing).', '50'),
        opt('tempo', 'number', 'Beats a minute, 40 to 220 (left out: chosen from the mood and style).'),
        opt('seed', 'integer', 'Any whole number: the same seed always makes the same tune (left out: a new one each time).'),
        opt('name', 'string', 'Its name in the project (up to 80 letters).'),
      ]),
    ],
    returns: "string: the tune's id, for setMapMusic or setTitleMusic.",
    example: "sfm.setMapMusic(sfm.makeMusic({ mood: 'dread', genre: 'industrial', energy: 40 }))",
    notes:
      'A tune is a few hundred bytes in the project: the game makes it into sound when the map starts (a moment). In the game it has three layers that follow the action: calm while exploring, tense when enemies are awake, full in a fight; and short stings for secrets, keys, bosses, the exit and death. The same tune twice gives the one already there.',
  },
  musicVariation: {
    group: 'Music and sounds',
    about: "Another tune in the same style as a built-in tune or one of the project's tunes (added like makeMusic).",
    args: [
      arg('from', 'string', "A built-in tune id or one of the project's tunes."),
      opt('n', 'integer', 'Which variation: 1, 2, 3… (each is different; the same n gives the same tune).', '1'),
    ],
    returns: "string: the new tune's id.",
    example: "sfm.musicVariation('hospital-ward', 2)",
  },
  setMapMusic: {
    group: 'Music and sounds',
    about: "The current map's music, played over and over while the map is played.",
    args: [MUSIC_ID],
    returns: 'boolean: true when set (or already so).',
    example: "sfm.setMapMusic('hospital-ward')",
  },
  setTitleMusic: {
    group: 'Music and sounds',
    about: "The title screen's music (in a campaign, the campaign's own title music is used instead when it has one).",
    args: [MUSIC_ID],
    returns: 'boolean: true when set.',
    example: "sfm.setTitleMusic(sfm.makeMusic({ genre: 'menu', mood: 'mysterious' }))",
  },

  // ------------------------------------------------------------ dialogue
  addSpeaker: {
    group: 'Dialogue',
    about: 'Someone who speaks in dialogues: a name, a look and a voice.',
    args: [
      arg('name', 'string', 'Their name.'),
      optsArg('Look and voice.', [
        opt('style', "'box' | 'radio'", "'box': a dialogue box with a portrait; 'radio': an intercom voice, no face.", "'box'"),
        opt('portrait', 'string | null', 'One of your pictures (sfm.art()), shown beside their lines.', 'null'),
        opt('color', 'string', "The colour of their name, '#rrggbb'.", "'#ffcf5a'"),
        opt('speak', 'boolean', "Read their lines aloud with the device's voice.", 'true'),
        opt('voice', 'string', "A device voice name, up to 200 letters ('': the usual one).", "''"),
        opt('pitch', 'number', '0 to 2.', '1'),
        opt('rate', 'number', 'Speed, 0.5 to 2.', '1'),
        opt('radio', 'boolean', 'A gritty radio sound.', 'false'),
      ]),
    ],
    returns: 'string: their id.',
    example: "const control = sfm.addSpeaker('Control', { style: 'radio', radio: true })",
    notes: 'A pitch, rate or colour out of range, or a portrait that is not one of your pictures, throws.',
  },
  speakers: {
    group: 'Dialogue',
    about: 'Every speaker.',
    args: [],
    returns: 'Speaker[]',
    example: 'sfm.speakers().map((s) => s.name)',
  },
  addDialogue: {
    group: 'Dialogue',
    about: 'A new, empty dialogue (add lines with addLine).',
    args: [
      arg('name', 'string', 'Its name.'),
      optsArg('How it plays.', [opt('pause', 'boolean', 'Freeze the game while it plays.', 'true'), opt('skippable', 'boolean', 'Esc skips it.', 'true')]),
    ],
    returns: 'string: its id.',
    example: "const d = sfm.addDialogue('Intercom')",
  },
  addLine: {
    group: 'Dialogue',
    about: 'Add a line to a dialogue.',
    args: [
      arg('dialogueId', 'string', 'The dialogue (its id or name).'),
      arg('text', 'string', 'What is said.'),
      optsArg('Who says it, and what happens.', [
        opt('speaker', 'string | null', 'A speaker id or name (null: a narrator).'),
        opt('audio', 'string | null', 'One of your sounds, played instead of the device voice.'),
        opt('voiced', 'boolean', 'false: never read aloud.'),
        opt(
          'when',
          '{ … } | null',
          "A condition: { if: 'flag', flag } | { if: 'no_flag', flag } | { if: 'key', key } | { if: 'killed', thing } (thing: the id placeThing gave an enemy on one of the project's maps).",
        ),
        opt('set', '{ … } | { flag, on }[]', 'Flags to turn on or off, e.g. { met_guard: true }.'),
        opt('actions', '{ … }[]', "Event actions, e.g. [{ do: 'door', floor, x, y, open: true }]."),
        opt('next', 'string', "'next' (default), 'end' or a line id."),
        opt('after', 'string', 'Put it after this line id instead of at the end.'),
      ]),
    ],
    returns: 'string: the line id.',
    example: "const ask = sfm.addLine(d, 'Want me to open it?', { speaker: control })",
    notes:
      'Anything the game would change when the project is opened again throws: text over 2000 letters, more than 20 flags in set or 20 actions, audio that is not one of your sounds, more than 400 lines in a dialogue.',
  },
  setLine: {
    group: 'Dialogue',
    about: 'Change a line: any of the addLine options, and text.',
    args: [
      arg('dialogueId', 'string', 'The dialogue.'),
      arg('lineId', 'string', 'The line.'),
      arg('patch', '{ … }', 'What to change.', {
        fields: [
          opt('text', 'string', 'What is said.'),
          opt('speaker', 'string | null', 'A speaker id or name.'),
          opt('audio', 'string | null', 'One of your sounds.'),
          opt('voiced', 'boolean', 'false: never read aloud.'),
          opt('when', '{ … } | null', 'A condition.'),
          opt('set', '{ … } | { flag, on }[]', 'Flags to turn on or off.'),
          opt('next', 'string', "'next', 'end' or a line id."),
        ],
      }),
    ],
    returns: 'void',
    example: "sfm.setLine(d, ask, { next: 'end' })",
    notes: 'The same limits as addLine.',
  },
  addChoice: {
    group: 'Dialogue',
    about: 'A choice the player can pick after a line (up to 6 per line).',
    args: [
      arg('dialogueId', 'string', 'The dialogue.'),
      arg('lineId', 'string', 'The line it follows.'),
      arg('text', 'string', 'The choice.'),
      optsArg('Where it leads.', [
        opt('goto', 'string | null', 'The line it leads to (add that line first). null: the dialogue ends.'),
        opt('when', '{ … } | null', 'Show it only when this condition is met.'),
        opt('set', '{ … } | { flag, on }[]', 'Flags to turn on or off when picked.'),
        opt(
          'actions',
          '{ … }[]',
          "Event actions done when it is picked (after its flags), as story.addEvent takes them; [{ do: 'goto', episode }] goes on to another episode.",
        ),
      ]),
    ],
    returns: 'string: the choice id.',
    example: "sfm.addChoice(d, ask, 'Open it', { goto: yes })",
    notes:
      "Text up to 200 letters, up to 20 flags in set and 20 actions; more throws. A choice that goes to another episode or map: { actions: [{ do: 'goto', episode: docks }] } (the dialogue ends there; see story.addEvent for goto).",
  },
  triggerDialogue: {
    group: 'Dialogue',
    about: 'Start a dialogue when something happens on the current map (makes an event).',
    args: [
      arg('dialogueId', 'string', 'The dialogue.'),
      arg(
        'on',
        'string | { … }',
        "'start' | 'finish' | 'all_killed' | { enter: { x, y, w, h } } | { use | pickup | kill | read | artifact: thingId } | { door: { x, y } } | { time: seconds } | { flag: name }.",
      ),
      optsArg('Event options.', [opt('once', 'boolean', 'Only the first time.', 'true'), opt('name', 'string', "The event's name.")]),
    ],
    returns: 'string: the event id.',
    example: 'sfm.triggerDialogue(d, { enter: { x: 12, y: 5, w: 2, h: 8 } })',
    notes: 'A thingId must be an object on this map (sfm.things()); any other throws.',
  },
  dialogues: {
    group: 'Dialogue',
    about: 'Every dialogue, with its lines and their choices.',
    args: [],
    returns: 'Dialogue[]',
    example: 'sfm.dialogues()[0].lines.length',
  },

  // ------------------------------------------------------------ story
  'story.addSequence': {
    group: 'Story (sfm.story)',
    about: 'A story sequence: full-screen slides with text, shown as a map intro or outro, or by an event.',
    args: [
      arg('name', 'string', 'Its name.'),
      opt('slides', '{ … }[]', 'Slides: { title, text, subtext, image, portrait, sound, narration, seconds, fade }.', '[{}]'),
      opt('patch', '{ … }', "More: { advance: 'click' | 'timed' | 'narration', music, narration, speak, voice, rate, skippable }.", '{}'),
    ],
    returns: 'string: its id.',
    example: "const intro = sfm.story.addSequence('Opening', [{ title: 'Night Shift', text: 'The lights went out.' }])",
    notes:
      'Anything the game would change when the project is opened again throws: a name over 80 letters, more than 200 slides, a title over 200 letters, text over 4000, seconds outside 1 to 120, a picture or sound that is not yours, text that is not a string.',
  },
  'story.addDocument': {
    group: 'Story (sfm.story)',
    about: 'A document the player can read: a note, diary, letter, computer message… Show it with a document or terminal object.',
    args: [
      arg('name', 'string', 'Its name in the editor (also its title unless title is given).'),
      opt(
        'patch',
        '{ … }',
        "{ title, text (one page; left out with pages too: one empty page), pages: [{ text, image }] or ['page 1', 'page 2'], kind: 'note' | 'journal' | 'diary' | 'letter' | 'medical' | 'research' | 'classified' | 'audio' | 'newspaper' | 'computer', style, author, date, background, audio }.",
        '{}',
      ),
    ],
    returns: 'string: its id.',
    example:
      "const diary = sfm.story.addDocument('Diary', { kind: 'diary', text: 'Day 14. The door will not open.' })\nsfm.placeThing(9, 8, 'document', { props: { doc: diary } })",
    notes:
      'Page text: "# " starts a heading, **bold**, *italic*, a blank line starts a paragraph. Anything the game would change when the project is opened again throws: a name over 80 letters, a title or author over 120, more than 100 pages, a page over 20000 letters, a picture or sound that is not yours.',
  },
  'story.addEvent': {
    group: 'Story (sfm.story)',
    about: 'An event on the current map: when its trigger happens, its actions run.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg(
        'trigger',
        '{ … } | string',
        "{ kind: 'start' | 'enter' | 'use' | 'door' | 'kill' | 'all_killed' | 'pickup' | 'read' | 'artifact' | 'time' | 'finish' | 'flag', area?, thing?, door?, seconds?, flag? }, or the short forms triggerDialogue takes ('start', { enter: { x, y, w, h } }…).",
      ),
      arg(
        'actions',
        '{ … }[]',
        "[{ do: 'message', text } | { do: 'door', floor, x, y, open } | { do: 'show' | 'hide', thing } | { do: 'sequence' | 'cutscene' | 'document' | 'dialogue', id } | { do: 'sound', sound } | { do: 'music', asset } | { do: 'light', level } (how dark, in %: 0 the map as built, 100 black but for the flashlight and lamps) | { do: 'give', item } | { do: 'flag', flag, on } | { do: 'end' } | { do: 'goto', episode?, level?, transition? }]",
      ),
      opt('once', 'boolean', 'Only the first time.', 'true'),
    ],
    returns: 'string: its id.',
    example:
      "sfm.story.addEvent('Lights out', { kind: 'enter', area: { floor, x: 15, y: 5, w: 2, h: 8 } }, [{ do: 'light', level: 90 }, { do: 'message', text: 'The lights die.' }])",
    notes:
      "An area or door needs the floor id (sfm.floors()[i].id); the short forms fill it in from the floor being edited. Every part a trigger needs must be given (an area with x, y, w and h on the map; seconds from 0 to 3600), and each action takes only its own fields: anything else throws. So does anything the game would change when the project is opened again (a message over 600 letters, a light level over 100, a name over 80 letters, an id of nothing, an object that is not on this map). { do: 'goto' } leaves the map for another episode (episode: its id; it starts at its first map, or at level when that map is in it) or another map (level: a map id), with an optional story sequence in between (transition). The map ends as at its exit; when the episode changes, its ending, then transition, then the new episode's card and intro play. It works in events, cutscene steps, dialogue lines and choices (sfm.addChoice opts.actions, sfm.story.setChoiceActions); in co-op it takes every player, in deathmatch modes it does nothing.",
  },
  'story.addCutscene': {
    group: 'Story (sfm.story)',
    about: 'A cutscene on the current map: camera moves, captions, waits and actions. Start it with an event { do: "cutscene", id }.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg(
        'steps',
        '{ … }[]',
        "[{ do: 'camera', floor, x, y, angle, pitch, seconds } | { do: 'wait', seconds } | { do: 'fade', out, seconds } | { do: 'text', text, seconds } | { do: 'walk', thing, x, y } | any event action]",
      ),
      opt('skippable', 'boolean', 'The player can skip it.', 'true'),
    ],
    returns: 'string: its id.',
    example:
      "const cut = sfm.story.addCutscene('Look back', [{ do: 'camera', floor, x: 20.5, y: 8.5, angle: 180, pitch: 0, seconds: 1 }, { do: 'text', text: 'Something moves.', seconds: 3 }])",
  },
  'story.setMapStory': {
    group: 'Story (sfm.story)',
    about: 'The story sequences shown before (intro) and after (outro) the current map.',
    args: [
      arg('patch', '{ … }', 'What to change.', {
        fields: [opt('intro', 'string | null', 'A sequence id, or null for none.'), opt('outro', 'string | null', 'A sequence id, or null for none.')],
      }),
    ],
    returns: 'void',
    example: 'sfm.story.setMapStory({ intro })',
  },
  'story.objectives': {
    group: 'Story (sfm.story)',
    about: "The current map's objectives in order, and whether they come one after another (chain).",
    args: [],
    returns: '{ chain: boolean, list: { id, text, goal, thing, flag, event, optional, marker }[] }',
    example: 'sfm.story.objectives().list.map((o) => o.text)',
  },
  'story.addObjective': {
    group: 'Story (sfm.story)',
    about: 'An objective on the current map ("Find the red key"), shown on the HUD until it is done; it ticks itself off.',
    args: [
      arg('text', 'string', 'What to do, in a few words (up to 120 letters; a map keeps up to 100 objectives).'),
      opt('goal', "'take' | 'kill' | 'kill_all' | 'reach' | 'read' | 'collect_all' | 'secrets' | 'flag' | 'event' | 'exit'", 'What finishes it.', "'exit'"),
      opt('patch', '{ … }', 'More.', '{}'),
    ],
    returns: 'string: its id.',
    example: "sfm.story.addObjective('Find the red key', 'take', { thing: keyId })",
    notes:
      'take, kill, reach (within 2 cells) and read need thing (an id from sfm.things()); flag needs flag; event needs event (an event id on this map). patch also takes optional (a side objective) and marker (false: no marker). Objectives come one after another unless sfm.story.setObjectiveChain(false).',
  },
  'story.setObjectiveChain': {
    group: 'Story (sfm.story)',
    about: "true: the map's objectives show one after another (the next when the last is done); false: all at once.",
    args: [arg('on', 'boolean', 'One after another.')],
    returns: 'void',
    example: 'sfm.story.setObjectiveChain(false)',
  },
  'story.removeObjective': {
    group: 'Story (sfm.story)',
    about: 'Remove an objective from the current map.',
    args: [arg('id', 'string', 'Its id (from sfm.story.addObjective or sfm.story.objectives()).')],
    returns: 'boolean: false when there is no such objective (sfm.lastError() says so).',
    example: 'sfm.story.removeObjective(id)',
    fails: 'false',
  },
  'story.addEpisode': {
    group: 'Story (sfm.story)',
    about: 'An episode: maps played in order, with a title card.',
    args: [
      arg('name', 'string', 'Its name (up to 80 letters; a project keeps up to 200 episodes).'),
      arg('levels', 'string[]', 'Map ids in play order.'),
      opt('patch', '{ … }', 'More: { description (up to 2000 letters), cover, titleImage, intro, ending, difficulty }.', '{}'),
    ],
    returns: 'string: its id.',
    example: "const ep = sfm.story.addEpisode('Episode 1', sfm.getProject().levels.map((l) => l.id), { description: 'The start.' })",
  },
  'story.copyEpisode': {
    group: 'Story (sfm.story)',
    about: 'Copy an episode, as its Copy button does: copies of its maps and of its own story items, so changing one never changes the other.',
    args: [arg('id', 'string', 'The episode.'), opt('name', 'string', "The copy's name.", "'<name> (copy)'")],
    returns: "string: the copy's id.",
    example: "const two = sfm.story.copyEpisode(ep, 'Episode 2')",
  },
  'story.deleteEpisode': {
    group: 'Story (sfm.story)',
    about:
      'Delete an episode. It leaves its campaigns; "go to" actions that led there lead nowhere (the game goes on to the next map; the checker says so); its own story items are shared again. Its maps stay.',
    args: [arg('id', 'string', 'The episode.')],
    returns: 'void',
    example: 'sfm.story.deleteEpisode(ep)',
  },
  'story.setScope': {
    group: 'Story (sfm.story)',
    about:
      'Where a dialogue, document or story sequence plays: one episode only (in the others it does not start, and the checker warns where it is still used), or every episode.',
    args: [arg('id', 'string', 'The dialogue, document or story sequence.'), arg('episode', 'string | null', 'The episode; null for every episode.')],
    returns: 'void',
    example: 'sfm.story.setScope(talk, ep2)',
  },
  'story.moveEvent': {
    group: 'Story (sfm.story)',
    about: "Move an event of the current map to another map (or copy it), as the event's ⋯ menu in the Story tab does.",
    args: [
      arg('eventId', 'string', 'An event of the current map.'),
      arg('levelId', 'string', 'Another map.'),
      opt('copy', 'boolean', 'Copy it instead (the event stays here too).', 'false'),
    ],
    returns: '{ id, lost }: the event on the other map, and what it referred to that the other map does not have (left empty there), in plain words.',
    example: "sfm.story.moveEvent(ev, lab, true).lost // ['the object it shows (shotgun)']",
  },
  'story.addCampaign': {
    group: 'Story (sfm.story)',
    about: 'A campaign: episodes played in order, with its own title screen.',
    args: [
      arg('name', 'string', 'Its name (up to 80 letters; a project keeps up to 100 campaigns).'),
      arg('episodes', 'string[]', 'Episode ids in play order.'),
      opt(
        'patch',
        '{ … }',
        'More: { description (up to 2000 letters), cover, titleImage, titleMusic, intro, ending, difficulty, carryMaps, carryEpisodes, titleCards, stats, preview, transitionMusic }.',
        '{}',
      ),
    ],
    returns: 'string: its id.',
    example: "sfm.story.addCampaign('Relay Station', [ep], { description: 'A short story.' })",
  },
  'story.setChoiceActions': {
    group: 'Story (sfm.story)',
    about: "What a dialogue choice does when it is picked (its actions, replaced): e.g. go on to another episode with { do: 'goto', episode }.",
    args: [
      arg('dialogueId', 'string', 'The dialogue.'),
      arg('choiceId', 'string', 'The choice (the id sfm.addChoice returned).'),
      arg('actions', '{ … }[]', 'Event actions, as story.addEvent takes them; [] for none.'),
    ],
    returns: 'void',
    example: "const docks = sfm.addChoice(d, ask, 'Go to the docks')\nsfm.story.setChoiceActions(d, docks, [{ do: 'goto', episode: ep }])",
    notes:
      "A goto needs episode (an episode id) or level (a map id), or both when that map is in that episode; transition is an optional story sequence shown in between. Ids that are not there throw, with the nearest ones (or the id, when a name was given). Leave the choice's goto (a line) out, so the dialogue ends there and the map is left.",
  },

  // ------------------------------------------------------------ editor view
  getView: {
    group: 'Editor view',
    about: "The map view: pixels per cell and where the map's corner is on the canvas (for tools that must click).",
    args: [],
    returns: '{ zoom, x, y }',
    example: 'sfm.getView().zoom',
  },
  setView: {
    group: 'Editor view',
    about: 'Move or zoom the map view.',
    args: [
      arg('view', '{ … }', 'Any of zoom, x, y.', {
        fields: [
          opt('zoom', 'number', 'Pixels per cell (3 to 96).'),
          opt('x', 'number', "Screen x of the map's corner."),
          opt('y', 'number', "Screen y of the map's corner."),
        ],
      }),
    ],
    returns: 'void',
    example: 'sfm.setView({ zoom: 24 })',
  },
  setTool: {
    group: 'Editor view',
    about: "Pick the editor's tool, as clicking it in the toolbar does.",
    args: [
      arg(
        'tool',
        "'select' | 'hand' | 'wall' | 'floor' | 'ceiling' | 'erase' | 'room' | 'corridor' | 'fill' | 'door' | 'window' | 'stairs' | 'start' | 'exit' | 'thing' | 'pick'",
        'The tool.',
      ),
    ],
    returns: 'void',
    example: "sfm.setTool('select')",
  },
  'view.mode': {
    group: 'Editor view',
    about: "Which view is showing: 'map' (the map), 'split' (the map with the 3D view beside it) or '3d' (the 3D view alone).",
    args: [],
    returns: "'map' | 'split' | '3d'",
    example: 'sfm.view.mode()',
  },
  'view.setMode': {
    group: 'Editor view',
    about: 'Show the map, the map with the 3D view beside it, or the 3D view alone, as the Map, Map + 3D and 3D buttons do. Kept in this browser, never in the project.',
    args: [arg('mode', "'map' | 'split' | '3d'", 'The view.')],
    returns: 'void',
    example: "sfm.view.setMode('split')",
    notes: "Turning the 3D view off lets its graphics context go. While a playtest runs it rests, and comes back after.",
  },
  'view.camera': {
    group: 'Editor view',
    about: "The 3D view's camera on the map being edited: x and y in cells, z the eye's height in height steps (8 a wall), yaw and pitch in degrees.",
    args: [],
    returns: '{ x, y, z, yaw, pitch } | null (no map open)',
    example: 'sfm.view.camera().yaw',
    notes: 'yaw 0 looks east (+x), 90 south (+y); pitch is up (+) or down (−). The first time, it is high over the middle of the map, looking down (as sfm.view.reset() puts it).',
  },
  'view.setCamera': {
    group: 'Editor view',
    about: "Move or turn the 3D view's camera. Anything left out stays as it is.",
    args: [
      arg('camera', '{ … }', 'Any of x, y, z, yaw, pitch.', {
        fields: [
          opt('x', 'number', 'Cell column (up to 4 cells off the map is allowed).'),
          opt('y', 'number', 'Cell row.'),
          opt('z', 'number', "Eye height in height steps: a floor's height plus 5 stands there. Never under the lowest floor (1 step over it at least)."),
          opt('yaw', 'number', 'Degrees: 0 east, 90 south, 180 west, 270 north.'),
          opt('pitch', 'number', 'Degrees, up (+) or down (−), at most 85 either way.'),
        ],
      }),
    ],
    returns: '{ x, y, z, yaw, pitch }: where it is now (kept over the map and out of the ground)',
    example: 'sfm.view.setCamera({ x: 10.5, y: 6.5, z: 5, yaw: 90, pitch: -10 })',
  },
  'view.screenPoint': {
    group: 'Editor view',
    about: 'Where a map spot shows in the 3D view, in page coordinates (for clicking it), or null when it is off the picture, behind the camera or the 3D view is off.',
    args: [
      arg('x', 'number', 'Cell column (3.5 is the middle of column 3).'),
      arg('y', 'number', 'Cell row.'),
      opt('z', 'number', "Height in height steps (a floor's height for a spot on it).", 'the ground floor under it'),
    ],
    returns: '{ x, y } | null',
    example: 'sfm.view.screenPoint(10.5, 6.5, 0)',
  },
  'view.reset': {
    group: 'Editor view',
    about: "Reset view: put the 3D view's camera high over the middle of what is built (the map's middle on an empty map), looking down on it, as the Reset view button and the R key over the 3D view do.",
    args: [],
    returns: '{ x, y, z, yaw, pitch }: where it is now',
    example: 'sfm.view.reset()',
  },
  'view.sample': {
    group: 'Editor view',
    about: "Read the 3D view's last picture: average brightness, how much of it is not black, the colour at its centre, how many times it was built and drawn, and how long the last build took (ms).",
    args: [],
    returns: '{ brightness, coverage, center: [r, g, b], builds, frames, buildMs } | null (the 3D view is off)',
    example: "sfm.view.setMode('split')\nsfm.view.sample().coverage",
    notes: 'The picture is built again about 200 ms after the map changes (longer on a big map), and drawn only when something changed.',
  },

  // ------------------------------------------------------------ play
  'play.start': {
    group: 'Play-testing (sfm.play)',
    about: 'Play the current map, as the Play button does, but straight into the map. Resolves once the game is running.',
    args: [opt('timeoutMs', 'number', 'How long to wait.', '10000')],
    returns: 'Promise<boolean>: false if it cannot start (the map is not ready, or it took too long); sfm.lastError() says why.',
    example: 'await sfm.play.start(); sfm.play.holdTime(true)',
    notes:
      "At the map's end the game goes on as players get it: through the campaign the map is in (else its episode), with episode endings, cards and intros, else every map in order. On the first map of an episode the Play button shows the episode's title card and intro first; sfm.play.start() does not (sfm.play.startGame() plays the whole game from its title screen). To play this map only, sfm.play.startGame('map:<id>').",
    fails: 'false',
  },
  'play.startGame': {
    group: 'Play-testing (sfm.play)',
    about: 'Play the whole game from its title screen. Resolves when the title screen shows.',
    args: [
      opt('target', 'string', "'maps', 'map:<id>', 'episode:<id>' or 'campaign:<id>'.", "'maps'"),
      opt('timeoutMs', 'number', 'How long to wait.', '10000'),
    ],
    returns: 'Promise<boolean>: false if it cannot start (a game is already running, a map is not ready, or it took too long); sfm.lastError() says why.',
    example: "await sfm.play.startGame('campaign:' + camp)",
    fails: 'false',
  },
  'play.fromTitle': {
    group: 'Play-testing (sfm.play)',
    about: "Play the game as players get it, from its title screen (the toolbar's Play from Title Screen): Campaign, Co-op, Horde, Multiplayer and Join a Game, each when the game has maps for it. Resolves when the title screen shows.",
    args: [opt('timeoutMs', 'number', 'How long to wait.', '10000')],
    returns: 'Promise<boolean>: false if it cannot start; sfm.lastError() says why.',
    example: 'await sfm.play.fromTitle()',
    fails: 'false',
  },
  'play.testMultiplayer': {
    group: 'Play-testing (sfm.play)',
    about: "Test Multiplayer (the toolbar's button): the multiplayer setup with this map, a mode and bots chosen, as the exported game runs it. Resolves when the setup shows; its Start button starts the match.",
    args: [
      optsArg('What to test.', [
        opt('mapId', 'string', 'The map (default: the current map).'),
        opt('mode', "'coop' | 'deathmatch' | 'team' | 'horde'", 'The mode (default: one the map is for: Horde, Deathmatch, Team, then Co-op).'),
        opt('bots', 'integer', 'Computer players (no more than the mode takes).', '3'),
      ]),
      opt('timeoutMs', 'number', 'How long to wait.', '10000'),
    ],
    returns: 'Promise<boolean>: false if it cannot start; sfm.lastError() says why.',
    example: "await sfm.play.testMultiplayer({ mode: 'horde', bots: 2 })",
    fails: 'false',
  },
  'play.splitScreen': {
    group: 'Play-testing (sfm.play)',
    about:
      'Split-screen on a map: its setup screen, where up to 3 controllers join player 1 (keyboard and mouse) with A, and Start (or the Start button) starts. Co-op by default (any map); a versus mode needs a map made for it. Resolves when the setup shows.',
    args: [
      optsArg('What to play.', [
        opt('mapId', 'string', 'The map (default: the current map).'),
        opt('mode', "'coop' | 'deathmatch' | 'team' | 'horde'", 'The mode.', "'coop'"),
      ]),
      opt('timeoutMs', 'number', 'How long to wait.', '10000'),
    ],
    returns: 'Promise<boolean>: false if it cannot start; sfm.lastError() says why.',
    example: "await sfm.play.splitScreen({ mode: 'coop' })",
    fails: 'false',
  },
  'play.split': {
    group: 'Play-testing (sfm.play)',
    about:
      "Split-screen: each player's game state (as sfm.play.state() gives it, with `player` 1 to 4, and `match` as sfm.play.match() gives it for that player's game), player 1 first. Empty when no split screen is being played.",
    args: [],
    returns: '(GameState & { player: number; match: MatchInfo | null })[]',
    example: 'sfm.play.split().map((p) => p.health)',
  },
  'play.stop': {
    group: 'Play-testing (sfm.play)',
    about: 'Stop playing and go back to the editor.',
    args: [],
    returns: 'void',
    example: 'sfm.play.stop()',
  },
  'play.restart': {
    group: 'Play-testing (sfm.play)',
    about: 'Start the map again from the beginning.',
    args: [],
    returns: 'GameState',
    example: 'sfm.play.restart().health',
  },
  'play.setDifficulty': {
    group: 'Play-testing (sfm.play)',
    about: 'Restart the playtest on another difficulty. Resolves once the new game is running.',
    args: [arg('d', "'easy' | 'medium' | 'hard' | 'insane'", 'The difficulty.'), opt('timeoutMs', 'number', 'How long to wait.', '10000')],
    returns: 'Promise<boolean>',
    example: "await sfm.play.setDifficulty('hard')",
  },
  'play.state': {
    group: 'Play-testing (sfm.play)',
    about:
      'Everything about the running game: position, health, weapons, enemies, doors, lifts, water, finished…, and checkpoint (the number of the checkpoint reached, 0: none) with checkpoints (id, n, x, y, floor and lit for each).',
    args: [],
    returns: 'GameState | null (null: not playing)',
    example: 'const s = sfm.play.state(); s.health; s.enemies.filter((e) => e.health > 0).length; s.finished',
  },
  'play.aimAssist': {
    group: 'Play-testing (sfm.play)',
    about:
      'The enemy controller aim assist would help with now: one in front, in sight and near enough that counts as an enemy (null: none). It says what the game sees, whether or not the game or the player has aim assist on (Game settings → Aiming).',
    args: [],
    returns: '{ id, q } | null: the id of the enemy and how far off its middle the crosshair is (0 on it, 1 at the edge of the help)',
    example: 'sfm.play.face(0); sfm.play.aimAssist()',
  },
  'play.hear': {
    group: 'Play-testing (sfm.play)',
    about:
      'How a sound at a place would reach the player now (environmental audio): its level, how muffled it is by walls, doors and floors, and the way it came. Null before the sound has started (after the first click or key).',
    args: [
      arg('x', 'number', 'Map x (cells).'),
      arg('y', 'number', 'Map y (cells).'),
      opt('z', 'number', 'Its height in height steps (8 a storey); missing: chest high on the floor there nearest the player.'),
    ],
    returns:
      "{ vol, occlusion, lowpass, via, path } | null: vol 0 … 1, occlusion 0 (clear) … 1, lowpass in Hz, via 'direct' | 'opening' | 'door' | 'wall' | 'floor', path in cells",
    example: 'sfm.play.hear(12.5, 6.5).via',
  },
  'play.acoustics': {
    group: 'Play-testing (sfm.play)',
    about:
      'The place the player is in as the environmental audio hears it: its kind (small-room, corridor, warehouse, outdoor…), reverb time, reflections and echoes, and the last sounds placed with their muffling. Null before the sound has started.',
    args: [],
    returns: '{ on, room, outdoor, material, rt60, wetDb, early, echoes, size, quality, last, … } | null',
    example: 'sfm.play.acoustics()?.room',
  },
  'play.setAudioPrefs': {
    group: 'Play-testing (sfm.play)',
    about: "The player's own environmental audio choices in the running game, as Options → Sound sets them.",
    args: [
      arg('prefs', '{ … }', 'What to change.', {
        fields: [
          opt('reverb', 'number', 'Reverb, reflections and echoes, 0 to 1.5 (1: as the game has them).'),
          opt('spatial', 'boolean', '3D sound: direction round corners, duller from behind, passing sounds change pitch.'),
          opt('quality', "'auto' | 'low' | 'medium' | 'high'", "The audio quality ('auto': the game's)."),
          opt('ambience', 'number', 'Rain, weather and other ambience, 0 to 1.5.'),
        ],
      }),
    ],
    returns: 'boolean: true when done.',
    example: "sfm.play.setAudioPrefs({ reverb: 0.5, quality: 'low' })",
  },
  'play.holdTime': {
    group: 'Play-testing (sfm.play)',
    about: 'Stop game time running by itself, so only simulate() and fire() move it: tests give the same result on any computer.',
    args: [opt('on', 'boolean', 'false lets time run again.', 'true')],
    returns: 'void',
    example: 'sfm.play.holdTime(true)',
  },
  'play.simulate': {
    group: 'Play-testing (sfm.play)',
    about: 'Hold controls for some seconds of game time (runs at once), then draw a frame.',
    args: [
      arg(
        'controls',
        '{ … }',
        'Held: forward, strafe, turn (−1 to 1), pitch (look down −1 / up 1), run, fire, aim (booleans), rise (swim up 1 / down −1). Pressed once: use, jump, reload, weapon (an id), cycle (1 or −1), lookX, lookY.',
      ),
      arg('seconds', 'number', 'How long, 0 to 600.'),
    ],
    returns: 'GameState',
    example: 'sfm.play.simulate({ forward: 1, run: true }, 1.5)',
  },
  'play.face': {
    group: 'Play-testing (sfm.play)',
    about: 'Turn to face a compass angle.',
    args: [
      arg('angle', 'number', '0 east, 90 south, 180 west, 270 north.'),
      opt('pitch', 'number', 'Look up (+) or down (−), in radians: −1.15 to 1.15 (as far as the mouse goes; more is kept to that).', '0'),
    ],
    returns: 'GameState',
    example: 'sfm.play.face(0)',
  },
  'play.teleport': {
    group: 'Play-testing (sfm.play)',
    about:
      'Move the player (map units: the centre of cell 3, 4 is 3.5, 4.5). A testing tool: it puts the player exactly there, without the spawn safety check every real spawn, respawn and teleporter gets, so a test can stand anywhere on purpose.',
    args: [arg('x', 'number', 'Map x.'), arg('y', 'number', 'Map y.'), opt('floor', 'integer', "The floor's number from 0.", '0')],
    returns: 'GameState',
    example: 'sfm.play.teleport(9.5, 6.5)',
  },
  'play.use': {
    group: 'Play-testing (sfm.play)',
    about: 'Press E once (doors, switches, buttons, people) and let time pass.',
    args: [opt('seconds', 'number', 'How long to let pass, 0 to 600.', '0.05')],
    returns: 'GameState',
    example: 'sfm.play.use(1)',
  },
  'play.fire': {
    group: 'Play-testing (sfm.play)',
    about: 'Hold fire for some seconds (with any other controls), then draw a frame.',
    args: [opt('seconds', 'number', 'How long, 0 to 600.', '0.05'), opt('controls', '{ … }', 'Other controls held at the same time.', '{}')],
    returns: 'GameState',
    example: 'sfm.play.fire(0.5)',
  },
  'play.drawAndRelease': {
    group: 'Play-testing (sfm.play)',
    about: 'Draw a bow for some seconds, then let go (it shoots). Other weapons just fire for that long.',
    args: [arg('seconds', 'number', 'How long to draw, 0 to 600.'), opt('controls', '{ … }', 'Other controls held at the same time.', '{}')],
    returns: 'GameState',
    example: 'sfm.play.drawAndRelease(1.2)',
  },
  'play.slot': {
    group: 'Play-testing (sfm.play)',
    about: 'Press a number key: 1 to 9, or 10 for 0. Pressing it again picks the next weapon in that slot.',
    args: [arg('n', 'integer', '1 to 10.')],
    returns: 'GameState',
    example: 'sfm.play.slot(3)',
  },
  'play.flashlight': {
    group: 'Play-testing (sfm.play)',
    about: 'Turn the flashlight on or off (like F). Does nothing when the game has no flashlight.',
    args: [],
    returns: 'GameState',
    example: 'sfm.play.flashlight().torch.on',
  },
  'play.give': {
    group: 'Play-testing (sfm.play)',
    about: 'Give the player a weapon (a test helper).',
    args: [arg('weapon', 'string', "A weapon id: one of the game's own, e.g. 'shotgun', or from the weapon library (sfm.weapons()), e.g. 'compact_pistol'.")],
    returns: 'GameState',
    example: "sfm.play.give('shotgun')",
    notes: 'A weapon library weapon a map never places loads its pictures when given: wait until state().picturesLoading is 0 before checking what is drawn.',
  },
  'play.setCondition': {
    group: 'Play-testing (sfm.play)',
    about: "Set the player's health (and armor).",
    args: [arg('health', 'number', 'Health.'), opt('armor', 'number', 'Armor.')],
    returns: 'GameState',
    example: 'sfm.play.setCondition(100, 50)',
  },
  'play.damage': {
    group: 'Play-testing (sfm.play)',
    about: 'Hurt the player.',
    args: [arg('amount', 'number', 'How much.')],
    returns: 'GameState',
    example: 'sfm.play.damage(30)',
  },
  'play.setReserve': {
    group: 'Play-testing (sfm.play)',
    about: 'Set how much spare ammunition of one kind the player has.',
    args: [
      arg(
        'ammo',
        "'bullets' | 'shells' | 'rockets' | 'heavy' | 'grenades' | 'cells' | 'arrows' | 'bolts' | 'rocks' | 'javelins' | 'stars' | 'darts' | 'blowdarts' | 'harpoons'",
        'The kind (the last six: what thrown weapons from the weapon library use).',
      ),
      arg('n', 'number', 'How many.'),
    ],
    returns: 'GameState',
    example: "sfm.play.setReserve('shells', 20)",
  },
  'play.wakeAll': {
    group: 'Play-testing (sfm.play)',
    about: 'Every enemy notices the player at once.',
    args: [],
    returns: 'GameState',
    example: 'sfm.play.wakeAll()',
  },
  'play.moveEnemy': {
    group: 'Play-testing (sfm.play)',
    about: 'Move an enemy (map units).',
    args: [
      arg('id', 'string', 'The enemy id (play.state().enemies[i].id).'),
      arg('x', 'number', 'Map x.'),
      arg('y', 'number', 'Map y.'),
      opt('floor', 'integer', 'Floor number from 0.', '0'),
    ],
    returns: 'GameState',
    example: 'sfm.play.moveEnemy(sfm.play.state().enemies[0].id, 8.5, 6.5)',
  },
  'play.navDistance': {
    group: 'Play-testing (sfm.play)',
    about: 'How many steps an enemy at x, y, z would walk to reach the player (−1: no way there).',
    args: [arg('x', 'number', 'Map x.'), arg('y', 'number', 'Map y.'), opt('z', 'number', 'Height.', '0')],
    returns: 'number',
    example: 'sfm.play.navDistance(20.5, 8.5)',
  },
  'play.automap': {
    group: 'Play-testing (sfm.play)',
    about: "What the automap (Tab) shows: the player's floor, seen cells, doors, lifts, exits, teleporters.",
    args: [],
    returns: '{ floor, seen: number[], … }',
    example: 'sfm.play.automap().seen.length',
  },
  'play.quickSave': {
    group: 'Play-testing (sfm.play)',
    about: 'Quick save (like F5).',
    args: [],
    returns: 'boolean: false when it cannot save now (dead, finished, in a cutscene); sfm.lastError() says why.',
    example: 'sfm.play.quickSave()',
    fails: 'false',
  },
  'play.quickLoad': {
    group: 'Play-testing (sfm.play)',
    about: 'Go back to the last quick save (like F9).',
    args: [],
    returns: 'GameState | null (null: no quick save, or it was made on another map; sfm.lastError() says why)',
    example: 'sfm.play.quickLoad()',
    fails: 'null',
  },
  'play.playCutscene': {
    group: 'Play-testing (sfm.play)',
    about: "Play one of the map's cutscenes now.",
    args: [arg('id', 'string', 'The cutscene id.')],
    returns: 'boolean: true when it plays (or waits for the one playing), false when the running map has no such cutscene; sfm.lastError() says why.',
    example: 'sfm.play.playCutscene(cut)',
    fails: 'false',
  },
  'play.skipCutscene': {
    group: 'Play-testing (sfm.play)',
    about: 'Skip the cutscene playing now (like Esc).',
    args: [],
    returns: 'void',
    example: 'sfm.play.skipCutscene()',
  },
  'play.dialogue': {
    group: 'Play-testing (sfm.play)',
    about: 'The dialogue line on screen, with its speaker and choices.',
    args: [],
    returns: '{ id, name, line, speaker, choices, holds } | null',
    example: 'sfm.play.dialogue()?.line.text',
  },
  'play.talk': {
    group: 'Play-testing (sfm.play)',
    about: 'Start a dialogue now.',
    args: [arg('dialogueId', 'string', 'The dialogue.')],
    returns:
      'boolean: true when it starts (or waits for the one on screen), false when the game has no such dialogue or cannot show one here; sfm.lastError() says why.',
    example: 'sfm.play.talk(d)',
    fails: 'false',
  },
  'play.dialogueNext': {
    group: 'Play-testing (sfm.play)',
    about: 'Go on to the next line (as Space does).',
    args: [],
    returns: 'void',
    example: 'sfm.play.dialogueNext()',
  },
  'play.choose': {
    group: 'Play-testing (sfm.play)',
    about: 'Pick a choice of the line on screen.',
    args: [arg('i', 'integer', 'The choice, from 0.')],
    returns: 'boolean: true when picked, false when no line with that choice is on screen; sfm.lastError() says why.',
    example: 'sfm.play.choose(0)',
    fails: 'false',
  },
  'play.said': {
    group: 'Play-testing (sfm.play)',
    about: 'The dialogue lines said on this map, in order.',
    args: [],
    returns: '{ … }[]',
    example: 'sfm.play.said().length',
  },
  'play.voices': {
    group: 'Play-testing (sfm.play)',
    about: 'What was read aloud or played as voices so far (the last 200).',
    args: [],
    returns: '{ kind, text, voice, pitch, rate, radio }[]',
    example: 'sfm.play.voices()',
  },
  'play.match': {
    group: 'Play-testing (sfm.play)',
    about: 'A multiplayer game: the mode, the match (scores, clock, wave) and everyone in it.',
    args: [],
    returns: '{ mode, fighters, … } | null',
    example: 'sfm.play.match()',
  },
  'play.respawn': {
    group: 'Play-testing (sfm.play)',
    about: 'Come back after dying in a multiplayer game (when the wait is over).',
    args: [],
    returns: 'boolean: true when back, false when not in a multiplayer game, not dead or the wait is not over; sfm.lastError() says why.',
    example: 'sfm.play.respawn()',
    fails: 'false',
  },
  // --- NET builder (spec §7)
  'play.players': {
    group: 'Play-testing (sfm.play)',
    about: 'Everyone in the online game (or bots game) of the open Multiplayer menu, as the in-game menu lists them.',
    args: [],
    returns: '{ slot, name, host, bot, me, team, ping, status }[]: ping in milliseconds (null: not measured yet); status: "joining…", "not answering", … or null. Empty when no Multiplayer menu is open.',
    example: 'sfm.play.players()',
  },
  'play.invite': {
    group: 'Play-testing (sfm.play)',
    about: 'Host of an online game (in the lobby or mid-map): make a fresh invite code, like Invite a player. The code before it (not used yet) stops working; players already in stay.',
    args: [],
    returns: 'Promise<string | null>: the invite code (SFM1-I-…), null when not the host or it could not be made; sfm.lastError() says why.',
    example: 'const code = await sfm.play.invite()',
    notes: 'The other player pastes it with sfm.play.join(code) (or Join a game) and sends back the reply code. An invite can be used for 30 minutes.',
    fails: 'null',
  },
  'play.acceptReply': {
    group: 'Play-testing (sfm.play)',
    about: 'Host: paste the reply code to the newest invite. The player joins the lobby, or the map being played (near the host in co-op, at a free start otherwise).',
    args: [arg('reply', 'string', 'The reply code (SFM1-R-…) the other player sent back.')],
    returns: 'Promise<boolean>: true once connected; false when not the host, the code is not a reply to this invite, or the connection failed; sfm.lastError() says why in plain words.',
    example: 'await sfm.play.acceptReply(reply)',
    fails: 'false',
  },
  'play.kick': {
    group: 'Play-testing (sfm.play)',
    about: 'Host: kick a player (they are told the host removed them) or take a bot out, by slot. The in-game menu asks first; this does not.',
    args: [arg('slot', 'integer', 'The slot, from sfm.play.players().')],
    returns: 'boolean: false when not the host, slot 0 (the host) or nobody in that slot; sfm.lastError() says why.',
    example: 'sfm.play.kick(1)',
    fails: 'false',
  },
  'play.join': {
    group: 'Play-testing (sfm.play)',
    about: 'Join a game: paste the host’s invite code (the Multiplayer menu must be open, not in a game). Resolves with the reply code for the host.',
    args: [arg('invite', 'string', 'The invite code (SFM1-I-…) from the host.')],
    returns: 'Promise<string | null>: the reply code (SFM1-R-…); null when the invite is not one, has expired, or no Multiplayer menu is open; sfm.lastError() says why.',
    example: 'const reply = await sfm.play.join(code)',
    notes: 'Once the host pastes the reply, this player is in their lobby, or straight in the map when the host is playing.',
    fails: 'null',
  },
  'play.hurtFighter': {
    group: 'Play-testing (sfm.play)',
    about: 'Hurt a bot (or this computer’s player) in a multiplayer game this computer runs: to try down, not out (co-op and horde), where a team mate can revive them.',
    args: [arg('slot', 'integer', 'The slot (sfm.play.match().fighters).'), arg('amount', 'number', 'Damage (armour takes a third, as for players).'), opt('by', 'integer', 'The slot of the fighter who did it, so a kill scores for them (to try play to score and sudden death).')],
    returns: 'boolean: false when not in a multiplayer game, nobody is in that slot, it is a player at another computer, or they are already down; sfm.lastError() says why.',
    example: 'sfm.play.hurtFighter(1, 1000)',
    fails: 'false',
  },
  // --- end NET builder
  'play.setRain': {
    group: 'Play-testing (sfm.play)',
    about: 'Turn rain on or off in the running game (not the map setting: see setEnvironment).',
    args: [arg('on', 'boolean', 'Rain or not.')],
    returns: 'void',
    example: 'sfm.play.setRain(true)',
  },
  'play.setWeather': {
    group: 'Play-testing (sfm.play)',
    about: 'Change the weather in the running game (not the map setting: see setWeather).',
    args: [arg('kind', 'string', 'An id from sfm.weatherKinds().'), opt('strength', 'number', '0 to 100.', '50')],
    returns: 'GameState: fx.weather says what is falling, the wind, lightning strikes so far.',
    example: "sfm.play.setWeather('storm', 80)",
  },
  'play.effect': {
    group: 'Play-testing (sfm.play)',
    about:
      "Make an effect at a map position in the running game: 'sparks', 'dust', 'splinter', 'dirt', 'glass', 'smoke', 'blast', 'explosion', 'blood', 'ichor', 'heal', 'sparkle', 'ghost', 'curse', 'holy'…",
    args: [
      arg('kind', 'string', "An effect kind (as in the game state's fx.kinds), or 'explosion' (a fireball with debris and smoke)."),
      arg('x', 'number', 'Map x (cells, may be fractional).'),
      arg('y', 'number', 'Map y.'),
      opt('height', 'number', 'Height above the floor there, in height steps (8 = one wall).', '3'),
    ],
    returns: 'boolean: true (an unknown kind is an error).',
    example: "sfm.play.effect('explosion', 6.5, 4.5)",
  },
  'play.fear': {
    group: 'Play-testing (sfm.play)',
    about: 'The fear screen effect: a dark red edge that swells with a slow heartbeat and a wavering picture. Never a bright or fast flash.',
    args: [opt('seconds', 'number', 'How long.', '3'), opt('strength', 'number', '0 to 1 (above 0.5 adds a little grain).', '1')],
    returns: 'GameState: fx.fear is the seconds left.',
    example: 'sfm.play.fear(4, 0.8)',
  },
  'play.setPreset': {
    group: 'Play-testing (sfm.play)',
    about: 'The picture style of the running game.',
    args: [arg('preset', "'dos' | 'enhanced' | 'hires'", 'The style.')],
    returns: 'void',
    example: "sfm.play.setPreset('dos')",
  },
  'play.addSprite': {
    group: 'Play-testing (sfm.play)',
    about: 'Put a test sprite in the running game (for picture tests).',
    args: [arg('x', 'number', 'Map x.'), arg('y', 'number', 'Map y.'), opt('floor', 'integer', 'Floor number from 0.', '0')],
    returns: 'void',
    example: 'sfm.play.addSprite(8.5, 6.5)',
  },
  'play.sample': {
    group: 'Play-testing (sfm.play)',
    about: 'Brightness and coverage of the last picture drawn (for picture tests).',
    args: [],
    returns: '{ … }',
    example: 'sfm.play.sample()',
  },
  'play.limitGpu': {
    group: 'Play-testing (sfm.play)',
    about:
      'For tests: pretend the graphics card holds at most this many pictures in one texture array (every card holds 256, most 2048), from the next play start. The game then spreads the pictures over more arrays (up to 14), creatures first, and shrinks big props before leaving anything out.',
    args: [arg('limits', '{ layers: number | null }', 'layers: the most in one array; null: as the card says.')],
    returns: 'void',
    example: 'sfm.play.limitGpu({ layers: 256 })',
  },
  'play.gpu': {
    group: 'Play-testing (sfm.play)',
    about:
      "How the running game's pictures sit on the graphics card: the layer limit, the layers in each texture array, the bigger pictures (and their size) and any shrunk to fit, big prop views drawn as one smaller picture to fit (merged), any left out, whether the card is being reset (lost), and whether the picture could not be made again after a reset (failed).",
    args: [],
    returns: '{ limit, arrays, big, bigSize, shrunk, merged, dropped, lost, failed }',
    example: 'sfm.play.gpu()',
  },

  // ------------------------------------------------------------ shell
  'shell.screen': {
    group: 'Title screens (sfm.shell)',
    about: "What the game's own screens show while playing from the title screen.",
    args: [],
    returns: "'title' | 'campaigns' (Campaign Select) | 'multiplayer' | 'sequence' | 'card' | 'play' | 'episode-done' | 'the-end' | null",
    example: 'sfm.shell.screen()',
  },
  'shell.skipStory': {
    group: 'Title screens (sfm.shell)',
    about: 'Close a story screen, document or artifact view (as if the player clicked on).',
    args: [],
    returns: 'boolean: false when nothing is showing to skip (sfm.lastError() says why)',
    example: 'sfm.shell.skipStory()',
    fails: 'false',
  },
  'shell.position': {
    group: 'Title screens (sfm.shell)',
    about: 'Where in the game the player is: episode and map.',
    args: [],
    returns: '{ episode, level, levelId } | null',
    example: 'sfm.shell.position()',
  },
  'shell.journal': {
    group: 'Title screens (sfm.shell)',
    about: 'The documents read so far.',
    args: [],
    returns: 'string[]',
    example: 'sfm.shell.journal()',
  },
  // The map generator's calls (src/api/generatorHelp.ts).
  ...GENERATOR_HELP,
  // RECOV: Version History (src/api/backupsHelp.ts).
  ...BACKUPS_HELP,
  // Game packs (src/api/packHelp.ts).
  ...PACK_HELP,
  // CKGEN: checkpoints (src/api/checkpointHelp.ts).
  ...CHECKPOINT_HELP,
  // SPWN-ED: spawn points (src/api/spawnHelp.ts).
  ...SPAWN_HELP,
  // EXPM: several formats in one export session (src/api/exportHelp.ts).
  ...EXPORT_HELP,
};

// ---------------------------------------------------------------- reading the table

/** "createRoom(x, y, w, h, opts?)". */
export function signature(name: string): string {
  const e = HELP[name];
  return `${name}(${e.args.map((a) => (a.default !== undefined || a.optional ? `${a.name}?` : a.name)).join(', ')})`;
}

const required = (a: HelpArg) => a.default === undefined && !a.optional;

function argLines(a: HelpArg, prefix = ''): string[] {
  const def = a.default !== undefined ? ` = ${a.default}` : a.optional ? ' (optional)' : '';
  const out = [`  ${prefix}${a.name}: ${a.type}${def}. ${a.about}`];
  for (const f of a.fields ?? []) out.push(...argLines(f, `${prefix}${a.name}.`));
  return out;
}

/** The text sfm.help() and sfm.help(name) give. */
export function helpText(name?: string): string {
  if (name === undefined) {
    const out = [
      'window.sfm: Simple FPS Maker - Retro scripting API. sfm.help("name") shows one call in full.',
      'Wrong input throws an error. A call that cannot work here answers false or null; sfm.lastError() says why.',
      'Wrap one request in sfm.batch("AI: …", () => { … }) so it is one undo step.',
    ];
    for (const g of GROUPS) {
      out.push('', `${g}:`);
      for (const [n, e] of Object.entries(HELP)) if (e.group === g) out.push(`  ${signature(n)}  ${e.about}`);
    }
    return out.join('\n');
  }
  if (typeof name !== 'string') bad(`sfm.help(name) takes the name of a call as text, such as 'createRoom', not ${shown(name)}.`);
  // Only the table's own entries: 'constructor' or 'toString' are not calls.
  const key = [name, name.replace(/^sfm\./, '')].find((n) => Object.prototype.hasOwnProperty.call(HELP, n));
  // A part of the API with calls of its own (sfm.play, sfm.shell, sfm.story): list them.
  const part = name.replace(/^sfm\./, '').replace(/\.$/, '');
  const inPart = Object.keys(HELP).filter((n) => n.startsWith(`${part}.`));
  if (!key && part && inPart.length)
    return [
      `sfm.${part}: ${inPart.length} calls. sfm.help('${inPart[0]}') shows one in full.`,
      ...inPart.map((n) => `  ${signature(n)}  ${HELP[n].about}`),
    ].join('\n');
  if (!key) bad(`There is no sfm.${name}.${didYouMean(name.replace(/^sfm\./, ''), Object.keys(HELP))} sfm.help() lists every call.`);
  const e = HELP[key];
  const out = [`sfm.${signature(key)}`, `  ${e.about}`];
  if (e.args.length) out.push('Arguments:', ...e.args.flatMap((a) => argLines(a)));
  out.push(`Returns: ${e.returns}`);
  if (e.notes) out.push(`Notes: ${e.notes}`);
  out.push('Example:', ...e.example.split('\n').map((l) => `  ${l}`));
  return out.join('\n');
}

const md = (s: string) => s.replace(/\|/g, '\\|');

/** The "Reference" section of docs/SFM_API.md, made from the same table. */
export function helpMarkdown(): string {
  const out: string[] = [];
  for (const g of GROUPS) {
    out.push(`### ${g}`, '');
    for (const [n, e] of Object.entries(HELP)) {
      if (e.group !== g) continue;
      out.push(`#### \`${signature(n)}\``, '', e.about, '');
      if (e.args.length) {
        out.push('| Argument | Type | Default | Means |', '| --- | --- | --- | --- |');
        const row = (a: HelpArg, prefix = '') => {
          out.push(
            `| \`${prefix}${a.name}\` | \`${md(a.type)}\` | ${a.default !== undefined ? `\`${md(a.default)}\`` : a.optional ? 'optional' : 'required'} | ${md(a.about)} |`,
          );
          for (const f of a.fields ?? []) row(f, `${prefix}${a.name}.`);
        };
        for (const a of e.args) row(a);
        out.push('');
      }
      out.push(`Returns: ${e.returns}`, '');
      if (e.notes) out.push(e.notes, '');
      out.push('```js', e.example, '```', '');
    }
  }
  return out.join('\n').trimEnd() + '\n';
}

// ---------------------------------------------------------------- checking argument types

/** Split a type on its top-level "|". */
function alternatives(type: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of type) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === "'" || ch === '"') quote = ch;
    else if ('{[(<'.includes(ch)) depth++;
    else if ('}])>'.includes(ch)) depth--;
    else if (ch === '|' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

type Check = (v: unknown) => boolean;

/** A check for one alternative, or null when the type is not one that is checked here. */
function checkFor(t: string): { test: Check; label: string } | null {
  if (t === 'string') return { test: (v) => typeof v === 'string', label: 'a string' };
  if (t === 'number') return { test: (v) => typeof v === 'number' && Number.isFinite(v), label: 'a number' };
  if (t === 'integer') return { test: (v) => typeof v === 'number' && Number.isInteger(v), label: 'a whole number' };
  if (t === 'boolean') return { test: (v) => typeof v === 'boolean', label: 'true or false' };
  if (t === 'null') return { test: (v) => v === null, label: 'null' };
  if (t === 'function') return { test: (v) => typeof v === 'function', label: 'a function' };
  if (t.endsWith('[]')) return { test: Array.isArray, label: 'a list [ … ]' };
  if (t === 'CellPos' || t.startsWith('{')) return { test: isObject, label: t === 'CellPos' ? 'a cell { x, y }' : 'an object { … }' };
  if (/^'[^']*'$/.test(t)) return { test: (v) => v === t.slice(1, -1), label: t };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { test: (v) => v === Number(t), label: t };
  return null;
}

function checkValue(where: string, a: HelpArg, v: unknown, call: string): void {
  const alts = alternatives(a.type).map(checkFor);
  if (alts.some((c) => c === null)) return; // a type described in words: the call checks it
  const checks = alts as { test: Check; label: string }[];
  if (checks.some((c) => c.test(v))) return;
  const labels = checks.map((c) => c.label);
  const want = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : labels[0];
  // A word from a fixed list, slightly wrong ('flor'): name the nearest.
  const words = labels.filter((l) => /^'[^']*'$/.test(l)).map((l) => l.slice(1, -1));
  const near = typeof v === 'string' && words.length ? didYouMean(v, words) : '';
  bad(`sfm.${call}: ${where} must be ${want}, not ${shown(v)}.${near} See sfm.help('${call}').`);
}

/** Check a call's arguments against its help entry; throws a clear error when one is wrong. */
export function checkArgs(call: string, args: readonly unknown[]): void {
  const e = HELP[call];
  if (!e) return;
  e.args.forEach((a, i) => {
    const v = args[i];
    if (v === undefined) {
      if (required(a)) bad(`sfm.${call}: ${a.name} is missing. sfm.${signature(call)}; see sfm.help('${call}').`);
      return;
    }
    checkValue(a.name, a, v, call);
    if (a.fields && isObject(v)) {
      const names = a.fields.map((f) => f.name);
      for (const [k, fv] of Object.entries(v)) {
        const f = a.fields.find((x) => x.name === k);
        if (!f) {
          const near = names.filter((n) => n.toLowerCase() === k.toLowerCase());
          if (!near.length) near.push(...similar(k, names, 1));
          bad(`sfm.${call}: ${a.name} has no option "${k}".${near.length ? ` Did you mean "${near[0]}"?` : ''} Options: ${names.join(', ')}.`);
        }
        if (fv !== undefined) checkValue(`${a.name}.${k}`, f, fv, call);
      }
    }
  });
}
