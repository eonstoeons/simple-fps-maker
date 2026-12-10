# Simple FPS Maker - Retro

A browser-based studio for making retro 2.5D first-person shooters without writing code.
You draw rooms, corridors, stairs and doors on a grid, stack up to 64 floors, paint walls,
floors and ceilings, and press Play to walk around what you built. It works on a computer
and on a phone.

**Version: V1.0 (1.0.0), the first full release** (editor, 64 floors, playtesting, four skies,
rain, phone layout, 28 weapons (13 guns and close-combat weapons, 7 bows, 8 crossbows), nine enemies including a boss, ammunition, keys and locked doors, switches,
windows, level exit, four difficulty levels, a pixel art maker, 120 textures and 56 props, your own
sounds, music, sprite sheets and adjusted textures; story sequences, notes, computers,
signs, artifacts, events and cutscenes; episodes and campaigns with a title screen; on-screen
phone controls; exporting games for the web, Windows, macOS, Linux and Android, and importing
them back; new in 0.7: lifts, secret areas, an in-game map, floors that hurt, exploding barrels,
teleporters, copy and paste, twelve power-ups with their own settings, flickering lights,
quick save and load; new in 0.8: **Advanced mode** with multiplayer (deathmatch, team deathmatch,
co-op campaigns and missions, horde) against bots or online with up to 8 players through
invite codes and no server, Android apps (.apk) made right in the browser, adjustable
player speed and head bob, and better hands on the guns; new in 0.9: bows (hold to draw) and
crossbows with arrows and bolts that fly, drop, go through enemies and can be picked up again, seven
more guns, four more enemies, a flashlight, optional aiming down the sights with sniper scopes,
game controller support, lamps that light the room, recharge and health stations, and a library
sorted into theme packs with a "recently used" row; also in 1.0: a **map generator** and a **campaign generator**
(enemy density from sparse to heavy, buildings several storeys high, story, intro cards and people to talk to),
**Characters** (describe a person or creature in plain words and it is drawn for you, offline, with walk, attack, die
and talk animations from 1, 4 or 8 sides), the **Weapon Studio** (describe a weapon in plain words: full auto,
semi-auto or bursts, damage, reloads, headshots; first-person pictures with hands; a balance lab that tries it in the
real game), controller **aim assist** that you set and players can adjust, controller settings (remap buttons, look
speeds, dead zones), Persistent World Respawn, and **itch.io and Steam packages** ready for you to upload).
See [PROGRESS.md](PROGRESS.md) for what works today and what comes next. V1.0 does not mean bug-free: the problems
still open are listed in [tests/BUGS.md](tests/BUGS.md).

**New here? Read the [user manual](MANUAL.md)**: every part of the app, with pictures.

The full product brief (version 3) is kept word for word in [docs/MASTER_SPEC.md](docs/MASTER_SPEC.md).
Earlier versions are in `docs/spec-history/`.

## Download

