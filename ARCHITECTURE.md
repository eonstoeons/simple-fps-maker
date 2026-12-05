# Architecture

This document explains how Simple FPS Maker is put together, so that a person or another
AI coding agent can find their way around quickly. The product brief is
[docs/MASTER_SPEC.md](docs/MASTER_SPEC.md).

## Choices in one paragraph

TypeScript + React + Vite for the editor. A plain 2D canvas draws the map. Projects are
plain JSON objects stored in IndexedDB. The level format is a **grid of cells with a
floor height and a ceiling height per cell**, so that stairs, raised platforms, lowered
ceilings and raising doors are real geometry, and a fast grid raycaster (Phase 2) can draw
them. There is no server: the whole app ships as one self-contained HTML file. Desktop
builds (Phase 6) wrap the same runtime in Electron.

Why a grid and not free-form sectors: a grid is far easier for beginners to draw on
("paint rooms like pixels"), easy to validate, easy for scripts and AI tools to edit
(`createRoom(x, y, w, h)`), and fast to raycast. Per-cell heights give most of what
sectors offer for this kind of game (stairs, ledges, height-varied rooms, sky openings).

### Reuse from the workspace

The owner's other game projects in this workspace (VILE BULLET, NIGHT SHIFT, EONFOLD and
others) were deliberately kept out of this codebase, as the owner asked (docs/OWNER_NOTES.md,
note 1). No code or art was copied from them or from any commercial game. Two working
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
  api/         window.sfm automation API (scripts, tests, future AI tools).
  app/         App shell: home screen vs editor, global handlers.
  runtime/     (Phase 2) the game: renderer, movement, collision. Reads a Project only.
  export/      (Phase 6) HTML exporter and desktop packaging.
