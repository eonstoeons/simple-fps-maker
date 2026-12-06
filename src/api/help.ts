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
import { bad, didYouMean, isObject, shown } from './errors';
import { TEMPLATES } from '../project/templates';
import { ROOM_PRESETS } from '../project/presets';
import { MOODS, MUSIC_GENRES } from '../music';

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
const TEX = (name: string, what: string, def: string) => opt(name, 'string', `${what} texture id (sfm.textures(), or your own from sfm.art()).`, `'${def}'`);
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
  'Maps and floors',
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
] as const;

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
    returns: "{ code, message, hint } | null. code is a fixed word such as 'empty_space', 'off_map', 'not_open_floor', 'nothing_changed' or 'bad_input'.",
    example: 'if (!sfm.placeDoor(9, 4)) console.log(sfm.lastError().message)',
    notes:
      'Calls that cannot work here answer false or null and set this. Wrong input (an unknown texture, type, colour or option) throws an Error instead, and sets this too.',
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
    notes: 'A batch inside a batch joins the outer one. undo() and redo() cannot be used inside a batch. sfm.changes() then tells what the batch changed.',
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
    returns: 'Promise<boolean>: true when saved.',
    example: 'await sfm.save()',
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
          opt('music', 'string | null', 'One of your own sounds (an asset id), or null for none.'),
          opt('rain', 'boolean', 'Rain falls wherever the ceiling is open to the sky.'),
        ],
      }),
    ],
    returns: 'boolean: true when something changed.',
    example: "sfm.setEnvironment({ sky: 'night', fogDensity: 30, rain: true })",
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
      "Fixes: 'no-start' puts a player start in the first room, 'no-exit' an exit at the farthest spot the player can reach, 'locked-no-key' a key before the door, 'door-frame' removes a door not set in a wall. It may switch to the floor it fixed.",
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
      'The furniture stands in the corners and along the walls, with the middle of each wall and the cells in front of doorways left clear, so the room can be walked through. It is all ordinary objects: move or delete any of it.',
    fails: 'false',
  },
  roomPresets: {
    group: 'Building',
    about: 'The room styles addRoomPreset and buildLevel take.',
    args: [],
    returns: '{ id, name, description, wall, floor, ceiling }[]',
    example: 'sfm.roomPresets().map((p) => p.id)',
  },
  buildLevel: {
    group: 'Building',
    about:
      'A whole map from a short plan: named rooms, links between them (corridors, doors, locked doors with their keys), objects by room, a start and an exit.',
    args: [
      arg('plan', '{ … }', 'What to build.', {
        fields: [
          opt('name', 'string', 'The map name.', "'Map 1'"),
          opt('width', 'integer', 'Map width in cells.', '48'),
          opt('height', 'integer', 'Map height in cells.', '48'),
          opt('environment', '{ … }', 'Sky, fog, darkness, rain, as setEnvironment takes.'),
          arg(
            'rooms',
            '{ … }[]',
            'Rooms: { id, x, y, w, h, preset?, wall?, floor?, ceiling?, light?, floorHeight?, ceilingHeight? }. x, y, w, h include the walls. Rooms may share a wall but not overlap. A preset (see sfm.roomPresets()) gives a room its look and furniture.',
          ),
          opt(
            'links',
            '{ … }[]',
            "Links: { from, to, door?, key?, width?, wall?, floor?, ceiling? }. A corridor from room `from` to room `to`; door: true (or a door texture id) puts a door where it meets `to`; key: 'red' | 'blue' | 'yellow' locks it and puts the key in `from`.",
          ),
          opt(
            'things',
            '{ … }[]',
            "Objects: { type, room, count?, props? }. type is a thing type (enemy_zombie, weapon_shotgun, pickup_health…) or a decoration (deco_crate); they are spread over the room's free cells. Enemies face the start.",
          ),
          arg('start', 'string', 'The room the player starts in (its middle, facing the first link).'),
          opt('exit', 'string', 'The room with the level exit (put at its spot farthest from the start).'),
        ],
      }),
      optsArg('Where it goes.', [opt('replace', 'boolean', 'true: replace the open map; false: add it as a new map and open it.', 'false')]),
    ],
    returns: "{ mapId, notes, problems }: notes say in plain words what in the plan could not be done; problems are the map checker's (as sfm.problems()).",
    example:
      "sfm.buildLevel({\n  rooms: [\n    { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },\n    { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },\n  ],\n  links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],\n  things: [{ type: 'enemy_zombie', room: 'lab', count: 3 }, { type: 'weapon_shotgun', room: 'lobby' }],\n  start: 'lobby',\n  exit: 'lab',\n})",
    notes:
      'One undo step. Corridors run straight between rooms that face each other, else with one bend; they use the default look unless a link gives one. Unknown textures throw; an unknown room, preset or object is left out and named in notes. Check notes and problems, then play-test.',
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
    example: "sfm.fill(5, 5, 'floor', 'floor_tiles')",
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
    about: 'Every built-in texture: id, name and category.',
    args: [],
    returns: '{ id, name, category }[]',
    example: "sfm.textures().filter((t) => t.category === 'wall').map((t) => t.id)",
    notes: "'sky' (a ceiling open to the sky) and 'open' (a floor with a hole) are allowed too, and your own from sfm.art().",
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
    about: 'Select the room around a cell: the connected floor with the same height and texture.',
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
    args: [arg('slot', "'wall' | 'floor' | 'ceiling'", 'Which texture.'), arg('texture', 'string', 'A texture id.')],
    returns: FAILS('change them (nothing selected, or no open floor for a floor or ceiling texture)'),
    example: "sfm.selectRoom(6, 6); sfm.setTexture('floor', 'floor_tiles')",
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
    notes: 'A floor painted with floor_lava, floor_acid or floor_slime hurts by itself; null on one makes it harmless.',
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
      arg('type', 'string', "The object type, e.g. 'weapon_shotgun', 'enemy_zombie', 'key_red', 'exit', 'switch' (sfm.thingTypes())."),
      optsArg('Facing and settings.', [
        opt('angle', 'number', 'Facing: 0 east, 90 south, 180 west, 270 north. Switches, buttons, signs and stations face the wall they hang on.'),
        opt('props', '{ … }', "Its settings, e.g. { ambush: true }, { exit: true }, { art: spriteId } (a 'decoration' needs art)."),
      ]),
    ],
    returns: 'string | null: its id, or null when it cannot go there (a wall, empty space, no wall to hang on); sfm.lastError() says why.',
    example: "const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 })",
    notes:
      'Enemies face the player start unless angle is given. Wall objects (switch, button, sign, terminal, charger, medic_station…) need a wall beside the cell.',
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
      'Any object: easy, medium, hard, insane (false leaves it out on that difficulty). Enemies: ambush, health, damage, speed, aggression, sight, boss, name, hidden. Switch: exit.',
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
    returns: '{ teleporter, destination } | null: both ids, or null when either cannot go there (nothing is placed then; sfm.lastError() says why).',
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
        'Any of: difficulty, weapons, enemies, player, powerups, hazards, hazardEnemies, hands, barrels, multiplayer, flashlight, aim (the same shape as gameSettings()).',
      ),
    ],
    returns: 'void',
    example: "sfm.setGameSettings({ enemies: { zombie: { health: 40 } }, aim: { mode: 'hold' } })",
    notes:
      'Unknown parts throw with the allowed names: enemies are soldier, zombie, demon, skitter, boss, alien, gunner, hound, bloater; weapons are the keys of gameSettings().weapons.',
  },
  powerUps: {
    group: 'Game settings',
    about: 'Every power-up: its object type, what it does, and its settings.',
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
      arg('rows', 'string[][]', "Rows of colours '#rrggbb' ('' is see-through). As many rows as columns (16 or 32 is usual)."),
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
      arg('sheet', '{ … }', '{ frameW, frameH, animations: [{ name, frames, fps, loop }] } (docs/SPRITE_SHEETS.md).'),
    ],
    returns: 'Promise<string>: its id.',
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
        opt('name', 'string', 'Its name in the project.'),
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
    returns: 'boolean: true when set.',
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
        opt('portrait', 'string | null', 'One of your pictures, shown beside their lines.', 'null'),
        opt('color', 'string', "The colour of their name, '#rrggbb'.", "'#ffcf5a'"),
        opt('speak', 'boolean', "Read their lines aloud with the device's voice.", 'true'),
        opt('voice', 'string', "A device voice name ('': the usual one).", "''"),
        opt('pitch', 'number', '0 to 2.', '1'),
        opt('rate', 'number', 'Speed, 0.5 to 2.', '1'),
        opt('radio', 'boolean', 'A gritty radio sound.', 'false'),
      ]),
    ],
    returns: 'string: their id.',
    example: "const control = sfm.addSpeaker('Control', { style: 'radio', radio: true })",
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
        opt('when', '{ … } | null', "A condition: { if: 'flag', flag } | { if: 'no_flag', flag } | { if: 'key', key } | { if: 'killed', thing }."),
        opt('set', '{ … } | { flag, on }[]', 'Flags to turn on or off, e.g. { met_guard: true }.'),
        opt('actions', '{ … }[]', "Event actions, e.g. [{ do: 'door', floor, x, y, open: true }]."),
        opt('next', 'string', "'next' (default), 'end' or a line id."),
        opt('after', 'string', 'Put it after this line id instead of at the end.'),
      ]),
    ],
    returns: 'string: the line id.',
    example: "const ask = sfm.addLine(d, 'Want me to open it?', { speaker: control })",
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
      ]),
    ],
    returns: 'string: the choice id.',
    example: "sfm.addChoice(d, ask, 'Open it', { goto: yes })",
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
  },
  'story.addDocument': {
    group: 'Story (sfm.story)',
    about: 'A document the player can read: a note, diary, letter, computer message… Show it with a document or terminal object.',
    args: [
      arg('name', 'string', 'Its name in the editor (also its title unless title is given).'),
      opt(
        'patch',
        '{ … }',
        "{ title, text (one page), pages: [{ text, image }] or ['page 1', 'page 2'], kind: 'note' | 'journal' | 'diary' | 'letter' | 'medical' | 'research' | 'classified' | 'audio' | 'newspaper' | 'computer', style, author, date, background, audio }.",
        '{}',
      ),
    ],
    returns: 'string: its id.',
    example:
      "const diary = sfm.story.addDocument('Diary', { kind: 'diary', text: 'Day 14. The door will not open.' })\nsfm.placeThing(9, 8, 'document', { props: { doc: diary } })",
    notes: 'Page text: "# " starts a heading, **bold**, *italic*, a blank line starts a paragraph.',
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
        "[{ do: 'message', text } | { do: 'door', floor, x, y, open } | { do: 'show' | 'hide', thing } | { do: 'sequence' | 'cutscene' | 'document' | 'dialogue', id } | { do: 'sound', sound } | { do: 'music', asset } | { do: 'light', level } | { do: 'give', item } | { do: 'flag', flag, on } | { do: 'end' }]",
      ),
      opt('once', 'boolean', 'Only the first time.', 'true'),
    ],
    returns: 'string: its id.',
    example:
      "sfm.story.addEvent('Lights out', { kind: 'enter', area: { floor, x: 15, y: 5, w: 2, h: 8 } }, [{ do: 'light', level: 5 }, { do: 'message', text: 'The lights die.' }])",
    notes: 'An area or door needs the floor id (sfm.floors()[i].id); the short forms fill it in from the floor being edited.',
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
  'story.addEpisode': {
    group: 'Story (sfm.story)',
    about: 'An episode: maps played in order, with a title card.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg('levels', 'string[]', 'Map ids in play order.'),
      opt('patch', '{ … }', 'More: { description, cover, titleImage, intro, ending, difficulty }.', '{}'),
    ],
    returns: 'string: its id.',
    example: "const ep = sfm.story.addEpisode('Episode 1', sfm.getProject().levels.map((l) => l.id), { description: 'The start.' })",
  },
  'story.addCampaign': {
    group: 'Story (sfm.story)',
    about: 'A campaign: episodes played in order, with its own title screen.',
    args: [
      arg('name', 'string', 'Its name.'),
      arg('episodes', 'string[]', 'Episode ids in play order.'),
      opt(
        'patch',
        '{ … }',
        'More: { description, cover, titleImage, titleMusic, intro, ending, difficulty, carryMaps, carryEpisodes, titleCards, stats, preview, transitionMusic }.',
        '{}',
      ),
    ],
    returns: 'string: its id.',
    example: "sfm.story.addCampaign('Relay Station', [ep], { description: 'A short story.' })",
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
        "'select' | 'hand' | 'wall' | 'floor' | 'ceiling' | 'erase' | 'room' | 'corridor' | 'fill' | 'door' | 'window' | 'stairs' | 'start' | 'thing' | 'pick'",
        'The tool.',
      ),
    ],
    returns: 'void',
    example: "sfm.setTool('select')",
  },

  // ------------------------------------------------------------ play
  'play.start': {
    group: 'Play-testing (sfm.play)',
    about: 'Play the current map. Resolves once the game is running.',
    args: [opt('timeoutMs', 'number', 'How long to wait.', '10000')],
    returns: 'Promise<boolean>: false if it cannot start.',
    example: 'await sfm.play.start(); sfm.play.holdTime(true)',
  },
  'play.startGame': {
    group: 'Play-testing (sfm.play)',
    about: 'Play the whole game from its title screen. Resolves when the title screen shows.',
    args: [
      opt('target', 'string', "'maps', 'map:<id>', 'episode:<id>' or 'campaign:<id>'.", "'maps'"),
      opt('timeoutMs', 'number', 'How long to wait.', '10000'),
    ],
    returns: 'Promise<boolean>',
    example: "await sfm.play.startGame('campaign:' + camp)",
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
    about: 'Everything about the running game: position, health, weapons, enemies, doors, lifts, water, finished…',
    args: [],
    returns: 'GameState | null (null: not playing)',
    example: 'const s = sfm.play.state(); s.health; s.enemies.filter((e) => e.health > 0).length; s.finished',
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
        'Held: forward, strafe, turn (−1 to 1), run, fire, aim (booleans), rise (swim up 1 / down −1). Pressed once: use, jump, reload, weapon (an id), cycle (1 or −1), lookX, lookY.',
      ),
      arg('seconds', 'number', 'How long.'),
    ],
    returns: 'GameState',
    example: 'sfm.play.simulate({ forward: 1, run: true }, 1.5)',
  },
  'play.face': {
    group: 'Play-testing (sfm.play)',
    about: 'Turn to face a compass angle.',
    args: [arg('angle', 'number', '0 east, 90 south, 180 west, 270 north.'), opt('pitch', 'number', 'Look up (+) or down (−).', '0')],
    returns: 'GameState',
    example: 'sfm.play.face(0)',
  },
  'play.teleport': {
    group: 'Play-testing (sfm.play)',
    about: 'Move the player (map units: the centre of cell 3, 4 is 3.5, 4.5).',
    args: [arg('x', 'number', 'Map x.'), arg('y', 'number', 'Map y.'), opt('floor', 'integer', "The floor's number from 0.", '0')],
    returns: 'GameState',
    example: 'sfm.play.teleport(9.5, 6.5)',
  },
  'play.use': {
    group: 'Play-testing (sfm.play)',
    about: 'Press E once (doors, switches, buttons, people) and let time pass.',
    args: [opt('seconds', 'number', 'How long to let pass.', '0.05')],
    returns: 'GameState',
    example: 'sfm.play.use(1)',
  },
  'play.fire': {
    group: 'Play-testing (sfm.play)',
    about: 'Hold fire for some seconds (with any other controls), then draw a frame.',
    args: [opt('seconds', 'number', 'How long.', '0.05'), opt('controls', '{ … }', 'Other controls held at the same time.', '{}')],
    returns: 'GameState',
    example: 'sfm.play.fire(0.5)',
  },
  'play.drawAndRelease': {
    group: 'Play-testing (sfm.play)',
    about: 'Draw a bow for some seconds, then let go (it shoots). Other weapons just fire for that long.',
    args: [arg('seconds', 'number', 'How long to draw.'), opt('controls', '{ … }', 'Other controls held at the same time.', '{}')],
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
    args: [arg('weapon', 'string', "A weapon id: a key of gameSettings().weapons, e.g. 'shotgun'.")],
    returns: 'GameState',
    example: "sfm.play.give('shotgun')",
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
    args: [arg('ammo', "'bullets' | 'shells' | 'rockets' | 'heavy' | 'grenades' | 'cells' | 'arrows' | 'bolts'", 'The kind.'), arg('n', 'number', 'How many.')],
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
    returns: 'boolean: false when it cannot save now (dead, finished, in a cutscene).',
    example: 'sfm.play.quickSave()',
  },
  'play.quickLoad': {
    group: 'Play-testing (sfm.play)',
    about: 'Go back to the last quick save (like F9).',
    args: [],
    returns: 'GameState | null (null: no quick save)',
    example: 'sfm.play.quickLoad()',
  },
  'play.playCutscene': {
    group: 'Play-testing (sfm.play)',
    about: "Play one of the map's cutscenes now.",
    args: [arg('id', 'string', 'The cutscene id.')],
    returns: 'boolean',
    example: 'sfm.play.playCutscene(cut)',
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
    returns: 'boolean',
    example: 'sfm.play.talk(d)',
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
    returns: 'boolean',
    example: 'sfm.play.choose(0)',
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
    about: 'What was read aloud or played as voices so far.',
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
    returns: 'boolean',
    example: 'sfm.play.respawn()',
  },
  'play.setRain': {
    group: 'Play-testing (sfm.play)',
    about: 'Turn rain on or off in the running game (not the map setting: see setEnvironment).',
    args: [arg('on', 'boolean', 'Rain or not.')],
    returns: 'void',
    example: 'sfm.play.setRain(true)',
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

  // ------------------------------------------------------------ shell
  'shell.screen': {
    group: 'Title screens (sfm.shell)',
    about: "What the game's own screens show while playing from the title screen.",
    args: [],
    returns: "'title' | 'sequence' | 'card' | 'play' | 'episode-done' | 'the-end' | null",
    example: 'sfm.shell.screen()',
  },
  'shell.skipStory': {
    group: 'Title screens (sfm.shell)',
    about: 'Close a story screen, document or artifact view (as if the player clicked on).',
    args: [],
    returns: 'boolean',
    example: 'sfm.shell.skipStory()',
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
      'window.sfm: Simple FPS Maker scripting API. sfm.help("name") shows one call in full.',
      'Wrong input throws an error. A call that cannot work here answers false or null; sfm.lastError() says why.',
      'Wrap one request in sfm.batch("AI: …", () => { … }) so it is one undo step.',
    ];
    for (const g of GROUPS) {
      out.push('', `${g}:`);
      for (const [n, e] of Object.entries(HELP)) if (e.group === g) out.push(`  ${signature(n)}  ${e.about}`);
    }
    return out.join('\n');
  }
  const e = HELP[name] ?? HELP[name.replace(/^sfm\./, '')];
  if (!e) {
    bad(`There is no sfm.${name}.${didYouMean(name.replace(/^sfm\./, ''), Object.keys(HELP))} sfm.help() lists every call.`);
  }
  const key = HELP[name] ? name : name.replace(/^sfm\./, '');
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
  bad(`sfm.${call}: ${where} must be ${want}, not ${shown(v)}. See sfm.help('${call}').`);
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
          bad(`sfm.${call}: ${a.name} has no option "${k}".${near.length ? ` Did you mean "${near[0]}"?` : ''} Options: ${names.join(', ')}.`);
        }
        if (fv !== undefined) checkValue(`${a.name}.${k}`, f, fv, call);
      }
    }
  });
}
