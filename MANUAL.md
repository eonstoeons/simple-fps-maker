# Simple FPS Maker - Retro: User Manual

Version V1.0 (1.0.0). This manual covers everything in the app: building maps, filling them with enemies, items and story, lifts, secrets and power-ups, putting maps together into episodes and campaigns, testing, multiplayer (deathmatch, team, co-op and horde, with bots, online with up to 8 players through invite codes, or split-screen for up to 4 on one computer), game controllers (playing, and building with one: on your own or up to 4 people together on one screen), and exporting the finished game for players.

This edition also covers what was added on 11 December 2026: see [What's new since V1.0](#whats-new-since-v10).

All the pictures were taken from the app itself, with a small demo project called *Relay Station*.

---

## Contents

**[Quick start](#quick-start):** from nothing to a game you can share, in six steps.

**[What's new since V1.0](#whats-new-since-v10):** the demo campaign, family-friendly options, ammo drops, power-up durations, environmental audio and safer recovery.

1. [Getting started](#1-getting-started)
2. [The editor at a glance](#2-the-editor-at-a-glance)
3. [Building a map](#3-building-a-map)
4. [Doors and windows](#4-doors-and-windows)
5. [Textures, pictures and sounds](#5-textures-pictures-and-sounds)
6. [Enemies, weapons and objects](#6-enemies-weapons-and-objects)
7. [Lifts, secrets, teleporters and power-ups](#7-lifts-secrets-teleporters-and-power-ups)
8. [Game settings](#8-game-settings)
9. [Playing and testing](#9-playing-and-testing)
10. [Story: signs, notes, computers and artifacts](#10-story-signs-notes-computers-and-artifacts)
11. [Story sequences (slides)](#11-story-sequences-slides)
12. [Events](#12-events)
13. [Cutscenes](#13-cutscenes)
14. [Episodes and campaigns](#14-episodes-and-campaigns)
15. [Phone controls](#15-phone-controls)
16. [Exporting your game](#16-exporting-your-game)
17. [Importing](#17-importing)
18. [Keyboard shortcuts](#18-keyboard-shortcuts)
19. [Tips and troubleshooting](#19-tips-and-troubleshooting)
20. [Multiplayer and map types](#20-multiplayer-and-map-types)
21. [Dialogue and narration](#21-dialogue-and-narration)
22. [Water](#22-water)

---

## Quick start

1. Double-click **Simple FPS Maker - Retro.html**. It opens in your web browser, works offline and needs no install.
2. On the home screen, press **New project**, give it a name and choose **an empty map** or **one starter room**. An empty map opens centred on its ground floor, in the 2D map and in the 3D view. Or click a style under **Start from a game, ready to play** for a small finished game to change.
3. Build: the **Room** tool (**R**) makes a room when you drag a rectangle, **Corridor** (**H**) joins two rooms, and **Player Start** (**P**) is where the player begins. Pick an enemy on the **Enemies** tab and click the map to put it down.
4. Press **Play** (or **F5**) to try it. **Esc** pauses; **Back to the editor** comes back.
5. Press **Export**, leave **Web page** ticked and press **Export**: you get one `.html` file that anyone can double-click to play, offline.
6. Press **Backup** in the top bar now and then. Projects live in this browser's storage, and a backup file is your safe copy.

---

## What's new since V1.0

- **A demo campaign to play and pull apart:** *The Long Way Round*, five maps of a zombie outbreak, one click from the home screen. See [The home screen](#the-home-screen).
- **Family-friendly options for players:** **Disable Gore** and **Paintball Mode**, two switches in Options. See [Family-friendly options](#family-friendly-options-disable-gore-and-paintball-mode).
- **Enemies sometimes drop ammo packs**, as often as **Game settings → Difficulty → Enemies that drop ammo** says. See [Game settings](#8-game-settings).
- **Power-ups last as long as you choose:** 15 s, 30 s, 60 s, until the end of the round, or the entire game, for every kind and for each one you place; generated maps can place them where they help. See [Power-ups](#power-ups).
- **Environmental audio:** rooms answer with reverb and echoes, walls and closed doors muffle what is behind them, and sounds come from where they are. See [Environmental audio](#environmental-audio).
- **Weapons sound fuller:** layered shots, explosions sized to their blast, and reload sounds that fit each weapon's reload.
- **Safer recovery after a crash:** recovered changes are saved at once and never offered again, nothing is thrown away until Version History holds it, and unsaved work left behind can be found from the home screen. See [Version History, backups and recovery](#version-history-backups-and-recovery).
- **Switches easier to find in generated maps:** on Simple, Standard and Layered maps a shortcut's switch sits right beside the door it opens. See [Generating a whole map](#generating-a-whole-map).

---

## 1. Getting started

Simple FPS Maker - Retro is one file: **Simple FPS Maker - Retro.html**. Double-click it and it opens in your web browser (Chrome, Edge, Firefox or Safari). It doesn't need the internet or an install. Your projects are saved inside the browser on that computer.

> Keep backups. Projects live in the browser's storage, so clearing the browser's data deletes them. Use **Backup** (top bar) now and then to save a `.sfm` file you can keep anywhere.

### The home screen

![The home screen](docs/manual/images/home.jpg)

- **New project** makes a project from a template.
- **Start from a game, ready to play:** one click on Horror, Classic, Military, Sci-fi, Fantasy or Survival makes a small finished game in that style (see [A new project](#a-new-project)). Press **Play** to try it, then change anything.
- **Demo campaign: The Long Way Round** opens a finished campaign as a project of its own (*Dead District*): a zombie outbreak in five maps (*Day One*, *No Way Out*, *The Hinge*, *Plainly Written* and *The Last Door*) over three episodes (*Hope*, *Cost* and *Loss*). Play it from its title screen, see how it is made, and change anything; it is a copy, so the demo itself stays as it was.
- **Make it with AI (optional)** explains how an AI assistant that can drive a web browser (Claude Code, Codex and the like) can build with you through the same commands as the editor, with a prompt to copy. The app itself never calls an AI and never sends your work anywhere. Each change an assistant makes is listed in the **Activity** panel in plain words ("AI: two rooms: 140 cells and 1 object on Map 1"), with a **Show** button, and one **Ctrl+Z** undoes all of it.
- **Import project** opens a backup file (`.sfm`), or any game exported from Simple FPS Maker - Retro (`.html`, `.exe`, `.sh`, the Mac or Android `.zip`) as a project you can edit. It opens straight away.
- Each project card can be opened, backed up or deleted.

![The quick starts and the demo campaign on the home screen](docs/manual/images/home-demo.jpg)

### A new project

![New project](docs/manual/images/new-project.jpg)

Give it a name and choose a template: an empty map, one starter room, two rooms with a corridor, or a courtyard house with stairs and two floors. You can change everything afterwards.

Or start from a **small game, ready to play**, in a style: **Horror** (an abandoned hospital), **Classic shooter** (a demon base over lava), **Military** (a bunker), **Sci-fi** (a research station), **Fantasy** (an old keep with an open courtyard) or **Survival** (a frozen outpost at night). Each has three rooms, enemies, weapons, supplies, a red key and a locked door, and an exit, with lighting, sky, flashlight and the player's hands to match. Press **Play** to try it at once, then change anything.

---

## 2. The editor at a glance

![The editor](docs/manual/images/editor.jpg)

- **Top bar:** New, Open, Save, Backup, Undo and Redo, **Play** and **Export**. The project's name and its save state are on the right.
- **Left rail:** the library tabs: Maps, Textures, Floors, Ceilings, Enemies, Weapons, Objects, Decorations, **Story**, **Episodes & campaigns**, and **Files / Creation Studio**. Each icon has a short label under it.
- **Tool strip:** the map tools (see below).
- **The map** in the middle, with **scroll bars** along its bottom and right side. Scroll the mouse wheel to zoom. See [Moving around the map](#moving-around-the-map).
- **Right panel:** the properties of whatever is selected. With nothing selected it shows the map's settings: size, sky, rain, music, fog, darkness, the game title, and the button for **Game settings**.
- **Bottom panel:** **Problems** (things that would stop the map working), Activity, Project and Debug.
- **Just the basics:** new to it? **Settings** (the cog at the top right) → **Show: Just the basics** hides what a first game rarely needs (the Episodes and Multiplayer tabs, the Debug panel, and the Aiming, Sounds, Looks, Phone controls and Multiplayer settings). **Everything** brings them back. It changes nothing in your game.
- **Find a command:** press **Ctrl+K** (or the magnifier at the top right) and type what you want to do.

![The top bar](docs/manual/images/toolbar.jpg)

Everything you do can be undone with **Ctrl+Z** and redone with **Ctrl+Y**. Press **Save** (or **Ctrl+S**) to save the project. Until you do, the top bar says **Unsaved** and a recovery copy of your changes is kept: if the browser closes or crashes, the app offers to bring them back next time.

**Saving by itself.** A new project is saved as soon as it is made. After that, while **Save the project by itself every 15 minutes** is on (the default; the switch is in **Settings** and in the **New project** window), unsaved changes are saved for you 15 minutes after the last save, never during a playtest. Turn it off when you only want to try things out: nothing is then saved until you press **Save**. If the project was saved in another tab meanwhile, the timed save leaves it and tells you.

### Version History, backups and recovery

Simple FPS Maker - Retro keeps earlier versions of your project in this browser, so one bad change can't cost you your work. Open them with **History** in the top bar, then **Version History**.

**When a version is kept**
- When you open a project.
- Every 10 minutes while you edit, but only if something changed.
- Just before a big change:
  - generating a map, a run, a campaign or a game pack, or regenerating a map;
  - replacing a texture on every map;
  - deleting a map, floor, episode, campaign, picture or sound;
  - resizing a map;
  - placing, renumbering or fixing checkpoints for you;
  - changing the checkpoint behavior;
  - importing parts or pictures from another project;
  - an AI helper or script change;
  - restoring a version;
  - deleting or replacing a project.
- Whenever you choose **History → Create Backup**: one click.

Each version is read back and checked before it is listed as **Checked, safe to restore**. Its pictures and sounds are kept with it, so it can be restored even after you delete them from the project. Undo (**Ctrl+Z**) is still the quick way back from a small mistake. Version History is for going back further, or after the browser was closed.

**What you can do with a version** (in **Version History**):
- **Restore…** puts the project back as it was then. Your current state is kept first, as a new version (**Before Restoring a Version**) unless one already holds exactly it, so restoring never loses anything. The message after a restore says which version holds it. If the restore can't be finished, your project stays exactly as it was.
- **Compare with now**, or tick two versions and press **Compare the two ticked**. You get a plain list of what's different: maps, rooms and walls, objects, checkpoints and their numbers, episodes and campaigns, story, settings, pictures and sounds.
- **Make a project of it** opens it as a separate project. Your project isn't changed.
- **Download** saves it as a backup file (`.sfm`).
- **Rename** or **Delete** it. The newest good version is always kept.

**Recover Project** (**History → Recover Project**, or **Recover a project** on the project screen):
- restores the newest good version;
- brings back a project you deleted, as long as its versions are still kept.

If the browser closed before you saved, you'll see *"An interrupted session was detected. A recoverable version of this project is available."* You can:
- recover the latest session: the changes open **and are saved at once**, so the project opens with them next time and you are not asked again. The saved version they replace is kept in Version History (**Before Recovering Unsaved Changes**);
- open the last saved version (the unsaved changes are kept in Version History first; if that can't be done, the recovery copy stays and you're asked again next time, so nothing is lost);
- compare the two;
- ignore it for now (you're asked again next time).

If more than one session was interrupted (two tabs, say), you're asked about each in turn, newest first: **Recover unsaved changes? (1 of 2)**. Once the newer changes are recovered, the older ones can't quietly replace them: keep them as a new project, so nothing is lost, or discard them.

Deleting a project keeps its unsaved changes in Version History too (**Unsaved Changes Before Deleting the Project**), so **Recover Project** can bring them back. And with no project open, **Recover a project** also lists **Unsaved work left behind**: projects with changes that were never saved. **Open and recover…** opens one and offers its changes.

**Backup and storage** (**History → Backup and Storage Settings**):
- **How often:** set how often the timed backups happen.
- **How many are kept:** by default, 20 automatic ones, 10 made before big changes and 5 recovery copies per project. Older ones are cleaned up. Manual backups are never cleaned up, and the newest good version of each project is always kept.
- **Space used:** it shows how much space the versions take, and warns when the browser's storage is getting full.

> Versions are kept **in this browser only**. Clearing the browser's data, or a disk failure, deletes them along with your projects. To keep a copy somewhere else, use **Backup** (or **Download** on a version) and keep the `.sfm` file on another disk or online.

---

## 3. Building a map

![The map tools](docs/manual/images/tools.jpg)

| Tool | Key | What it does |
| --- | --- | --- |
| Select | V | Click or drag to select. Double-click a room to select all of it. Drag objects to move them. |
| Grab | M | Drag the map to move around it. It never changes the map. |
| Room | R | Drag a rectangle to build a room with walls. Rooms that overlap join together. Choose a **Style** in the options bar and the room comes with that style's textures, light and furniture. There are almost 200 styles in groups: Modern, Industrial, Military, Medical and horror, Sci-fi, Fantasy and medieval, Ancient, Nature, Prehistoric, and Corridors and arenas (office, morgue, barracks, reactor room, throne room, royal tomb, forest, lake, fern forest, boss arena…). The furniture stands in the corners and along the walls, with the middle of each wall and the cell inside it left clear for doors. Some styles also give the middle of a room at least 4 × 4 inside its own floor: a raised dais, a sunken pit, a pool to wade or swim in, or a pit of lava or acid that hurts. A dry, level strip along the walls stays free to walk round it. **Plain room** makes an empty one. |
| Corridor | H | Drag from one room to another; it cuts through the walls to connect them. |
| Stairs | S | Drag from where you are to where you want to get to, and let go. The stairs fit themselves: up or down to a room at another height, or up to the floor above when it has floor there (they cut the opening they need, or come up through one already cut); over empty space, one stair up per cell. Dragged down from a higher room, they go on the lower floor next to it, as if dragged up. A door or lift on the way is replaced (a message says so); a window stays, so build stairs beside it. The preview says what you'll get ("4 steps up to the higher room", "10 steps up to Floor 2 · opens Floor 2 above them: 1 × 7"), or how to fix a drag that is too short. The same drag works in the 3D view, on the floor where you start it. Direction, step height and width are optional extras. To take stairs away, right-click them and choose **Remove stairs**: they go back to plain floor, and one undo brings them back. |
| Door | D | Click a wall or a corridor gap to put a door there. Click an existing door to give it the key colour and texture chosen in the options bar. |
| Window | W | Click a wall between two open spaces to cut a window. |
| Wall, Floor, Ceiling | B, F, C | Paint cells with the chosen texture. |
| Fill | G | Fill a connected area. |
| Eraser | E | Takes one layer off a cell a click, top first, as in the 3D view: the objects in it (the floor stays), a wall (it opens up to floor like the floor beside it), a door (a doorway is left), a window (an opening), a lift (plain floor), stairs (the whole staircase flattens), on an upper floor the floor over stairs below (it becomes their opening) and then those stairs; only last does bare floor go, to empty space (solid in the game: the words by the pointer warn first). A drag takes one layer from each cell it crosses; begun on bare floor it erases floor, begun on anything else it leaves the floor. To erase with the right mouse button whatever tool is chosen, turn on **Right-click erase** (the eraser button at the bottom right of the map, or Settings): then hold the right button and drag to erase many cells at once, with the brush size. It is off at first, so a right-click opens the map's menu; with it on, **Shift + right-click** opens the menu. |
| Player Start | P | Click where the player begins; drag away to choose which way they face. |
| Level Exit | X | Click open floor where the map ends. When the player walks onto it the mission is complete, and the game goes on to the next map or chapter if there is one. A map can have several exits; click one to select it, drag to move it. An exit cannot go on the player start (the map would end at once). |
| Place Object | O | Click open floor to place the object chosen in a library tab. The new object is selected, so its settings show at once. |
| Pick Textures | I | Click a cell to copy its textures into your brushes. |

### Generating a whole map

**Generate map** at the top of the Maps panel (or **Generate** in its Campaign, Horde and Arena sections) makes a whole map for you from a few choices: a theme (picture cards), the mode (Campaign, Co-op, Horde, Deathmatch, Team), the setting (indoor complex, town, caves, fortress…), the size, the complexity (1 Simple to 5 Epic), the difficulty and the weapons. **Add music** picks a built-in tune that fits, or makes one. **More options** has a second theme to mix in, a boss, monsters in deathmatch, one map for both Horde and Deathmatch, the weather and light, a maze, the layout (hub, ring, three lanes…), a design personality (tactical, explorer, labyrinth…; two can be mixed), the music mood and the map code. Every **Generate** makes a new map with a new code, even with the same choices, so no two are alike. To make a map again, type its code into **Map code**: Generate then keeps that code (the same code and choices always make the same map) until you clear the box or press **Regenerate**. The campaign generator works the same way with its **Seed**: every **Plan** is a new campaign unless you typed a seed. Weapons, ammunition and health follow the difficulty: on Easy there are many more, close together, with a weapon next to the start; on Hard fewer and further apart; on Insane the fewest, far apart (Deathmatch and Team maps are not changed by it). With **Weapons: Theme**, every weapon fits the theme, and so do the weapons the player starts with: a sword and a bow on an ancient map, an energy pistol on a sci-fi map, a revolver in the Wild West.

Campaign and Co-op maps are maps of a place: a hospital, a mall, a monastery, a refinery, a frontier town, picked by the map code from the theme's places, or chosen under **More options → Place**. The place decides the map's outline (an H of wings, rooms round a courtyard, one long run, scattered buildings…; **Outline** chooses one yourself), which rooms sit where, the map's name and the notes you find, written about that place and its people, with authors and dates. Fights come in a rhythm: quiet rooms, small fights, bigger set pieces and a climax near the exit, with a weapon in the quiet room before each big fight; hidden enemies may appear when you reach the middle of a room, take something, read a note or open a door. One note hints at a real secret. **Map presets** (Classic, Exploration, Combat arena, Horror, Complex facility, Open and nonlinear, Tight and claustrophobic, Experimental) set the choices for that kind of map and make it at once. Weather, light, difficulty and music never move a wall: the same code keeps the same layout. A run never repeats the layout of its last few maps.

**Layout** says how easy the way round a Campaign or Co-op map is. **Straightforward** (the default, also for runs, story campaigns, game packs and Endless) has one clear main way, lit a little brighter, short side rooms that hold something, no maze, and at most one key on Small and Medium maps (two on Large ones), always in or next to the room where you first see its locked door. **Some exploring** adds side rooms, keys and secrets while the way on stays clear. Tick **Complex layouts with backtracking and more exploration** for every key the complexity allows, long loops and backtracking. On Straightforward maps a few signs in the theme's style (a stencilled board in a base, a scrawl in a ruin, carved stone in a castle; none in the wild) point the way on where a side way branches off. Tick **Breadcrumbs** for a trail of small health vials along the way on; the rest of the map stays the same. If a map cannot be made as asked so that it can surely be finished, a simpler one of the same theme is made instead and the preview says "Simplified this map to ensure it is playable."; a map that does not pass the checks (including a strict check that every key, door, switch and item can be used and the exit reached) is never shown, kept, added to a run or played in Endless. Because of these rules, an old map code can now give a different map than it did in earlier versions; maps already in your projects do not change.

**Switches.** A shortcut door opens with a switch on its far side. On **Simple**, **Standard** and **Layered** maps (Layered is the default) the switch sits right beside the door it opens, and on Simple and Standard maps it is lit a little more widely too; on **Complex** and **Epic** maps it can be up to three steps along the corridor.

**Complexity and floors.** On Campaign and Co-op maps the complexity also sets how tall the buildings are. Simple maps stay on one floor; Standard maps now and then have one room with a floor above (Medium maps and bigger); Layered maps aim for buildings of two or three floors, Complex three or four, Epic four or five. These are aims, not rules: Small maps stay low (three floors at most), caves, ruins and the wilds mostly keep to one floor, a floor that does not fit is left out, and Deathmatch, Team and Horde maps are not changed. The keys and the exit are always on the ground floor, so the floors above are there to explore: each holds something worth the climb (a weapon, ammunition, health or armor), and so does every side room with only one way in. On Straightforward and Some exploring maps a key is never far off the way to the exit; Complex layouts may still send you back and forth.

**Weapons on generated maps.** Campaign and Co-op maps hand out weapons by how much fighting there is: more rooms, more enemies and tougher ones mean more weapon pickups (a small map with a few enemies gets two or three; a big map with heavy fighting fifteen or more), more on Easy and fewer on Hard and Insane. They come from the theme's whole arsenal by category (submachine guns, assault and battle rifles, machine and rotary guns, shotguns, precision rifles, bows, energy weapons, launchers), drawn by weight from the map code: automatic weapons and machine guns turn up regularly, one of the first two is usually an automatic weapon, precision rifles are likelier on open maps and shotguns in close ones, at most one explosive weapon and only in the later half, and pistols and launchers are never handed out twice. Weapons get stronger along the way, with one before each hard fight and a strong one the way does not hand out in the secret closet. The same weapon is not put close to another of its kind. Each weapon beyond the earlier count brings a health pack (and a health vial with **Breadcrumbs** on), so health keeps pace with the extra ammunition. Generated campaigns use the same rules on every mission. The zombie and urban themes now include a light machine gun, and the post-apocalyptic theme light and heavy machine guns. Horde maps draw their set of weapons from the map code too, so each one has its own. Deathmatch and Team maps are unchanged. Weapons you place by hand are never changed.

**Enemy density** says how many enemies a map gets, apart from how tough they are (that is the difficulty): **Sparse** (fewer, smaller fights and more quiet rooms to explore), **Normal** (the default: the balanced amount for the difficulty), **Increased** (noticeably more fights and bigger groups, with quiet rooms kept between them) or **Heavy** (big fights where reinforcements arrive when the first group's leader falls, patrols in the longer corridors and guarded side rooms). It never changes an enemy's health, damage or speed, and the supplies grow with the enemies. Deathmatch and Team maps use it for their monsters when **Add monsters too** is ticked; Horde's enemies come in waves instead. The campaign generator and Endless mode have the same choice.

The preview shows the map from above and from the start, a one-line summary, the play time, a **Hand-made feel** score out of 10 with what each part scored and plain notes on its weak spots, and the music (**Listen**, **Change music**). **Regenerate** makes another map with the same choices, **Surprise me** picks the choices too (the **chaos** slider and the ticked choices it keeps are in More options), **Keep** adds the map (one undo takes it away) and **Keep and play** plays it at once. **Generate a run…** makes 2 to 20 maps as a new episode, harder as it goes. Every map has passed the same checks as Problems (the exit, keys and starts can be reached, the mode's starts and entries are there, supplies fit the enemies); it is an ordinary map afterwards, so change anything.

**Endless mode** (Game settings → Endless) adds an **Endless** button to the title screen: players get one generated map after another, harder as they go, from a run code, with their best run kept. **Random map** there plays one random map. Both work offline and in exported games.

**Match presets** (under Mode) set everything for one kind of match and make the map at once: **Classic arena** (deathmatch for 4 to 6), **Tactical** (team play in three lanes), **Fast deathmatch** (2 to 4 players, a small map), **Large team battle** (6 to 8), **Last stand**, **Endless horde**, **Survival horror**, **Boss survival** and **Random challenge**. Change anything afterwards. Horde maps have a **Survival style**: *Arena survival* (entries all round an open middle), *Last stand* (hold the middle; they come from three sides, with a fallback spot of armour and health on the quiet one), *Barricade defense* (many ways in close to the middle), *Multi-stage* (more ways in open in waves 3 and 6) and *Boss survival* (bosses come in through a big open space). On every horde map the entries are spread all round, never all in sight of one spot, and no supplies are left in a room with one way in. On Deathmatch and Team maps no start is in sight of a foe's start, in a dead end or next to a strong weapon or power-up, red and blue never share a yard, and blocks of wall break the longest sight lines so no one spot sees the whole map. A Deathmatch or Team map is the same on every difficulty (only its monsters change).

**Arena maps.** Deathmatch, Team and Horde maps are arenas built for the mode, not campaign maps with the exit taken out. Each comes in one of several forms, picked by the arena's style and the map code. A hub arena has a middle (a hall, a courtyard, a plaza, a pit) with a raised platform, a sunken bowl or pillars, galleries along its walls and cover standing in it; round it a ring of rooms or open ground, every part with at least two ways in, and often a loop round everything, so there are at least three ways between any two parts and no dead ends to camp in. In Deathmatch no one comes in on the outer loop, and blocks stand against the walls of open ground, so no one sees along a wall from one end to the other. A grid arena cuts the ground into blocks of different sizes: a warren of rooms and halls, streets round solid buildings, or terraces a step apart with stairs in the doorways between them; every block beside another has a doorway to it, the middle sits off the map's centre, and the outline is rarely a plain rectangle (a corner, two corners, an edge's middle or the centre left out), so two grid arenas differ in shape too. A Team map has a red base on one side and a blue base on the other (one is the mirror of the other), a contested middle on the centre line, and at least three ways between the bases: either two zig-zag flanks with, between them, one lane with rooms crossing to the flanks, two lanes round a keep, or one open field with a raised stand; or a grid of rooms, streets or terraces, with the bases at the top, the middle or the bottom of each side, sometimes with a notch in the middle of an edge, the far corners left out or a solid block in the field. Each team's walk to the middle, to the strong weapons, armour and health, and how much of the map sees its starts, are measured; the two sides must be within one tenth (or two steps) of each other. On a Horde map the enemies come in through gates at the edges (one on each of several edges, or two each on fewer edges): each gate is a room joined to the arena by two passages that turn twice, tall and wide enough for the theme's biggest enemy, so no spot in the arena sees into it. Its health and ammunition lie in a few supply points spread round the arena (three to five by size, as much as the difficulty gives). Every arena keeps within the size's limit on things: where it would go over (a small arena on Easy, say), two health packs side by side become one medkit with the same health, and then some decorations are left out, so the map is never refused. Standing decorations are kept away from stairs, lifts and doorways, and a wide one (a vehicle, a big lamp) that would stick out into the way past it is left out, so no one gets stuck on them. The arena's style follows the theme (a factory floor, research labs, a military compound, a city plaza, an underground bunker, temple ruins, a castle courtyard, a forest clearing, a shopping centre, a hell pit, a space station, a scrap settlement, a frontier square), and it can be made from one of the theme's places: **More options → Place** turns a hospital into its courtyard arena or a lab into a lab hub. Because arenas are new, an old map code for a Deathmatch, Team or Horde map now gives a different map than it did before; maps already in your projects do not change.

### Generating a whole campaign

**Generate campaign** at the top of the Maps panel makes a whole campaign of 1 to 100 maps, in one go: playable maps in order, with enemies, weapons, ammunition, health and armour, keys and doors, secrets, boss fights, checkpoints and exits. **The campaign is gameplay only:** no story is written for you (no people, dialogue, notes or documents, cutscenes, intro or ending cards, narrator or story objectives; each map's one objective is to reach the exit). It is a blank canvas for your own story: add cutscenes, dialogue, people, notes, events and objectives to any map afterwards with the story tools (see Story), or keep it pure action. It works offline, and the same choices and seed always make the same campaign in the same project. In another project the result can differ, because the originality check steers away from the campaigns that project already has.

1. **Choose.** Pick a preset (Classic Zombie, Military Horror, Psychological Horror, Cosmic Horror, Survival Horror, Post-Apocalyptic, Sci-fi Horror, Supernatural Investigation, Action-Horror, Mystery, Frontier, Weird West, Fantasy Quest and more) or your own genre, and maybe a second genre to mix in (**Random Everything** picks for you). Then the kind of horror, how the outbreak starts, the length (number of maps), the map size, the difficulty, the enemy density, power-ups, checkpoints and respawn, three sliders (**Fighting**, **Exploring**, **Horror**) and a seed.
2. **Generate N maps** makes the whole campaign at once. Or **Plan first** to see the maps before they are made: **Maps** lists the episodes and their maps (what kind of map, where, how the place looks, boss fights).
3. **Change what you like** (after Plan first). Rename a map, **lock** one to keep it as it is, make a **new version** of one map or of a whole episode: the other maps stay exactly as they were. Then **Build**.
4. **Built.** Every map is made and checked: it must be finishable, or the build stops and adds nothing (it never says it worked when a map failed). Each episode of the plan becomes an episode, and the episodes one campaign, ready for Playtest and export. The window says which map it is making; closing it stops the build and adds nothing. In a new project, the blank Map 1 you never touched makes way for the campaign (one Undo brings it back). Long campaigns can be built an episode at a time (**Build episode N only**).

**Progression.** The maps get harder as the campaign goes on: larger and more complex layouts, tougher enemies, a step up in difficulty in the last third, boss fights at the end of each episode and on the last map, and weapons that get stronger (the first maps hand out the basic weapons, the later ones the heavy ones). Every map has its own layout, even when the campaign goes back to a place it has visited.

**Length.** Choose **Short** (4 maps in one episode), **Medium** (8 maps in two episodes), **Long** (15 maps over three episodes) or **Custom** (set **Maps** to any number from 1 to 100, in episodes of about five to seven). There is no 10-map limit.

**A plan made before campaigns were gameplay only** (with a story) still opens. Building it again makes its maps gameplay only; the maps it already built keep what they have until then.

The plan is saved in the project: **Campaign plan** under the campaign in the Maps panel opens it again, to change missions and build again (the maps of the chapters you build again are replaced, not added).

### Describe exactly what you want

At the top of **Generate campaign** and **Generate game pack** is a box, **Describe exactly what you want**. It is optional: the choices below it work as before. Write in plain sentences what the campaign should be, for example:

> Create an original psychological horror campaign about a scientist trapped in an underground research facility. The people helping him are secretly responsible for the outbreak. Tell the story through recordings, environmental clues and conversations. There should be 8 missions, two major boss fights, a tragic ending and an unresolved mystery for a sequel. Do not reveal the villain until the final three missions.

The description is read on your computer by a rule-based reader: no internet and no AI service, so plain sentences work best. It understands:

- **Numbers:** exact counts ("8 missions", "eight maps"), at least and at most ("at least 6 maps", "no more than 10"), ranges ("between 6 and 8"), boss fights ("two major boss fights", "the last three being boss fights", "a boss in mission 4"), and several campaigns ("a 6-map campaign, then a separate 3-map bonus campaign"). Enemy counts are not mistaken for map counts.
- **Kind and feel:** the genre and a second one ("military sci-fi", "industrial horror"), the kind of horror, difficulty, map size, enemy density, checkpoints, a narrator, the seed. Words like "dark", "action-packed", "story-heavy" or "lots of notes" nudge the sliders you have not moved yourself.
- **What to leave out or use:** "no zombies", "avoid robots", "use mutants instead", "no guns" (old weapons only), "modern weapons", "weapons that get stronger".
- **The story:** who you are, named people and what they are to you, a betrayal or a secret ("the helpers are secretly responsible"), when it is revealed ("not until the final three missions"), events in a mission, lines in quotes, how it is told (recordings, notes, conversations), the ending (tragic, hopeful, bittersweet, open), a sequel hook, the title and the setting. A generated campaign is gameplay only, so the story parts are not written for you: the check lists each one as not done, to add yourself afterwards. The title and the setting are still used.
- **In a game pack also:** horde maps, deathmatch arenas, team maps, co-op, music, the waves and the game's title ("called Deep Signal").

Press **Read it** to see **What I understood**: every requirement with a tick (untick anything it got wrong: it is left out), the choices it changed, **Your own choices kept** (a choice you made in the window always wins over the description, and the clash is said), clashes in the description and how each was settled, and **What cannot be done** (things the generator cannot make, such as vehicles, an open world or voice acting, said plainly instead of ignored). Things the description does not mention keep their values. **Plan** reads the description too if you did not press Read it.

After planning, the **Your description** tab checks the plan against every requirement (✔ done, ◐ partly, ✘ not done, … checked once the maps are built). After building, the built maps are checked as well (bosses, enemies left out, weapons, documents and recordings), and the result is in Activity: "Your description: 9 of 10 done" and a line for each one not fully done. A game pack is checked the same way, including its horde maps, arenas, co-op and music. Further campaigns the description asks for (a bonus or survival campaign) are built after the main one, each a campaign of its own.

**Weapons fit the world.** A campaign in an old world (stone, bronze or iron age: fantasy, ancient, prehistoric) hands out no firearms, explosives or energy weapons, even on a map whose place belongs to a modern theme; a black-powder or steam world keeps early firearms but no rockets or energy weapons. A world's own weapons always fit its own era (a gothic hell keeps its rocket launcher), and a borrowed weapon must use ammunition the world's own weapons use. Fantasy now has slings, throwing rocks and javelins. Post-apocalyptic maps have a little less ammunition (scarce, never below the map check's minimum). Maps without a campaign are not changed.

### Generating a game pack

**Generate game pack** at the top of the Maps panel makes a whole game in one go: a campaign, horde maps, deathmatch maps and team maps that belong to one world, with music, the title-screen menus and export choices. It works offline, and the same choices and seed make the same pack.

- **Choose** the game title, a line about it, a cover picture from Files / Creation Studio, and a theme (or **Random Everything**). **Themes across the maps:** one theme for everything (the default), **Campaign places as arenas** (the horde and arena maps are the campaign's own places, like "Ashford Hospital: Last Stand", each in its own look), or a random theme per horde and arena map.
- **Campaign:** on or off, how many maps (1 to 30; gameplay only, like Generate campaign: add your own story afterwards), the layout (**Straightforward** is the default; Some exploring; Complex) and **Co-op** (co-op starts next to the start on every campaign map, and the Co-op menu).
- **Horde, Deathmatch and Team maps:** 0 to 10 of each. **Music on every map** and what **Export** makes (the full game, a smaller demo, or maps you choose) are below. **More choices** holds a second theme, the map size, the difficulties, the horde waves and the seed.

**Generate** makes it a step at a time and says how far it is ("Making campaign map 2 of 5"); closing the window stops it and adds nothing. Every map is checked (can it be finished, or for horde and arenas, can every start and entry be reached), and the pack as a whole: the campaign plays its maps in order, every title-screen mode has maps behind it, and the exported game holds every map and its music. When everything passes, the pack is added in one undo step with a summary such as "5 campaign maps, 3 horde maps, 4 arena maps, all checked and finishable." When something does not pass, the window lists it and adds nothing: **Try another seed** or change the choices (a map that failed is never added). A horde or arena map that keeps failing is left out and named. A new project's blank Map 1 makes way.

The campaign is named after the game and gets its cover; horde and arena maps are standalone maps with their own types, so they appear in the right Maps panel sections and title-screen menus (multiplayer is turned on for the modes the pack has). Two export presets are added: **full game** and **demo** (and **selected maps** when you choose that), ready in Export → What to include. Scripts: `sfm.generatePack({ ... })`, `sfm.packs()` and `sfm.checkPack(packId)`.

### The originality check

The campaign generator and the map generator use the **originality check**, which is always on. It looks for a well-known name from another game, film, book, show or brand (also lightly respelled), a famous quotation or slogan repeated word for word, and a story whose premise, twist and ending together follow a very famous story. Where it is used:

- **Planning a campaign.** The whole plan (its world, people, places, groups, premise, questions and ending) is checked, and compared with the campaigns you built before in this project, so a new one is not an old one with the same people or the same shape (a campaign is never compared with itself: the same choices and seed still plan the same campaign). If something is found, a different plan is made by itself (up to six tries). Above the plan, the check says in plain words what it found (also under **Checks**). If no try was clear, you get the closest plan with what was found, for you to read, and **Make a different one** plans again from a new seed.
- **Names the campaign generator makes up** for regions, places, groups and the threat are turned away and made again when they are, or respell, a well-known name. People's names are checked with the plan.
- **Building the maps.** Each mission's notes, logs and spoken lines are checked: one that uses a well-known name or a famous line is written again, or left out.
- **Generate (one map).** A made-up name for a map of a place, and the people named in its written notes, are checked the same way and made again if needed. The rest of the notes' words come from built-in lists that were checked when they were written.

**Pure Boomer Shooter Mode** makes up no names and writes no notes (a map is named after its theme, or what you type), so there is nothing new for the check to look at. A name or text you type yourself is never checked.

What it cannot do: it knows only the works on its own built-in list, it cannot spot a paraphrase or a similar idea told in other words, and it never searches the internet. It is a guard against obvious copying, not a legal clearance: if you plan to sell a game, read its story yourself.

### Pure Boomer Shooter Mode

Tick **Pure Boomer Shooter Mode** at the bottom left of the Generate window to make a complete classic shooter map in one go. You give it:

- a **map name** (or leave it empty to name it after the theme);
- a **theme**, **Random theme**, or **Random everything**;
- a **seed** (leave it empty for a new map each time; the dice picks one);
- the **size**, **pace** (Calm, Normal, Intense), **indoors or outdoors**, and **difficulty**.

**Random everything** also picks the size, pace and indoors or outdoors, and sometimes mixes in a second theme that fits.

The themes are Military, Science fiction, Fantasy and medieval, Ancient civilization, Prehistoric and dinosaurs, Industrial, Post-apocalyptic, Modern city, Western frontier, Classic boomer / Hell, Wilderness and hunting, Zombie outbreak and Supernatural horror. There are also Alien world, Underground facility, Futuristic military, Abandoned civilization, Arctic, Desert, Volcanic, Swamp, Jungle, Underwater facility and Space station. Two are mixes: Haunted frontier and Infested techbase.

**Generate** makes everything:

- the buildings, rooms, corridors and outdoor areas, with decorations;
- creatures of the theme only, a boss on bigger maps. The first fights bring in two kinds and later ones add more, up to seven by the end, and the map spreads its squads across them so no one kind takes over. The theme's own creatures lead: aliens on a Science fiction map (with the station's robots and mutants among them), demons in Hell, dinosaurs in Prehistoric, soldiers in Military, robots in Industrial;
- weapons that fit the theme, with the strongest kept for later;
- ammunition to match the creatures, and health and armour;
- power-ups, including a risky one in the middle of the biggest fight;
- small armour and health bonuses off the main way, and secrets with a clue by their doors;
- floors that hurt, and the theme's sky, fog, light and weather.

Every map is checked ten ways before you get it: the theme, structure, flow, supplies, fights, decoration, secrets, that everything can be reached, and that it is not too like a map made before in this project. It is also checked from the start to the exit, to prove it can be finished: every key, door and switch must work, and nothing can leave you stuck. If it can't be proved, the next version from the same seed is tried, then a simpler layout of the same theme. A map that still fails is never given to you: a note says why instead, and nothing changes. **Generate and play** starts it at once. The same seed and settings always make the same map. Its name plays no part.

**The map is locked.** A small **Generated · locked** strip sits over it. You cannot draw, paint, delete, move or change anything on it, in 2D or 3D, by Properties, paste, replace or restyle, or by a script. Trying shows a short note. The strip has what you can do:

- **Play**;
- **New seed** (a different map with the same settings);
- **Regenerate** (make it again from its seed);
- **Settings…** (change the theme, size, pace or seed, and make it again);
- **Rename**;
- **Make an editable copy**: an ordinary map with the same content, next to it, that you can change as you like. The generated map stays as it was.

You can also save the project, export the game, duplicate the map or delete it as usual. The lock and settings are saved with the project, and Undo goes back to the version before a Regenerate.

### Moving around the map

When the map is bigger than the screen, there are several ways to see the rest of it:

- **Scroll bars:** drag the handle in the bar along the bottom of the map (left and right) or down the right side (up and down). Click the bar beside the handle to jump a screen at a time, or press the small arrows at the ends. The mouse wheel over a scroll bar scrolls it too.
- **Grab tool (M):** the hand button under the Select arrow. Drag the map with it, like sliding a sheet of paper. It only moves your view and never changes the map. On a phone, it lets one finger move the map.
- **At any time, with any tool:** hold **Space** and drag, drag with the **middle mouse button** (the wheel), or press the **arrow keys**. On a phone, drag with two fingers.
- **Zoom:** the mouse wheel over the map, the **+** and **−** buttons at the bottom right, or pinch on a phone. The **fit** button (or **0**) fits what you have drawn in view; press it again to see the whole map. Its tooltip says which one comes next. A map opens showing what is drawn with some free space round it.

![The Grab tool chosen, and the scroll bars along the bottom and right of the map](docs/manual/images/moving-around.jpg)

When a tool is chosen, its options appear in the bar above the map (sizes, heights, textures):

![The Room tool and its options](docs/manual/images/room-tool.jpg)

### Floors and heights

A map can have many floors, one above the other. The **floor strip** beside the map lists them: click a floor to edit it, **+ Above** and **+ Below** add one, and **⋯** (or a right-click) has the rest. With two or more floors, the map's corner names the floor you are editing. On a phone the strip folds into a small button in the map's corner. Stairs that climb to the next floor's height join the two floors. While you edit a floor, the floor below shows through: its rooms outlined in blue and its stairs in violet ("stairs up from Floor 1"), so you can line things up; the **Show floor below** switch under the map turns it off. Right-click there to remove stairs that come up from the floor below.

Each cell has a floor height and a ceiling height (in steps; a standard wall is 8). The player can climb 2 steps at a time and needs 6 steps of headroom. Select cells and change their heights in the right panel.

### Atmosphere

With nothing selected, the right panel sets the map's **sky** (Sunny, Cloudy, Dusk, Night), **rain**, **music**, **fog** and **darkness**. Ceilings painted with *Open Sky* show the sky.

### Seeing the map in 3D

Three buttons at the top right of the map choose what you see:

- **Map:** the flat map, as always.
- **Map + 3D:** the map, with a live 3D view of it beside it (under it on a phone). The 3D view keeps up as you build: a moment after you paint, raise a floor or place something, it shows the change. A small light-blue mark on the map shows where the 3D camera is and which way it looks.
- **3D:** the 3D view on its own, full size.

The **3** key switches between them (not while you type in a text box). Your choice is kept on this computer for next time; it is not part of the project.

Each time it comes up (Map + 3D or 3D, from the map), the 3D view starts over the middle of what is built on the floor you are editing, a few walls up and looking at it a little down (on a floor with nothing built, it keeps the camera it had); between Map + 3D and 3D it stays where it is, and **Reset view** (**R**) looks down on the whole map from high up. **Drag** to look round, or use the **arrow keys**: **←** and **→** turn left and right, **↑** and **↓** look up and down (**Shift** turns faster). With the pointer over the 3D view, **W A S D** move forward, left, back and right, **E** or **Space** goes up, **Q** goes down, **Shift** goes faster, and the **mouse wheel** moves forward and back. (With the pointer over the map, those keys pick tools and the arrows move the map, as usual.) The camera can't get lost: it stays over the map and never goes under the floor. **Reset view** (or **R** over the 3D view) puts it back high over the middle of the map. Click a spot on the map, then press **Jump to map spot** to stand there at eye height. On a phone, drag with one finger to look; flying round with a finger is not there yet.

The 3D view shows every floor of the map with its textures, sky, fog and light, doors closed and lifts at rest. Enemies, objects and pickups show as their pictures; the player start is a green disc with a green pin, the level exit its exit pad with a yellow pin. While you Playtest, the 3D view rests and comes back when you stop.

**Build mode: the map's tools in 3D.** In the full **3D** view, Build mode is on whenever a tool other than **Grab** is chosen: pick a tool on the left and click in the view (**Build** at the top, or **B** with the pointer over the view, turns it off by picking Grab, and on again with the tool you had). **Map + 3D** works the same way: a tool picked works in the 3D half at once. A **right-click** (without dragging) in the 3D view opens the same menu as on the map, for what is under the pointer; a right-drag looks round. Build mode uses the tool chosen in the toolbar, and a click does exactly what that tool does on the map, with the same messages and the same Undo step. Every tool works there except **Grab**, which only looks round (with Grab chosen, Build picks Place Object). A small box shows the tool, and for Place Object what a click puts down (**Choose…** opens its tab in the library).

- **Click tools**: **Place Object** (objects, enemies, weapons, power-ups, decorations, checkpoints, multiplayer starts), **Player Start**, **Level Exit**, **Pick Textures**, **Door**, **Window**, **Fill** and **Eraser**. Click where it should go; a press that moves looks round instead. Doors and windows are pointed at as they are drawn (closed): click one with Door or Window to change it, as on the map.
- **Drawing tools**: **Room**, **Corridor**, **Stairs**, **Wall**, **Floor**, **Ceiling** and **Select**. Click, or press and drag: a room, a corridor, stairs or a selection box is drawn on the floor's plane where you started, and shown until you let go (red where the tool would refuse). Painting follows the walls, floors and ceilings you drag over. Right-drag looks round.
- **Select**: a click selects exactly what is under the pointer (an object, a wall, a door, a floor, a ceiling); it stays shown in solid light blue when the pointer moves away, while what the pointer is only over is outlined with a dashed line. A click on nothing (the sky, the edge of the level) or **Esc** clears the selection. Then use **Properties** as on the map: floor and ceiling heights (raise and lower), lift, water, light, textures. **Ctrl+C**, **Ctrl+V** then a click pastes.
- **Deleting in 3D** works one way, whether you use **Select** then **Del** (or Backspace), the **Eraser**, or the right-click menu's **Delete**: an object goes (not the player start: move it instead); a door leaves a doorway, a window an opening, a lift plain floor; stairs flatten; a wall between two rooms opens up to floor; a ceiling goes by itself (the room opens to the sky there); an outer wall, or bare floor, becomes empty space, as on the map. Nothing is ever built in its place, and each delete is one Undo step. **Del** deletes what is selected (or what you hold), never what the pointer is only over; with nothing selected it says how. In the full 3D view Del works wherever the pointer is.
- **Changing stairs in 3D**: click a step with **Select** to select the whole staircase. **Properties** then has **Turn 90°** (left or right, about the bottom stair), **Width** (1 to 4 cells), **Stairs** (fewer make them steeper, never steeper than a player can climb), **Goes to** (the floor above, or a height) and **Move** arrows (a cell at a time). Or drag the selected stairs in the 3D view with Select: a green outline shows where they would go, a red one says why they can't (a wall, a door, other stairs or floor at another height in the way). A button that can't be used is greyed out and says why. Each change is one Undo step, the old stairs leave nothing behind (the opening above them closes, a new one opens where they come up now), and the stairs keep being the same staircase. Right-click a step for Turn 90° and Wider or Narrower too.
- **Stacking stairs**: press with **Stairs** on a step of stairs already built and drag: the new stairs start in the next cell, one step above that step, as a staircase of their own (on the top of stairs up to Floor 2 they are built on Floor 2), never over other stairs. Right-click a staircase for its own small menu: **Select staircase** (then change it in Properties), **Delete staircase** (only that one goes; stairs stacked on it stay where they are), Turn 90°, Wider or Narrower, and **More…** for the map's whole menu. Stacked stairs are turned, moved (Properties' arrows, or dragged with **Select** in 3D) and resized like any others: they turn about the stair they stand on (Turn around puts them on its other side), and changed or moved they stand on the stair (or raised floor) before their bottom stair there, starting a step above it and keeping their top; moved off the stairs they become stairs from the floor up to the same top. Where they would not fit it says why and nothing changes; stairs stacked on them stay where they are (it says when they have no way onto them now: move them back onto a stair, or Undo).
- **The edge of the level**: empty space (and the map's border) is solid in the game, so the 3D view draws a face there. While you build, that face is dark with a hatched pattern, never a wall's picture, and the words by the pointer say "Edge of the level: nothing here to delete": a click there selects and deletes nothing. To build there, paint a wall or a floor onto it.
- **Eraser** takes one layer at a time, top first, by the same rule: the objects in a cell first, then what is listed above; the words by the pointer say what the next click takes. A right-click does the same when **Right-click erase** is on.
- Clicking a wall's face with Wall, Floor, Ceiling, Door, Window or Pick Textures acts on that wall's cell, as clicking it on the map does.

Where you point, what a click acts on is outlined and tinted: the floor's cell, or the face of a wall. **Green** where it can go, **red** where the tool would refuse (in a wall, a window, empty space, a hole in the floor, on a roof, an enemy in a doorway, the edge of the level), **blue** for Pick Textures, a **dashed** outline for Select. It goes on the floor you point at, upstairs too.

- **Click a floor** to put the object down there. A switch, a button or a sign: point at the wall itself, and it goes on that wall.
- **Click an object** (or an enemy, or the player start) to pick it up. It follows the pointer; click again to put it down. **[** and **]**, or the **mouse wheel**, turn it. **Esc** (or **Put back**) puts it back where it was.
- **Del** deletes the object you hold, or what is selected (not the player start: move it instead). **C** takes a copy of it to put down somewhere else.
- **Snap** (or **G**): **grid** puts objects in the middle of a cell and turns them in 45° steps, as the map does. **Free** puts them exactly where you point (to a hundredth of a cell) and turns them a few degrees at a time; two objects can then share a cell. Switches and signs always go in the middle of their cell, against a wall: point at the wall itself to put one on it.
- **P** (pointer over the 3D view) plays from where the camera is, facing the way it looks, on the floor under it. Your player start does not move. When you stop, you are back where you were, still in Build mode.

Each change is one step for **Undo** and **Redo**, and the map shows it at once. With a click tool, dragging still looks round (right-drag always does); a click without moving places. On a phone, tap to place and to pick up; buttons for turning, copying, deleting and putting back appear while you hold something.

### Building with a controller, and building together

A controller works in the editor too. The first time one shows up, a box asks how to use it: **A** *Build with this controller* (the 3D view, flying round with the controller), **X** *Split-screen: build together*, or **Y** *Split-screen: play this map*. **B** not now; **Back** don't ask again.

| Controller | In the 3D view |
|---|---|
| Left stick | Fly around (click it to fly fast until you let go) |
| Right stick | Look around: the crosshair shows what you work on |
| RT | Use the tool at the crosshair (hold and move to drag rooms or paint; let go to finish) |
| LT | Erase what is at the crosshair |
| RB / LB | Fly up / down |
| A | Pick up the object at the crosshair; again to put it down |
| B | Put it back / cancel |
| X | Copy the object |
| Y | Turn what you hold |
| View + D-pad left / right | Previous / next tool (building together: the D-pad alone) |
| View + D-pad up / down | Next / previous item (object, texture) (building together: the D-pad alone) |
| D-pad | Show the **cursor** (see below) |
| Right stick click | Snap to the grid on / off |
| View | Undo; **View + A** redo |
| View + Y | Build mode on / off |
| View + X | Play from here (building together: play this map together) |
| Start | The controller menu, with this list |

**Build together** (the 3D view's button, or the box's X) splits the 3D view for 2 to 4 people: player 1 with the keyboard and mouse (WASD, E/Q up and down, mouse look, left click uses the tool, right click erases, the wheel or [ ] changes the item, , and . the tool, Ctrl+Z/Y), the others with controllers (A to join, B to leave). Everyone builds on the same map at once; Undo undoes the last change, whoever made it, and when two people use the same tool on the same spot one waits a moment ("Wait: Player 3 is drawing"). **View + X** plays the map together in split-screen with the same players; when you stop, building goes on. Esc leaves; the editor keeps everything, and its own Undo carries on.

Players 2 to 4 build on the floor player 1 was on when they joined (no controller button changes floor yet).

**The controller's cursor and on-screen keyboard.** Building on your own, the **D-pad** brings up a small cursor that works the whole editor with the controller: the tabs and panels, the toolbar, menus, every window (the story, notes and documents, the generators), the 2D map and the 3D view. It also comes up by itself when you touch the controller while a window is open or the 3D view is not showing.

| Controller | With the cursor |
|---|---|
| D-pad / left stick | Move it (held: faster) |
| A | Click (hold and move to drag) |
| X | Right-click (a map's or an object's menu) |
| B | Back: closes the window or menu (as Esc) |
| Right stick | Scroll what it points at (over the map: zoom) |
| Y | Hide it and build at the crosshair again (3D view) |
| View | Undo; **View + A** redo |
| Start | The controller menu (3D view) |

**A** on a text box (a name, a note, a document, a story description…) brings up the **on-screen keyboard**: the D-pad picks a key and **A** types it, **X** deletes, **Y** is a space, **LB / RB** move along the text, **LT** is Shift, **B** or **Start** is Done (the box keeps what you typed). The mouse can click its keys too, and the real keyboard still types. **A** on a list opens its choices as buttons to pick from. Moving the mouse hides the cursor; the D-pad brings it back.

---

## 4. Doors and windows

**Doors:** choose the Door tool (D) and click a piece of wall between two open spaces, or the gap at the end of a corridor. The wall becomes a doorway with a door in it. In the options bar you can choose the door's look and whether it needs a key (red, blue or yellow). Before you click, the map (and the 3D view) says what the click would do there, or why not in red: a door goes in a wall with open floor on both sides, or in a gap in a wall; where the wall is two cells thick the door goes in and the wall behind it is opened too; in an outer wall it goes in but leads nowhere yet; in the middle of a room or in empty space it does not go at all. A new door is selected, so Properties shows it. Click a door with the Door tool again to select it and change it. Or select a door with the Select tool (V), on the map or in the 3D view: **Properties** shows its **Door** section first, straight under the cell's type: its look, **Locked with** (None, Red, Blue or Yellow key), whether that key is on the map yet (with a **Place the key** button that takes the Place Object tool with that key in hand), and **Opens only with a switch**. In the 3D view a click selects the one thing it is on even if the mouse moves a little while pressed; move it further to drag a box. Solid furniture standing right in front of a new door or opening (a room style's chair, a cave's rocks) moves aside to a free spot by a wall nearby, or is taken away if there is no room; a note says which, and **Undo** puts it back with the door.

![The Door tool](docs/manual/images/doors.jpg)

**Windows:** choose the Window tool (W) and click a piece of wall that has open floor on both sides: two rooms, a room and a corridor, or inside and outside. Choose **Small** or **Large** in the options bar first. A window keeps the wall's own texture as its frame.

![The Window tool: two windows in the middle wall](docs/manual/images/windows.jpg)

- Players and enemies **can see and shoot through** windows.
- Nobody can climb or walk through them.
- Click a window again with the Window tool to fill it back in with wall.
- If you click somewhere a window can't go, the bottom of the screen says why.

![Looking through a window in the game](docs/manual/images/game-window.jpg)

---

## 5. Textures, pictures and sounds

![The Textures tab](docs/manual/images/textures.jpg)

- **Textures, Floors, Ceilings:** click a texture to paint with it, or drag it onto a room to repaint all its walls, its floor or its ceiling. Right-click to make it a favourite, put it in a collection, or make an adjusted copy (colour, brightness, size). Rest the pointer on any picture in the library for a big preview (a texture shows four times, so you see how it repeats).
- **Theme packs:** the buttons under the search box show only one kind of place: Classic, Industrial, Military, Sci-fi, Horror, Urban, Nature and so on. **All** shows everything again. The same buttons are on the Decorations tab.
- **Search** finds things by name or by kind: "metal", "hospital", "scifi", "wood". Type several words in any order and it shows what matches **all** of them ("dark metal door", "red brick"). Plurals and common other words work too ("crates", "keycard", "castle", "monster"). If nothing has every word, it shows the closest matches and says so. The Enemies, Weapons, Objects, Power-ups and Story tabs have a search box as well; weapons can be found by kind ("melee", "bow") or by their ammo.
- **Recently used:** the last textures and decorations you picked sit in a row at the top, so you can go back to them in one click.

![Theme packs: only the sci-fi walls](docs/manual/images/library-packs.jpg)
- **Draw one** opens the pixel art maker; **From a picture** turns any picture into a texture.
- **Files / Creation Studio** (called My files before, and the Asset Library before that): your own pictures, sprites, sprite sheets (animated enemies) and sounds. You can record sounds with the microphone, and copy pictures and sounds from your other projects.
- **Source and license** (right-click a picture or sound in Files / Creation Studio): write down where a file came from, who made it and its license or terms. It is kept with the project and in exported games, where it is listed under **Credits** in the title screen's **Options**. Simple FPS Maker - Retro does not check licenses: make sure you may use the file.
- **Game settings → Sounds** replaces the game's sounds (shots, doors, pickups…) with your own; **Looks** gives enemies and weapons your own pictures.

### Music

The app makes its own music, so a game needs no music files. Open the **Music** window with **Music…** beside the map's Music setting (right panel, nothing selected), with **Files / Creation Studio → Make music**, or with **Ctrl+K** and "music".

- **Built-in tunes:** 40 of them, in nine styles (horror, industrial, action, military, sci-fi, retro, fantasy, survival, menu). **Listen** plays one (it takes a moment to make); **Use on this map** puts it on the map you have open.
- **Make your own:** pick a **Mood**, a **Style** and how much **Energy** it has, then **New tune**. **Another like this** makes a different tune in the same style. Name it, then **Use on this map**, **Use for the title screen** or **Keep in Files / Creation Studio**.
- **Every New tune is its own piece.** The mood and style stay what you picked (their scales, chords, speed range, drum style and kinds of instrument), but each New tune writes its own sections (A-B-A-C, A-A-B-C…), its own chord progression from the mood's chords, how fast the chords change, its own drum groove and guitar riffs, which instrument of each kind plays (a choir or strings for the pad, one bass or another), and its arrangement (sometimes a breakdown without drums, sometimes the tune coming in late). The note under the buttons says its sections and chords. New tune also remembers the last 40 tunes made on this computer and passes over a tune whose music is too close to one of them (by its chords, melody, groove, sections and instruments, not its name). The tune you hear is the tune you keep, and it sounds the same after saving and opening again. Tunes made before this change, and the built-in tunes, sound exactly as they did; maps the generator makes from now on get varied tunes of their own too.
- **Hear the layers:** every tune has three: **Calm**, **Tension** and **Fight**.

In the game the music follows the action by itself: calm while you explore, tense when enemies are awake, and the fight layer when one is close, a boss appears or you are hurt. It settles again after a few quiet seconds. Short stings in the tune's key mark a secret, a key, a boss, the exit and dying. Tunes work everywhere music does: maps, the title screen, music between maps, story sequences and the "change the music" event.

> Tunes made in the app have no singing. Horror, industrial, sci-fi and retro sound best; the rock and metal of the Action style is the weakest. A tune is a loop of about 6 seconds to 3 minutes, as its **Speed** and **Length** set it (the built-in tunes are 20 to 60 seconds). When a map starts, its tune takes about a second to make: the map starts at once and the music joins in.

### Environmental audio

Each map sounds like the place it is. The size of a room, what its walls are made of and how open it is give it its reverb, reflections and echoes; walls, floors and closed doors muffle what is behind them; and sounds come from where they are: round corners through the opening, duller from behind, changing pitch as they pass. Footsteps follow what the floor is made of, and doors sound as they open and close. It is all worked out from the map itself, so there is nothing to set up.

- **Game settings → Sounds → Environmental audio** (the whole game): a switch for each part (**Reverb, reflections and echoes from each map**; **Walls, floors and closed doors muffle sounds behind them**; **3D sound**; **The player's footsteps, by what the floor is made of**; **Doors sound as they open and close**), the **Reverb** and **Ambience** levels, the **Quality**, then **Kinds of sound** (gunshots, heavy weapons, explosions, energy and magic, bows and crossbows, melee, impacts, shell casings, footsteps, creatures, doors, machines and switches) and **One sound**, each with its own volume, reach, reverb and the like. **Listen** plays a sound in a typical place before you play.
- **Map properties → Sound of this map** (with nothing selected): the **Kind of place**, **Automatic (from the rooms)** or one kind for the whole map (small room, room, large hall, warehouse, hangar, industrial metal, corridor, long hallway, stairwell, tunnel, basement, metal container, courtyard or outdoors), its **Size**, **Decay**, **Reflections** and **Absorption**, and **What the textures are made of…** (concrete, brick, stone, cave rock, tile, plaster, metal, metal grate, wood, glass, carpet, fabric), which footsteps, impacts and the room's sound follow.
- **A weapon's own sound:** open **Game settings → Weapons → Sound…** for it.
- **Players** have their own in **Options → Sound**: **Master volume**, **Ambience**, **Reverb and echoes**, **3D sound** and **Audio quality** (**Low**: fewer reflections and a shorter reverb, for slower computers).

### The Animation studio

The studio draws pictures that move: an enemy that walks, attacks and dies, a gun that fires and reloads, a torch that flickers. Open it with **Files / Creation Studio → Animation studio…**, with **Animate…** in the pixel art maker, or by right-clicking one of your sprites.

![Starting a drawing in the Animation studio](docs/manual/images/studio-start.jpg)

1. **Pick what it is.** *Object or decoration* gets one animation, `idle`. *Enemy* gets `idle`, `walk`, `attack`, `pain` and `death`. *Weapon in hand* gets `idle`, `fire` and `reload`. The frames are laid out for you, empty.
2. **Pick a size** (16 to 256 pixels, or type one). For an enemy, pick how it is **seen**: only from the front, from the front, side and back, or from 8 directions. Draw side views **facing right**; the game mirrors them for the other side.
3. **Start drawing.**

![The Animation studio](docs/manual/images/studio-window.jpg)

- **Tools (left):** pencil (B), eraser (E), fill (G), line (L), rectangle (R), ellipse (O), select and move (V), colour picker (I). Under them: four brush sizes, filled shapes, **mirror** (draws both halves at once), **onion skin** (the frame before shows faintly), grid, undo and redo, zoom. Hold the right mouse button to erase.
- **Colour (right):** click a swatch, pick a palette (Maker, Flesh, Metal, Nature, Night, Grey), or keep colours with the **+**.
- **Layers:** at least three, so the body, the arms and the weapon can be drawn apart. Click the eye to hide one; the slider sets how see-through it is. Buttons add, move, merge and delete layers.
- **Timeline (bottom):** the preview plays the animation chosen in the list. Its speed is frames a second; **Loops** plays it round and round. **+ Animation** makes a new one. The buttons on the right add, duplicate, move, copy, paste, mirror, clear and delete frames. **,** and **.** step through frames; **Space** plays and pauses.
- **Size** changes the picture's size (the drawing stays standing on the bottom edge). **Picture…** turns an image into pixel art in the frame.
- **Use it for** makes the drawing the look of an enemy, a weapon or an object when you save. **Save to my sprites** keeps it in the project, layers and all: open it again later to change it.
- **Downloads:** **Sheet + data** (the sprite sheet picture and its description), **Sheet ×8** (big, to share), **Frames** (one picture per frame), **Studio file** (to open again in any project with **Open…**).

An animation you have not drawn yet (say, the attack) is left out of the game: the enemy uses its idle or walk frames instead. An enemy with nothing drawn for dying disappears when it dies.

![The studio's robot in the game](docs/manual/images/studio-game.jpg)

The exact sprite sheet format is in [docs/SPRITE_SHEETS.md](docs/SPRITE_SHEETS.md). Scripts and AI tools can draw with `window.studio`: see [docs/STUDIO_API.md](docs/STUDIO_API.md).

### The Asset Studio

**Files / Creation Studio → Asset Studio…** makes pictures for your game: textures, skies, effects, decals, HUD pieces, signs, props and more.

- Describe what you want ("rusty metal wall", "a stormy night sky") and press **Read it**: the studio says what it understood and what it will make. Or choose what to make on **Categories**. **Look** sets the colours and style, and **Style Lock** keeps everything you make in one look.
- **Generate** makes them. Keep the ones you like and press **Add to the library**: they are added to Files / Creation Studio as new files. Nothing already there is replaced.
- **Image providers (optional).** None is set up at first: pictures then come from the app's own generators, offline, with no account and no key, and the studio never claims to draw any picture you describe. To draw from any description with an image AI, add your own provider under **Image providers**: a program on your computer (a Stable Diffusion web UI with its API turned on) or a service with an OpenAI-style images endpoint and your own key. Its settings and key are kept in this browser only, never in a project, a backup or an exported game. Nothing is sent until you press **Generate**, and a batch says first how many pictures it will ask for.

### Characters: people and creatures that move

![The Asset Studio's Characters tab](docs/manual/images/asset-studio-characters.jpg)

The Asset Studio's **Characters** tab draws people and creatures that walk, attack, die and talk, offline, built from 3D parts. Describe one ("a man", "a woman in a red coat", "a zombie in a lab coat", "a soldier") and press **Read it**, or start from a template. Then choose the skin tone, hair, clothes, what they hold, how worn they look, how many sides they are drawn from (1, 4 or 8) and which animations. The preview shows the character from five sides as you change things.

- **Draw it** makes the sprite sheet. **Draw "…" again** redraws one animation and leaves every other frame exactly as it was; you can also draw one side again, or **Draw only what is missing**. **Save as my template** keeps the choices to start from next time.
- **Add to the library** keeps it as a new file, never over another. Then **Use it in the game**: as an enemy's look (the game draws that enemy from the side the player sees) or as a person's picture (people play their talk animation while they talk).
- Open a character again to change it: a new skin tone can keep your hand edits, and it is added as a second file, the first left as it was. It can be edited frame by frame in the Animation studio.
- **A sprite sheet someone else made:** in the Sprite sheet window, **Find frames and directions** works out the frame size and which row is which side (RPG, LPC and 8-direction layouts, in rows or columns). Correct any row by hand, or **Put back** the first guess.

---

## 6. Enemies, weapons and objects

![The Enemies tab](docs/manual/images/enemies.jpg)

Click an enemy, weapon or object in its tab, then click open floor to place it (or drag it onto the map). The new object is selected, so its settings show on the right. A **Document**, **Wall computer** or **Computer console** opens its writing window straight away, and a **Sign** puts the cursor in its Words box. If a click can't place anything there (a wall, empty space, outside the map), a message says why.

Dropping a floor or ceiling texture on the map paints just the room under the pointer, the same as walls.

![The Objects tab](docs/manual/images/objects.jpg)

- **Enemies:** Soldier, Zombie, Demon, Skitter, the **Warlord** (a boss), and four more: the **Stalker** (keeps its distance and fires energy bolts), the **Heavy gunner** (fires bursts), the **Hellhound** (fast; bites and pounces) and the **Bloater** (slow; bursts when it dies and hurts everything close, other enemies too). They face the player start when placed; turn them in the Properties panel. The Warlord is 13 steps tall, so give it a room at least 14 steps high (a standard wall is 8) or open to the sky; the map check tells you about any creature too tall for its room.
- **Weapons**, in three groups:
  - *Guns and close combat:* Knife, Fire axe, Pistol, Magnum revolver, Shotgun, Double-barrel shotgun, Assault rifle, Submachine gun, Minigun, Rocket launcher, Grenade launcher (grenades bounce and go off after two seconds, or at once when they hit an enemy), Sniper rifle and Plasma rifle.
  - *Bows:* Shortbow, Longbow, Recurve, Compound, Hunting, Fantasy and Improvised bow.
  - *Crossbows:* Crossbow, Heavy, Repeating, Compact, Medieval, Hunting, Fantasy and Improvised crossbow. See [Bows and crossbows](#bows-and-crossbows).
- **Objects:** health (vial 10, health pack 25, medkit 50), armour (helmet +25, armour 100), ammunition for every weapon (bullets, shells, rockets, heavy rounds, grenades, energy cells, arrows, bolts), the **Max ammo box** (fills the ammunition for every weapon to the most the player can carry and reloads every weapon they hold; when everything is already full it stays on the floor for later), the **Ammo pack** (gives back half of the ammunition each kind is missing, rounded up, for every weapon; magazines are not reloaded; it stays on the floor when everything is full), a flashlight **battery**, keys, switches and buttons, the **exit**, **exploding barrels**, **teleporters** and **teleport destinations**, and two wall stations: a **recharge station** (fills the flashlight battery while the player stands at it) and a **health station** (heals the player; it holds 100 health in all). Switches, buttons and stations go beside a wall (click the wall itself and they go on the floor in front of it, facing it); select a switch and pick the doors and lifts it works.
- **Decorations:** 56 props in theme packs. Lamps, emergency lights, work lights, light pillars, candelabras, braziers, reactor cores and searchlights **light up what is round them** in their own colour.
- **Power-ups:** their own tab. See the next chapter.

![The Weapons tab: guns, bows and crossbows](docs/manual/images/weapons-tab.jpg)

![The new enemies in the game: Stalker, Heavy gunner, Hellhound and Bloater, lit by the flashlight](docs/manual/images/game-enemies.jpg)

![A recharge station and a health station on a wall](docs/manual/images/game-stations.jpg)

Select something to change it in the **Properties** panel:

![Properties of a selected enemy](docs/manual/images/properties.jpg)

An enemy can have its own health, damage and speed, wait in ambush, appear only on some difficulties, or start **hidden** (an event shows it later; see [Events](#12-events)). Weapons, pickups and keys can be hidden too: a keycard that appears as a reward, for example. Turn on **Friendly** and an enemy or creature never attacks: it strolls about, the player can talk to it (write **What they say** in the same panel), and it counts as no enemy: not in kills, not for "every enemy is defeated", and the difficulty's enemy count never leaves it out. A zombie that still remembers, a soldier on your side. Turn on **Boss** to give any enemy a health bar at the top of the screen, with a name you choose.

### Bows and crossbows

![A longbow at full draw](docs/manual/images/game-bow.jpg)

- **Bows:** hold the fire button to draw, let go to shoot. The longer you draw (up to the bow's draw time), the harder, faster and straighter the arrow flies. A bar under the crosshair shows the draw. After each shot the next arrow is put on the string by itself.
- **Crossbows:** press fire to shoot a bolt; then the crossbow is wound and loaded again (it shows this). The **Repeating crossbow** shoots eight bolts before it needs loading.
- Arrows and bolts **fly and drop** (they are not instant), stop at walls, can **go through** enemies (the Longbow, Compound bow, Crossbow, Medieval and Hunting crossbows go through one; the Fantasy bow, Heavy and Fantasy crossbows through two), hit harder on the **head**, and sometimes land a **critical hit**. Arrows and bolts that hit a wall or the floor can often be **picked up again**.
- Bows use **arrows** and crossbows use **bolts**: there are no other kinds of arrow.

![Arrow settings for the longbow](docs/manual/images/archery-settings.jpg)
- **Game settings → Weapons → Arrows… / Bolts…** changes each one: draw time (0 makes a bow shoot at once), how weak a quick shot is (100 = always full damage), how fast and how much they drop, how much they wander, head-shot and critical-hit damage, how many enemies they go through, and how often they can be picked up again.

### The Weapon Studio

![The Weapon Studio](docs/manual/images/weapon-studio.jpg)

**Files / Creation Studio → Weapon Studio…** makes weapons of your own. Describe one ("a black tactical submachine gun, full auto, 12 shots a second, 30 round magazine") and press **Read it**: it says what it understood, how it fires and what your words changed from the usual numbers for that kind of weapon. **Add this weapon** puts it in the project as a new weapon; the game's own weapons are never changed. Your weapons are listed on the left (**New weapon** starts another). Change anything, then **Save**. **Place on the map** puts a pickup of it down, and **The player starts with it** hands it out at the start.

- **Numbers:** the kind of weapon (**Usual numbers** puts back that kind's numbers), damage, critical hits, headshots, damage that falls off with distance, knockback and stagger, firing (**Full auto**, **Semi-automatic** or **Burst**), shots a second, magazine, reload times (a reload from empty can take longer than topping up), infinite ammunition, rounds used per shot, setting enemies burning, poisoned or shocked, and aiming down the sights.
- **Look:** **Make its pictures** draws the weapon in first person, with hands, and its pickup, as new pictures. Nothing is replaced.
- **Sound & flash:** the shot sound (**Listen** to it), its pitch, and the muzzle flash light.
- **Change in words:** type a change ("faster reload", "empty reload 3 seconds"); you see what would change and accept or reject it.
- **Balance lab:** **Try it in the lab** fires the weapon in the real game, with no screen, at targets near, mid-range and far, one walking across and one wearing armour, and shows the shots, hits and damage. It never changes your project.

---

## 7. Lifts, secrets, teleporters and power-ups

### Special cells: lifts, secrets, floors that hurt, light

Select floor cells (Select tool, **V**). The **Special** part of the Properties panel turns them into something more:

![The Special settings of four lift cells](docs/manual/images/special.jpg)

- **Lift:** the floor moves up and down. **Goes to height** is the other end of its trip (16 is two walls up). **Waits** is how long it stays there before coming back; **Speed** is how fast it moves. With **Goes when stepped on** it starts when the player walks onto it; otherwise the player presses **E** on it. A switch or button can work it too: select the switch, **Pick doors and lifts on the map**, and click the lift. Joined lift cells with the same settings move together. On the map a lift shows its target height, like **→16**.
- **Secret area:** found when the player steps in. The score screen counts secrets found.
- **Floor hurts:** slime, acid or lava. It hurts every second (how much is in Game settings → Power-ups) and gives the floor the matching texture. Painting a floor with the **lava**, **acid** or **slime** texture is enough on its own: it hurts without this setting. To have a lava-looking floor that is safe, choose **None** here. Enemies standing on a floor that hurts are hurt too, unless you turn that off in Game settings → Power-ups. The **hazard suit** power-up protects.
- **Water:** shallow water to wade through or deep water to swim in. See [Water](#22-water).
- **Light effect:** the light **flickers**, **pulses**, **strobes**, or moves like **fire**. Lights close to each other move together.

![A lift on its way up](docs/manual/images/game-lift.jpg)

![Lava lit by firelight](docs/manual/images/game-lava.jpg)

The Problems panel warns if a lift has no room for the player at the top.

### Teleporters

Put a **Teleporter** pad and a **Teleport destination** on the map (Objects tab). Select the teleporter and choose the destination under **Sends to**. The destination can be on another floor. The player arrives facing the way the destination faces (turn it in Properties). On the map, a dashed line joins a teleporter to where it goes.

![A teleporter's properties](docs/manual/images/teleporter.jpg)

### Checkpoints

A **Checkpoint** (Objects tab, or press **K**) is a place the player comes back to after dying.

- **Numbers.** Checkpoints are numbered by themselves as you place them: 1, 2, 3… across all the floors of the map. The number shows on the map. Delete one and the later ones move down, so there is never a gap (Ctrl+Z puts it back). A copy you paste goes at the end. To change the order, select one and give it another number in Properties: the others move to make room.
- **Facing.** Turn it in Properties (Facing): the player comes back facing that way.
- **In the game** it is a ring on the floor with a numbered beacon. Walking onto it (or through it) lights it up, shows "Checkpoint 2" and saves the game there: health, armor, weapons, ammo, keys, flags, enemies killed, doors and the rest.
- **How far along.** Only a higher number counts. Walking back past checkpoint 1 after reaching checkpoint 2 changes nothing, so the player never goes back further than they got.
- **Dying.** The first button on the death screen is **Back to Checkpoint N** (Enter or a controller's A presses it). It puts the player on that checkpoint as things were when they reached it; anything picked up after it is gone again. **Load your save** (F9) and **Restart the map** are still there. Before the first checkpoint the death screen is as before (with Persistent World Respawn, below, its first button is **Back to the start**).
- A checkpoint belongs to its map: the next map starts without one. In an exported game, **Continue** on the title screen starts at the checkpoint reached.
- **Co-op:** a player who dies comes back at the highest checkpoint anyone in the team reached; the host's game decides which that is, and a lower one never takes its place. Players who die at the same moment come back side by side, and a player who joins later starts there too. Co-op never winds the world back. Deathmatch, team games (with King of the Hill, Domination and Capture the Flag) and horde leave checkpoints out: ones placed on the map stay there but do nothing.
- **Events** can start when a checkpoint is reached (Story → event → "A checkpoint is reached": any one, or pick one on the map). When the player goes back to a checkpoint after dying, its events run again.
- **What stays and what goes back.** Going back to a checkpoint winds the map back to the moment it was reached: enemies, doors, items, keys and objectives done since are as they were then. Secrets found and the parts of the map seen stay found. A checkpoint walked over while someone is talking is taken when they stop, if the player is still standing by it.
- **Persistent World Respawn** (Game settings, or the pause menu while playing): after dying, the player goes back to the latest checkpoint (before the first one: the start of the map) but the world stays as it is. Enemies defeated stay defeated, doors opened stay open, items taken stay taken, objectives done stay done. Health goes back to the start health; weapons, keys and ammo stay as they were. An arena or trap that shut the player in opens again, and shuts again when they walk back in, with its enemies as they were. **Normal Checkpoints** (the default) is the winding back above. The pause menu switches between the two for the game being played, from the next death on; it does not change the project. Co-op always keeps the world.
- **Prevent resource softlocks** (Game settings → Difficulty, on for new games): a player who comes back after dying alone has at least half the start health, some ammo for the weapons the map started with, and a knife if they have no melee weapon. It only tops up what is missing, so dying on purpose gains nothing.
- **Pause menu:** **Restart level** starts the map again from the beginning; **Restart from checkpoint N** goes back to the latest checkpoint, as after dying.
- **Blocked checkpoint.** If something stands on a checkpoint when the player comes back (an enemy, or a map changed since a game was kept for Continue), they come back on the nearest free floor around it, facing the same way. With no room there at all, the map starts again and the game says so.
- The map check warns about a checkpoint the player cannot walk to, and one on the player start.

### Exploding barrels

Shots, rockets, fireballs and other explosions set a barrel off. Its blast hurts everyone near it, the player included, and sets off barrels nearby. How strong they are is in Game settings → Power-ups.

### Power-ups

The **Power-ups** tab of the library has twelve:

![The Power-ups tab](docs/manual/images/powerups-tab.jpg)

| Power-up | What it does |
| --- | --- |
| Invulnerability | Nothing hurts the player for a while |
| Berserk | Heals, and makes the knife hit far harder |
| Damage boost | Every weapon does more damage for a while |
| Speed boots | The player moves faster for a while |
| Hazard suit | Slime, acid and lava do no harm for a while |
| Shadow cloak | Enemies miss far more often |
| Light goggles | Everything is bright, even in the dark |
| Computer map | Shows the whole map on the in-game map |
| Mega health | A lot of health, even above 100 |
| Backpack | Carry more ammunition |
| Health bonus, Armor bonus | A little extra, even above 100 |

How long each one lasts and how strong it is are set for the whole game in **Game settings → Power-ups**. Each kind lasts **15 s**, **30 s** (the usual), **60 s**, **Until the end of the round** (the end of the map; in Horde the wave, in deathmatch and team the match) or **Entire game / campaign** (it comes along to every later map of a campaign, and survives saves, Continue and checkpoint respawns). A number saved by an older version shows as **Custom** with its seconds, and still works. A power-up you place can have its own: select it and pick **Lasts** in its properties (**As set in Power-ups** follows the game settings). **Reset** puts the usual numbers back.

**Power-ups in generated maps.** **Generate a map**, the campaign generator and **Endless / Random map** have a **Power-ups** switch, off at first. On, it places a few power-ups where they help: protection before the boss and the big fights, more damage at fights, a hazard suit before slime, acid or lava, light goggles in the darkest stretch, speed on long walks, and some off the main way for explorers. Under the switch, pick how long they last. Off, the map is made exactly as before.

![Power-up settings](docs/manual/images/powerup-settings.jpg)

While a power-up is working, its name and the seconds left show at the top right of the screen.

![A boss and two power-ups](docs/manual/images/game-boss.jpg)

### Copy and paste

Select part of a map, press **Ctrl+C** (copy) or **Ctrl+X** (cut), then **Ctrl+V**. The copy follows the mouse: click where its top-left corner goes, or press **Esc** to cancel. Objects in the copied cells come too. You can paste on another floor or map. Right-click on the map also has **Copy**, **Cut** and **Paste here**.

![Pasting: the copy follows the mouse](docs/manual/images/paste.jpg)

---

## 8. Game settings

Open them from the right panel (with nothing selected) → **Difficulty, weapons and enemies…**

![Game settings](docs/manual/images/game-settings.jpg)

- **Difficulty:** four levels (Easy, Medium, Hard, Insane), how much damage enemies do and take, ammunition, and whether players choose. Easy is gentle: enemies hit for under a third of what they do on Medium and attack less often, so a new player survives many hits. In Horde, Easy enemies hit about half as hard as on Medium; in Deathmatch and Team, Easy plays as it always did. **Enemies that drop ammo** is the share of enemies that leave a small ammo pack when they die: 35% on Easy, 25% on Medium, 20% on Hard and 15% on Insane (0 turns it off). A pack is half an ammo pickup, for the weapon in hand when its ammo isn't full (otherwise for the ammo that's lowest), and nothing drops when every kind is full. Which enemies drop is fixed for each enemy, so the same map plays the same way. Enemies with a drop of their own (a soldier's bullets, say) drop it as before. Projects made before this get the usual shares.
- **Weapons:** damage, fire rate, magazines, and which weapons players start with. The fire rate (**Shots / s**) is how fast a weapon fires while its magazine has rounds; a reload takes its **Reload** time on top. So a weapon with **Magazine** 1 fires once every 1 ÷ Shots/s + Reload seconds, and a bow (it always holds one arrow) also needs the time to draw it fully. For those weapons the table shows the real rate under Shots / s. Bows and crossbows have their own **Arrows… / Bolts…** settings (see [Bows and crossbows](#bows-and-crossbows)). **Starting weapon** (above the table) picks the weapon in the player's hands when the game starts and after a respawn, from the weapons it starts with, the game's own and the library weapons on your maps; choosing one ticks its **Start with** box, and unticking that box sets it back to **Automatic** (the pistol, else the first gun it starts with). The line above it says what the game starts with and what is in hand. On a map with its own start weapons (a generated map in an old world: a sword and a bow) the starting weapon is carried too. Scripts: `sfm.setGameSettings({ player: { startWeapon: 'shotgun' } })`, `null` for automatic.
- **Aiming:** on at first (**Hold to aim**): players hold the **right mouse button** or **Q** (LT on a controller, the aim button on a phone) to raise their weapon to their eye. **Press to aim** raises it with one press and lowers it with the next; **Hip-fire only** turns aiming off, as in classic shooters. Every ranged weapon aims, the minigun too; melee weapons do not. (Games made before this version keep the choice they were saved with: pick **Hold to aim** here to turn it on.) Aiming zooms in a little, steadies shots and slows walking; you set how much of each. Each weapon can aim or not, with its own sight (iron sights, red dot, holographic, precision, energy, targeting display, simple zoom) or a **scope** (the weapon disappears and the view is seen through a round scope; holding **Shift** steadies it for 3 seconds). The **Sniper rifle** and the **Hunting crossbow** have scopes.
- **Flashlight:** whether players have one (they do unless you turn it off), presets (standard, narrow, wide, weak, bright, futuristic, coloured, horror, damaged, rechargeable), brightness, reach, beam width and softness, colour and flicker. The battery never runs out unless you turn on **The battery runs down**; then you choose how long it lasts, how much a battery pickup puts back and how fast a recharge station fills it.
- **Enemies:** health, damage, speed and sight for each kind.
- **Power-ups:** how long each power-up lasts and how strong it is; how much slime, acid and lava hurt; how strong barrels are.
- **Player:** starting ammunition, **walking and running speed**, and **head bob** (how much the view rises and falls with each step; 0 turns it off).
- **Hands:** how the player's hands look in first person, holding every weapon. Pick a **skin**: people of every skin tone, machines (robot steel, gunmetal, chrome, brass, android white) or creatures (alien green, grey, blue and violet, undead, demon red, orc, lizard, stone, shadow, ice), or **any colour of your own** (with skin, metal or matte shading). Add **gloves** (bare hands, fingerless, military, tactical, leather, work gloves, sci-fi, gauntlets) and choose the **sleeves** (or bare arms). **Size** makes the weapon and hands bigger or smaller on screen, **Across** and **Down** move them, **Sway** sets how much they move when walking and breathing, and **Left-handed** holds every weapon the other way round. The picture at the top shows the result. In multiplayer deathmatch and team games, your sleeves take your player or team colour instead (your skin, gloves and the rest stay as set here); campaign, single player, co-op and horde use the sleeves chosen here.
- **Sounds** and **Looks:** your own sounds and pictures for the game.

![Game settings → Aiming](docs/manual/images/aiming-settings.jpg)

**Controller aim assist** (at the bottom of **Aiming**) helps players on a controller: the turn slows a little as the crosshair comes near an enemy in sight. It never snaps or turns the view by itself, and only enemies count (not friends, animals, pickups or scenery, and never through a wall). Choose **On (players can turn it off)**, **Off (players can turn it on)** or **None in this game**, its **Strength**, and what it does: **Slow down near an enemy**, **Gentle friction while on an enemy**, **Follow moving enemies a little (while the player moves or turns)**, and **Give mouse aiming the slowdown and friction too**. **Reset aim assist** puts these back. Exported games keep them.

![Game settings → Aiming: controller aim assist](docs/manual/images/controller-assist.jpg)

![Looking through the sniper rifle's scope](docs/manual/images/game-scope.jpg)

![Game settings → Flashlight](docs/manual/images/flashlight-settings.jpg)

- **Phone controls:** see [Phone controls](#15-phone-controls).
- **MULTIPLAYER** (at the top, on every tab): on adds Co-op, Horde and Deathmatch to your game's title screen. The **Multiplayer** tab has each mode's rules. See [Multiplayer](#20-multiplayer-and-map-types).

---

## 9. Playing and testing

Press **Play** (or F5) to play the map you are on. **Esc** pauses; the pause menu has the options and **Back to the editor**. **Look sensitivity** (how fast the mouse, a controller's right stick and the touch look area turn the view, 10 to 400%; a controller's own look speeds under Controller fine-tune it; with a controller, hold left or right on it and it moves faster the longer you hold) is the first option in the pause menu and in the title screen's **Options**, also in exported games; it is kept for next time. A controller's look speed is in its own section when one is connected.

In-game controls (standard layout; the **alternative layout**, chosen in the pause menu under Controls, makes **Space** shoot, **V** jump and the **arrow keys** look up, down, left and right, so the whole game can be played on the keyboard):

- **Mouse:** look (click the game first). **Left click:** shoot.
- **W A S D:** move. **Shift:** run. **Space:** jump (in deep water, hold it to swim up; hold **C** to swim down).
- **E:** open doors, press switches, call lifts, read notes, use computers, pick up artifacts.
- **R:** reload. **1 to 9 and 0:** weapons (press a number again for the next weapon on that number: 2 is the pistol and magnum, 9 the bows, 0 the crossbows). **T:** next weapon. **J:** journal. **Esc:** pause.
- **F:** the flashlight, on and off (when the game has one).
- **Right mouse button** or **Q:** aim down the sights (on at first; the creator can turn it off).
- **Arrow keys:** walk forward and back, turn left and right.
- **Tab** (or **M**): the map. It shows the places you have seen, doors, lifts, teleporters and the exit.
- **F5:** quick save. **F9:** load it again (also from the pause menu, and after dying). The save is for the map you are on. After dying, **Load your save** is the first button (and Enter) when there is a save; the buttons sit below the middle of the screen and take clicks only after a moment, so a late shot does not restart the map.

Players can turn **head bob** off in Options (on the title screen and in the pause menu).

### Family-friendly options: Disable Gore and Paintball Mode

Two switches in **Options**, on the title screen and in the pause menu (in exported games too), make a game gentler for children and families. Both are off at first, so a game plays as you made it. They are the player's own choice: each works the moment it is switched, is kept in the player's browser for next time, and the two work on their own or together.

![The two switches in the pause menu](docs/manual/images/options-family.jpg)

- **Disable Gore**: *Removes blood and gore-related visual effects.* Shots still hit and enemies still die exactly as before, but where blood would show, a small grey puff marks the hit; dripping blood falls as water; and bleeding walls, breathing flesh walls and blood decorations (pools, splats, sprays, handprints and the like) aren't shown. A machine's oil, sparks, dust, smoke and explosions stay as they are.
- **Paintball Mode**: *Replaces conventional ranged ammunition with blue and green paintballs.* Every gun (each shotgun pellet too), bow, crossbow, plasma gun and thrown weapon fires blue and green paintballs that splat paint on enemies, walls, barrels and other players. Only the look changes: damage, fire rate, ammunition, reloading, spread, range and hits are exactly as before, and the weapons sound the same. Rockets and grenades still fly and explode as they always did, and knives and axes stay melee weapons.

![Paintball Mode: a shotgun blast of blue and green paint](docs/manual/images/game-paintball.jpg)

With both on, the paint shows (paint isn't gore). Good to know:
- A paint splat fades as quickly as blood does: it isn't left on the enemy or the wall.
- Blood drawn into a creature's or a texture's own picture stays, and so does a gory prop set to block the way, so nobody walks into something invisible.
- A bow's arrow that can be picked up again still lies there as an arrow.
- Online, each player's choice is for their own screen: a host playing in Paintball Mode shows its paint to everyone, and paintballs in flight are seen only by the one who fired them.

**Controllers.** Plug in a game controller (Xbox, PlayStation or similar) and press a button: it works straight away, alongside the keyboard and mouse, and the hints on screen change to controller buttons. Left stick: move (push it all the way, or click it, to run). Right stick: look. **RT** shoot, **LT** aim, **A** jump, **X** use, **B** reload, **Y**/**RB** next weapon, **LB** previous weapon, **D-pad up** flashlight, **Start** pause, **Back** the map. While a controller is connected, the pause menu has its settings: look speed, dead zone, invert up and down, and vibration. Unplugging it lets go of everything it was holding. During a map, story screens, documents, conversations and cutscenes take **A** to go on and **B** to close or skip (the D-pad turns pages and picks answers); after dying, **A** starts again, and on the score screen **A** does what its main button does. The title screen and the pause menu work with it too: a short note says the controller was detected, the **D-pad** or left stick moves between buttons, **A** presses the lit one and **B** goes back. The browser only shows a controller after one of its buttons is pressed, and it may still want one click or key press before sound plays or the mouse is captured.

**Controller settings** (the pause menu, while a controller is connected): **Look speed**, **Aim assist** and its **strength** (when the game has aim assist; see Game settings → Aiming), **Dead zone**, **Invert look up and down** and **Rumble when hurt**. **More controller settings** adds **Look speed up and down** on its own, **Look speed while aiming down the sights**, the **Right stick (look) dead zone**, **Look response** (**Even**, **Standard** or **Precise**: how fine the turn is near the middle of the stick), **Invert look left and right**, a button for each action (give an action another one's button and the two swap; the hints on screen follow), and **Reset the controller settings**. These are kept on that computer for the next game. Without a controller, the pause menu offers aim assist for the mouse only when the game allows it.

![The pause menu with a controller](docs/manual/images/pause-controller.jpg)

**"Controller detected".** The first time a controller shows up while the page is open (on the title screen, or during a map), a box asks how to play with it: **A** *Play on my own with this controller*, or **X** *Split-screen multiplayer* (see **Split-screen** in section 20). The game waits while the box is up, except in an online game, where the others play on (and split-screen is not offered there). **B** or **Esc** closes it (*Not now*); **Back** ticks *Don't ask again*, which turns the box off on this computer; the **D-pad** shows or hides the list of controller buttons. Each controller is asked about once while the page is open.

![The in-game map](docs/manual/images/game-automap.jpg)

![The pause menu](docs/manual/images/pause-menu.jpg)

**Problems** at the bottom of the editor lists anything that would stop the map from working (no player start, areas the player cannot reach, objects inside walls, doors with no wall around them…). Click **Show** to jump to it.

Some problems have a **Fix it** button that mends them in one go: it puts in a missing player start or exit, puts a missing key somewhere the player can reach before its door, or takes away a door that has no wall around it. The map shows what changed, and **Ctrl+Z** undoes it.

Problems also checks the story: an event or cutscene that points at something you deleted, or has a step with nothing picked (**Open** takes you to it); a document or computer with nothing to read; a hidden enemy or object that nothing ever shows; and a map's intro or outro story that is gone. A key the story gives (an event, or a person's answer that gives the player something) counts as the player's, as a door the story opens counts as open: the checker cannot tell when they happen.

**Can it be finished?** Problems also plays the map through in its head, on every difficulty, the way a player can move (steps of 2 at most, any drop, room to stand, a jump only when the game allows jumping): it follows each key, switch, button, door and story event in the order a player can reach them. It names a key behind its own door, a switch on the far side of the door it opens, a door nothing opens, a solid object blocking the only way, a drop into a place with no way back out, a story event that shuts the way behind the player, a person's flag nothing ever sets, and an item, enemy or start the player can never get to. A map with too many switches and story steps to be sure of gets a note: play it through to check.

Above the list: **Check map** says whether the map can be finished (it changes nothing); **Check and fix map** repairs what stops it being finished in one undo step (it moves a key to before its door, puts in a switch for a door that has none, takes away an object in the way, puts a teleporter in a pit with no way out, puts a health pack in an empty sealed room) and lists each change in Activity; **Check whole campaign** checks every map of the campaign in the order it is played. A map is never changed unless you press **Check and fix map** or **Fix it**. Generated maps, runs, campaigns, Endless maps and game packs pass this check before you see them: one that fails is made again or left out.

While playing, a player who stands about for a long while with nothing done is shown the way to the next thing they need (a key, a switch, a door or the exit), and **I'm stuck** in the pause menu shows it at once. **Game settings → Help when stuck** turns it off.

![The Problems panel](docs/manual/images/problems.jpg)

To play the whole game the way players will (title screen, story, every map in order), use **Play from the title screen** in the Episodes & campaigns tab, or **Play it as players will** in the Export window.

---

## 10. Story: signs, notes, computers and artifacts

The **Story** tab has six things to place on the map, and lists everything else to do with the story below them.

At its top, **Story for** says which map it shows and where that map is in your game ("Reception (Story Run › The Signal › map 1 of 2)"); pick another map there to switch to it. A map's events, cutscenes, objectives, introduction and ending belong to that map only, and a new one goes on the map shown. Dialogues, documents, speakers and story sequences are shared by every map: under each, **Used on** says which maps use it, and **This map** lists only those this map uses (and those not used anywhere yet); **All** lists them all.

![The Story tab](docs/manual/images/story-tab.jpg)

| Thing | What it is |
| --- | --- |
| **Wall sign** | A sign on a wall: EXIT, WARNING, DANGER, a floor number, an arrow, or your own words and colours. Place it beside a wall, like a switch. A new sign starts as EXIT; type a room's name over it and it becomes a plain board (pick a Kind for another look). Long words go onto two or three lines. |
| **Sign on a post** | A standing sign for big rooms and open ground. |
| **Document** | A note, journal, diary, letter, medical or research report, classified file, audio log or newspaper the player can read. |
| **Wall computer** | A screen on a wall. Using it shows one of your documents as a computer screen. |
| **Computer console** | A standing computer that does the same. |
| **Artifact** | A special object to look at closely and take. It can work as a key and start a story sequence. |

### Signs

Select a sign to change its words, colours, letters, symbol and size, or to use your own picture. The preview shows it as it will look.

![A sign's properties](docs/manual/images/sign-properties.jpg)

![The sign in the game](docs/manual/images/game-sign.jpg)

### Documents

Place a **Document** (or a computer) and type its title and text right in its Properties, or choose one of your documents. **Edit the text** opens the whole document (more pages, a picture, a recording). All your documents are listed at the bottom of the Story tab; click one to edit it.

![The document editor](docs/manual/images/document-editor.jpg)

- **Kind** sets its picture in the game and its paper (paper, aged, typed, medical, classified, newspaper, computer screen). You can also use your own paper picture.
- **Title, Written by, Date**, and as many **pages** as you like, each with an optional picture.
- **Recording:** an audio log the player can play while reading.
- Formatting: start a line with `# ` for a heading; `**bold**`; `*italic*`; a blank line starts a new paragraph.
- **See it as players will** shows it straight away.
- **Deleting a document** (the bin in Story → Documents) also deletes the notes on every map that showed it, the map generator's and your own, in the same step (Activity says how many; Ctrl+Z brings them back). A computer or terminal that showed it stays, showing nothing until you choose another document.

In the game, walking up to it shows **E Read: …**:

![The prompt in the game](docs/manual/images/game-prompt.jpg)

![Reading a note](docs/manual/images/game-note.jpg)

Computers show their documents as a screen:

![A computer in the game](docs/manual/images/game-computer.jpg)

Everything the player has read is kept in the **journal** (press **J**, or Journal in the pause menu).

### Artifacts

Select an artifact to set its name, a short line, a longer description, its picture (eight built-in ones, or your own), whether it can be taken, which key it gives, a story sequence to show when it is taken, and a sound.

![Looking at an artifact](docs/manual/images/game-artifact.jpg)

---

## 11. Story sequences (slides)

A story sequence is a set of slides: an opening, a scene between maps, an ending, or something shown by an event. They are listed in the Story tab under **Story sequences (all maps)**.

![More of the Story tab](docs/manual/images/story-lists.jpg)

![The story sequence editor](docs/manual/images/story-sequence-editor.jpg)

Each slide can have:

- a **title**, a **small line above** it (a place and time, a speaker's name), and **text**;
- a **background picture** and a **portrait** beside the text;
- a **sound** when it appears and its own **narration** (a recording);
- how long it stays, and whether it fades in.

For the whole sequence you choose:

- how it **goes on**: on a click, by itself, or after each slide's voice;
- **music**, and one **narration** recording for all slides;
- whether players can **skip** it;
- **Read the text aloud** with the device's own voice, where a slide has no recording. Voices differ between computers and phones; choose one and a speed.

**Play it** shows it straight away. In the game it looks like this:

![A slide in the game](docs/manual/images/game-slide.jpg)

Use a sequence as a map's introduction or ending (**This map: before and after** in the Story tab), as an episode's or campaign's opening or ending, when an artifact is taken, or from an event.

---

## 12. Events

Events make things happen while the game is played: **when** something happens, **do** these things. They belong to the map; find them under **Events on this map** in the Story tab, each said in words ("When the Zombie at 38, 15 is defeated → show "One down.""). One that does nothing yet is marked in amber, and the map checker warns about it (and about a message with no words).

The event window says at the top which map it belongs to (**On map: …**, or **Episode: …** for an episode's events), and under its actions what it does, as saved: "When … → … (saved)". Everything is kept as soon as you change it: there is no Save button, and closing the window (Done, Esc or a click outside it) keeps it all.

The **⋯** button beside an event moves it to another map (**Move to map**) or puts a copy there (**Copy to map**). An area or a door stays on the same cells of the floor with the same number. If the event refers to something the other map does not have (an object it shows, a cutscene it plays), it says so first; those parts are left empty there, to pick again.

![The event editor](docs/manual/images/event-editor.jpg)

**When…**

- the map starts;
- the player walks into an area (drag the area on the map);
- the player uses an object or switch;
- a door opens;
- an enemy is killed, or every enemy is dead;
- the player picks something up, reads a document or takes an artifact;
- a number of seconds have passed;
- the player reaches the exit (the map ends after the event's dialogue; a message it shows is on the score screen);
- a flag is turned on (see [Dialogue and narration](#21-dialogue-and-narration)).

**…do this** (as many as you like, in order). Under **Add what happens**, pick what to do: its boxes show at once, and filling them in adds it to the list. One with nothing to fill in (**End the map**, a sound, darkness, give…) is added as soon as you pick it; change it on its card. To change what an action does, use the drop-down on its own card (a message can become **End the map**, say): the **Add** row only adds more.

Whatever the player reads is typed right there: a message's words; for **Start a dialogue**, who speaks and what they say (each row a line; it makes the dialogue, and **Edit lines** opens it whole); for **Show a document**, its title and text; for **Play a story sequence**, its card's title and text; for **Play a cutscene**, a caption (it makes the cutscene; **Edit the steps** adds camera moves). **Done** in a window opened this way comes back to the event. **Change the music** offers the built-in tunes too.

- show a message; show a story sequence; show a document; play a cutscene; start a dialogue; turn a flag on or off;
- open or close a door;
- show a hidden object or enemy (it appears with a flash), or hide one;
- play a sound; change the music; change how dark the map is (**N% dark** takes N% of the map's own light away, lit rooms too: 0% is the map as built, 100% black but for the flashlight, lamps and gunfire);
- give the player something (health, armour, a key, a weapon, ammunition);
- end the map;
- **go to another episode or map** (see [Going to another episode](#going-to-another-episode-or-map)).

**How often:** only the first time, or every time.

**Events on every map of an episode:** pick **Episode: <name>** in **Story for** at the top of the Story tab. Its events run on each of the episode's maps, as each map's own do: a message when any of them starts, a radio call after a while, a flag. They can't wait for a place, a door or an object, or open, show or hide one map's things: make those on the map.

**Objectives** (Game settings → HUD) list only what an objective can be about, in groups: enemies to defeat, documents to read (by their title), keys and pickups to take, people, switches and artifacts to get to. On a big map, a search box finds one by name.

### Picking on the map

Buttons like **Drag an area on the map**, **Pick the door** and **Pick on the map** hide the window for a moment so you can click the map. A bar at the top says what to click. You can switch floors first. **Cancel** or **Esc** brings the window back without changes.

![Picking an area on the map](docs/manual/images/pick-on-map.jpg)

---

## 13. Cutscenes

A cutscene plays inside the map: the player stops, black bars appear, the camera moves and things happen one after another. Start one from an event (**Play a cutscene**). Find them under **Cutscenes on this map**. A cutscene nothing starts never plays: the map checker says so.

![The cutscene editor](docs/manual/images/cutscene-editor.jpg)

Steps:

- **Camera:** pick a place on the map, which way it looks, up or down, and how many seconds the move takes. A new camera step starts where the player begins, looking their way (or where the last camera step is);
- **Wait**; **Fade** to black and back;
- **Caption:** words across the bottom;
- **Walk:** an enemy walks to a place in a straight line. Give it several **Walk** steps to go round a wall: it walks them one after another, each once it gets to the last (a walk does not cut a corner, however short the wait between them). When the cutscene ends, an enemy still walking finishes its walk at once;
- and any event action (open a door, show an enemy, play a sound…).

Players can skip a cutscene (unless you turn that off); skipping still does its actions, so doors that should open do open, and enemies end their walks where they would have. A question in a skipped cutscene's dialogue is still asked: what comes after it waits for the answer. **Try it in the game** starts the map and plays it.

![A cutscene in the game](docs/manual/images/game-cutscene.jpg)

---

## 14. Episodes and campaigns

![The Episodes & campaigns tab](docs/manual/images/campaigns-tab.jpg)

- An **episode** is some of your maps in order, with a name, description, cover picture, title card picture, and an opening and ending story. A map can be in more than one episode. **New episode** starts with the map you are editing (unless it is in an episode already); add the others in its window. When the project has one campaign, a new episode joins it at the end (a message says so; Ctrl+Z takes it back). With two or more, it joins none until you add it.
- A **campaign** is episodes in order, played as one game with a title screen.

Without any, the game plays every map in order, starting with the start map.

![The episode editor](docs/manual/images/episode-editor.jpg)

![The campaign editor](docs/manual/images/campaign-editor.jpg)

A campaign sets:

- **Difficulty:** players choose it at the start (and maybe before each episode), or everyone gets the one you set;
- **What the player keeps:** health and armour, weapons and ammunition, from map to map and from episode to episode;
- **Screens:** each episode's title card, the score after each map, and what comes next;
- **Pictures and music:** the title screen picture and music, music between maps, and the opening and ending stories.

The ▶ button beside an episode or campaign plays it from its title screen. **Play** in the toolbar starts on the map you are editing and goes on as players get it: through the campaign the map is in (or else its episode), with the episode's ending, the next title card and intro. On the first map of an episode, the episode's title card and intro come first (and on the campaign's first map, the campaign's intro), so you see what players see; **Begin** or **Skip** goes past them, and **Back to the editor** (or Esc) on the title card stops. On the last map, **Continue to the ending** on the score screen plays the episode's ending and the campaign's ending. Further into an episode, Play starts straight on the map. The small button beside it (or **Shift+F5**) plays that map only: no title card or intro, and the game ends at its exit. Export plays your first campaign, unless you choose otherwise. A game with more than one campaign (each with maps to play) shows **Campaign Select** when players press **Campaign** on the title screen: a card for each campaign with its cover, name, description and number of episodes. They pick one (and its episode and difficulty, when there is a choice) and press **Play**; **Back** or Esc returns to the title screen, and **Continue** goes on in the campaign they last played. **Play from Title Screen** shows it too; the ▶ beside a campaign plays only that campaign.

A map in two episodes of one campaign is played twice, and both episodes share its story: the map checker points it out. To give the second episode its own story, copy the map.

**Copy** beside an episode makes copies of its maps too, so changing the copy never changes the original. **Delete** asks first when a campaign or a "go to" uses the episode; its maps stay, and a "go to" that led there goes to the map it names, if any, which is then played alone (the map checker points each one out).

A dialogue, document or story sequence plays in every episode unless you choose otherwise: **Plays in** (in its window, once there are episodes) can make it **Only in** one episode. In the others it does not start (a person with that conversation has nothing to say), and the map checker says where it is still used. A co-op game goes by the episode its map is in, as a game alone does.

### Going to another episode or map

The action **Go to another episode or map** leaves the map for another episode (it starts at its first map) or another map, for example to branch the story: "Go to the docks" goes on to episode 3, "Go to the lab" to episode 2. Use it in an event, a cutscene step, a dialogue line, or on a dialogue choice: there **goes to** offers **Go to episode…** and **Go to map…** beside the lines.

It goes to any episode or map of the project, even one the campaign being played leaves out: that episode is played through its own maps, and then the game ends (a map in no episode is played alone). The map checker notes each such "go to", and warns about an episode in no campaign that nothing leads to. A "go to" in an event that runs as the map starts, leading round and round between maps, is a warning too: the player would never get to play.

What the story gave the player (with **Give the player something**) goes with them, keys too, even when the same answer also goes to another map.

The map ends as at its exit (its "reaches the exit" events run first). When the episode changes, its ending plays, then the score and what comes next, then the **story in between** (if you pick one), then the new episode's title card and opening; the progress is saved before that, so Continue starts there. What the player keeps follows the campaign's rules. In co-op every player goes there together; deathmatch games ignore it.

![The title screen](docs/manual/images/title-screen.jpg)

![An episode's title card](docs/manual/images/episode-card.jpg)

In exported games the progress is saved: the title screen offers **Continue** from the last map reached, with what the player had and the journal of documents read.

---

## 15. Phone controls

Exported games can be played on phones and tablets with on-screen controls: a stick to move, the right side to look, and buttons to shoot, jump, use, reload, change weapon and pause. The map button sits beside the pause button, wherever you put it.

**Game settings → Phone controls** decides:

- when they show: **on touch screens** (phones and tablets are found automatically, in Playtest and in exported games; a computer with a mouse and a touch screen shows them once the screen is touched, unless the player turned them off), **always**, or **never**;
- whether players can turn them on or off and move them themselves;
- their starting layout: **Arrange the controls…**

![Phone controls settings](docs/manual/images/phone-settings.jpg)

![Arranging the controls](docs/manual/images/phone-layout.jpg)

Drag each control to where thumbs rest. On the right: size, how see-through they are, look speed, how far the stick needs to go, the dead zone, left-handed (stick on the right), shooting automatically at enemies under the crosshair, aim help, and vibration.

![Playing on a phone](docs/manual/images/phone-game.jpg)

Players can change all of this in the game's **Options** (title screen or pause menu), if you allow it.

---

## 16. Exporting your game

Press **Export** in the top bar.

![The Export window](docs/manual/images/export.jpg)

1. **What to include:** **Everything** (the default: one click exports the whole project), one of your export presets, or **Choose What to Include**: tick campaigns, episodes, maps, Horde maps and Arena maps. What they use (pictures, sounds, story, map pictures) comes with them and nothing else does; the title screen offers only the modes that still have maps. **Save as preset** keeps the choice in the project under a name (an "itch demo" with only the first map, say). A preset that names something you deleted is flagged here and in Problems until you save it again.
2. **What the game plays:** every map in order, a campaign, an episode, or one map.
3. **Formats:** tick every format you want: web page, Windows, macOS, Linux, Android, **Editable project** (`.sfm`) and **ZIP package**. **Only this** next to a format ticks just that one; **Select all**, **Clear** and **Restore default** (the web page only) are under the list. The window remembers what you ticked last time (in this browser); turn **Remember my choice** off to start from the default each time. A macOS disk image (`.dmg`) is listed but cannot be ticked: it can only be made on a Mac (the macOS export includes a script that makes one there). Settings appear only for the formats you tick.
4. **Game title, version, made by, icon** (one of your pictures) and a **description** for the title screen. **Start full screen** for desktop versions.
5. **What the game holds** counts campaigns, episodes, and the maps of each type; a map with several types counts once in **Maps in all**. **Checks** lists anything that stops the export (in red) or that you may want to fix (in yellow).
6. **Export** makes everything you ticked in one go. One file goes straight to your downloads, as always. Several files are listed with a **Download** button each and **Download all** (one `.zip` holding them all).

**Play it as players will** runs the game from its title screen first.

| System | You get | How players run it |
| --- | --- | --- |
| **Web page** | `Game.html` | Double-click it. Works offline in any modern browser, on computers and phones. You can also put it on a website. |
| **Windows** | `Game.exe` | Double-click it. It opens the game in its own window (using Microsoft Edge, which every Windows 10 and 11 has). Saves are kept. |
| **macOS** | `Game (Mac).zip` | Unzip; open the app. A READ ME inside explains the first launch and how to make a DMG. |
| **Linux** | `Game.sh` | Run it; it installs the game for that user with a menu entry and opens it in Chromium, Chrome, Brave or Edge (or the default browser). |
| **Android app (.apk)** | `Game.apk` | Made right in the browser, nothing to install. Copy it to the phone and open it; Android asks to allow installing from that app the first time. See EXPORT_GUIDE.md. |
| **Android Studio project** | `Game (Android Studio project).zip` | For the Play Store: open it in Android Studio (free) and build there. A READ ME inside lists the steps. |

![Android export settings](docs/manual/images/export-android.jpg)

Good to know:

- **Windows** may say "Windows protected your PC" because the program is not signed (signing needs a paid certificate). Players choose **More info → Run anyway**. On some PCs, Smart App Control blocks unsigned programs completely; share the web page too, for them.
- **macOS:** the first time, players right-click the app and choose **Open** (on macOS 15 and later: System Settings → Privacy & Security → **Open Anyway**). The READ ME explains it.
- **Android:** the app id (like `com.yourname.yourgame`) can never change once the game is on a store. Raise the version number by one for every update. The .apk is signed with a key kept in your project: keep a backup (.sfm) of the project, or phones will not take a new version as an update to the old one.
- Every exported game contains its project (all of it, or what you chose to include), so it can always be opened again as a project (see below). If you share a game, people can open it in Simple FPS Maker - Retro too.

### Several formats at once

Every file of one export is made from the project exactly as it was when you pressed **Export**: you can keep editing while it works, and nothing you change then gets mixed in. Exporting never changes your project (the only exception: the first Android app export saves the app's signing key in the project, which every later version needs).

Each file has its own row: **Waiting**, then **Preparing**, **Exporting**, **Packaging** and **Checking**, then **Completed**, **Failed** (with what went wrong, in plain words), **Skipped** (with why) or **Cancelled**. Big game files are made one at a time so the browser does not run out of memory. If one fails, the others are kept: **Retry** makes only that one again. **Cancel export** stops what has not finished; finished files stay. **Details** under a file lists what was checked before it was marked done.

What each file is checked for:

- **Web page:** the game program and the game are inside, and the game reads back with every map and every picture and sound of yours.
- **Windows, macOS, Linux, Android:** the game inside each is the same, byte for byte, as the web page; the Mac app is complete and its launcher can run; the Android app's signature checks out. A browser cannot start these programs, so try each on its system before sharing it.
- **Editable project (.sfm):** read back and opened as a project, with every picture and sound file the same as in yours.
- **ZIP package:** every file in it is intact, and it holds exactly what was planned, in one folder.

**Editable project (.sfm)** is the whole project to keep editing: every map, the campaigns and their order, checkpoints and their numbers, Normal Checkpoints or Persistent World Respawn, game modes, the story, generator records, settings, and your own pictures and sounds. It is not a game. Open it with **Import project** on the home screen. **Leave out the Android signing key** makes a copy to give to someone else.

**ZIP package** puts things in one folder, with only the folders that have something in them:

- **Playable builds:** `Builds/` with the web page and the other game files you ticked, and `Documentation/` (READ ME, export information).
- **Editable project:** `Project/` with the `.sfm` and your own pictures and sounds as separate files (`Project/Assets/`), and `Documentation/` (with the list of built-in pictures and sounds the project uses).
- **Complete:** both.
- **Choose the parts:** tick what goes in.

**What to export:**

- **This project:** one set of files.
- **Chosen maps:** each ticked map becomes its own game and project, named like `My Game - 02 Harbour Road.html`.
- **Whole campaigns:** each ticked campaign stays whole, its maps in their order.
- **Game packs:** each pack's full game.
- **Several projects:** each ticked saved project gets the same formats (saved projects are exported as last saved). An Android app of a project that has never been exported for Android is skipped: open it and export it once first, so it gets its signing key.

Names never clash: a second file with the same name gets " (2)".

### Store packages: itch.io and Steam

![Export → For stores, with the Publishing section](docs/manual/images/export-stores.jpg)

The Export window's **For stores** group makes the files a store asks for, from the same builds. **Select all** leaves them out: tick them yourself.

- **itch.io upload:** `html5.zip` (the web game with `index.html` at its top, for itch.io's "playable in the browser"; itch.io's limits are checked), the Windows, macOS and Linux files you ticked in their own folders, a README with the **butler** commands to upload each one, and `store-page.txt`.
- **Steam build folders:** `content/windows`, `content/macos` and `content/linux` (Windows alone when no desktop format is ticked), `scripts/app_build_<AppID>.vdf` with one depot per folder, a README with the SteamCMD steps, launch options and Steam's picture sizes, and `store-page.txt`.

When one is ticked, a **Publishing** section asks for the itch.io name and game page, the Steam App ID and depot IDs, the store line, short description, description, tags, content warnings and pictures. Ids you have not entered stay clear placeholders (like `YOUR_APP_ID`): nothing is made up. With no store text written, `store-page.txt` holds a draft made from what the game holds, marked DRAFT for you to check. These details are kept with the project and never put in an exported game. **The app never uploads anything and never signs in to a store:** you upload with butler or SteamCMD yourself, with your own account, as the README says.

### Export history

**Export history** in the Export window lists your past exports: name, project, date, version, formats, what was included, and each file's result and size. It says when the project has changed since, and compares an export with the one before. **Repeat** ticks the same choices again (you still press **Export**, and every check runs as usual); **Forget** removes one. The list is kept in this browser only, never in the project or a game.

---

## 17. Importing

**Open a game or backup as a project:** on the home screen, **Import project**, and choose a `.sfm` backup or any exported game (`.html`, `.exe`, `.sh`, Mac `.zip`, Android `.zip`). If the project is already there, you choose between a copy and replacing it.

**Bring parts into the open project:** **Import from Another Project…** in the Maps tab or the Episodes & campaigns tab. Choose a project saved here, a `.sfm` backup or an exported game, then tick the campaigns, maps, episodes, story sequences and documents you want. Before anything changes, a preview lists what comes in, the names that clash, the pictures and sounds your project already has, and anything missing or not supported.

![Bringing in parts of another project](docs/manual/images/import-parts.jpg)

- What they use comes with them: an episode brings its maps; a map brings its story, pictures and sounds.
- Nothing in your project is replaced. Things with the same name come in as "Name (Imported)", and everything that refers to them follows.
- A picture or sound is shared only when it is the same file byte for byte; the same file name with other contents comes in as its own.
- One **Ctrl+Z** takes it all back out.

---

## 18. Keyboard shortcuts

**Editor**

| Keys | Does |
| --- | --- |
| V M R H S D W B F C G E P O I | Map tools (see [Building a map](#3-building-a-map)) |
| K | Place checkpoints (see [Checkpoints](#checkpoints)) |
| Ctrl+K | **Find a command:** type what you want to do ("zombie", "gloves", "export", "lab room") and press Enter. The magnifier button at the top right does the same. |
| ? | The list of keys |
| Ctrl+S | Save |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+A | Select the whole floor |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste part of the map |
| Delete | Clear what is selected |
| Esc | Clear the selection; cancel picking on the map or pasting |
| F5 | Play (from a text box too: what you typed is kept) |
| Shift+F5 | Play this map only |
| Space + drag, middle mouse drag, arrow keys | Move around the map (or use the scroll bars or the Grab tool) |
| Mouse wheel | Zoom |
| + / − / 0 | Zoom in / zoom out / fit what's drawn (press 0 again for the whole map) |
| Shift+G / Shift+H / Shift+C | Show the grid / heights / ceilings |
| Shift+Page Up / Page Down | Show the floor above / below |
| Page Up / Page Down | Move what is selected up or down a floor |
| [ and ] | Smaller / bigger brush |
| 3 | Switch the view: Map, Map + 3D, 3D |
| W A S D, E or Space, Q, Shift (pointer over the 3D view) | Move the 3D camera: forward, left, back, right, up, down, faster. Drag to look; the wheel moves forward and back |
| ← → ↑ ↓ (pointer over the 3D view) | Turn the 3D camera left and right, look up and down (Shift: faster). Over the map they move the view |
| R (pointer over the 3D view) | Reset view: back high over the middle of the map |
| B (pointer over the 3D view) | Build mode on or off: use the map tools in the 3D view, and pick up and move objects |
| G, C, Del, [ ], Esc (Build mode, pointer over the 3D view) | Snap to the grid or free; copy; delete; turn; put back what you hold |
| P (pointer over the 3D view) | Play from here: Playtest from where the 3D camera is |

**Game**

| Keys | Does |
| --- | --- |
| W A S D, mouse | Move, look |
| Arrow keys | Standard layout: walk forward and back, turn left and right. Alternative layout: look up, down, left and right (so the whole game can be played on the keyboard) |
| Click | Shoot |
| Space | Jump (or shoot, in the alternative layout; V jumps). In deep water, hold to swim up |
| C | Swim down (in deep water) |
| E | Use: doors, switches, lifts, notes, computers, artifacts |
| Tab, M | The map |
| F5 / F9 | Quick save / load |
| R / T / 1-9, 0 | Reload / next weapon / choose a weapon |
| F | Flashlight on or off |
| Right mouse button, Q | Aim down the sights (on at first; Game settings → Aiming) |
| Shift (aiming with a scope) | Hold your breath to steady it |
| J | Journal |
| Esc, P | Pause |

---

## 19. Tips and troubleshooting

- **The game won't start:** look at Problems. A map needs a player start, and the start must have room to stand.
- **"An area cannot be reached":** connect it with a corridor, a door or stairs. Windows don't count as connections, on purpose.
- **A wall sign or wall computer won't place:** they go on open floor right beside a wall, or click the wall itself; the arrow in Properties shows which wall.
- **A hidden enemy never appears:** make an event with **Show a hidden object** and pick it.
- **A lift won't go up:** it needs room at the top: its ceiling must be at least 6 above its top height. Problems says so.
- **A teleporter does nothing:** select it and choose a destination under **Sends to**.
- **The story text isn't read aloud:** the device has no voice for it, or the browser blocks speech; recordings always work.
- **Exported game is big:** pictures and sounds make most of the size. Use Files / Creation Studio to remove ones you don't use.
- **A controller does nothing:** press one of its buttons. Browsers only show a controller after a button is pressed. Its settings are in the pause menu.
- **The Asset Studio won't draw what I described:** with no image provider set up, it makes only what its own generators can (textures, skies, effects, decals, HUD pieces, signs, props). For people and creatures, use the **Characters** tab. To draw anything from words, add your own provider under **Image providers**.
- **Uploading to itch.io or Steam:** the app makes the files but never uploads. Use butler (itch.io) or SteamCMD (Steam) with your own account, as the README in each package says.
- **Back up** before big changes: **Backup** in the top bar.

---

*Simple FPS Maker - Retro is open source under the MIT licence. All built-in textures, sprites, sounds and icons are original and made for this project.*

---

## 20. Multiplayer and map types

Games can have co-op, horde, deathmatch and team deathmatch, against computer players (**bots**) or online with up to **8 players**. Online games need no server and cost nothing to host: players connect with **invite codes** they send each other in any chat or e-mail.

### Turning it on or off

**MULTIPLAYER** is at the top of Game settings. New projects have it on; projects made before keep what they had. Turning it off hides Co-op, Horde and Deathmatch from your game and the editor, but deletes nothing: maps, markers and settings come back when you turn it on again. The **Multiplayer** tab in the library (the people icon on the left) is always there; with multiplayer off it has a **Turn on multiplayer** button.

Game settings → **Multiplayer** lists the modes: turn off one you don't want, see how many maps are made for each, or **Make a map for it**.

### What each map is for

Map properties (with nothing selected) → **This map is for**: **Campaign**, **Co-op**, **Deathmatch**, **Team** and **Horde**. A map can be for several. With multiplayer off only **Campaign** shows (the others are kept).

- Only **Campaign** maps go in episodes. Adding another map to an episode asks first: **Also make this a Campaign map** makes it one and adds it, in one step (Ctrl+Z undoes both).
- Placing the first **Horde entry** on a map that is in no episode makes it a Horde map; a **Deathmatch start** makes it a Deathmatch map, a red or blue **team start** a Team map. Nothing else changes.
- The **Maps** panel groups the maps: **Campaign** (campaigns, their episodes and maps in play order), **Horde**, **Arena** (Deathmatch and Team) and **Unsorted** (marked for nothing). A map for several types shows in each group. Each group has its own **New map**: a Horde map comes with a player start and 2 Horde entries, an Arena map with 4 Deathmatch starts, 2 red and 2 blue team starts (red on one side, blue on the other), a Campaign map with a player start.
- **Map picture:** the game's map cards show a picture the editor takes of each map with the game's own renderer. Map properties → **Picture in the game's menus** can use one of your pictures instead; **Use the automatic picture** goes back.

The toolbar's **Play from Title Screen** plays your game as players get it. **Test Multiplayer** opens the multiplayer setup with the current map, a mode it is for and 3 bots: change the mode, bots or difficulty, then **Start**. It runs the same game as an exported one.

![Game settings: Multiplayer](docs/manual/images/mp-settings.jpg)

### The modes

| Mode | What happens |
| --- | --- |
| **Deathmatch** | Everyone for themselves. A kill limit and a time limit end it. Items come back after a while; weapons can stay so everyone can take each one. |
| **Team deathmatch** | Red against Blue. The team with more kills wins. Friendly fire is off unless you turn it on. Under **Play for** a team game can be **King of the Hill**, **Domination** or **Capture the Flag** instead (see below). |
| **Co-op** | The maps together, against the enemies. Play the **campaign** (every map in order) or **one mission**. Keys work for everyone; anyone reaching the exit ends the map for everyone. |
| **Horde** | Waves of enemies come in at the **Horde entry** markers, with a boss every few waves. A player who dies is out until the wave is beaten; when everyone is down, it is over. |

**How horde waves are made.** Each wave has a job, shown at the top of the screen when it starts: the first wave brings only the plainest enemies so you can learn them; then come waves with *more of them, faster*, *fast ones* (standing still gets you caught), *heavy ones* (keep firing or fall back), *a breather* (fewer and weaker; the supplies come back halfway through), *watch your back* (they come in at the entries behind you), *shooters* (the spot you hold gets shot at), *all of them at once* and an *elite wave*; boss waves bring the boss after half its escort. Not every wave is harder than the one before. The difficulty changes how many come, how many at once, how quickly and how soon new kinds appear (Easy has no elite waves); it never changes how hard they hit (that is the difficulty's own setting). More players means more enemies at once and attacks from more sides, not tougher enemies (**Scale enemies** still adds its share). Your settings keep their meaning: number of waves, first wave, growth, boss every, and which enemies come. An enemy that gets caught on the map, far from everyone and out of sight, comes back in at an entry after a while, so a wave never hangs.

**King of the Hill (a Team game).** Set **Play for: King of the Hill** in the team rules. One zone, the hill, glows on the map; the top of the screen says who holds it and which way and how far it is from you. A team alone on the hill scores a point every second; with both teams on it, it is contested and nobody scores. The first team to the score (100 points unless you change it) wins; with a time limit, the team with more points when it runs out. Kills still count on the score table but do not add to the team's score. Bots go to the hill and fight for it. Place a **Hill** marker (Multiplayer tab) to choose where it is; without one the game puts it on open floor as far from the red starts as from the blue. Generated Deathmatch and Team maps come with one placed that way.

**Domination (a Team game).** Set **Play for: Domination**. There are 2 to 5 control points (**Control point** markers; without at least two, the game makes three: one in the middle and one nearer each team). Stand on a point with no one from the other team on it: it turns your team's in 4 seconds (quicker with two or three of you). A point the other team holds turns neutral first, then yours. Each point your team holds scores a point every second, whether anyone is on it or not. First to the score (200 unless you change it) wins. Bots go for the points their team does not hold, the nearest first.

**Capture the Flag (a Team game).** Set **Play for: Capture the Flag**. Each team has a flag at its base (**Red flag** and **Blue flag** markers; without them, each flag goes among its team's starts). Walk into the other team's flag to take it, and bring it to your own flag while yours is at home: a capture. If the carrier dies, the flag lies where they fell: the other team can pick it up again, its own team sends it home by touching it, and after 25 seconds it goes home by itself. First to 3 captures (unless you change it) wins. Bots attack, defend their flag, carry a taken flag home and chase whoever has theirs. The top of the screen says where each flag is and who has it.

Generated Deathmatch and Team maps come with a hill, three control points and both flags placed so neither team is nearer: measured by walking distance from each team's starts.

**Where players come back (Deathmatch and Team).** The game picks the start no enemy player can see, away from a fight going on and from where people came in a moment ago, and in Team games near a team mate. When every start is in sight on a small map, a player coming back appears on open floor out of sight instead (at the start of a match everyone appears at the starts).

### Starts and entries

The **Multiplayer** library tab has markers you place like objects: **Deathmatch start**, **Red team start**, **Blue team start**, **Co-op start**, **Horde entry**, **Hill** (King of the Hill), **Control point** (Domination), **Red flag** and **Blue flag** (Capture the Flag). They are not seen in the game. Without them the game still works: co-op players start around the Player Start, deathmatch players are spread over the map, and horde enemies come in where you placed enemies.

![The Multiplayer tab](docs/manual/images/mp-library.jpg)

### Playing

The title screen shows **Campaign**, **Co-op**, **Horde**, **Multiplayer** (Deathmatch and Team) and **Join a Game**, each only when the game has maps for it. Each menu offers only its modes; maps are chosen from cards with their pictures. Players choose their name and colour once; the game keeps them on that computer. Horde also has **Play alone**. Pick a menu and your name, then:

- **Play with bots:** pick the mode, the map and how many bots (Easy, Normal or Hard). Bots find weapons, health and armour, open doors, and fight (or, in co-op and horde, help).
- **Host an online game:** pick the mode and map, then **Invite a player**. Send the invite code to the player; they paste it and send back a **reply code**; paste it and press **Connect**. Do this once for each player. You can add bots too. **Start** when everyone is in.
- **Join a game:** paste the host's invite code, press **Make my reply code**, and send that back to the host.

![The Multiplayer menu](docs/manual/images/mp-menu.jpg)

![A host's lobby with an invite](docs/manual/images/mp-lobby.jpg)

If the player joining has a different version of the game (an older copy, or other changes to the maps), the host's copy is sent to them over the connection first, so everyone plays the same thing. It is only kept while their game is open.

In the game, hold **Tab** for the scores; **M** opens the map. After dying, press fire to come back (co-op brings you back by itself). The game does not pause while the menu is open in an online game.

![A deathmatch against bots](docs/manual/images/mp-game.jpg)

![The scores](docs/manual/images/mp-scores.jpg)

### Good to know

- **Over the internet**, each player's browser asks a free public address server (Google's STUN server) how it looks from outside, so the two computers can find each other. No game data goes through it; the game goes straight from one computer to the other, encrypted. Turn **Over the internet** off (Same network only) to keep everything on your own network.
- Some company, school and mobile networks block direct connections between players. Those players can still play on the same Wi-Fi.
- The host's computer runs the enemies, doors, lifts and items. If the host leaves, the game ends for everyone. Keep the host's game window open and in front.
- Players can join a map that has already started (see **Joining during a game** below). A map that is over takes nobody in: they join for the next one.
- In co-op, cutscenes are skipped and the map's events run on the host's computer. Notes, computers and artifacts open for the player who uses them.
- In online co-op, dialogues show (and are read aloud) for everyone, but the game never stops for them: lines go on by themselves, and the host answers choices. Dialogues don't play in deathmatch, team deathmatch or horde.
- Everyone needs the same version of Simple FPS Maker - Retro: a player with an older copy is told so plainly and cannot join.

### Joining during a game, reviving, and tougher enemies

- **Players per game:** co-op takes up to **4** players, deathmatch, team deathmatch and horde up to **8**, people and bots together. When a person joins a game full of bots, a bot leaves to make room. When it is full of people, the next one is told "The game is already full."
- **Invite a player mid-game (host):** press **Esc**: the menu lists everyone (name, host, team, ping, and "joining…" or "not answering") and has **Invite a player**. It works as in the lobby: send the code, the player chooses **Join a game** and pastes it, you paste their reply and press **Connect**. Each code is new; one not used closes when you make the next. An invite can be used for 30 minutes. The host can also **Kick** a player (asked first).
- **Where a late player starts:** in co-op at the last checkpoint the team reached, or beside the host before one (with the team's keys), in deathmatch at a free start, in team deathmatch at their team's start (they join the smaller team), in horde at a start away from the enemies. Doors, switches, picked-up items and dead enemies are as the others left them.
- **Down, not out (co-op and horde):** a player or bot who falls is **down** for 15 seconds, with a note on everyone's screen. A team mate who stands next to them and presses **Use** (**E**) revives them with half health; bots do it too (the nearest free bot goes, when no enemy is close). Nobody comes: in co-op they come back at the last checkpoint the team reached (or beside the host); in horde they are out until the wave is beaten. Everyone down at once still ends a horde. Playing alone without bots, death is as before. Game settings → Multiplayer → Co-op and → Horde (**Players can revive each other**) turn it off.
- **Tougher enemies for more players (co-op and horde):** each extra person gives enemies 20% more health (2 players: 1.2×, 4 players: 1.6×), and horde waves get 15% more enemies each (a wave of 10 is 13 with three players). Bots do not count. Both numbers can be changed, or it can be turned off, in Game settings → Multiplayer → Co-op. Projects made before this keep both off.

### Split-screen (up to 4 players on one screen)

Up to four people can play on one computer: **player 1** with the keyboard and mouse, **players 2 to 4** each with a controller. It plays the same games as online play (co-op on any map, and deathmatch, team deathmatch and horde on maps made for them, with bots if you want), each player on their own part of the screen with their own view and HUD.

- **Getting there:** the title screen's **Split-screen** button; the "Controller detected" box's **X** (in a playtest it plays the map being tested; in a game, the map being played); or, in the editor, the controller box's **Build together** / **Play** choices. The setup screen shows four seats.
- **Joining:** a controller that is not playing presses **A** to take the next seat, **B** to leave it again. The **D-pad** left and right picks the player's colour (never one someone else has). Player 1 can tick **Also use a controller** and press A on theirs.
- **Choosing the game:** **Y** goes through the modes, **X** through the maps (or use the mouse). Co-op asks for the difficulty and whether to go on to the next maps; versus modes and horde can add **bots**. With two players, pick **Side by side** or **One above the other**. Three players: player 1 gets the top half. Four: a quarter each.
- **Start** (the button, or the Start button on a player's controller) starts once there are at least two players.
- **Playing:** each controller works its own player (buttons as in **Controllers** above). The keyboard and mouse work player 1 only; notes, computers and dialogues open for the player who used them. Sound comes from everyone's game; the music from player 1's.
- **Pausing:** **Start** on any player's controller, or **Esc**, pauses everyone, in one shared menu: **Resume**, the list of players (each can **Leave**), the controller buttons, **Change the game or map** (back to the setup, players kept) and leaving split-screen.
- **Joining later:** a controller that is not playing presses **Start** during a game to join it, up to the mode's limit. A controller unplugged mid-game: the next controller pressed takes that player over.
- **End of a map or match:** one menu for everyone: **Next map** or **Play again**, **Change the game or map**, or leave.
- Split-screen is not available during an online game (leave it first). Each extra player is another game running on the computer: on a slow computer, fewer players run more smoothly.

### Match rules

Set the game's own rules in **Game settings → Multiplayer**, under each mode. The host can change them for one match under **Match rules** on the setup screen (it starts from the game's; the game's own stay as they are).

- **Play for** (team): **Team deathmatch** (kills), **King of the Hill** (hill points), **Domination** (points from the control points held) or **Capture the Flag** (captures).
- **Play to score** (deathmatch: kills; team: the team's kills, points or captures) and **Time limit** (minutes). Tick **No limit** for either. With both on No limit, the match goes on until the host ends it: **Esc → End the match** (a game with bots too). Whoever leads then wins.
- **Tied when the time runs out:** **sudden death** (the next kill wins; the next point or capture when playing for the hill, points or flags) or **a draw**. The same goes when both teams reach the score in the same moment. Sudden death over the hill, points or flags that stays level for 2 minutes ends in a draw.
- **Back after dying:** seconds before a player comes back (at least 1.2).
- **Spawn protection:** 0 to 3 seconds after coming back when nothing can hurt you. Firing ends it at once.
- **Start with:** the game's starting weapons, **a pistol only**, or **every weapon** with full ammo.
- **Power-ups:** off leaves the map's power-ups out of the match.
- **Auto-balance teams** (team deathmatch): people are spread over Red and Blue first, then bots fill in, so the teams are even.
- **Waves** (horde): a number, or tick **Endless**: waves keep coming until everyone is down.
- **Refill between waves** (horde): nothing, ammo, or ammo and health, for everyone still standing.
- **Enemies tougher each wave** (horde): each wave's enemies have this much more health than the first wave's (10%: wave 3 has 20% more).
- **Team lives** (horde): **Unlimited**, or a number shared by the team: each player or bot who is out (not revived in time) uses one; when none are left, the horde wins.

Games made before these rules keep playing as they did.
---

## 21. Dialogue and narration

Characters can talk: a box at the bottom of the screen with their name, an optional portrait, and the words typing out. They can be read aloud, and the player can answer.

### A character who talks, the quick way

1. Place a **Person to talk to** (Story tab), or a friendly person from **Creatures → People** (a scientist, a guard, a villager…), or any enemy or creature with **Friendly** turned on in its Properties.
2. In their **Properties** panel, type their **Name**, then under **What they say** type their first line. **+ Line** adds the next one.
3. **+ Answer** adds an answer the player can pick after the last line. Under it, type what they **say back** (leave it empty and the talk just ends), and pick what it **Also** does: give the player something, turn a flag on or off, or go to another map or episode.
4. **Play it** plays the conversation right there. Then **Play**: walk up to them, and **E Talk to …** shows. Press E.

Their name goes over their lines by itself (a speaker is made for them, and renaming them renames it). **Open in the full editor** opens the same conversation in the Dialogues window, for anything more: conditions, jumps between lines, recordings, a radio voice. A conversation given more there is listed in the panel with that button. **Or use a conversation from the Story tab** gives them one you already wrote.

The full tools are in the **Story** tab under **Dialogues (all maps)** and **Speakers (all maps)**.

![Dialogues in the Story tab](docs/manual/images/story-dialogues.jpg)

### Speakers

A speaker is someone who talks. **New speaker** opens their window:

- **Name** and **Name colour**;
- **Looks:** a **Dialogue box** with a **Portrait** (one of your own pictures), or a **Radio or intercom** with no face (a green screen with a signal meter);
- **Voice:** read their lines aloud with the device's voice, and pick the **Voice**, **Pitch** and **Speed**. **Female voice** and **Male voice** (1 to 3) work on any device: the player hears their own device's voice of that kind, so a game made on one computer still has a woman's voice on another. Below them are this device's own voices by name, marked female or male where the name tells. **Gritty radio sound** adds radio static and clicks. **Hear the voice** tries it.

**Add an intercom voice** makes a ready-made radio speaker in one click.

![The speaker window](docs/manual/images/speaker-editor.jpg)

> Voices come from the device, so they sound different on each computer or phone, and some devices have none. Browsers don't say which voices are female or male, so the game tells by the voice's name (the names Windows, Edge, Chrome, macOS and phones use); on a device with no voice it recognises, a female voice is its usual voice raised a little and a male one lowered, which is only an approximation. Then players still see the words. Browsers don't let the game change the device voice's sound, so the radio sound adds static and clicks around it; a line with its own recording gets a real radio filter.

### Dialogues

**New dialogue** opens its window. Each **line** has a speaker (or **Narrator**, with no name) and the words they say. Below a line:

- **Choice** adds an answer for the player (up to 6). Pick where each one **goes to**: another line, the end, or **Go to episode…** / **Go to map…** (the dialogue ends and the game goes on there: see [Going to another episode or map](#going-to-another-episode-or-map)). A choice can also **do** things when picked (**Also does**), as a line can.
- **then** says what comes after a line without choices: the next line, the end, or any line.
- **Spoken** reads the line aloud (turn it off for a line that is only text).
- **More…** has the rest: a **Recording** to play instead of the device voice, **Only said if** (a condition), **Sets flags**, and **Also does** (any event action: open a door, play a sound…).

Drag a line by its handle, or use the arrows, to move it. **Play it** plays the dialogue right there, as players will see it.

![The dialogue window](docs/manual/images/dialogue-editor.jpg)

**While it plays:** **The game waits** (players read at their own pace and press Space, Enter, E or click to go on) or **Over the action** (lines go on by themselves while the game carries on; it still waits for answers). **Players can skip it** lets Esc skip the rest.

### Flags and conditions

A **flag** is a named switch for the whole game, such as `door_open` or `met_vance`. Lines and choices turn flags on or off; events can too (**Turn a flag on or off**). Flags carry on to the next map and are kept in quick saves. A flag's name is kept in lower case with underscores, so `SIGNAL_FOUND`, `Signal found` and `signal_found` are the same flag wherever they are typed (objectives, conditions, events).

Lines and choices can depend on a condition. A line whose condition isn't met is passed over, and a choice whose condition isn't met isn't shown:

- a flag is on, or a flag is off;
- the player has a key;
- an enemy is dead (pick it on the map).

An event can start when a flag turns on: for example, answering "Open it" turns on `door_open`, and an event **When a flag is turned on** opens the door. A flag turned on on an earlier map and carried in (already on as the map starts) runs that map's **When a flag is turned on** events once, as it starts; the map checker notes which events wait for a flag only other maps turn on.

### Starting a dialogue

- From an **event**: **Start a dialogue** (walking into an area, picking something up, killing an enemy, the start or end of the map…);
- from a **cutscene**: a **Start a dialogue** step. The cutscene waits for it;
- from a **Person to talk to** (Story objects) or a friendly creature from **Creatures → People**: the player presses E (or taps Use) next to them. Write **What they say** in their Properties panel (see the quick way above). A person also has **Looks** (the built-in person in one of 8 colours, one of your own sprites, or someone from the library). They turn to face the player; a friendly creature stops walking about while it talks.

![The intercom in the game](docs/manual/images/game-dialogue.jpg)

![A person to talk to](docs/manual/images/game-person.jpg)

### For players

In the game, press 1 to 6 or click to answer, or move with W and S (or the arrow keys) and press Space. The pause menu has **Subtitles** (on at first), **Text size** and **Text speed**. With subtitles off, a spoken line shows who is talking, not the words.

Scripts and AI helpers can write whole scenes: see [docs/SFM_API.md](docs/SFM_API.md).

---

## 22. Water

Water goes on floor cells, like a floor that hurts. Select the cells (Select tool, **V**) and use the **Water** part of the Properties panel:

![The Water settings](docs/manual/images/water-panel.jpg)

- **Shallow / Deep / Dry.** Shallow water (4 steps deep or less) is waded through: it slows the player down and splashes. Deep water is swum in. **Dry** takes the water away.
- **Depth.** How deep it is, in height steps (a wall is 8). Adding water digs the floor down, so the top of the water is level with where the floor was, and a new depth moves the bottom. Dry fills the floor back in.
- **Colour:** clear, murky, sewer or blood. Clear water is see-through; the others less so.
- **Hurts:** slime, acid or lava water hurts like a floor that hurts (the hazard suit protects).
- **Current:** pushes the player east, south, west or north, at the **speed** you pick.
- **Bodies and items:** float on deep water, or sink to the bottom.

On the map, water shows as blue (or murky, sewer or blood) cells with wave marks: one for shallow, two for deep, and an arrow for a current.

**An underwater passage.** Make a pool, then a corridor off it with deep water and a ceiling lower than the top of the water (for example, floor −16, ceiling −8). The player has to dive and swim through holding their breath.

![Wading through a murky channel](docs/manual/images/game-wading.jpg)

![Swimming in a deep pool](docs/manual/images/game-swimming.jpg)

![Under water: a tinted, foggy, wobbly view](docs/manual/images/game-underwater.jpg)

**For players.** In deep water, hold **Space** (or **V**) to swim up and **C** to swim down, or look up or down while moving. On a controller, hold **A** to swim up and click and hold the right stick to swim down. On a phone, tap Jump to kick up. At the top, swim at the edge (or press Jump) to climb out. Under water the view is tinted and foggy, sound is muffled, and a **breath** meter shows. When it runs out the player starts drowning; come up for air to fill it again. Rockets and fireballs slow down under water.

**Enemies.** Hellhounds, Stalkers and Bloaters swim after the player. Other enemies stay out of deep water (they still wade).

The checker knows the player can swim: a pool the player can climb out of is not a trap, and a place reached only by swimming counts as reachable.

Scripts and AI helpers: `sfm.setWater(area, { depth, colour, current, hazard })` (see [docs/SFM_API.md](docs/SFM_API.md)), and `npm run map:water` builds a demo map.
