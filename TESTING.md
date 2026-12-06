# Testing

```
npm run typecheck   # TypeScript, no output means no errors
npm test            # unit tests (Vitest), about 1 second
npm run build       # needed before the browser tests: they use the built app
npm run test:e2e    # browser tests (Playwright driving the installed Google Chrome)
npm run test:all    # everything above, in order
```

Browser tests run one at a time (`workers: 1`) in headless Chrome. Each test starts with an
empty browser profile, so saved projects from one test never leak into another.
Playwright starts `vite preview` on port 5191 itself, or uses one already running there.
If another copy of the project (another checkout or worktree) is serving port 5191, the
tests would quietly test that copy: set `SFM_PORT` (for example `SFM_PORT=5197`) to use a
port of your own.

To look at the app rather than test it: `node tools/shots.mjs` takes a screenshot tour
of the built single file into `test-results/shots/`, including a two-floor map and the
game. Set `SFM_VIEW=1366x768` to try a smaller screen. The game and phone tests also save
screenshots, into `test-results/play-shots/` and `test-results/mobile-shots/`. The weapon
tests (`w01`…`w12` in play-shots) show every weapon in hand, firing, the explosion, the
death screen, the controls menu and the phone buttons. `SFM_SHOTS=<folder>` sends them
somewhere else.

## Unit tests (`src/project/*.test.ts`, `src/runtime/*.test.ts`)

