# Progress

Status of each phase against [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). Newest first.

## Phase 1: Application foundation. Built, waiting for the owner's review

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
