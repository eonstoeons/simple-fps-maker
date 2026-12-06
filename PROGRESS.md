# Progress

Status of each phase against [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). Newest first.

## Enemies, keys, switches, exit, difficulty and a pixel art maker. Built, waiting for the owner's review

Date: 2026-12-06. Version `0.4.0-alpha.prototype`.
Try it: `Downloads\Simple FPS Maker.html` in Chrome or Edge, on a computer or a phone.

The owner asked for all of the remaining Phase 5 gameplay ("continue, all") and, during
the round, for a pixel art maker that can import and export pictures. Both are in.

### What works

**Four enemies, all made for this project**

| Enemy | How it fights | Health | Damage |
| --- | --- | --- | --- |
| Soldier | fires short bursts from a distance; misses more when far away | 30 | 7 a bullet |
| Zombie | slow, walks up and hits hard | 60 | 15 |
| Fire demon | throws fireballs you can see coming and step away from | 100 | 18 |
| Skitter (our own monster) | very fast, leaps at you from close by | 25 | 7 |

- Each one has walk, attack, pain and death pictures from eight directions, and its own
  sounds (alert, attack, pain, death, an idle growl). Bodies stay where they fall.
- They stand still until they see you, or hear a shot nearby. They follow you through
  doors, up and down stairs and around walls. They wait at locked doors.
- **Ambush:** an enemy set to ambush ignores gunfire and wakes only when it sees you.
- Shooting them shows blood (green ichor for the skitter).

**Ammunition**
- Three kinds: bullets (pistol, assault rifle, minigun), shells (shotgun) and rockets.
  Weapons that use the same kind share it.
- Ammo boxes on the map refill it. A weapon found on the floor comes with some.
- The HUD shows the magazine and what you carry (for example `12 / 50`).
- With nothing left, the game switches to a weapon that still has ammunition, or the knife.

**Keys and locked doors**
- Red, blue and yellow keys (Objects tab). Select a door and choose which key it needs.
- A locked door tells you which key it needs. Keys you hold show at the bottom left.

**Switches and buttons**
- Put one beside a wall (Objects tab); it hangs on the wall.
- To link it: select it, press **Pick doors on the map**, click the doors it should
  work, then **Done**. Lines on the map show which doors each switch works.
- A switch opens its doors, and closes them when used again. A button opens them for
  six seconds.
- A door can be set to **Opens only with a switch**: then the player cannot open it by hand.
- A switch can also be set to **end the map**.

**The level exit**
- Place the **Level Exit** (Objects tab) and walk onto it, or use an exit switch.
- The "map complete" screen shows enemies killed, items found and time. **Next map**
  (or Enter) goes on to the next map in the Maps list. Health, armor, weapons and
  ammunition carry over; keys do not. After the last map it says you finished the game.

**Difficulty: Easy, Medium, Hard, Insane**
- Press Esc in the editor so nothing is selected, then **Difficulty, weapons and
  enemies…** at the bottom of the properties panel. This opens **Game settings**.
- For each difficulty you can change its name and description, and these numbers (in
  percent): enemy health, damage, speed, aggression and sight; how many of the enemies
  and pickups appear; damage to the player; starting health and ammunition; health and
  ammunition from pickups.
- You also choose the default difficulty, and whether players can choose it (in the pause
  menu, which then starts the map again on the new difficulty).
- Out of the box: Easy has weaker, slower enemies, three quarters of them, and more
  supplies. Hard and Insane have tougher, faster enemies and fewer supplies.
- Any single object can be ticked off for some difficulties (its **Appears on** boxes).

**Weapons, enemies and starting ammo without code**
- Game settings also has tables for each weapon (damage, shots per second, magazine,
  reload time, range, whether the player starts with it) and each enemy (health, damage,
  speed, aggression, sight distance), and the bullets, shells and rockets at the start.
- A placed enemy can have its own numbers that differ from the rest (select it).
- Every change can be undone.