| File | Covers |
| --- | --- |
| `space.test.ts` | the space model: boxes on separate floors, overlapping boxes merging (stairs into the next floor), openings, sky capped by floors and walls above, roof spans, pits, solid empty columns |
| `ops.test.ts` | rooms (walls, overlaps, minimum size, headroom), corridors (cut through walls, L-shapes, heights), stairs (step heights, direction, width), doors made from walls, painting, fill, repainting a room's walls, room selection, raising floors, player start, resizing; edits never change the original map |
| `validate.test.ts` | the step and headroom rule, reachability (stairs yes, high ledges no, dropping down one way), missing start and floor, start in a wall, missing textures, low ceilings, badly placed doors, open edges; every template is problem-free; two-storey cases (upstairs unreachable without stairs, stairs join the floors, a hole with nothing below); a 64-floor tower walkable from bottom to top; keys, switches and exits (no exit, a locked door with no key before it, a key behind its own door, a switch-only door with no reachable switch, a switch behind the door it opens, switches away from walls or linked to nothing, an exit switch counts as an exit, an object left out of every difficulty) |
| `normalize.test.ts` | repair of damaged data with a readable list of fixes; a map is added if none survive; files that are not projects are refused; version 1 projects open as single-floor maps; packed floors are under a tenth of the plain size; floors sorted and the size limit enforced; older skies open as night |
| `package.test.ts` | `.sfm` ZIP round trip with assets, pixel art carried under its current file version, bare JSON import, damaged and missing files |
| `rules.test.ts` | game settings: damaged settings repaired, defaults not shared between projects, enemy numbers scaled by difficulty and by a placed enemy's own numbers, objects left out by difficulty the same way every time (a smaller share keeps a subset of a bigger one), four named difficulties; switches only on walls and facing the room, switch-only doors, linking and unlinking doors |
| `storage.test.ts` | IndexedDB (via fake-indexeddb): save and load, save keeps a backup, the recovery copy stays apart from the saved project, duplicate with files, rename, delete, missing and damaged projects |
| `things.test.ts` | the weapons and pickups list; placing objects (middle of the cell, never in walls, empty space or openings, one per cell, removed by painting a wall); saving and loading objects and the "Players can jump" setting (unknown object kinds are dropped, older saves allow jumping); the Problems warnings for an object in a wall or out of reach |
| `runtime/player.test.ts` | jumping: the height of a full jump, bumping the ceiling in a normal room, no second jump in mid-air, the view following the jump |
| `media.test.ts` | sprite sheets (frames in a grid, looping and one-shot animations, picking an animation by name, repairing sheets read from files), texture adjustment values kept in range, own sounds and looks in a project file kept only when they point at the right kind of asset |
| `story.test.ts` | 0.6 rules: story sequences, documents, events and cutscenes saved and loaded, and repaired when damaged or pointing at deleted story; the play plan for every map, an episode and a campaign, moving through it episode by episode, and reading what to play; deleted maps and episodes dropped from episodes and campaigns; export checks (an empty episode stops the export, map errors are listed); Android app ids; phone control layouts repaired and kept on screen, the stick's dead zone and running; windows cut, refused where they cannot go, not counted as problems, and filled back in; the event runner (start, area, time, use; once or every time) and cutscenes (step by step, and the remaining actions run when skipped) |
| `export/desktop/desktop.test.ts`, `zip-mode.test.ts` | the Windows, Mac and Linux files: what each contains, file permissions in the Mac zip, and getting the game back out of each (and out of an APK) |
| `export/apk/*.test.ts`, `project/exporting.test.ts` | the Android app (.apk): the binary manifest read from the real shell, written back byte for byte, patched (any length, UTF-8 and UTF-16) and read again; ZIP alignment; the v2 signature (block, signature, digest checked against Node's own SHA-256, any change noticed, certificate read by Node); a whole APK from the shell; app ids made from titles; the signing key kept, repaired and left out of games |
| `editor/map/scroll.test.ts` | the map's scroll bars: how far they reach past the map, always including where the view is, the handle's size and place, the smallest handle, a full bar when the whole map is in view |
| `features07.test.ts` | 0.7: a lift joins the floor at both ends, so the map checker reaches the ledge; lifts move together, wait, come back and turn back when something is in the way; a lift with no headroom at the top is reported; lifts, secrets, floors that hurt and light effects survive saving, and bad ones are dropped; power-up, hazard and barrel settings kept in range; teleporters count as a way across, and ones going nowhere are reported; copy and paste (cells and objects, new ids, holes in the copy left alone, switch links inside moved and outside kept, a copied teleporter goes to the copied destination, the player start never copied) |
| `net/net.test.ts` | 0.8 multiplayer: join codes packed from a real-looking browser description and read back (only UDP addresses, the fingerprint, user name and password kept), bad codes explained; the online lobby over an in-memory connection (a guest with another version gets the host's copy byte for byte, the same version starts at once, an older or newer game is refused, both start the same map, events sent before a guest's game is ready are kept, both directions, a guest leaving is told to the host's game); the match rules (deathmatch kills, suicide, kill limit and winner; teams and friendly fire; co-op; horde rest, growing waves, a boss, the dead coming back when a wave is beaten, the end) |
| `editor/adjust.test.ts` | texture adjustments on pixels: nothing set changes nothing, brighter, darker, grey, tinted; turns, flips and shifts (four quarter turns are no turn); sprite sheet frame-size guesses and the checks that stop a sheet being saved |

## Browser tests (`tests/e2e/`)

These use the real mouse, keyboard and touch on the real app, then check the map data and
the game through `window.sfm`.

### `editor.spec.ts`

1. Build a level with the mouse: two rooms, player start (Problems shows the second room
   is unreachable), a corridor (problem goes away), stairs, a door, undo/redo by keyboard,
   save, reload, everything still there. No errors in the console.
2. Painting: a wall stroke is one undo step; fill; eraser with a 3×3 brush.
   Moving around the map: the Grab tool drags the view without changing the map; the
   bottom and side scroll bars' handles, their arrows, a click on the bar and the mouse
   wheel over a bar each move the view the right way.
3. Double-click selects a room; change its floor height in the properties panel;
   right-click menu lowers one cell.
4. Drag a texture from the library onto a room to repaint all its walls.
5. Maps: add from a template, rename, delete, undo brings the map back.
6. Crash safety: unsaved changes survive a page reload and are offered back; after saving
   they are not offered again.
7. Backup: download a `.sfm` file, import it back as a copy, open it, data intact.
8. A damaged import file is refused with a clear message.
9. The single-file build works opened straight from disk (`file://`): create, save,
   reload, all textures decoded, Play draws the map, no console errors.
10. The automation API example in ARCHITECTURE.md works exactly as written.

### `play.spec.ts` (the game)

1. Courtyard House: walk up the stairs to Floor 2 (the HUD says so) and back down; the
   closed door stops the player, E opens it, the player walks through; rain falls in the
   courtyard; the balcony view; rain switched off in the pause menu; each visual style
   draws a full picture; back to the editor. No console errors.
2. A map without a player start does not play; the reason is shown.
3. A sprite placed on the upper floor appears in the picture.
4. Phone (touch): the on-screen stick moves the player; the pause button opens the menu.
5. A 64-floor tower built through `window.sfm`: no problems; the player climbs the first
   and the last flight; the time per frame with all floors loaded is printed and must be
   under 100 ms (about 4 ms in headless Chrome).

### `weapons.spec.ts` (weapons, pickups, jumping, keyboard layouts)

1. Editor: the Weapons and Objects tabs; a card click then a map click; a wall is
   refused; dragging a card onto a room; the tool's picker; all eight kinds placed; no
   problems; the properties panel names the selected object; delete and undo; painting a
   wall over an object; everything still there after saving and reloading.
2. The game (with game time held, so it runs the same on a slow computer): the start
   (knife and pistol, 100 health); a pistol shot hits the far wall; walking over the
   shotgun takes it in hand; a health pack is left alone at full health and taken when
   hurt; armor; the shotgun's pellets and firing pictures; reload; switching (the knife
   has no ammo; a weapon not found yet cannot be chosen); emptying the pistol reloads it;
   a rocket flies, explodes on the wall, and hurts the player only up close, with armor
   taking part of it; every weapon's picture in hand; the minigun spinning up; death,
   then Enter restarts with every pickup back.
3. Keyboard layouts with real key presses: in an 8-step room a jump bumps the ceiling;
   with a 10-step ceiling a full jump; Standard: Space jumps and does not shoot;
   Alternative (chosen in the pause menu): holding Space keeps shooting, V jumps; R, 1 and
   T; the choice is remembered; jumping turned off by the creator.
4. Phone (844×390 with touch): holding Fire keeps firing and stops on release; Reload,
   Jump and Switch buttons; tapping a weapon number.

### `gameplay.spec.ts` (enemies, ammunition, keys, switches, exit, difficulty, pixel art)

Game time is held and moved forward by the test, so fights play out the same on any
computer.

1. Each of the four enemies (four tests): it notices the player, walks over and hurts
   them (the soldier and demon from a distance, the demon's fireball flies), takes hits,
   and dies with its death pictures; the kill is counted. Screenshots of each.
2. Enemies seen from the front, side and back show the right picture; an enemy set to
   ambush waits until it sees the player.
3. An enemy finds its way to the player through a door and around walls.
4. Ammunition: the pistol uses bullets; out of bullets it switches to the knife; an
   ammo box refills; the assault rifle and minigun share bullets.
5. A locked door says it needs the red key and stays shut; after taking the key it opens;
   the exit ends the map with the "map complete" screen and its numbers; play again.
6. Switches made with the mouse (Pick doors on the map, click doors, Done): a switch opens
   and closes its doors; a door set to "opens only with a switch" refuses E; a button
   opens for a while; an exit switch ends the map.
7. Two maps: finishing the first goes to the second, keeping health and weapons; keys
   are not carried over.
8. Every difficulty: the creator renames Hard to "Tough" and changes its numbers in
   Game settings; each of Easy, Medium, Tough and Insane is played and checked for
   starting health and ammunition, enemy health, enemy damage and which objects appear;
   changing the difficulty in the pause menu restarts the map with the new one.
9. A placed enemy with its own health and speed, and an object ticked off for some
   difficulties, set with the mouse in the properties panel.
10. Pixel art maker: draw a 16-pixel texture with pencil, fill and mirror, undo, download
    it as PNG, paint a wall with it; import a picture as a 32-pixel sprite with 8 colours,
    save it, place it as a solid decoration that blocks the player; reload the page and
    find both again; the game draws the texture's colours.

### `assets.spec.ts` (Phase 4: skies, your own sounds and pictures, the library)

1. Four skies: each lights the open courtyard differently (sunny brightest, night darkest,
   both the sky and the ground), undo, rain under any sky.
2. Sounds: a file that is not a sound is refused with the reason; two WAV files imported at
   once with their lengths; listen and stop; search; map music; Bang in place of the pistol
   (Game settings, Sounds); "used 1×"; in the game the music plays, the pistol makes the new
   sound and the shotgun its own; the pause menu's Music switch is remembered; after a
   reload the sound still plays; deleting a used sound asks first and the game goes back
   to its own sound.
3. Sprite sheets: the frame size guessed, frames clicked in order and Shift-clicked out, a
   second animation with its own speed, the preview playing it, a wrong frame size
   explained, saved; as a decoration it animates in the game (red and green frames seen on
   screen); as the zombie's look it stands in its idle frames and walks in its walk
   frames; editing the sheet again.
4. Adjusting a texture: from the right-click menu; brighter, tinted, turned, 2 cells per
   repeat; saved as a new wall texture, listed under walls and doors, painted, changed
   again to 4 cells; drawn in the game.
5. Library: built-in props searched, placed (solid when they usually are) and blocking the
   player in the game; a favourite texture goes first and stays first in another project;
   collections (a wall texture and a gurney in "Hospital", filtering to it, favourites
   only, deleting the collection); a sound and a sprite copied from another project, then
   undone.
6. Own looks for the pistol in hand and the health pack (seen on screen), and a sound
   dropped onto the library.

### `recording.spec.ts`

A microphone recording (Chrome's fake microphone) becomes one of the project's sounds.

### `mobile.spec.ts` (editing on a phone, 390×844 with touch)

1. The compact layout: nothing wider than the screen, the map fitted to it, Play visible;
   the library slides over the map and closes after a texture is picked; a room drawn
   with one finger; a two-finger pinch zooms without painting or adding an undo step;
   holding a finger opens the menu; the properties sheet and its rain switch; the
   problems tab.
2. The start screen and the New Project dialog fit a phone screen.

Touch input is sent through Chrome's DevTools protocol (`Input.dispatchTouchEvent`), so
the page receives real touch pointer events, as on a phone.

### `story.spec.ts` (Phase 6, 8 and 9)

1. Story: a map with an opening sequence (slides), a note, an event and a cutscene,
   played from the title screen: the slides, reading the note, the event firing once, the
   cutscene and its caption, and the journal. After the cutscene the game is running,
   not paused.
2. Signs (seen in the game), a wall computer showing a document, and an artifact looked
   at and taken, which gives the red key.
3. An episode and a campaign made in their editor windows (the first episode gets every
   map), then played: title screen, Hard chosen, the episode's title card, the first map's
   exit, the second map, "You finished the game!" and the end screen, back to the editor.
4. Windows: cut with the Window tool, refused in the middle of a room, not listed as a
   place the player cannot reach; in the game the enemy behind it sees the player, a shot
   through it hits him, the player cannot walk through or around; clicked again, it is wall.
5. Phone controls settings: when they show, dragging a control in the layout editor,
   saved in the game settings.

### `features07.spec.ts` (0.7: classic features)

1. A lift: pressing E on it carries the player up to a ledge, they walk off at the top,
   it waits and comes back; a linked switch calls it and keeps it up.
2. Secrets and lava: the secret is counted (message and score screen), lava hurts, the
   hazard suit stops it and shows its timer.
3. Barrels: shot until one explodes, it sets off the next, and the blast hurts an enemy
   but not the player standing far away.
4. A teleporter between two rooms with no other way across: the map checker counts it,
   the player arrives facing the right way, and an enemy standing there is crushed.
5. Power-ups with numbers changed in Game settings: invulnerability, speed boots (faster
   walking), mega health, backpack (more ammunition), computer map, damage boost,
   goggles; timers on the HUD; speed boots wear off.
6. The Warlord: the boss bar appears when it wakes, it fires rockets, and the bar
   shortens when it is hurt.
7. Tab opens and closes the automap; F5 saves, F9 loads (health and place restored);
   the pause menu's Load and Map.
8. Ctrl+C and Ctrl+V on the map: the copy follows the mouse and lands with its object;
   the Special settings (lift, secret, lava, flicker) from the properties panel; the
   Power-ups library tab and changing a number in Game settings.
9. A script saves the project as a backup file (`backupFile`) and opens it again
   (`importBackup`).

Screenshots go to `test-results/play-shots/f-*.png`.

### `export.spec.ts` (Phase 10 and imports)

Runs from the released single file (`release/Simple FPS Maker.html`, opened as a file).
Exports a game with story and a campaign to all five systems. The exported web page is
opened on its own: title screen, description, the opening story and the game, with no
editor in it. Every exported file is imported back as a project. A map and its story are
brought into another project, and one Ctrl+Z takes them out again. Screenshots go to
`test-results/export-shots/`.

### `multiplayer.spec.ts` (0.8: Advanced mode)

Advanced mode adds the Multiplayer library tab, the map's modes and the game's Multiplayer
button. A deathmatch against three hard bots: everyone starts apart, bots move, kill and
are killed, the kill feed, the strip and the Tab score table show. A horde with two bots:
a rest, wave 1 comes in at the entry markers, it is beaten and the next starts. **Online,
for real:** two browsers (two profiles) connect with the invite and reply codes over
WebRTC on this computer (Chrome's `--disable-features=WebRtcHideLocalIpsWithMdns`, so
local addresses are used); the guest has a different game, gets the host's copy and plays
the host's map; the host sees the guest move, the guest's shots hurt the host, and the
guest leaving is noticed. Screenshots go to `test-results/play-shots/mp-*.png`.

### `features09.spec.ts` (0.9: weapons, bows, crossbows, aiming, controllers, flashlight)

- **New guns:** the fire axe, magnum, double-barrel, SMG and sniper rifle hurt a target;
  plasma flies and hurts; a grenade straight at an enemy goes off on it; a lobbed grenade
  drops, bounces off the floor and goes off by itself after two seconds.
- **Bows:** holding fire draws (no shot yet), letting go shoots an arrow that flies; a quick
  shot does less than a full draw (35); the next arrow is nocked by itself; an arrow shot
  level drops; with no arrows nothing shoots, it says "Out of arrows" and takes out another
  weapon. A bow set to fixed damage does full damage on a quick shot; a bow with no draw
  shoots when fire is pressed.
- **Crossbows:** one bolt, then a reload that takes a spare bolt; the heavy crossbow's bolt
  goes through one target into the next; the repeating crossbow shoots eight, then reloads;
  a bolt into a wall drops there and walking over it gives it back; a wall stops bolts; a
  head hit does about three times the body damage.
- **Aiming:** off by default (holding aim does nothing); "Hold to aim" raises the pistol,
  zooms 1.3×, slows walking, and lowers again on release; the sniper rifle zooms 4× through
  a scope that hides the weapon; the rifle shows a red dot.
- **Controller** (a pretend one: Chrome in tests has none): nothing until it is connected;
  then the hints change, the left stick walks, the right stick turns, RT fires, D-pad up
  turns the flashlight on, and unplugging it while walking stops the player.
- **Flashlight and stations:** F turns it on; ten seconds of battery leave a fifth after
  eight; a battery adds half; a recharge station fills it and stops by itself; a health
  station heals from the 100 it holds; a flat battery turns the light off.
- **New enemies:** the Stalker fires energy bolts and the others reach and hurt the player;
  a Bloater's burst hurts a zombie next to it.
- **Library:** the weapons tab shows 28 cards in three groups; a theme pack (Military)
  shows fewer walls and All shows them again; searching "scifi" finds sci-fi textures;
  painting with a texture puts it in "Recently used".
- **Settings:** arrow and bolt settings, aiming and the flashlight switch are kept after
  saving and reloading.
- **Light:** in a nearly dark room a brazier makes the view clearly brighter than a crate.
- **Save and export:** a project with a repeating crossbow, bolts, a medkit, a recharge
  station, a Hellhound and a work light is saved, opened again, exported as a web page and
  played there: the repeater shoots bolts and F turns on the flashlight.

Screenshots go to `test-results/play-shots/n-*.png`.

### `manual.spec.ts` (only for the manual)

Skipped in normal runs. `npm run manual:shots` (after `npm run build`) builds the demo
project *Relay Station* and takes every picture in `docs/manual/images/`.

## What is not covered yet

- Browsers other than Chrome (Edge uses the same engine; Firefox and Safari are untested).
- Real phones and tablets (only Chrome's phone emulation so far), and pen input.
- Very large maps (256 × 256 on many floors) for speed; tests use up to 48 × 48 maps and
  a 64-floor 16 × 16 tower.
- Sound (the rain, weapon and enemy sounds and imported sounds play without errors, but
  nothing checks what they sound like). Recording is tested with Chrome's fake
  microphone only.
- Fights are tested in small arenas with one enemy at a time and a few in a row; nobody
  has played a big map full of enemies for balance yet. The same goes for the bows and
  crossbows: their numbers are set by hand, not tuned by play.
- A real game controller: the controller tests use a pretend one in the browser. Nobody
  has played with a real Xbox or PlayStation controller yet.
- What the new weapon, bow and enemy sounds sound like (they are made in code).
- AI editing (a later phase).
- Opening the exported Windows, Mac and Linux games in a real window, and on a real Mac
  or Linux PC (the launchers are run with `--extract-only` and `--print-command`).
- Building the Android Studio project (needs Android Studio). The .apk is checked on GitHub instead: `apksigner`, `aapt2`, `zipalign` and an Android 14 emulator (.github/workflows/android-shell.yml); not yet on a real phone.
- Reading aloud (it depends on the device's voices; tests check the text, not the speech).
- Online play across two real networks (the test connects two browsers on one computer;
  the public STUN path and strict networks are not tested), and more than two people
  online at once (bots fill the other slots in tests). Co-op online through a whole
  campaign has not been played by a person yet.
