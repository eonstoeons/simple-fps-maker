# Architecture

This document explains how Simple FPS Maker - Retro is put together, so that a person or another
AI coding agent can find their way around quickly. The product brief is
[docs/MASTER_SPEC.md](docs/MASTER_SPEC.md) (version 3).

## Choices in one paragraph

TypeScript + React + Vite for the editor. A plain 2D canvas draws the map. Projects are
plain JSON objects stored in IndexedDB. A map is a **stack of up to 64 floors**; each
floor is a **grid of cells with a floor height and a ceiling height per cell**, so
stairs, raised platforms, lowered ceilings, raising doors, rooms above rooms, holes and
balconies are real geometry. The game turns the floors into one 3D **space model** and
draws it with **WebGL 2**. There is no server: the whole app ships as one self-contained
HTML file, which also runs on phones. Desktop and Android builds (Phase 10) wrap the same
game.

Why grids and not free-form sectors: a grid is far easier for beginners to draw on
("paint rooms like pixels"), on a phone as well as with a mouse, easy to validate, and easy
for scripts and coding agents to edit (`createRoom(x, y, w, h)`). Per-cell heights give most
of what sectors offer for this kind of game, and stacked floors give what a single grid
cannot: one room directly above another.

Why WebGL and not the grid raycaster the first plan described: a raycaster draws one
floor and one ceiling per column, so it cannot show a room above a room, a balcony over
a courtyard, or 64 storeys. The span model below can, and the graphics card draws it fast
on computers and phones alike. The retro look is kept by drawing at a low resolution with
sharp pixels (the visual styles).

### Reuse from the workspace

No code or art was copied from any other project or from any commercial game. Two working
*methods* were carried over: shipping as one HTML file, and testing the real app in
headless Chrome.

## Modules

```
src/
  project/     Project System: data model, pure level operations, validation,
               repair of damaged data, ZIP packages, IndexedDB storage, templates.
               No React, no DOM except storage.ts (IndexedDB). Fully unit-tested.
  assets/      Built-in asset catalogue (textures + metadata, inlined at build time).
  editor/      Editor: state store, commands, tools, shortcuts, map canvas, panels.
    map/       Map drawing (render.ts), the interactive canvas (MapCanvas.tsx), texture cache.
    components/ React panels, dialogs, controls.
  api/         window.sfm automation API (scripts, tests, coding agents; see docs/MAP_SCRIPTING.md).
  app/         App shell: home screen vs editor, global handlers.
  runtime/     The game: mesh building, WebGL renderer, player movement, doors, rain,
               weapons, pickups, sounds, signs, the event and cutscene runner
               (storyRunner.ts). Reads a map only, never editor state.
  player/      Everything around the game that players see: the title screen, story
               sequences, documents, artifacts, the journal, episode cards, score and
               end screens (GameShell.tsx), one map being played (Session.tsx),
               on-screen controls and their layout editor, Options, the player's own
               choices (prefs.ts). Used by the editor's Play and by exported games.
  net/         Online play (0.8): join codes (codes.ts), the WebRTC connection
               (peer.ts), the lobby and sending the host's copy of the game (lobby.ts),
               and the game's messages (protocol.ts). No server.
  export/      Exported games (game.ts), desktop wrappers (desktop/: Windows, macOS,
               Linux, and reading games back out of them), the Android app (apk/: the
               shell APK, manifest patching, ZIP alignment, v2 signing) and the Android
               Studio project (android.ts).
```

Dependency direction: `project` depends on nothing else. `editor` and `api` depend on
`project` and `assets`. `runtime` depends only on `project` and `assets`, never on
`editor`: that is what lets an exported game run without the editor. `player` depends
on `project`, `runtime` and a few picture helpers. (The playtest screen,
`editor/components/PlayView.tsx`, is the editor's wrapper around `player/GameShell`.)

### Story, episodes and campaigns (0.6.0)

- `project/story.ts`: the project's story sequences (slides) and documents
  (`project.story`), and each map's story (`level.story`: opening, ending, events,
  cutscenes). Events are `{ trigger, actions, once }`; cutscene steps are camera moves,
  waits, fades, captions, walks, or any event action. `normalizeStory` repairs damaged
  data and drops references to deleted story.
- `project/campaign.ts`: `project.episodes` (map ids in order) and `project.campaigns`
  (episode ids in order, difficulty, what is kept between maps and between episodes,
  screens, music, story). A map can be in many episodes. `makePlan(project, target)`
  turns "every map", an episode, a campaign or one map into the same plan, and
  `nextPos` walks through it. Without episodes the game plays every map, start map first.
- `runtime/storyRunner.ts`: runs a map's events and cutscenes against a small host
  interface (where the player is, how many enemies are left, do this action, the
  camera), so it is unit-tested without WebGL.
- Signs, documents, computers and artifacts are ordinary map objects (`sign`,
  `sign_post`, `document`, `terminal`, `computer`, `artifact`) with their settings in
  `props`. Objects can start hidden until an event shows them.
- Windows are not a special case in the game. A window is a floor cell marked
  `window: true` with its floor raised to the sill (3) and its ceiling lowered to the top
  (6, or 7 for a large one), keeping the wall texture as the frame. The engine's rules
  for climbing (2 steps) and headroom (6) make it impossible to walk through, while
  sight and shots pass the opening. `ops.placeWindow` needs open floor on two opposite
  sides; the checks skip window cells.

### Dialogue and narration (0.10)

- `project/dialogue.ts`: speakers and dialogues (`project.story.speakers`,
  `project.story.dialogues`). A dialogue is lines (speaker, text, recording, condition,
  flags to set, actions, choices, where it goes next); a choice has a condition, flags to
  set and the line it goes to. `DialogueRun` plays one against a small `DialogueWorld`
  (flags, keys, dead enemies, do an action), so it is unit-tested without the game.
  `normalizeDialogues` repairs damaged data (missing speakers become the narrator, jumps
  to missing lines become "the next line").
- `runtime/talk.ts`: the game's `Talk`, the dialogue on screen and the ones queued
  behind it. `Game.tick` stops while a dialogue holds the game (one that pauses, or a line
  with choices). Flags live on the game (`Game.flags`), carry to the next map
  (`PlayerCarry.flags`) and are in quick saves; `setFlag` fires `flag` events. A `finish`
  event runs when the player reaches the exit, and the map ends after its dialogue.
  Events start dialogues with `{ do: 'dialogue', id }`; cutscene steps wait for them.
  A person to talk to is the `npc` object (`props.dialogue`, `name`, `color`, `art`).
- `player/DialogueBox.tsx`: the box (typewriter, portrait or intercom look, choices,
  keys) and `player/voice.ts` (the device voice per speaker, recordings, the radio
  sound: a band filter and distortion for recordings, static and clicks for speech,
  which browsers cannot filter). Subtitles, text size and speed are player settings
  (`prefs.ts`).