| File | What it is |
| --- | --- |
| [Simple-FPS-Maker.html](https://github.com/eonstoeons/simple-fps-maker/releases/latest/download/Simple-FPS-Maker.html) | The whole app in one file. Open it in Google Chrome or Microsoft Edge (double-click it). No install and no internet needed |
| [Simple-FPS-Maker-Manual.html](https://github.com/eonstoeons/simple-fps-maker/releases/latest/download/Simple-FPS-Maker-Manual.html) | The user manual with its pictures, in one file you can read offline |
| [simple-fps-maker.zip](https://github.com/eonstoeons/simple-fps-maker/releases/latest/download/simple-fps-maker.zip) | Every file of the project (source code, art, tools, documents) plus the HTML file |

The same app file is also at the top of this repository: [Simple FPS Maker - Retro.html](Simple%20FPS%20Maker%20-%20Retro.html)
(GitHub shows it as code; use the **Download raw file** button). It is updated with every version.
Older versions are on the [Releases](https://github.com/eonstoeons/simple-fps-maker/releases) page.
On a phone, copy the HTML file to the phone and open it in Chrome.

## Using it

Building from source makes the same single file at `release/Simple FPS Maker.html`
(`npm run ship` also copies it to your Downloads folder).

Projects are saved inside the browser. **Backup** in the toolbar downloads a `.sfm` file
holding the whole project. Keep those files somewhere safe: they are what you move between
computers or browsers, and what you send to someone else. **Import project** on the start
screen opens them again.

### The editor in one minute

| Do this | How |
| --- | --- |
| Move around the map | Drag the scroll bars along the bottom and right of the map, use the Grab tool (M), or hold Space and drag. The mouse wheel zooms |
| Draw a room | Room tool (R), drag a rectangle |
| Join two rooms | Corridor tool (H), drag from one room to the other; it cuts through walls |
| Add stairs | Stairs tool (S): drag from where you are to where you want to get to. They fit themselves to a room at another height or the floor above. Right-click them to remove them |
| Add a floor | The floor panel at the top-left of the map: **+ Floor** (on top) or **+ Below** (a basement). Click a floor to edit it. Shift+Page Up / Page Down |
| Cut a hole to the floor below | Floors tab: paint with **Opening** |
| Sky, rain, fog, darkness, music | Press Esc so nothing is selected; the properties panel then shows the map, with Atmosphere. Four skies (sunny, cloudy, dusk, night) light every place open to the sky |
| Play | **Play** (F5). Esc pauses: rain on/off, visual style, back to the editor |
| Add a door | Door tool (D), click a piece of wall to turn it into a doorway, or click a narrow passage |
| Add a window | Window tool (W), choose Small or Large, click a piece of wall with open floor on both sides. Players and enemies see and shoot through it but cannot climb through. Click it again to fill it in |
| Set where the player starts | Start tool (P), click, or drag to aim |
| Put down enemies, weapons, ammo, health, armor, keys, the exit | Library: **Enemies**, **Weapons** or **Objects** tab. Click a card, then click open floor, or drag the card onto a room. Place Object tool (O) |
| Make a switch open a door | Put a **Switch** or **Button** (Objects tab) beside a wall. Select it, press **Pick doors and lifts on the map**, click the doors, then **Done**. Tick "Opens only with a switch" on a door so it cannot be opened by hand |
| Make a lift | Select floor cells, then under **Special** on the right turn on **Lift** and set the height it goes to. It rises when the player presses E on it, steps on it, or uses a linked switch |
| Secret areas, floors that hurt, flickering lights | Select cells, then **Special**: **Secret area**, **Floor hurts** (slime, acid, lava) and **Light effect** |
| Teleporters | **Objects** tab: put down a **Teleporter** and a **Teleport destination**, select the teleporter and choose where it sends the player |
| Exploding barrels | **Objects** tab: **Exploding barrel**. Shots, rockets and other blasts set it off |
| Power-ups | **Power-ups** tab: invulnerability, berserk, speed boots, hazard suit, shadow cloak, computer map and more. How long each lasts and how strong it is: **Game settings → Power-ups** |
| A boss | **Enemies** tab: the **Warlord**, or select any enemy and turn on **Boss** to give it a health bar and a name |
| Multiplayer | **Game settings → Multiplayer → Advanced mode**. Your game gets a Multiplayer menu (bots, host, join). The **Multiplayer** library tab has deathmatch, team, co-op starts and horde entries. See the manual, chapter 20 |
| Player speed and head bob | **Game settings → Player → Moving** |
| Copy part of a map | Select it (Select tool, V), **Ctrl+C** (or Ctrl+X to cut), then **Ctrl+V**: the copy follows the mouse; click to put it down, Esc to cancel. Paste on another floor or map too |
| Lock a door with a key | Select the door's cell, choose **Needs key**, and put that key somewhere the player reaches first. The Problems check warns if they cannot |
| Change difficulty, weapons, enemies | Press Esc so nothing is selected, then **Difficulty, weapons and enemies…** at the bottom of the properties panel |
| One enemy different from the rest | Select it: its own health, damage, speed, aggression, sight, ambush, and which difficulties it appears on |
| Draw your own textures and decorations | **Asset Library** tab (or "Draw one" under the textures, "Draw a sprite" in **Decorations**). Import a picture to turn it into pixel art; download any picture as PNG |
| Built-in props | **Decorations** tab: barrels, crates, lamps, trees, desks and more. Click one, then click the floor |
| Your own sounds and music | **Asset Library** → **Import sounds** (WAV, MP3, OGG) or **Record**. Use one as a map's music (Atmosphere), or in place of a game sound (Game settings → Sounds) |
| Animated sprites | **Asset Library** → **Animation studio…**: draw enemies (walk, attack, pain, death, seen from the front, side and back), weapons in hand (fire, reload) and objects frame by frame, with layers, onion skin and a preview; **Use it for** puts them in the game. Or **Import a sprite sheet** made elsewhere. Use them as decorations, or for enemies, weapons in hand and pickups (Game settings → Looks) |
| A texture in other colours, turned or bigger | Right-click any texture → **Make an adjusted copy…** |
| Favourites, collections, search, copying | Right-click a texture or prop to make it a favourite (shown first) or put it in a named collection; both are kept for every project. Each tab has a search box and a **Show** choice. **Copy from another project…** in the Asset Library |
| Signs, notes, computers, artifacts | **Story** tab: place a wall sign, a sign on a post, a document, a wall computer, a console or an artifact. Select it to set its words or choose which document it shows |
| Story slides, events, cutscenes | **Story** tab, below the objects: story sequences (slides with pictures, text, music, narration or the device's voice), documents, this map's opening and ending, events (when… do this…) and cutscenes |
| Dialogue and narration | **Story** tab → **Dialogues** and **Speakers**: lines that type out with a name, a portrait or an intercom look, read aloud (device voice with pitch and speed, a gritty radio sound, or your own recording), choices for the player, branches, conditions and flags. Start them from events, cutscenes, or a **Person to talk to** (E). Subtitles, text size and speed in the pause menu |
| Water | Select floor cells → **Water** in the Properties panel: shallow water to wade through or deep water to swim in (breath meter, drowning), clear, murky, sewer or blood, a current, water that hurts, bodies and items that float or sink. Painting it digs the pool for you. Under water the view is tinted, foggy and wobbly and sound is muffled. Hellhounds, Stalkers and Bloaters swim after you |
| Episodes and campaigns | **Episodes & campaigns** tab: put maps in order as episodes, and episodes in order as a campaign with a title screen, difficulty choice and score screens |
| Phone controls | Game settings → **Phone controls**: when they show, and **Arrange the controls…** |
| Export the game | **Export** in the top bar: web page, Windows, macOS, Linux or Android (a signed .apk to install, or an Android Studio project). It checks the game first |
| Bring in maps or story from another project | **Bring in maps from another project…** (Maps tab), from a backup or any exported game |
| Paint | Pick a texture in the left panel, then paint with Wall (B), Floor (F) or Ceiling (C) |
| Repaint a whole room's walls | Drag a wall texture from the left panel onto the room |
| Change heights, light, doors | Select tool (V), click or double-click a room, edit on the right |
| Undo / redo | Ctrl+Z / Ctrl+Y (every action, including deleting a map or a floor) |
| Save | Ctrl+S |

The **Problems** tab at the bottom checks the map while you work: a missing player start,
areas the player cannot reach, ceilings too low to walk under, doors with no wall frame,
and so on. Each problem has a **Show** button that takes you to it.

All keyboard shortcuts are listed under the gear icon (Settings → Keyboard shortcuts).

### Playing

| | Standard layout | Alternative layout |
| --- | --- | --- |
| Shoot | left click | Space or left click |
| Jump | Space or V | V |

Both layouts: W A S D or the arrow keys to walk, the mouse to look (click the game first),
Shift to run, E to open doors, work switches and call lifts, R to reload, 1 to 6, T or the
mouse wheel to change weapons, Tab (or M) for the map, F5 to save and F9 to load, J for the
journal (everything read so far), Esc to pause (the pause menu also changes the difficulty). E also reads notes, uses computers and picks up artifacts.
Walking onto the exit finishes the map; Enter or **Next map** goes on to the next map (in the
Maps list, or the episode or campaign being played), keeping what the campaign says to keep. Choose the layout in the pause menu (Keyboard controls); it is
remembered. A creator can turn jumping off for the whole game (Properties → Game →
Players can jump).

**On a phone:** one finger draws with the current tool (with the Grab tool, it moves the map), two fingers zoom and move the
map, and holding a finger down opens the menu. The library (left icons) and the
properties (the button at the top right of the map) slide over the map. In the game, drag
on the left half to walk and on the right half to look. Buttons on the right fire (hold
it), jump, reload, switch weapons and open doors (the hand). The creator sets the controls'
starting layout (Game settings → Phone controls); players can move and resize them in Options.

### Playing and building together

- **Multiplayer** (Game settings → Multiplayer → Advanced mode): co-op campaigns and missions, horde, deathmatch and
  team deathmatch, against computer players (bots) or **online with up to 8 players**. Online games need no server and
  no account: the host sends an **invite code**, the other player pastes it and sends back a **reply code** (chat,
  e-mail, anything). In co-op, a player who dies comes back at the highest checkpoint the team reached.
- **Split-screen:** up to **4 players on one screen**, one with the keyboard and mouse and the others with game
  controllers (the title screen's **Split-screen** button, or **X** in the "Controller detected" box). Start on any
  controller pauses everyone. Not during an online game.
- **Game controllers:** plug one in and play: remappable buttons, look speeds, dead zones, vibration, and **aim assist**
  that the creator sets and each player can turn down or off.
- **Building with a controller:** fly through the 3D view and build with the controller (rooms, painting, objects), with
  an on-screen cursor and keyboard for the rest of the editor. **Build together** splits the 3D view so **2 to 4 people
  build the same map at once on one computer** (keyboard and mouse plus controllers). Building together is on one
  computer only; there is no online editing.

The [user manual](MANUAL.md) has the details: sections 20 (Multiplayer), Split-screen and "Building with a controller,
and building together".

## For developers

Requirements: Node.js 20 or newer, Google Chrome (the browser tests drive the installed Chrome),
and Python 3 with Pillow and NumPy only if you want to regenerate the art (plus Blender 5
for the weapon and pickup models).

```
npm install
npm run dev          # editor at http://localhost:5190 with live reload
npm run build        # typecheck, build to dist/, then release/Simple FPS Maker.html
npm run ship         # build, then copy the single file to Downloads and to the top of the repository
npm run release      # build, then make release/Simple-FPS-Maker.html and release/simple-fps-maker.zip
npm test             # unit tests (Vitest)
npm run test:e2e     # browser tests (Playwright + Chrome) against the built app
npm run test:all     # all of the above in order
npm run art          # regenerate the built-in textures (tools/art/textures.py)
npm run art:models   # render the weapons, hands, pickups and enemies with Blender, then make the sprites
npm run art:sprites  # only remake the sprites from the last renders (tools/art/sprites.py)
node tools/shots.mjs # screenshot tour of the built app into test-results/shots
npm run manual:shots # retake the manual's pictures (docs/manual/images) from the built app
npm run manual:html  # make release/Simple FPS Maker - Manual.html (add -- --ship to copy it to Downloads)
npm run map:example  # build a small map with a script, check it, play-test it, save it as a .sfm file
```

Start with [ARCHITECTURE.md](ARCHITECTURE.md) for how the code fits together, then
[TESTING.md](TESTING.md). Scripts and coding agents (such as Codex) can build maps through
`window.sfm` without clicking pixels: see [docs/MAP_SCRIPTING.md](docs/MAP_SCRIPTING.md) and
[AGENTS.md](AGENTS.md).

## Documents

| File | What it covers |
| --- | --- |
| [MANUAL.md](MANUAL.md) | The user manual: how to use every part of the app, with pictures |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Modules, data model, floors and the space model, the game, storage, automation API, plans for Android and online play |
| [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) | The phases, their status and what each one delivers |
| [docs/MAP_SCRIPTING.md](docs/MAP_SCRIPTING.md) | Building maps with a script or a coding agent (`window.sfm`) |
| [docs/AI_GUIDE.md](docs/AI_GUIDE.md) | Building with an AI helper: a `.sfm` file it makes (`npm run sfm`), or live in your open editor, with copy-paste prompts |
| [docs/SFM_API.md](docs/SFM_API.md) | The `window.sfm` reference: dialogue scenes by script (`addSpeaker`, `addDialogue`, `addLine`, `addChoice`, `triggerDialogue`) and water (`setWater`, `getWater`) |
| [docs/STUDIO_API.md](docs/STUDIO_API.md) | Drawing animated sprites with a script (`window.studio`) |
| [docs/SPRITE_SHEETS.md](docs/SPRITE_SHEETS.md) | The exact sprite sheet format: the picture and its description |
| [AGENTS.md](AGENTS.md) | Short rules for coding agents working in this repository |
| [PROGRESS.md](PROGRESS.md) | What is done, what was tested, what remains, known limits |
| [TESTING.md](TESTING.md) | How to run the tests and what they cover |
| [EXPORT_GUIDE.md](EXPORT_GUIDE.md) | How exported games are put together for each system, and what players see |
| [ASSET_LICENSES.md](ASSET_LICENSES.md) | Where every bundled picture, sound, font and library comes from |

## Licence

Simple FPS Maker - Retro is released under the [MIT License](LICENSE): code, built-in textures,
models, sprites and sounds alike. All of them are original to this project (see
[ASSET_LICENSES.md](ASSET_LICENSES.md)). The bundled fonts (Barlow, Big Shoulders Display,
JetBrains Mono) keep their own SIL Open Font License. Games you make with it are yours.