**Pixel art maker** (the owner's request)
- Open it from the **Asset Library** tab, **Draw one** under the wall, floor and ceiling
  textures, or **Draw a sprite** in the new **Decorations** tab.
- Sizes 16, 32 or 64 pixels. Tools: pencil, eraser, fill, colour picker, line,
  rectangle, mirror drawing, flip, undo and redo, and a 32-colour palette plus any colour.
- **Import a picture** (PNG, JPEG, WebP, GIF) and it is turned into pixel art. You choose
  the number of colours (8, 16, 32 or all) and whether to crop it square or keep the
  whole picture. You can still draw on it afterwards.
- **Export:** download any picture as a PNG at real size, or 8 times bigger.
- **Textures** paint walls, floors and ceilings like the built-in ones. **Sprites**
  become decorations: place them on the map, change their size, and make them solid so
  the player cannot walk through.
- Your pictures are saved in the project and in its backup file. The library shows how
  many times each one is used; you can rename, edit, download or delete them.
- This is a simple maker. Spec section 27 lists a full "sprite drawing and animation
  studio" as future work; that is not this.

**The Problems check knows the new rules**
- It warns about a locked door whose key cannot be reached first, a key behind its own
  door, a switch-only door with no switch that can be reached, a switch behind the door
  it opens, switches not on a wall or linked to nothing, and objects ticked off on every
  difficulty.
- A map without an exit gets a note (not a warning).

**All art and sound is original**
- The enemies are 3D models built by our script `tools/art/enemies.py` from simple shapes
  and posed with our own animations, rendered with Blender, then turned into pixel art by
  `tools/art/sprites.py`. Ammo boxes, keys, switches, the exit pad, the fireball and blood
  were made the same way or drawn from code. The enemy sounds are made in code.
- No downloaded models, asset libraries, reference images or AI generation. Nothing comes
  from RAYOFDOOM or any other game. See ASSET_LICENSES.md.

### Tested

- 91 unit tests. New ones: the game settings (repairs, scaling by difficulty, which
  objects each difficulty leaves out), switches and links, the new Problems warnings, and
  pixel art inside backup files.
- 34 browser tests, 13 of them new (`gameplay.spec.ts`):
  - each of the four enemies fights and dies; they face the right way from every side;
    ambush; finding the way through doors
  - ammunition running out, ammo boxes, shared ammo
  - key and locked door; exit and the "map complete" screen; next map
  - switches linked with the mouse, a button, an exit switch, a switch-only door
  - **every difficulty played**: a renamed and changed "Hard" set in Game settings, and
    each of the four checked for health, ammunition, enemy health, damage to the player
    and which objects appear; changing difficulty from the pause menu
  - an enemy with its own numbers; objects only on some difficulties
  - pixel art: draw, export, paint a wall, import a picture as a sprite, place it as a
    solid decoration, reload the page and find everything again
- I looked at screenshots of every enemy (coming, shooting, dying, from each side), the
  Game settings window, the pause menu, the switch and locked-door messages, the "map
  complete" screen and the pixel art maker.

### Questions for the owner

- **Wall height on one-floor maps (from last round, still open).** Walls are 10 steps
  high. If a room's ceiling is set higher than 10, the sky shows between the top of the
  walls and the ceiling. I left it as it is. It could be changed so walls always reach the
  tallest ceiling: say if you want that.

### Not done yet / limits

- Importing sounds, sprite sheets and texture adjustments (the rest of Phase 4).
- Explosive barrels and other interactive props (Phase 6 events may cover them).
- The difficulty choice at the start of an exported game comes with exports (Phase 10).
  For now players choose it in the pause menu.
- Nobody has listened to the sounds yet; the tests only check they play without errors.
- Fights were tested in small rooms. Nobody has played a big map full of enemies for
  balance yet, so the default numbers may need changing after you try them.
- Tested in Chrome's phone mode, not on a real phone.

## Weapons, pickups, jumping and two keyboard layouts. Built, waiting for the owner's review

Date: 2026-12-05. Version `0.3.0-alpha.prototype`.
Try it: `Downloads\Simple FPS Maker.html` in Chrome or Edge, on a computer or a phone.

The owner asked for:
1. A second keyboard layout: Space shoots and V jumps.
2. Our own pistol, all the guns, and armor and health pack pickups.
3. Only original assets: nothing from RAYOFDOOM or anywhere else.

All three are in this round. They bring part of Phase 5 (gameplay) and Phase 9
(touch controls) forward.

### What works

**Six weapons, all made for this project**
- Knife, Pistol, Shotgun, Assault rifle, Minigun and Rocket launcher. Each one has:
  - hands holding it, and its own firing pictures
  - a muzzle flash that lights up the room
  - its own sound
  - puffs where bullets hit the walls
- How each one behaves:
  - The shotgun fires a spread of pellets.
  - The minigun spins up before it fires.
  - Rockets fly and explode against walls. Standing too close hurts you.
- R reloads; a weapon also reloads by itself when its magazine is empty.
- Every playtest starts with the knife and the pistol.
- Only the magazine counts for now. Spare ammunition is unlimited until ammo pickups
  arrive in Phase 5.
- There are no enemies yet, so shots only hit walls.

**Health packs and armor**
- A health pack gives 25 health, up to 100. It stays on the floor if you are not hurt.
- Armor sets armor to 100. Armor takes a third of any damage.
- Health and armor are shown at the bottom left. The screen flashes on a pickup or a hit.
- At 0 health a "You died" screen appears. Enter or the Restart button starts again:
  every pickup comes back.

**Placing them in the editor**
- The library's **Weapons** and **Objects** tabs now have cards with pictures. You can
  place one in two ways:
  - Click a card, then click open floor.
  - Drag the card onto a room.
- New tool **Place Object** (O), with a row of pictures above the map to choose what it places.
- Objects show on the map as small pictures. Click one with Select (V) to see:
  - what it does
  - where it is
  - a Delete button
- The right-click menu can also select, delete or place objects.
- Painting a wall over an object removes it.
- The Problems check warns if an object is inside a wall. It also tells you if the
  player cannot walk to an object.
- Objects are saved with the project and in backup files.

**Jumping**
- Space (standard layout) or V jumps about 3 height steps: enough to get onto a ledge
  too high to step up.
- A full jump needs a ceiling at least 10 steps high. In rooms of the normal height (8)
  the player bumps their head after 2 steps.
- A creator switch, **Players can jump**, is in the Properties panel's Game section
  (press Esc so nothing is selected). The Problems check still counts only the places
  the player can walk to.

**Two keyboard layouts** (the owner's request)
- Pause menu → Keyboard controls. The choice is remembered.

  | Layout | Shoot | Jump |
  | --- | --- | --- |
  | Standard | left click | Space or V |
  | Alternative | Space or left click (hold to keep shooting) | V |

- These keys are the same in both layouts:
  - E opens doors
  - R reloads
  - 1 to 6, T or the mouse wheel change weapons
  - Shift runs
  - Esc pauses
- The hint line at the bottom of the screen follows the layout you chose.
- **Changed:** doors used to open with E or Space. Space now jumps or shoots, so doors
  open with **E**.

**On a phone**
- New buttons: Fire (hold to keep firing), Jump, Reload and Switch weapon, plus the hand
  for doors.
- The weapon numbers can be tapped.
- Health, armor and ammunition move to the top of the screen, out of the thumbs' way.

**All art and sound is original**
- The weapons, hands and pickups are 3D models. Our script `tools/art/models.py` builds
  them from simple shapes (boxes, cylinders, spheres) and renders them with Blender.
- `tools/art/sprites.py` turns the renders into the game's pixel art. It also draws the
  bullet puffs, explosion and rocket.
- The sounds are made in code (`src/runtime/sound.ts`).
- No downloaded models, asset libraries, reference images or AI generation were used.
  Nothing comes from RAYOFDOOM or any other game. See ASSET_LICENSES.md.

### Tested

- 73 unit tests:
  - the object list
  - placing rules
  - saving and loading objects and the jump setting
  - the Problems warnings
  - the jump height, including bumping the ceiling
- 21 browser tests, 4 of them new.
  - **Editor:** placing objects by click, drag, the tool's picker and the API; select,
    delete and undo; a wall painted over an object; reload.
  - **The game:** picking up every kind of object; firing each weapon; reload and switch;
    the rocket and its blast; armor soaking damage; death and restart. Every weapon's
    picture was checked in screenshots.
  - **Keyboard layouts:** both, with real key presses, including that the choice is
    remembered. Jumping turned off.
  - **Phone:** holding Fire, then Jump, Reload, Switch and tapping a weapon number.

### Found this round, not changed

- On a map with one floor, walls are 10 steps high. If a room's ceiling is set higher than
  that, the sky shows between the top of the walls and the ceiling. This is an older rule
  of the space model, not new this round. It could be changed so walls always reach the
  tallest ceiling: say if you want that.

### Not done yet / limits

- No enemies, so damage only matters to the player (rockets) for now.
- No ammo pickups, keys, switches or level exit yet (Phase 5).
- Weapon numbers (damage, fire rate, magazine) cannot be changed by creators yet (Phase 5).
- The sounds were only checked to play without errors. Nobody has listened to them yet.
- Tested in Chrome's phone mode, not on a real phone.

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