- `editor/components/DialogueDialogs.tsx`: the speaker and dialogue windows, with a
  preview that runs a `Talk` over a fake world.

### Water (0.10)

- `project/types.ts`: `Cell.water` `{ depth, color, current?, hazard?, sink? }`;
  `project/water.ts`: `patchWater` (what the editor and `setWater` change), the look of each
  colour (`WATER_LOOKS`), and the words for current directions. `normalize.ts` repairs it.
- `editor/commands.ts` `setSelectionWater`: water keeps its top where the floor was and
  moves the floor to fit its depth (digging a pool); draining fills it back in.
- `runtime/water.ts`: `waterIn` (feet in water), `underWater` (a point under the surface:
  the eye, shots), `buildWaterMesh` (the surface and the sides where the air beside is
  lower) and the procedural water, splash and bubble pictures. The renderer draws the water
  mesh after everything solid, blended, with a wave in the vertex shader and two scrolling
  layers in the fragment shader; under water the fog, tint and a wobble in the final blit
  change (`FrameInput.underwater`).
- `runtime/player.ts` `Mover.swim`: moving with no gravity between the floor, the ceiling
  and the top of the water; `Mover.move` takes `climb` so someone wading can haul out.
- `runtime/game.ts`: wading slows, a current pushes, swimming (`controls.rise`, Space/C, a
  controller's A/R3, or looking up or down), the breath meter and drowning, splashes,
  ripples and bubbles, the muffle filter all game sound goes through, water that hurts
  (`checkFloor`), projectiles slowed under water, things floating (`floatZ`), and enemies:
  `EnemyDef.swims` swim (`moveWet`), the others never step into deep water.

### Exported games (0.6.0)

An exported game is the app's own page with the project package inside it (see
[EXPORT_GUIDE.md](EXPORT_GUIDE.md)). `main.tsx` looks for that package first: with one, it
renders only `player/PlayerApp` and the editor never starts.
`store.importParts()` brings maps, episodes, story sequences and documents in from
another project or game in one undoable edit, with whatever they use, renaming ids and
names that clash.

## The data model (`src/project/types.ts`)

