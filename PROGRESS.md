# Progress

Status of each phase against [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). Newest first.

## First prototype of the new plan (spec v3). Built, waiting for the owner's review

Date: 2026-12-05. Version `0.2.0-alpha.prototype`.
Try it: `Downloads\Simple FPS Maker.html` in Chrome or Edge, on a computer or a phone.

The owner sent a bigger specification (v3, now `docs/MASTER_SPEC.md`) with 12 phases.
Its "First task" asks for the smallest prototype that proves rendering, vertical floors,
stairs, player movement, a responsive editing interface and touchscreen interaction.
That is what this round built, plus the owner's own request: **rain on and off**.

### What works

**Floors (up to 64 per map)**
- Every map is a stack of floors. Each floor has a name and a height, 10 steps (one
  storey) apart by default.
- A floor panel on the map works like lift buttons: B1, G, 2, 3… Add a floor on top or
  underneath (basements). Rename, duplicate, move up or down, delete (it asks first if
  the floor is not empty). Shift+Page Up / Page Down switch floors.
- The floor below shows faintly under the one you are editing, so upper floors line up
  with the rooms beneath. The "Floor below" view switch turns this off.
- New floor texture **Opening**: a hole in the floor down to the floor below
  (stairwells, balconies, holes to drop through).
- New Stairs option **To floor above**: the stairs climb exactly to the next floor's
  height, whatever it is, and join it by themselves. No hole needs cutting.
- Problems now checks across floors: whether every floor can be reached by walking from
  the start, holes with nothing under them, and low ceilings where floors overlap.
- New template **Courtyard House**: two floors joined by stairs, a balcony over an
  open-air courtyard, and rain.

**Play (the real game, inside the editor)**
- The **Play** button (F5) runs the current map in the game. Errors such as a missing
  player start are listed instead, so you know what to fix.
- 3D rendering on the graphics card (WebGL 2): textured walls, floors, ceilings, steps,
  sky, fog and light, with rooms above rooms.
- Three visual styles in the pause menu: Authentic DOS Era (low resolution, dithered),
  Enhanced 90s, High-Resolution Retro. The choice is remembered.
- Walk (W A S D / arrows), run (Shift), mouse look (click the game first), climb stairs
  from floor to floor, drop down ledges and holes. The player follows the same step and
  headroom rules as the Problems check, so "reachable" in the editor means reachable in the game.
- Doors open with E or Space and close again after a few seconds. They never close on
  the player. A door that needs a key says so ("It needs the red key"); keys to pick up
  come with gameplay in Phase 5.
- The floor you are on is shown at the top of the screen.
- Pause (Esc): Resume, Restart, Rain on/off, Touch controls on/off, Visual style,
  Back to the editor.

