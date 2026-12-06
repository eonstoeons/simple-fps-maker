# Simple FPS Maker

A browser-based studio for making retro 2.5D first-person shooters without writing code.
You draw rooms, corridors, stairs and doors on a grid, stack up to 64 floors, paint walls,
floors and ceilings, and press Play to walk around what you built. It works on a computer
and on a phone.

**Status: Alpha, first prototype of the 12-phase plan** (editor, floors, playtesting,
rain, phone layout). See [PROGRESS.md](PROGRESS.md) for what works today and what comes next.

The full product brief (version 3) is kept word for word in [docs/MASTER_SPEC.md](docs/MASTER_SPEC.md).
Earlier versions are in `docs/spec-history/`.
The owner's working rules are in [docs/OWNER_NOTES.md](docs/OWNER_NOTES.md).

## Using it

The easiest way is the single file:

- `release/Simple FPS Maker.html`, also copied to `Downloads\Simple FPS Maker.html`.
- Open it in Google Chrome or Microsoft Edge (double-click it). No install and no internet needed.
- On a phone, copy the file to the phone and open it in Chrome.

Projects are saved inside the browser. **Backup** in the toolbar downloads a `.sfm` file
holding the whole project. Keep those files somewhere safe: they are what you move between
computers or browsers, and what you send to someone else. **Import project** on the start
screen opens them again.

### The editor in one minute

| Do this | How |
| --- | --- |
| Draw a room | Room tool (R), drag a rectangle |
| Join two rooms | Corridor tool (H), drag from one room to the other; it cuts through walls |
| Add stairs | Stairs tool (S), drag in the direction you want to climb. Choose "To floor above" to climb to the next floor |
| Add a floor | The floor panel at the top-left of the map: **+ Floor** (on top) or **+ Below** (a basement). Click a floor to edit it. Shift+Page Up / Page Down |
| Cut a hole to the floor below | Floors tab: paint with **Opening** |
| Rain, fog, darkness | Press Esc so nothing is selected; the properties panel then shows the map, with Atmosphere |
| Play | **Play** (F5). Esc pauses: rain on/off, visual style, back to the editor |
| Add a door | Door tool (D), click a piece of wall to turn it into a doorway, or click a narrow passage |
| Set where the player starts | Start tool (P), click, or drag to aim |
| Paint | Pick a texture in the left panel, then paint with Wall (B), Floor (F) or Ceiling (C) |
| Repaint a whole room's walls | Drag a wall texture from the left panel onto the room |
| Change heights, light, doors | Select tool (V), click or double-click a room, edit on the right |
| Undo / redo | Ctrl+Z / Ctrl+Y (every action, including deleting a map or a floor) |
| Save | Ctrl+S |

The **Problems** tab at the bottom checks the map while you work: a missing player start,
areas the player cannot reach, ceilings too low to walk under, doors with no wall frame,
and so on. Each problem has a **Show** button that takes you to it.

All keyboard shortcuts are listed under the gear icon (Settings → Keyboard shortcuts).

**On a phone:** one finger draws with the current tool, two fingers zoom and move the
map, and holding a finger down opens the menu. The library (left icons) and the
properties (the button at the top right of the map) slide over the map. In the game, drag
on the left half to walk, on the right half to look, and tap the hand to open doors.

## For developers

Requirements: Node.js 20 or newer, Google Chrome (the browser tests drive the installed Chrome),
and Python 3 with Pillow only if you want to regenerate the textures.

```
npm install
npm run dev          # editor at http://localhost:5190 with live reload
npm run build        # typecheck, build to dist/, then release/Simple FPS Maker.html
npm run ship         # build, then copy the single file to Downloads
npm test             # unit tests (Vitest)
npm run test:e2e     # browser tests (Playwright + Chrome) against the built app
npm run test:all     # all of the above in order
npm run art          # regenerate the built-in textures (tools/art/textures.py)
node tools/shots.mjs # screenshot tour of the built app into test-results/shots
```

Start with [ARCHITECTURE.md](ARCHITECTURE.md) for how the code fits together, then
[TESTING.md](TESTING.md). Scripts and AI tools can drive the editor through `window.sfm`
(see "Automation API" in ARCHITECTURE.md), so they don't have to click pixels.

## Documents

| File | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Modules, data model, floors and the space model, the game, storage, automation API, plans for campaigns, Android and AI editing |
| [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) | The twelve phases, their status and what each one delivers |
| [PROGRESS.md](PROGRESS.md) | What is done, what was tested, what remains, known limits |
| [TESTING.md](TESTING.md) | How to run the tests and what they cover |
| [EXPORT_GUIDE.md](EXPORT_GUIDE.md) | How games will be exported (HTML first, then desktop, then Android) |
| [ASSET_LICENSES.md](ASSET_LICENSES.md) | Where every bundled picture, font and library comes from |