A **Project** holds `levels` (maps), `assets` (metadata for the user's own pictures), and
`settings`: game title, start map, `allowJump`, and the game rules (`difficulty`,
`weapons`, `enemies`, `player`; see "Game rules" below). It never holds UI state.

A **Level** (a map) has a name, a size (`width × height`, shared by all its floors),
an `environment` (sky, fog, ambient light, **rain on/off**, music) and `floors`.

A **Floor** has an id, a name, an `elevation` in height steps, `cells` stored row by row
(`cells[y * width + x]`) and `things` (placed objects). Floors are kept sorted by
elevation, strictly increasing, at most `MAX_FLOORS = 64` per map, and at most
`MAX_TOTAL_CELLS` (about a million) cells per map. New floors are `FLOOR_SPACING = 10`
steps apart, one storey: an 8-step room plus a 2-step slab.

A **Cell** is:

| Field | Meaning |
| --- | --- |
| `kind` | `empty` (nothing built on this floor here), `wall` (solid block) or `floor` (open space) |
| `wall` | Wall texture. For floor cells: the texture of this cell's risers (step faces) and the face under a lowered ceiling |
| `floor`, `ceiling` | Textures. `ceiling: 'sky'` means open to the sky. `floor: 'open'` means a hole down to the floor below |
| `floorHeight`, `ceilingHeight` | Whole numbers in **height steps**, measured from the floor's elevation. 8 steps = one standard wall, as tall as a cell is wide |
| `light` | 0 to 100 |
| `door` | `null`, or `{ texture, key, remote? }`. A door is a block that rises into the ceiling when opened. `key` is `red`, `blue`, `yellow` or `null`; `remote: true` means only a switch or button opens it |
| `lift?` | `{ to, wait, speed, touch? }` (0.7): the cell's floor is a lift. It rests at `floorHeight` and travels to `to`; joined lift cells with the same settings move as one |
| `secret?` | `true`: a secret area (joined secret cells count as one secret) |
| `hazard?` | `slime`, `acid` or `lava`: the floor hurts every second (damage in the game rules) |
| `lightFx?` | `flicker`, `pulse`, `strobe` or `fire`: the light changes over time, in the shader |

Rules the editor, validator and runtime all share:

- The player can step up at most `MAX_STEP_UP = 2` steps and needs `PLAYER_HEIGHT = 6`
  steps of headroom (`canStepSpans` in space.ts, `canStep` for the 2D edge colours).
- Stairs are consecutive floor cells whose heights go up by 1 or 2. Stairs that reach the
  next floor's height join it by themselves (see the space model).
- A riser or lintel face uses the `wall` texture of the cell that sticks out.

A **Thing** has a stable `id`, a `type`, a position in map units (cell centres are
`x + 0.5`), an `angle` in degrees (0 = east, 90 = south) and free-form `props`. A thing
belongs to the floor it is on. There is one player start per map.

The types are listed in `src/project/things.ts` (name, library tab, sprite, hint):

- `player_start`
- `weapon_knife`, `weapon_pistol`, `weapon_shotgun`, `weapon_rifle`, `weapon_minigun`,
  `weapon_rocket`
- `enemy_soldier`, `enemy_zombie`, `enemy_demon`, `enemy_skitter`, `enemy_boss` (the
  Warlord: 128-pixel frames cut into 2×2 tiles, rocket volleys)
- `pickup_health`, `pickup_armor`, `ammo_bullets`, `ammo_shells`, `ammo_rockets`
- `key_red`, `key_blue`, `key_yellow`
- `switch`, `button` (wall things: they hang on the wall the `angle` points at), `exit`
- `barrel` (explodes), `teleporter` (`props.to`: the id of a `teleport_dest`),
  `teleport_dest` (where the player arrives, facing its `angle`)
- Twelve power-ups, `power_invuln` … `power_armor_bonus` (`POWERS` in powers.ts)
- `decoration` (a user's own sprite: `props.art`, `props.size`, `props.solid`)

`placeThing` (ops.ts) puts one in the middle of an open floor cell, at most one object
per cell. Switches and buttons need a wall beside the cell (`wallSides`) and face away
from it. Loading drops types it does not know.

Props used by the game: on every thing `easy`, `medium`, `hard`, `insane` (`false` leaves
it out on that difficulty); on enemies `health`, `damage`, `speed`, `aggression`, `sight`
(its own numbers, before difficulty), `ambush`, `boss` (a boss bar) and `name`; on
switches `exit`. A switch's `links` lists the door and lift cells it works
(`toggleLink`).

### Game rules (`src/project/rules.ts`)

`settings.difficulty` has a `default` and four `levels` (easy, medium, hard, insane),
each with a name, a description and the multipliers the spec lists: enemy health,
damage, speed, aggression, how many enemies and pickups appear, damage to the player,
starting health, starting ammunition, ammo from pickups, health from packs, and
`playerChooses`. `weapons` holds damage, fire rate, magazine, reload, range and "start
with it" for each weapon; `enemies` holds health, damage, speed, aggression and sight for
each enemy; `player.startAmmo` the bullets, shells and rockets at the start.
0.7 adds `powerups` (seconds, amount and max for each power-up, with what each means
in `POWERS`), `hazards` (damage per second for slime, acid and lava) and `barrels`
(health, blast damage, blast radius). `normalizeRules` repairs anything out of range
(`LIMITS`, `POWERS[].fields`, `HAZARD_LIMIT`, `BARREL_LIMITS`). `enemyStats` combines the
game's numbers, a placed enemy's own numbers and the difficulty. `keptByCount` decides
which things a smaller enemy or pickup share leaves out, from a hash of the thing's id,
so the same ones go every time and a smaller share is a subset of a bigger one.

IDs are random and stable (`makeId('lvl')`, `makeId('flr')`, etc.), so references
survive renaming and reordering.

Saved files store each floor's cells **packed**: a palette of the distinct cells and runs
of `[count, paletteIndex]`. A 64-floor map of repeated rooms stays small. `normalize.ts`
unpacks and also opens version 1 projects (single-grid maps), turning each into one floor.

## The space model (`src/project/space.ts`)

The validator and the game both work on the same 3D description of a map, built by
`buildSpace(level)`. For every column (x, y) it lists the **spans** of open space from
bottom to top:

1. Each floor cell on floor *f* is a box from `elevation + floorHeight` to
   `elevation + ceilingHeight`.
2. Boxes in the same column that **overlap** merge into one span. This is how stairs
   climbing into the next floor join it: the top steps overlap the floor above, so the
   player walks from one to the other. Boxes that only touch do not merge (a slab
   between storeys stays solid).
3. An **opening** (`floor: 'open'`) extends the span down to the box below it, so you can
   see and drop through. With nothing below, it is a pit (a problem is reported).
4. A **sky** ceiling is open upwards until the next thing built above it in that column,
   whether a floor or a wall on a higher floor. That is how a balcony shelters the
   courtyard under it and rain falls only where the sky is really open.
5. Walls on other floors cut off any box that reaches into their storey.
6. The air above the highest built part of a sky column is marked as the roof span, and a
   column with nothing built is solid. A wall, or a low ceiling, beside a taller indoor
   room counts as built up to that room's ceiling, so no gap of sky opens above it.
7. A floor cell with water (`cell.water`) gives its span `waterTop` (floor + depth). In
   deep water (more than `WADE_DEPTH`, 4) a swimmer floats up to `swimTop`, two steps under
   the top (or lower, under a low ceiling). `canStepSpans` also steps from `climbTop`
   (the same height, also for shallow water), so the checker knows a player can swim up
   and climb out, or haul out of a channel deeper than a step.

Each span records its floor, the floor whose cell caps it, and flags (sky, roof,
underside, pit). Typed arrays keep it compact: a 64-floor tower has a few spans per
column. `reachableSpans` is a 3D flood fill using `canStepSpans`, which is what the
Problems panel's "cannot be reached" uses.

## Level operations (`src/project/ops.ts`)

Every edit is a **pure function** `(level, …) → new level`. Nothing is changed in place:
a `CellWriter` copies the cell array once and replaces only the cells that change.
Untouched cells are shared between versions, which keeps undo cheap.

Main operations work on one floor: `createRoom`, `createCorridor` (cuts through walls,
keeps existing floor), `planStairs`/`createStairs` (with `targetHeight` for stairs to
the next floor, and `meet`: stairs dragged into an area at another height are fitted to reach it), `placeDoor`/`removeDoor`, `paintCells`, `fillArea`, `roomRegion` (what
a double-click selects), `updateCells`, `shiftFloors`, `shiftCeilings`, `setHeights`,
`updateThing`, `removeThings`, `resizeFloor`.

Map-level operations are in `src/project/maps.ts`: `addFloor` (top or bottom),
`duplicateFloor`, `removeFloor`, `renameFloor`, `moveFloor` (swaps elevations),
`setFloorElevation`, `editFloor`, `resizeMap`, `duplicateMap`, `findPlayerStart`,
`setMapPlayerStart` (moves the start between floors).

## Validation (`src/project/validate.ts`)

`validateLevel(level, textureExists)` returns a list of **problems** with a severity,
a plain-English message and hint, the floor and the cells involved: no player start,
start inside a wall or under a low ceiling, more than one start, areas on any floor that
cannot be reached from the start (the 3D flood fill over the space model), doors without
a wall on both sides, ceilings too low to walk under (unless floors overlap there to give
enough room), openings with nothing below, missing textures, open edges onto the void.

Gameplay checks use `progressReach`: it repeats the flood fill, treating locked doors as
walls until their key is reached and switch-only doors as walls until a switch linked to
them is reached, until nothing more opens. From that it reports a missing exit (info), a
locked door whose key cannot be reached first, a switch-only door no reachable switch
opens, a switch behind its own door, switches away from a wall or linked to nothing or to
a cell that is no longer a door, and objects ticked off on every difficulty.
The editor caches results per map object (`editor/problems.ts`); **Show** switches to
the right floor.

## Editor state and undo (`src/editor/store.ts`)

One store object holds all editor state. React components read it with
`useEditor(selector)` (built on `useSyncExternalStore`). Selectors must return stable values.

- **Undo/redo** keeps up to 200 snapshots of the Project. Because levels are immutable and
  share unchanged cells, a snapshot costs little. Every command, including adding or
  deleting a map, is one undo step. A paint stroke (mouse down → up) is one step too
  (`beginStroke`/`strokeLevel`/`endStroke`).
- **Commands** (`editor/commands.ts`) turn tool input into level operations and give
  each undo step a readable label ("Create room", "Place door"…), shown in Undo's tooltip.
- **Tools** (`editor/tools.ts`) have names, keys and hints. `map/MapCanvas.tsx` turns
  mouse and touch input into commands and shows a live preview by running the same
  operation on a copy of the floor.
- The store knows the current map (`levelId`) and floor (`floorId`). Undo entries
  remember both, so undoing an edit on another floor takes you there.
- **Small screens**: `compact` is true when the window is at most 820 px wide or 500 px
  tall (`COMPACT_QUERY`). The editor then gets the `compact` class: the library and
  properties panels slide over the map, the toolbar shows icons, and panel choices are
  not saved over the desktop layout.
- **Touch on the map**: one finger acts like the mouse's left button. A second finger
  cancels what the first one started (`cancelStroke`, no undo step) and becomes a
  pinch-zoom and pan. Holding one finger still for half a second opens the same menu as
  right-click.

## Storage (`src/project/storage.ts`)

IndexedDB database `simple-fps-maker`:

| Store | Holds |
| --- | --- |
| `meta` | name, dates, map count and thumbnail for the project browser |
| `data` | the saved Project |
| `backup` | the previous save (the old `data` moves here on every save) |
| `autosave` | a **recovery copy** of unsaved changes, written a few seconds after each change and when the page is hidden or closed |
| `files` | imported asset files (Phase 4), keyed `<projectId>/<assetId>` |

Safety rules: autosave never overwrites the saved project, it only keeps a recovery copy.
On opening a project with a newer recovery copy, the editor asks whether to restore it.
Saving clears it. A project that fails to load offers its backup.

Everything read from storage or a file goes through `normalizeProject`
(`project/normalize.ts`). It repairs damaged data (truncated grids, bad heights, duplicate
IDs, missing start map…) and returns a plain list of what it fixed, which the editor shows.
It refuses files from a newer format version instead of guessing.

## Project packages (`.sfm`)

`Backup` and `Import project` use a ZIP file (`project/zip.ts`, `project/package.ts`)
containing `manifest.json`, `project.json`, and `assets/<file>` for every user picture.
`AssetMeta.file` is a versioned key (`<assetId>.<time>`), so editing a picture stores a
new file and only the current one goes into the package.
Built-in textures are referenced by ID and not copied. The ZIP code has no dependencies
(CRC-32 + the browser's built-in deflate). Import also accepts a bare `project.json`.

## Built-in assets (`src/assets/`)

120 original textures (64×64 PNG) and `textures.json` (id, name, category, average
colour, the theme `packs` it belongs to and search `tags`). They are generated by
`tools/art/textures.py` (see ASSET_LICENSES.md) and inlined into the build.

There are also two sets of pictures, both made by `tools/art/models.py` (Blender, models
from simple shapes) and `tools/art/sprites.py`. The bows and crossbows come from
`tools/art/bows.py` (models, using models.py as a library) and `tools/art/bow_sprites.py`
(finishing; it adds its entries to both manifests). `npm run art:models` runs them all in
order; `-- bows`, `-- crossbows`, `-- arrows` or one id renders only those:

- **Sprites** (`builtin/sprites/`, `sprites.json`): pickups and effects. Each is on a
  64×64 canvas that stands 0.5 map units tall in the game (`SPRITE_UNITS`). `box` gives
  the visible part, which the editor uses for map icons. Sprites of kind `decoration`
  (`BUILTIN_DECORATIONS`: barrels, crates, lamps…) are props one map unit across (or the
  `units` the manifest gives, such as 0.5 for the jerry cans), sorted into theme `packs`
  with search `tags`, placed
  as `decoration` things with `props.art` set to their id; `decorationProps(art)` makes
  them solid when the manifest says so.
- **Weapon pictures** (`builtin/weapons/`, `weapons.json`): each weapon's frames,
  positioned on a 640×400 screen (`VIEW_BASE`), with the muzzle point of each frame (for a
  bow or crossbow, the arrow or bolt tip). Aim pictures (`aim`, `aimfire`) also have an
  `aim` point that the game puts on the crosshair. Bows have `idle, draw1, draw2, fire1,
  aim`; crossbows `idle, fire1, reload1, reload2, aim, aimfire`. Weapon pickups in
  `sprites.json` have `packs` and `tags` too.

- **Enemy sheets** (`builtin/enemies/`, `enemies.json`): one sheet per enemy from
  `tools/art/enemies.py`, with walk, attack, pain and death frames from five angles (the
  other three are mirrored), the frame size and where the feet are.

`getSprite(id)` and `WEAPON_FRAMES` read them. `textureExists(id)` is what validation uses
(`setProjectTextures` adds the project's own textures to it). A missing texture draws as a
magenta checkerboard, never as a crash; in the game the renderer also says once in the
console which picture name it could not find.

**Renamed assets** (`renamed.ts`): built-in creatures, weapons, voice presets and weapon
sound presets that were given new ids so they do not borrow other games' names (Shambler,
Revenant, Imp, Gravity gun), old id → new id. `normalizeProject` rewrites old ids when a
project is opened or imported (map objects, Game settings numbers, horde creatures);
`getCreature`, `getPackWeapon` and the voice and weapon sound lookups accept old ids; the
sfm API maps them; Continue saves keep a renamed weapon. Add a line there when a built-in
id changes, and never give an old id to something new. Where the built-in art, sound and
music come from: ASSETS.md.

### The user's own pictures (`src/editor/art.ts`, `PixelArtDialog.tsx`)

The pixel art maker draws on a 16, 32 or 64 pixel canvas. `pixelate` turns an imported
picture into pixel art: it shrinks the picture in halves, makes each pixel fully clear or
fully solid, and reduces the colours with a median-cut palette (8, 16, 32 or all).
`store.saveArt` stores the PNG in IndexedDB (`files` store, key `<projectId>/<file>`) and
adds an `AssetMeta` with `pixelArt: true`, `kind` texture or sprite, and a `category` for
textures. `store.art` keeps a decoded canvas of each, which the map, the texture pickers
(`textureCache.setCustom`) and the game (`runtime/textures.ts`) use. Textures paint like
built-in ones (`texture: <assetId>`); sprites are placed as `decoration` things.

### Sounds, sprite sheets, looks and adjusted textures (`src/project/media.ts`)

`media.ts` holds what the project file stores and the game reads:

- **Sounds.** `SoundId` and `GAME_SOUNDS` list every game sound. An imported sound is an
  `AssetMeta` of kind `sound` with `duration`. `store.importSound` checks the type
  (`AUDIO_TYPES`), size (20 MB) and length (10 minutes) by decoding it, then stores the
  bytes like pictures. `store.startRecording`/`stopRecording` use `MediaRecorder`.
  `settings.sounds` maps a `SoundId` to an asset id; `level.environment.music` is an asset
  id. The game decodes both when sound starts (`Game.loadAudio`); `Sounds.custom` holds
  the replacements, which `play()` uses instead of the made-in-code sound (placed in the
  world like the others). Music loops on its own gain, quieter in the pause menu.
- **Sprite sheets.** A sprite asset with `sheet: { frameW, frameH, animations }`; each
  animation has a name, frame numbers in play order, fps and loop. `sheetGrid`,
  `frameRect`, `pickAnimation` and `frameAt` work them out. The editor cuts frames
  (`adjust.ts` `cutFrame`) and gives the game each frame as an image `<assetId>#<n>`;
  `fitSquare` puts tall or wide frames on a square, standing on its bottom edge.
- **Looks.** `settings.looks` maps a `LookId` (`enemy_<id>`, `hand_<weapon>`, or a pickup,
  weapon, ammo or key thing type) to a sprite or sheet. The game uses the animations by
  name: enemies walk/attack/pain/death/idle (`drawEnemy`), weapons in hand idle, fire and
  reload (`ownWeaponOverlay`, drawn over the view at the picture's own size; reload is
  spread over the reload time), objects and decorations idle. A name not in the sheet
  falls back to the next (`pickAnimation`), then to the sheet's first animation.
- **Enemy views.** `<base>-front-side`, `<base>-side`, `<base>-back-side` and
  `<base>-back` animations show an enemy from that side. `runtime/enemies.ts` `viewOf`
  works out the side from the enemy's facing and the player's position;
  `pickViewAnimation` takes the nearest view drawn (`VIEW_FALLBACK`) and says whether to
  mirror it (side views are drawn facing right). The format is in
  [docs/SPRITE_SHEETS.md](docs/SPRITE_SHEETS.md).
- **Studio layers.** A sprite drawn in the Animation studio keeps `studio: StudioLayers`
  (kind, frame count, palette, every animation, and each layer as a PNG on the sheet's
  grid) so it reopens with its layers. `project/exporting.ts` `forGame` leaves them out of
  exported games.
- **Adjusted textures.** A texture asset with `adjust` (where it came from and the
  changes) and optionally `scale` (cells per repeat: 0.5, 1, 2 or 4). The picture is
  stored with the changes already made (`adjustTexture` in `src/editor/adjust.ts`), so the
  game only needs the scale: `buildMapMesh(..., scaleOf)` divides the texture
  coordinates of walls, floors and ceilings by it.

`normalizeProject` drops sounds, looks and music that point at a missing asset or the
wrong kind. Favourites and collections (`src/editor/favourites.ts`) are kept in
`localStorage`, not in projects, so they are the same in every project.

### The Animation studio (`src/studio/`, `StudioDialog.tsx`)

A drawing program for animated sprites, kept apart from the editor's store:

- `draw.ts`: pixel maths on packed colours (`0xAABBGGRR` in a `Uint32Array`): lines,
  rectangles, ellipses, flood fill, colour parsing and blending.
- `doc.ts`: the picture (`StudioDoc`): size, kind (`sprite`, `enemy`, `weapon`), frames,
  layers (each with a cel per frame, `null` when empty), animations and palette. `newDoc`
  lays out the animations of a kind (`SETS`, with views for enemies). Every change is a
  plain function on the doc.
- `sheet.ts`: `docToSheet` flattens the frames onto a grid eight wide, in the maker's own
  sheet format, leaving out animations with nothing drawn; `sheetToDoc` reads one back.
- `browser.ts`, `files.ts`: canvases, importing pictures into a frame, the kept layers
  (`encodeLayers`, `decodeLayers`), downloads (sheet + JSON, ×8, a zip of frames, the
  `.sfmsprite` file) and reading files back.
- `session.ts`: one shared `studio` session (the open doc, frame, layer, animation, undo
  as whole-doc snapshots, at most 60 steps and 160 MB). The window reads it with
  `useSyncExternalStore`; `window.studio` (`api.ts`, [docs/STUDIO_API.md](docs/STUDIO_API.md))
  drives the same session, so a script's drawing shows in the window and can be undone.
- `store.saveStudio` saves the sheet and its layers as a sprite asset (and optionally a
  look). The drawing tools follow the approach of cosprite (MIT), credited in `draw.ts`
  and ASSET_LICENSES.md; no code was copied.

## Map drawing (`src/editor/map/render.ts`)

`drawMap(ctx, params)` draws, in order: textured cells (walls bevelled, floors tinted by
height and darkened by light), edges (dark outline against solids, amber for walkable
steps, red for ledges too high to climb), doors with key colours, stair arrows, optional
height numbers, problem hatching, grid, selection, the player start, the tool preview,
and the hover outline. Under the current floor it draws a faint ghost of the floor below
(darker through openings), and rain streaks over sky cells when the map has rain.
`drawThumbnail` makes the small map pictures for the project browser.

## The game (`src/runtime/`)

The game reads one map and nothing else. The editor's Play button hands it the current
map; the game never changes the project.

- **`mesh.ts`** turns the space model into triangles once, when the game starts: a floor
  surface at the bottom of every span (except pits), a ceiling at the top (except open
  sky), and wall faces wherever a neighbouring column is solid at that height, split at
  storey boundaries so each storey's part of a wall uses that floor's texture. Seen from
  the side, the walls of a sky column rise to the top of the building. Units: 1 world unit
  = 1 cell; height steps are 1/8 (`UNIT`). World X = map x, Z = map y, Y = up.
- **`renderer.ts`** (WebGL 2) draws, in order: the sky (gradient, clouds and stars made in
  the shader; overcast when raining), the map, moving things (doors, sprites), and rain as
  short lines. All textures live in one texture array (64×64 each, with mipmaps), so the
  whole map is one draw call. Fog is exponential and coloured by the map's fog settings;
  light falls off with distance; side walls are slightly darker. The picture is drawn
  into a small framebuffer and scaled up with sharp pixels:
  | Style | Picture height | Extras |
  | --- | --- | --- |
  | Authentic DOS Era | 200 lines | ordered dithering, no texture smoothing |
  | Enhanced 90s | 400 lines | mipmaps for distant textures |
  | High-Resolution Retro | the screen's own | mipmaps; texture pixels stay sharp up close |
- **`player.ts`** moves the player with the same rules as the validator: in each column
  the player's 0.24-cell radius overlaps, it finds the highest span the feet can stand in
  (at most 2 steps up, at least 6 steps of room) and takes the highest floor and lowest
  ceiling of those. Movement is split into small steps along x and y, so the player
  slides along walls. Gravity pulls the player down ledges and through openings. The eye
  eases up stairs and drops instantly.
- **`game.ts`** runs the simulation in fixed steps of 1/60 s, separately from drawing, so
  it behaves the same on every computer and tests can run it instantly
  (`simulate(controls, seconds)`). Doors are boxes that rise into the ceiling and block
  the player's headroom until they are high enough; they wait four seconds, then close
  unless the player is under them. Rain keeps about 1,400 drops around the player, each
  falling to the bottom of the open-sky span of its column. The rain sound is filtered
  noise made in code.
- **`textures.ts`** loads the built-in textures and sprites (embedded in the single
  file), the weapon pictures, and the test sprite made in code.
- **`weapons.ts`** is the table of the 28 weapons: fire rate, magazine, reload time,
  pellets, spread, range, damage, projectiles (rockets, grenades, plasma, arrows and
  bolts), minigun spin-up, firing animation, and how much the muzzle flash lights the
  room. Bows and crossbows carry `archery` settings (draw time, power of a quick shot,
  speed, drop, wander, head-shot and critical damage, piercing, recovery), which the
  creator's game settings override.
- **Projectiles in `game.ts`** share one list (`rockets`, each with a `kind`): rockets
  explode, grenades fall, bounce and go off after two seconds, plasma flies straight,
  arrows and bolts fall a little, can go through enemies (`pierce`), hit harder on the
  head (the top fifth of the body), and may leave an arrow or bolt pickup where they land.
- **Bows** (`tickWeapon`): holding fire draws (`drawing`, `drawn` 0 to 1); letting go
  fires with that power. Their magazine is one arrow and the "reload" is nocking the next.
- **Aiming down the sights** (`tickAim`, `src/project/aiming.ts`): off unless the creator
  chooses hold or toggle. `aimT` (0 to 1) raises the weapon; it zooms the renderer's field
  of view, slows looking and walking, and narrows the spread. A scope hides the weapon and
  the player screen draws the scope; Shift holds the breath to stop the sway.
- **Controllers** (`src/player/gamepad.ts`): the Gamepad API, read once a frame through
  `game.onFrame`. It writes the controls only while the controller holds them, so the
  keyboard, mouse and touch keep working; unplugging lets go of what it held.
- **Glowing lamps:** sprites with `glow` in `sprites.json` (colour, reach, strength) light
  the world near them, as do rockets, plasma and fireballs. The 16 nearest to the camera
  go to the world shader each frame. They are not blocked by walls.
- **The flashlight** (`src/project/flashlight.ts`, `tickTorch`): a cone light in the world
  shader from the player's eye, with an optional battery, battery pickups and recharge
  stations.
- **Hands** (`src/project/hands.ts`, Game settings → Hands): the built-in weapon pictures
  carry the hands in grey with a code in the alpha channel (254 skin, 253 nail, 252
  fingertip, 251 wrist, 250 sleeve; written by `tools/art/sprites.py`). `loadWeaponImages`
  colours each coded pixel through a shadow–colour–highlight ramp picked from
  `settings.hands` (skin, gloves, sleeve) and makes it opaque, once when a game loads.
  Size scales the weapon picture; left-handed mirrors it (`OverlayItem.flip`). Reload
  pictures `reload1…reloadN` play evenly over the reload time.
- **Floors that hurt:** `floorHazard(cell)` (powers.ts) is the cell's own `hazard`, else
  the hazard its floor texture implies (lava, acid, slime), unless the cell says `'none'`.
  Players, bots and (unless `settings.hazardEnemies` is off) enemies are hurt once a second.
- **Arrows and bolts** in flight are drawn as two crossed quads along their direction
  (`shaft` in game.ts), so they point the way they fly from any side.
- **`sound.ts`** makes every game sound from tones and filtered noise (WebAudio), sharing
  the rain sound's audio context. No sound files.
- **Weapons and pickups in `game.ts`:**
  - Shots are traced through the space model (`trace`) and leave a puff where they hit.
  - Rockets fly in small steps and explode on anything solid. The blast hurts the player
    at half strength, armor takes a third, and it pushes the player up.
  - Pickups are taken by walking within 0.55 cells of them. Health is taken only when
    hurt; a weapon is always taken and goes into the player's hands.
  - Switching lowers one weapon and raises the next. Reloading dips it.
  - The renderer draws the weapon as a screen overlay in the same low-resolution picture
    as the world. Its light follows the room the player is in and the muzzle flash.
- **Jumping (`player.ts`):** `Mover.jump` needs the player on the ground and headroom
  above. It rises `JUMP_HEIGHT` (3.2 steps) under gravity. The game ignores it when the
  creator turned `allowJump` off.
- **Enemies (`enemies.ts`, `nav.ts`):** each enemy is a small state machine: idle, chase,
  attack, pain, dead. Idle enemies wake when they see the player (within their sight
  distance and in front of them, or anywhere close) or hear a shot nearby; ambush
  enemies only by sight. `nav.ts` grows a distance map from the player's span with the
  same walking rules as the player; enemies step to the neighbouring cell closest to the
  player, open ordinary doors on the way, and wait at locked or switch-only doors. The
  soldier fires bursts (hit chance falls with distance), the zombie and skitter attack up
  close (the skitter leaps), the demon throws fireballs that fly and can be dodged.
  The sprite shown depends on the angle between the
  enemy's facing and the camera (eight directions from five drawn angles).
- **Ammunition:** each weapon uses bullets, shells or rockets (`WEAPON_AMMO`), with a
  carried reserve up to `AMMO_MAX`. Reloading fills the magazine from the reserve; when a
  weapon has nothing left the player switches to the best weapon that has ammunition, or
  the knife.
- **Keys, switches and the exit:** keys are held for the current map. A locked door says
  which key it needs; switch-only doors say so. Switches toggle their doors; a button opens
  its doors for six seconds and springs back after one. Walking onto an `exit`, or using an exit switch,
  ends the map. The game reports kills, items and time.
- **Difficulty:** the game starts on the chosen difficulty and applies `enemyStats`,
  `keptByCount`, `appearsOn`, damage to the player, starting health and ammunition, and
  pickup amounts. Changing it in the pause menu starts the map again.
- **Classic features (0.7):**
  - *Lifts* (`lifts.ts`): `collectLifts` groups joined lift cells with the same settings.
    The space model gives a lift span both heights (`liftTop`) so walking checks and the
    map checker know it joins the floor at both ends. The mover stands on the lift's
    current height (`Mover.liftNow`); a lift carries the player, enemies, pickups and
    barrels, and turns back if going up would squeeze someone. Its top and sides are drawn
    each frame, not baked into the mesh.
  - *Secrets*: joined secret cells form one secret, found when the player steps in.
  - *Floors that hurt*: damage every second from the game rules, unless the hazard suit
    is on. The floor texture can scroll (`FX_FLOW`).
  - *Light effects*: every vertex carries an `fx` code (kind + phase), and the world
    shader (`fxLight`, `uTime`) changes the light. Phases come from 4×4 blocks of cells,
    so a room's lights move together. A vertex is 9 floats.
  - *Barrels*: solid, hit by shots (with the same aim help as enemies), rockets and
    fireballs, and set each other off after a short fuse. `blast()` is shared with
    rockets.
  - *Teleporters*: the player arrives on the destination facing its angle, and must step
    off before the pad works again. Whoever stands there is crushed.
  - *Power-ups*: a map of timers (`Infinity` until the map ends), with the numbers from
    the game rules. The HUD shows timers and a tint.
  - *Automap* (`player/Automap.tsx`): cells the player has seen (96 rays every 0.2 s),
    or all of them after the computer map. Doors, lifts, exits and teleporters are
    marked.
  - *Quick save* (F5, F9): `snapshot()` and `restore()` copy the whole game state in
    memory (enemies, doors, lifts, pickups, story progress), for the current map only.
  - *Bosses*: any enemy with `boss: true`, and the Warlord, show a health bar.
- **Next map:** `PlayView` plays the project's maps in list order. Health, armor, weapons
  and ammunition carry over; keys do not. Each game gets a fresh canvas, because stopping
  a game releases its WebGL context.

The playtest screen (`editor/components/PlayView.tsx`) adds the following:

- **The HUD:** map and floor name, difficulty, health, armor, keys held, the weapon,
  its magazine and reserve, weapon numbers you can tap, pickup and hurt flashes, the
  death screen and the "map complete" screen (kills, items, time; next map, play again).
- **The pause menu:** resume, restart, difficulty (when the creator lets players choose),
  rain, touch controls, keyboard layout, visual style, back to the editor.
- **Two keyboard layouts**, stored in localStorage `sfm.play.controls`: standard (Space
  jumps) and alternative (Space shoots, V jumps).
- **Touch controls:** the left half of the screen is a floating stick and the right half
  looks around. Buttons for fire (hold), jump, reload, switch weapon, use and pause.

## Automation API (`window.sfm`, `src/api/automation.ts`)

Stable, documented operations for scripts, tests and coding agents. The full guide
for building maps with it is [docs/MAP_SCRIPTING.md](docs/MAP_SCRIPTING.md);
`tools/scripted-map.mjs` is a worked example (`npm run map:example`).
Coordinates are cells, on the current floor. Every call goes through the same commands
and undo history as the mouse, so anything a script does can be undone by the user.

- Read: `getProject()`, `getLevel()`, `getCell(x, y)`, `floors()`, `problems()`,
  `textures()`, `templates()`, `getView()`, `history()`, `isDirty()`, `listProjects()`
- Projects: `newProject(name, template)`, `openProject(id)`, `save()`, `addMap(template, name)`, `switchMap(id)`
- Floors: `switchFloor(idOrIndex)`, `addFloor('top' | 'bottom')`
- Map settings: `setEnvironment({ rain, fogDensity, … })`, `setView({ zoom, x, y })`
- Build: `createRoom(x, y, w, h, opts)`, `connect(from, to, opts)`,
  `createStairs(from, to, opts)`, `placeDoor(x, y, opts)`, `placePlayerStart(x, y, angle)`,
  `paint(cells, what, texture)`, `fill(x, y, layer, texture)`
- Objects: `placeThing(x, y, type, { angle, props })` (e.g. `'weapon_shotgun'`,
  `'enemy_zombie'`, `'switch'`; returns the new id or `null`), `things()`,
  `removeThing(id)`, `thingTypes()`, `setThingProps(id, patch)`,
  `linkDoor(switchId, x, y)` (toggles), `setAllowJump(on)`. `placeDoor` takes `key` and
  `remote`.
- Game rules: `gameSettings()`, `setGameSettings(patch)` (only the parts given change;
  one undo step)
- Pictures: `art()` lists the project's own pictures; `addArt(name, kind, rows,
  category)` makes one from rows of colour strings
- Edit selection: `select(cells)`, `selectRoom(x, y)`, `setHeights({…})`, `setLight(n)`, `setTexture(slot, id)`
- `undo()`, `redo()`, `setTool(id)`
- The game: `play.start()`, `play.stop()`, `play.state()` (position, floor, doors,
  rain…), `play.simulate(controls, seconds)`, `play.face(angle, pitch)`,
  `play.teleport(x, y, floor)`, `play.setRain(on)`, `play.setPreset(style)`,
  `play.addSprite(x, y, floor)`, `play.sample()` (brightness of the last picture)
- Playing with weapons: `play.simulate()` also takes `fire`, `jump`, `reload`,
  `weapon: 'shotgun'` and `cycle: 1`. Other calls: `play.fire(seconds)`,
  `play.give(weapon)`, `play.setCondition(health, armor)`, `play.damage(n)`,
  `play.restart()`. `play.holdTime()` stops game time from running by itself, so a test
  moves it only with `simulate`. `play.state()` adds health, armor, weapon, ammo,
  shots, the last hit, puffs, explosions, rockets and pickups.
- Gameplay (version 4): `play.setDifficulty(d)` (starts the map again on it),
  `play.setReserve(ammo, n)`, `play.wakeAll()`, `play.moveEnemy(id, x, y, floor)`,
  `play.use(seconds)` (E), `play.navDistance(x, y, floor)`. `play.state()` adds the
  difficulty, keys, reserve ammunition, enemies (mode, health, position, frame),
  fireballs, kills and whether the map is done.
- Own media (0.5.0): `play.state().audio` (which game sounds use the creator's sounds,
  the last sound played and whether it was the creator's, the music: none, loading or
  playing, and the Music switch). An enemy with a Look reports its own frame
  (`<assetId>#<n>`) as `frame`. `art()` lists sprite sheets and adjusted textures with
  their `sheet`, `adjust` and `scale`.
- Version 5 (0.7): `setLift(cells, lift)`, `setSecret(cells, on)`,
  `setHazard(cells, kind)`, `setLightEffect(cells, fx)`, `placeTeleporter(x, y, destX,
  destY, opts)`, `linkSwitch(id, x, y)` (doors and lifts), `copyArea(rect | cells)`,
  `pasteArea(x, y)`, `powerUps()`, `hazards()`, `setGameSettings` with `powerups`,
  `hazards` and `barrels`, `backupFile()` and `importBackup(base64)` (a `.sfm` file as
  base64), `play.quickSave()`, `play.quickLoad()`, `play.automap()`. `play.state()` adds
  `lifts`, `barrels`, `teleporters`, `powers`, `secrets`, `hazard`, `maxAmmo` and
  `mapRevealed`.
- Version 8 (0.10): `addSheet(name, png, sheet)` adds a sprite sheet from a PNG data URL
  and its description; `setLook(look, assetId | null)` sets or clears a look. The studio
  has its own API, `window.studio` ([docs/STUDIO_API.md](docs/STUDIO_API.md)).
- Version 9 (0.10): dialogue: `addSpeaker`, `addDialogue`, `addLine`, `setLine`,
  `addChoice`, `triggerDialogue`, `speakers()`, `dialogues()`; `play.dialogue()`,
  `play.talk(id)`, `play.dialogueNext()`, `play.choose(i)`, `play.said()`,
  `play.voices()` ([docs/SFM_API.md](docs/SFM_API.md)).
- Version 10 (0.10): water: `setWater(area, { depth, colour, current, hazard, sink,
  keepFloor })`, `getWater(x, y)`; `play.simulate` takes `rise`; `play.state().water`.

Example (browser console):

```js
await sfm.newProject('Script Test', 'empty');
sfm.createRoom(4, 4, 10, 8);
sfm.createRoom(20, 4, 10, 8, { floorHeight: 2, wall: 'wall_brick' });
sfm.connect({ x: 12, y: 8 }, { x: 22, y: 8 });
sfm.placePlayerStart(7, 8, 0);
sfm.problems().map((p) => p.id);   // → ['no-exit'] (a note: the map has no exit yet)
```

## Builds

- `vite.config.ts` inlines every image and font (`assetsInlineLimit`) and emits one JS
  and one CSS file.
- `tools/single-file.mjs` then inlines those into `release/Simple FPS Maker.html` and
  checks that nothing still points at a separate file. `--ship` copies it to Downloads.
- The page works from `file://` in Chrome (IndexedDB is available there), and Play works
  there too. This is covered by an end-to-end test.

## Plans the v3 "First task" asked for

### Episodes and campaigns (Phase 8)

Built in 0.6.0, close to this plan: episodes and campaigns are lists of ids on top of
`project.levels`, so a map is edited once and used anywhere (see "Story, episodes and
campaigns" above). Old projects have none and play every map in order. Keys are never
carried to the next map.

### One project format for desktop and phone

There is one format and one editor. The phone layout is a different arrangement of the
same panels and commands (`compact`), and every edit, whether from a mouse, a finger, a
script or a coding agent, goes through the same operations and undo history. A `.sfm` backup made
on a phone opens on a computer and the other way round. Projects are stored in the
browser on each device; moving them is done with backup files (later, optionally, a
folder the user picks).

### Android APK (Phase 10)

Built in 0.6.0 differently from this plan: instead of Capacitor, the export writes a
small Android Studio project by itself (a full-screen WebView with the game page in its
assets), because building needs the Android SDK and a JDK, which aren't installed. With
them, the same project could be built on this PC. Signing is unchanged: a key made once and
kept by the owner. See EXPORT_GUIDE.md, section E.

The owner asked for a ready-to-install `.apk` as well (2026-12-06), and it is now the
main Android choice. A small "shell" app (`android-shell/`: a full-screen WebView that
serves `assets/game.html` from `https://appassets.androidplatform.net/`) is built once
on GitHub's build machines (`.github/workflows/android-shell.yml`) and committed as
`src/export/apk/shell.apk`, which the editor carries inside. An export copies the shell,
patches its binary manifest (app id, name, version, orientation), puts the game page and
icon in, writes the ZIP aligned, and signs it in the browser (APK Signature Scheme v2,
RSA 2048 through WebCrypto). The key is made at the first APK export and kept in the
project (`settings.export.signingKey`), never in exported games. Nothing is installed on
the creator's computer. See EXPORT_GUIDE.md, section E.

### Multiplayer and online play (0.8.0)

Built in 0.8.0, behind **Advanced mode** (`settings.multiplayer.enabled`).

- **Modes** (`src/project/multiplayer.ts`): deathmatch, team deathmatch, co-op (campaign
  or one mission) and horde, each with its settings. Maps say which modes they offer
  (`level.modes`, absent: all); objects say which modes they appear in (`props.modes`,
  a comma list including `single`). Marker things (`start_dm`, `start_red`,
  `start_blue`, `start_coop`, `horde_spawn`) are never drawn in the game.
- **Fighters** (`src/runtime/fighters.ts`): everyone in a game, this player included.
  The local fighter's position *is* `game.player`. Others are drawn from one player sprite
  sheet recoloured per player (armour in a key hue, see `players.json`).
- **The match** (`src/runtime/match.ts`): scores, the clock, the kill feed text, respawn
  waits, horde waves (size `firstWave × (1 + growth)^(wave − 1)`, at most 18 alive at once,
  a boss every N waves). Runs on the host only; guests copy its status from snapshots.
- **Bots** (`src/runtime/bots.ts`): pick a foe they can see (0.2 s), choose a weapon for
  the distance, strafe and keep range, otherwise walk to a goal (health when hurt, a weapon
  they lack, armour, the leader in co-op, a roam spot) on their own BFS distance map,
  open doors, jump when stuck, aim with a skill-based error and reaction time.
- **Enemies** take a target (`EnemyHost.target`): the nearest player they can see.
- **Online** (`src/net/`): star topology over WebRTC data channels (one reliable ordered,
  one unreliable). The host's Game runs enemies, doors, lifts, items, barrels, rockets,
  bots and the match, and sends snapshots ~15 times a second (fighters, moving enemies by
  id, doors and lifts while moving and once a second, rockets, effects, sounds, match
  status twice a second). Each guest runs its own player (movement, weapons, its own hit
  tests) and sends its state ~20 times a second, and events (hit, rocket, use, take,
  story: used/read/took a thing, heal at a station, died, exit). The host answers with
  events (hurt, give, item taken or back, enemy, show, hide, light, switch, station charge,
  barrel, key, message, sound, music, story sequence, document, finish, over). Nothing that
  arrives is trusted: `guestEvent`/`guestState`/`hostEvent` in protocol.ts check shapes and
  numbers and pass only what that side may send. The host owns the facts about each guest
  (`netTrust`): where it is (moved by its states as a player walks, round walls, up steps,
  ledges a jump reaches, lifts and falls, at the map's height, through doors open in the
  last second (its states come late), no faster than a run or a speed power-up the host
  saw it take, jumping only by a real teleporter pad it stood on, or to a start once a
  death the host counted is over), whether it is dead, and what it has to shoot
  with (its start kit, or what it carried from the last map, plus pickups the host gave
  it; ammunition counted). Guests are drawn and hit there, and what a guest takes, uses,
  reads, heals at or exits by must be in reach and sight of it (an event waits a few
  seconds for the guest to get there). A hit names its weapon and shot number: a weapon
  it has, no more pellets than it fires, each no harder than it hits (with power-ups the
  host saw), no sooner than it fires again or a switch takes, with ammunition, and the
  target in range and sight of where the guest is or was a moment ago (the host keeps
  everyone's places for the last ~0.9 s, so lag is fair). Its rockets are the host's own:
  from its eyes, the way it aimed, at the weapon's speed, boosted only with a damage
  power-up, a dozen in the air at most. A guest's death counts once a life.
  Signalling is by hand: the invite and reply codes are minified SDP
  (ICE user name and password, DTLS fingerprint, UDP candidates), base64url. With
  "Over the internet" on, browsers use Google's public STUN server; no TURN relay, so some
  strict networks cannot connect (stated in the game and the manual).
- **Different copies:** the guest's hello carries a hash of its package; when it differs
  from the host's, the host sends its `.sfm` package in 16 KB chunks and the guest plays
  that bundle. `NET_PROTOCOL` must match.
- **Limits:** no joining a map already started; the host leaving ends the game; in co-op
  cutscenes are skipped and map events run on the host only.

### AI editing (dropped)

The owner dropped the built-in AI tool on 2026-12-06. `window.sfm` stays: scripts and
outside coding agents use it to build maps (docs/MAP_SCRIPTING.md).