**Rain on and off** (the owner's request)
- For the creator: a Rain switch for each map in the Properties panel (Atmosphere,
  shown when nothing is selected), with Fog and Darkness sliders. The editor shows rain
  streaks over open-sky areas.
- In the game, rain falls only where the ceiling is open sky, stops at the ground, and
  never falls indoors or under a balcony. The sky clouds over, and there is a soft rain
  sound.
- For the player: Rain on/off in the pause menu. It works both ways: a creator's rainy
  map can be played dry, and a dry map can be played with rain.

**Phones and tablets**
- The editor rearranges itself on small screens (phones in either direction, small
  windows): the library and the properties slide over the map instead of squeezing it,
  the toolbar becomes icons with Play kept in front, and messages appear at the top.
- Touch on the map: one finger draws with the current tool, two fingers pinch to zoom
  and move the map (without painting anything), and holding a finger down opens the menu
  that right-click opens on a computer.
- Playing on a touch screen: drag on the left half to move (the stick appears under your
  thumb; push it to the edge to run), drag on the right half to look, tap the hand to
  open doors, and the pause button at the top right. Touch controls switch on by
  themselves on touch screens and can be switched in the pause menu.

**Other**
- "Coming in Phase N" labels follow the new 12-phase plan.
- `window.sfm` gained floors (`floors`, `switchFloor`, `addFloor`), `setEnvironment`
  (rain, fog), `setView`, `history`, and `sfm.play` to start, drive and read the game.
- Projects saved by the Phase 1 build open unchanged (they become single-floor maps).
  Saved maps are packed, so a 64-floor map stays small on disk.

### What was tested

- 63 unit tests (Vitest), including a 64-floor tower that the checker can walk from the
  bottom to the top, old Phase 1 projects opening correctly, and packed maps under a
  tenth of their unpacked size.
- 17 browser tests in Chrome, using the real app:
  - Courtyard House: walk up the stairs to Floor 2 and back down; a closed door blocks the
    way until opened; rain falls in the courtyard; the balcony; rain turned off in the
    pause menu; all three visual styles drawn; back to the editor. No console errors.
  - A map with no player start refuses to play and says why.
  - A sprite (a lamp drawn in code) stands on the upper floor.
  - **64-floor tower** built through `window.sfm`: no problems reported, the player walks
    up the last flight onto Floor 64 and up the first flight from the ground. With all 64
    floors loaded (about 30,000 surfaces) a frame took about 4 ms in headless Chrome.
  - Phone (390×844, touch): editor layout fits with nothing off-screen; the library
    slides over and closes after picking a texture; a room drawn with one finger; a
    two-finger pinch zooms without painting or adding an undo step; holding a finger
    opens the menu; the properties sheet and its rain switch; the problems tab.
  - Phone game: the on-screen stick moves the player; the pause button opens the menu.
  - The single file opened straight from disk plays its map with textures.
  - All 10 Phase 1 editor tests still pass.
- Screenshots checked at 1600×940, 1366×768 and 390×844 (phone). These found and fixed:
  toasts drawn over the game, the toolbar running off a phone screen, the tool options
  stacking into a tall block on phones, toasts covering the properties sheet, and the
  map not being fitted to a phone screen on opening.

### What remains

- Phase 3 work not done in this prototype: testing on a real phone and tablet (only
  Chrome's phone emulation was used), snapping and larger touch handles for precise
  drawing, and a phone-friendly floor rename.
- Imports (Phase 4), enemies, weapons, pickups, keys and switches (Phase 5), story tools
  (6), AI editing (7), episodes and campaigns (8), the full touch game controls with fire,
  reload and layout options (9), exports including Android (10), the demonstration level (11).
- Stairs going down to the floor below are built from the lower floor (Stairs, "To floor
  above"). A "to floor below" option was left out because it would merge with the floor
  in a confusing way; the tooltip explains this.

### Known limits and notes

- The game needs WebGL 2 (every current desktop and phone browser has it). Without it,
  Play shows a plain message instead of the game.
- A map is drawn as one piece. Fine for the sizes tested (a 64-floor 16×16 tower,
  48×48 maps); very large maps (hundreds of cells across on many floors) will need to be
  split into chunks later.
- The game's sky is drawn in code (gradient, clouds, stars). Sky textures come with imports.
- The owner's "abandoned hospital demo" is a RAYOFDOOM project
  (`Downloads\Abandoned_Hospital.rod`) using RAYOFDOOM's own art. It was not touched or
  used (see docs/OWNER_NOTES.md). The Phase 11 demonstration level will be built in this
  editor with this project's own art.
- Tested in Google Chrome only (desktop and emulated phone).

## Phase 1: Application foundation (numbering of the first plan). Built

Date: 2026-12-05. Version `0.1.0-alpha.phase1`.
Try it: `Downloads\Simple FPS Maker.html` (or `release/Simple FPS Maker.html`) in Chrome or Edge.

### What works

**Projects**
- Start screen listing saved projects with map thumbnails. You can open, rename,
  duplicate, download a backup, or delete them (deleting asks first).
- New project from a template: Starter Room, Two Rooms (corridor, stairs, door, raised
  hospital room), or Empty Map.
- Save (Ctrl+S). Every save keeps the previous version as a backup copy.
- Crash safety: a recovery copy of unsaved work is kept a few seconds after each change and
  when the tab is closed. Next time the project opens, you are asked whether to restore it.
- Backup files (`.sfm`) to download and import again. Importing a project that already
  exists asks whether to add a copy or replace it. Damaged files are refused with a
  plain message, or repaired with a list of what was fixed.
- Leaving with unsaved changes asks first. The last project reopens automatically.

**Map editor**
- Tools: Select, Room, Corridor, Stairs, Door, Wall, Floor, Ceiling, Fill, Eraser,
  Player Start, Pick (eyedropper). Each has a key, a tooltip and a one-line hint.
- A live preview while dragging rooms, corridors, stairs and selections, with sizes shown.
- Rooms merge with existing rooms. Corridors cut through walls and keep their heights.
  Stairs climb 1 or 2 steps per cell, up or down, 1 to 4 cells wide. Doors turn a piece of
  wall into a doorway and can need a red, blue or yellow key.
- Per-cell floor height, ceiling height and light. Raised and lowered areas are drawn
  with amber edges where the player can step and red edges where the ledge is too high.
- Ceiling view, a height-number view, and problem highlighting can be toggled on and off.
- Texture library (20 original textures). Click one to paint with it, or drag it onto a
  room to repaint that room's walls. Brush sizes 1, 2, 3 and 5.
- Properties panel for the selected cells (type, textures, heights, light, door, key),
  the player start (position, facing on a compass) and the map (name, size, start map,
  game title). Mixed selections show "mixed" instead of a wrong value.
- Right-click menu, double-click to select a whole room, keyboard shortcuts for
  everything (listed in Settings).
- Several maps per project: add (from a template), rename, duplicate, reorder, delete,
  choose the start map, resize with an anchor.
- Undo/redo for every change, up to 200 steps, including map add/delete/rename. One paint
  stroke is one step. Undo's tooltip says what it will undo.
- Problems panel, updated as you edit: no player start, start in a wall or under a low
  ceiling, areas the player cannot reach (using the real step rules), ceilings too low to
  walk under, doors without a wall on both sides, missing textures. **Show** jumps to each one.
- Activity log, project info, and a debug tab.

**For scripts and future AI tools**
- `window.sfm` automation API: create rooms, connect them, stairs, doors, player start,
  paint, fill, select, set heights, read problems, save, undo. It is documented in ARCHITECTURE.md,
  and the example there is checked by a test.

**Builds**
- One self-contained HTML file (about 890 KB, works offline, nothing to install).

### What was tested

- 47 unit tests: level operations, validation, data repair, backup files, storage.
- 10 browser tests driving the real app in Chrome with mouse and keyboard. They include
  building a level by hand and finding it again after a reload, recovering unsaved work
  after a refresh, backup download and re-import, and the single file opened straight from disk.
- Screenshot reviews at 1600×940 and 1366×768. These found and fixed: the tool option bar
  pushing the right panel off small screens, the map not fitting its window on first
  open, the door key buttons overflowing, and the start screen's step list.
- **Bug found by the tests and fixed:** opening a project deleted its recovery copy
  before checking it, so unsaved work after a crash was never offered back. Fixed and now
  covered by a browser test.
- See TESTING.md for the full list.

### What remains (later phases)

- **Play** (Phase 2): the game engine. The Play button is greyed out with a tooltip
  saying so.
- **Atmosphere controls** (Phase 2): sky, fog and ambient light are already stored per map
  with sensible defaults, but they are not editable until you can see their effect in the game.
- **Importing your own images and sounds** (Phase 3). The storage and backup formats
  already carry imported files; there is no import button yet.
- Enemies, weapons, objects, decorations (Phases 3–4): their sidebar tabs say "Coming in Phase N".
- **Export** (Phase 6): greyed out, with a tooltip saying so.

### Known limits and notes

- Tested in Google Chrome only. Edge uses the same engine and should behave the same;
  Firefox and Safari are not tested yet.
- Projects are stored inside the browser, separately for each browser. Backup files
  (`.sfm`) are the way to move a project, or to keep it safe from "Clear browsing data".
  After the first save the app asks the browser to keep its storage even when the disk is
  low. Chrome decides this itself, and the answer is written in the Activity tab.
- Not designed for touch screens or phones yet.
- Very large maps (over about 128 × 128) have not been speed-tested.
- Texture notes to revisit once they are seen in the 3D view (Phase 2): some distinctive
  details repeat visibly on large walls, Laboratory Wall is bright next to the others,
  and the Stone Blocks joints are a little cartoony.