```

Dependency direction: `project` depends on nothing else. `editor` and `api` depend on
`project` and `assets`. The Phase 2 `runtime` will depend only on `project` and `assets`,
never on `editor`: that is what lets an exported game run without the editor.

## The data model (`src/project/types.ts`)

A **Project** holds `levels` (maps), `assets` (metadata for imported files), and
`settings` (game title, start map). It never holds UI state.

A **Level** is `width × height` cells stored row by row (`cells[y * width + x]`), plus
`things` (placed objects) and an `environment` (sky, fog, ambient light, music).

A **Cell** is:

| Field | Meaning |
| --- | --- |
| `kind` | `empty` (outside the level, solid to the game), `wall` (solid block) or `floor` (open space) |
| `wall` | Wall texture. For floor cells: the texture of this cell's risers (step faces) and the face under a lowered ceiling |
| `floor`, `ceiling` | Textures. `ceiling: 'sky'` means open to the sky |
| `floorHeight`, `ceilingHeight` | Whole numbers in **height steps**. 8 steps = one standard wall, as tall as a cell is wide |
| `light` | 0 to 100 |
| `door` | `null`, or `{ texture, key }`. A door is a block that rises into the ceiling when opened |

Rules the editor, validator and runtime all share:

- The player can step up at most `MAX_STEP_UP = 2` steps and needs `PLAYER_HEIGHT = 6`
  steps of headroom (`canStep` in validate.ts).
- Stairs are just consecutive floor cells whose heights go up by 1 or 2.
- A riser or lintel face uses the `wall` texture of the cell that sticks out (the higher
  floor or the lower ceiling).

A **Thing** has a stable `id`, a `type` (only `player_start` in Phase 1), a position in
map units (cell centres are `x + 0.5`), an `angle` in degrees (0 = east, 90 = south)
and free-form `props`. Enemies, pickups and decorations (Phases 3–4) will be Things.

IDs are random and stable (`makeId('lvl')`, etc.), so references survive renaming and reordering.

## Level operations (`src/project/ops.ts`)

Every edit is a **pure function** `(level, …) → new level`. Nothing is changed in place:
a `CellWriter` copies the cell array once and replaces only the cells that change.
Untouched cells are shared between versions, which keeps undo cheap.

Main operations: `createRoom`, `createCorridor` (cuts through walls, keeps existing
floor), `planStairs`/`createStairs`, `placeDoor`/`removeDoor`, `paintCells`, `fillArea`,
`roomRegion` (what a double-click selects), `updateCells`, `shiftFloors`,
`shiftCeilings`, `setHeights`, `setPlayerStart`, `updateThing`, `removeThings`,
`resizeLevel`, `duplicateLevel`.

## Validation (`src/project/validate.ts`)

`validateLevel(level, textureExists)` returns a list of **problems** with a severity,
a plain-English message and hint, and the cells involved: no player start, start inside a
wall or under a low ceiling, more than one start, areas that cannot be reached from the
start (a flood fill using the same step rules as the player), doors without a wall on both
sides, ceilings too low to walk under, missing textures, open edges onto the void. The
editor caches results per level object (`editor/problems.ts`).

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
  mouse drags into commands and shows a live preview by running the same operation on a
  copy of the level.

## Storage (`src/project/storage.ts`)

IndexedDB database `simple-fps-maker`:

| Store | Holds |
| --- | --- |
| `meta` | name, dates, map count and thumbnail for the project browser |
| `data` | the saved Project |
| `backup` | the previous save (the old `data` moves here on every save) |
| `autosave` | a **recovery copy** of unsaved changes, written a few seconds after each change and when the page is hidden or closed |
| `files` | imported asset files (Phase 3), keyed `<projectId>/<assetId>` |

Safety rules: autosave never overwrites the saved project, it only keeps a recovery copy.
On opening a project with a newer recovery copy, the editor asks whether to restore it.
Saving clears it. A project that fails to load offers its backup.

Everything read from storage or a file goes through `normalizeProject`
(`project/normalize.ts`). It repairs damaged data (truncated grids, bad heights, duplicate
IDs, missing start map…) and returns a plain list of what it fixed, which the editor shows.
It refuses files from a newer format version instead of guessing.

## Project packages (`.sfm`)

`Backup` and `Import project` use a ZIP file (`project/zip.ts`, `project/package.ts`)
containing `manifest.json`, `project.json`, and `assets/<assetId>` for every imported file.
Built-in textures are referenced by ID and not copied. The ZIP code has no dependencies
(CRC-32 + the browser's built-in deflate). Import also accepts a bare `project.json`.

## Built-in assets (`src/assets/`)

20 original textures (64×64 PNG) and `textures.json` (id, name, category, average
colour). They are generated by `tools/art/textures.py` (see ASSET_LICENSES.md) and inlined
into the build. `textureExists(id)` is what validation uses. A missing texture draws as a
magenta checkerboard, never as a crash.

## Map drawing (`src/editor/map/render.ts`)

`drawMap(ctx, params)` draws, in order: textured cells (walls bevelled, floors tinted by
height and darkened by light), edges (dark outline against solids, amber for walkable
steps, red for ledges too high to climb), doors with key colours, stair arrows, optional
height numbers, problem hatching, grid, selection, the player start, the tool preview,
and the hover outline. `drawThumbnail` makes the small map pictures for the project browser.

## The game renderer (Phase 2 plan)

The runtime (`src/runtime/`, not yet written) will be a **software grid raycaster**
drawing into a low-resolution framebuffer that is scaled up with sharp pixels:

1. For each screen column, march a ray through the grid (DDA).
2. Draw front to back with per-column top/bottom clip limits. At each cell boundary,
   compare the heights of the two cells: draw the **lower wall piece** (the riser where
   the floor goes up) and the **upper wall piece** (where the ceiling comes down), then
   floor and ceiling spans between them. Stop at a solid wall.
3. Floors and ceilings are textured per pixel. A `sky` ceiling draws the panoramic sky.
4. Distance fog and per-cell light shade everything. A depth buffer lets sprites
   (enemies, pickups) be drawn correctly behind or in front of walls.
5. Looking up and down uses y-shearing (classic, no distortion of walls).
6. Doors: a door cell's ceiling animates down to its floor when closed and back up when
   opened, so a door is just a cell whose ceiling height moves.

Player movement uses the same `canStep` rule as the validator, so whatever the Problems
panel calls "reachable" is what the player can actually reach.

## Automation API (`window.sfm`, `src/api/automation.ts`)

Stable, documented operations for scripts, tests and (later) an MCP server or AI assistant.
Coordinates are cells. Every call goes through the same commands and undo history as the
mouse, so anything a script does can be undone by the user.

- Read: `getProject()`, `getLevel()`, `getCell(x, y)`, `problems()`, `textures()`,
  `templates()`, `getView()`, `isDirty()`, `listProjects()`
- Projects: `newProject(name, template)`, `openProject(id)`, `save()`, `addMap(template, name)`, `switchMap(id)`
- Build: `createRoom(x, y, w, h, opts)`, `connect(from, to, opts)`,
  `createStairs(from, to, opts)`, `placeDoor(x, y, opts)`, `placePlayerStart(x, y, angle)`,
  `paint(cells, what, texture)`, `fill(x, y, layer, texture)`
- Edit selection: `select(cells)`, `selectRoom(x, y)`, `setHeights({…})`, `setLight(n)`, `setTexture(slot, id)`
- `undo()`, `redo()`, `setTool(id)`. `playtest()` arrives in Phase 2.

Example (browser console):

```js
await sfm.newProject('Script Test', 'empty');
sfm.createRoom(4, 4, 10, 8);
sfm.createRoom(20, 4, 10, 8, { floorHeight: 2, wall: 'wall_brick' });
sfm.connect({ x: 12, y: 8 }, { x: 22, y: 8 });
sfm.placePlayerStart(7, 8, 0);
sfm.problems();   // → []
```

## Builds

- `vite.config.ts` inlines every image and font (`assetsInlineLimit`) and emits one JS
  and one CSS file.
- `tools/single-file.mjs` then inlines those into `release/Simple FPS Maker.html` and
  checks that nothing still points at a separate file. `--ship` copies it to Downloads.
- The page works from `file://` in Chrome (IndexedDB is available there). This is
  covered by an end-to-end test.
