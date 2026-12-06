# Simple FPS Maker: User Manual

Version 0.6.0. This manual covers everything in the app: building maps, filling them with enemies, items and story, putting maps together into episodes and campaigns, testing, and exporting the finished game for players.

All the pictures were taken from the app itself, with a small demo project called *Relay Station*.

---

## Contents

1. [Getting started](#1-getting-started)
2. [The editor at a glance](#2-the-editor-at-a-glance)
3. [Building a map](#3-building-a-map)
4. [Doors and windows](#4-doors-and-windows)
5. [Textures, pictures and sounds](#5-textures-pictures-and-sounds)
6. [Enemies, weapons and objects](#6-enemies-weapons-and-objects)
7. [Game settings](#7-game-settings)
8. [Playing and testing](#8-playing-and-testing)
9. [Story: signs, notes, computers and artifacts](#9-story-signs-notes-computers-and-artifacts)
10. [Story sequences (slides)](#10-story-sequences-slides)
11. [Events](#11-events)
12. [Cutscenes](#12-cutscenes)
13. [Episodes and campaigns](#13-episodes-and-campaigns)
14. [Phone controls](#14-phone-controls)
15. [Exporting your game](#15-exporting-your-game)
16. [Importing](#16-importing)
17. [Keyboard shortcuts](#17-keyboard-shortcuts)
18. [Tips and troubleshooting](#18-tips-and-troubleshooting)

---

## 1. Getting started

Simple FPS Maker is one file: **Simple FPS Maker.html**. Double-click it and it opens in your web browser (Chrome, Edge, Firefox or Safari). It doesn't need the internet or an install. Your projects are saved inside the browser on that computer.

> Keep backups. Projects live in the browser's storage, so clearing the browser's data deletes them. Use **Backup** (top bar) now and then to save a `.sfm` file you can keep anywhere.

### The home screen

![The home screen](docs/manual/images/home.jpg)

- **New project** makes a project from a template.
- **Import project** opens a backup file (`.sfm`), or any game exported from Simple FPS Maker (`.html`, `.exe`, `.sh`, the Mac or Android `.zip`) as a project you can edit.
- Each project card can be opened, backed up or deleted.

### A new project

![New project](docs/manual/images/new-project.jpg)

Give it a name and choose a template: an empty map, one starter room, two rooms with a corridor, or a courtyard house with stairs and two floors. You can change everything afterwards.

---

## 2. The editor at a glance

![The editor](docs/manual/images/editor.jpg)

- **Top bar:** New, Open, Save, Backup, Undo and Redo, **Play** and **Export**. The project's name and its save state are on the right.
- **Left rail:** the library tabs: Maps, Textures, Floors, Ceilings, Enemies, Weapons, Objects, Decorations, **Story**, **Episodes & campaigns**, and the Asset Library.
- **Tool strip:** the map tools (see below).
- **The map** in the middle, with **scroll bars** along its bottom and right side. Scroll the mouse wheel to zoom. See [Moving around the map](#moving-around-the-map).
- **Right panel:** the properties of whatever is selected. With nothing selected it shows the map's settings: size, sky, rain, music, fog, darkness, the game title, and the button for **Game settings**.
- **Bottom panel:** **Problems** (things that would stop the map working), Activity, Project and Debug.

![The top bar](docs/manual/images/toolbar.jpg)

Everything you do can be undone with **Ctrl+Z** and redone with **Ctrl+Y**. The project saves itself as you work; **Ctrl+S** saves at once.

---

## 3. Building a map

![The map tools](docs/manual/images/tools.jpg)

| Tool | Key | What it does |
| --- | --- | --- |
| Select | V | Click or drag to select. Double-click a room to select all of it. Drag objects to move them. |
| Grab | M | Drag the map to move around it. It never changes the map. |
| Room | R | Drag a rectangle to build a room with walls. Rooms that overlap join together. |
| Corridor | H | Drag from one room to another; it cuts through the walls to connect them. |
| Stairs | S | Drag in the direction the stairs should climb. Each cell is one stair. |
| Door | D | Click a wall or a corridor gap to put a door there. |
| Window | W | Click a wall between two open spaces to cut a window. |
| Wall, Floor, Ceiling | B, F, C | Paint cells with the chosen texture. |
| Fill | G | Fill a connected area. |
| Eraser | E | Clear cells back to empty space. |
| Player Start | P | Click where the player begins; drag away to choose which way they face. |
| Place Object | O | Click open floor to place the object chosen in a library tab. |
| Pick Textures | I | Click a cell to copy its textures into your brushes. |

### Moving around the map

When the map is bigger than the screen, there are several ways to see the rest of it:

- **Scroll bars:** drag the handle in the bar along the bottom of the map (left and right) or down the right side (up and down). Click the bar beside the handle to jump a screen at a time, or press the small arrows at the ends. The mouse wheel over a scroll bar scrolls it too.
- **Grab tool (M):** the hand button under the Select arrow. Drag the map with it, like sliding a sheet of paper. It only moves your view and never changes the map. On a phone, it lets one finger move the map.
- **At any time, with any tool:** hold **Space** and drag, drag with the **middle mouse button** (the wheel), or press the **arrow keys**. On a phone, drag with two fingers.
- **Zoom:** the mouse wheel over the map, the **+** and **−** buttons at the bottom right, or pinch on a phone. The **fit** button (or **0**) shows the whole map again.

![The Grab tool chosen, and the scroll bars along the bottom and right of the map](docs/manual/images/moving-around.jpg)

When a tool is chosen, its options appear in the bar above the map (sizes, heights, textures):

![The Room tool and its options](docs/manual/images/room-tool.jpg)

### Floors and heights

A map can have many floors, one above the other. Use **+ Floor** and **+ Below** at the top left of the map to add them, and click a floor to edit it. Stairs that climb to the next floor's height join the two floors.

Each cell has a floor height and a ceiling height (in steps; a standard wall is 8). The player can climb 2 steps at a time and needs 6 steps of headroom. Select cells and change their heights in the right panel.

### Atmosphere

With nothing selected, the right panel sets the map's **sky** (Sunny, Cloudy, Dusk, Night), **rain**, **music**, **fog** and **darkness**. Ceilings painted with *Open Sky* show the sky.

---

## 4. Doors and windows

**Doors:** choose the Door tool (D) and click a piece of wall between two open spaces, or the gap at the end of a corridor. The wall becomes a doorway with a door in it. In the options bar you can choose the door's look and whether it needs a key (red, blue or yellow). Click a door with the Door tool again to select it and change it.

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

- **Textures, Floors, Ceilings:** click a texture to paint with it, or drag it onto a room to repaint all its walls, its floor or its ceiling. Right-click to make it a favourite, put it in a collection, or make an adjusted copy (colour, brightness, size).
- **Draw one** opens the pixel art maker; **From a picture** turns any picture into a texture.
- **Asset Library:** your own pictures, sprites, sprite sheets (animated enemies) and sounds. You can record sounds with the microphone, and copy pictures and sounds from your other projects.
- **Game settings → Sounds** replaces the game's sounds (shots, doors, pickups…) with your own; **Looks** gives enemies and weapons your own pictures.

---

## 6. Enemies, weapons and objects

![The Enemies tab](docs/manual/images/enemies.jpg)

Click an enemy, weapon or object in its tab, then click open floor to place it (or drag it onto the map).

![The Objects tab](docs/manual/images/objects.jpg)

- **Enemies:** Soldier, Zombie, Demon and Skitter. They face the player start when placed; turn them in the Properties panel.
- **Weapons:** Knife, Pistol, Shotgun, Assault rifle, Minigun and Rocket launcher.
- **Objects:** health, armour, ammunition, keys, switches and buttons, and the **exit**. Switches and buttons go beside a wall; select one and pick the doors it works.

Select something to change it in the **Properties** panel:

![Properties of a selected enemy](docs/manual/images/properties.jpg)

An enemy can have its own health, damage and speed, wait in ambush, appear only on some difficulties, or start **hidden** (an event shows it later; see [Events](#11-events)).

---

## 7. Game settings

Open them from the right panel (with nothing selected) → **Difficulty, weapons and enemies…**

![Game settings](docs/manual/images/game-settings.jpg)

- **Difficulty:** four levels (Easy, Medium, Hard, Insane), how much damage enemies do and take, ammunition, and whether players choose.
- **Weapons:** damage, fire rate, magazines, and which weapons players start with.
- **Enemies:** health, damage, speed and sight for each kind.
- **Player:** health, armour, speed, jumping.
- **Sounds** and **Looks:** your own sounds and pictures for the game.
- **Phone controls:** see [Phone controls](#14-phone-controls).

---

## 8. Playing and testing

Press **Play** (or F5) to play the map you are on. **Esc** pauses; the pause menu has the options and **Back to the editor**.

In-game controls (standard layout):

- **Mouse:** look (click the game first). **Left click:** shoot.
- **W A S D:** move. **Shift:** run. **Space:** jump.
- **E:** open doors, press switches, read notes, use computers, pick up artifacts.
- **R:** reload. **1 to 6:** weapons. **T:** next weapon. **J:** journal. **Esc:** pause.

![The pause menu](docs/manual/images/pause-menu.jpg)

**Problems** at the bottom of the editor lists anything that would stop the map from working (no player start, areas the player cannot reach, objects inside walls, doors with no wall around them…). Click **Show** to jump to it.

![The Problems panel](docs/manual/images/problems.jpg)

To play the whole game the way players will (title screen, story, every map in order), use **Play from the title screen** in the Episodes & campaigns tab, or **Play it as players will** in the Export window.

---

## 9. Story: signs, notes, computers and artifacts

The **Story** tab has six things to place on the map, and lists everything else to do with the story below them.

![The Story tab](docs/manual/images/story-tab.jpg)

| Thing | What it is |
| --- | --- |
| **Wall sign** | A sign on a wall: EXIT, WARNING, DANGER, a floor number, an arrow, or your own words and colours. Place it beside a wall, like a switch. |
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

Place a **Document** and choose which document it shows, or press **Write a new one**. All your documents are listed at the bottom of the Story tab; click one to edit it.

![The document editor](docs/manual/images/document-editor.jpg)

- **Kind** sets its picture in the game and its paper (paper, aged, typed, medical, classified, newspaper, computer screen). You can also use your own paper picture.
- **Title, Written by, Date**, and as many **pages** as you like, each with an optional picture.
- **Recording:** an audio log the player can play while reading.
- Formatting: start a line with `# ` for a heading; `**bold**`; `*italic*`; a blank line starts a new paragraph.
- **See it as players will** shows it straight away.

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

## 10. Story sequences (slides)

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

## 11. Events

Events make things happen while the game is played: **when** something happens, **do** these things. They belong to the map; find them under **Events on this map** in the Story tab.

![The event editor](docs/manual/images/event-editor.jpg)

**When…**

- the map starts;
- the player walks into an area (drag the area on the map);
- the player uses an object or switch;
- a door opens;
- an enemy is killed, or every enemy is dead;
- the player picks something up, reads a document or takes an artifact;
- a number of seconds have passed.

**…do this** (as many as you like, in order):

- show a message; show a story sequence; show a document; play a cutscene;
- open or close a door;
- show a hidden object or enemy (it appears with a flash), or hide one;
- play a sound; change the music; change how dark the map is;
- give the player something (health, armour, a key, a weapon, ammunition);
- end the map.

**How often:** only the first time, or every time.

### Picking on the map

Buttons like **Drag an area on the map**, **Pick the door** and **Pick on the map** hide the window for a moment so you can click the map. A bar at the top says what to click. You can switch floors first. **Cancel** or **Esc** brings the window back without changes.

![Picking an area on the map](docs/manual/images/pick-on-map.jpg)

---

## 12. Cutscenes

A cutscene plays inside the map: the player stops, black bars appear, the camera moves and things happen one after another. Start one from an event (**Play a cutscene**). Find them under **Cutscenes on this map**.

![The cutscene editor](docs/manual/images/cutscene-editor.jpg)

Steps:

- **Camera:** pick a place on the map, which way it looks, up or down, and how many seconds the move takes;
- **Wait**; **Fade** to black and back;
- **Caption:** words across the bottom;
- **Walk:** an enemy walks to a place;
- and any event action (open a door, show an enemy, play a sound…).

Players can skip a cutscene (unless you turn that off); skipping still does its actions, so doors that should open do open. **Try it in the game** starts the map and plays it.

![A cutscene in the game](docs/manual/images/game-cutscene.jpg)

---

## 13. Episodes and campaigns

![The Episodes & campaigns tab](docs/manual/images/campaigns-tab.jpg)

- An **episode** is some of your maps in order, with a name, description, cover picture, title card picture, and an opening and ending story. A map can be in more than one episode.
- A **campaign** is episodes in order, played as one game with a title screen.

Without any, the game plays every map in order, starting with the start map.

![The episode editor](docs/manual/images/episode-editor.jpg)

![The campaign editor](docs/manual/images/campaign-editor.jpg)

A campaign sets:

- **Difficulty:** players choose it at the start (and maybe before each episode), or everyone gets the one you set;
- **What the player keeps:** health and armour, weapons and ammunition, from map to map and from episode to episode;
- **Screens:** each episode's title card, the score after each map, and what comes next;
- **Pictures and music:** the title screen picture and music, music between maps, and the opening and ending stories.

The ▶ button beside an episode or campaign plays it from its title screen.

![The title screen](docs/manual/images/title-screen.jpg)

![An episode's title card](docs/manual/images/episode-card.jpg)

In exported games the progress is saved: the title screen offers **Continue** from the last map reached.

---

## 14. Phone controls

Exported games can be played on phones and tablets with on-screen controls: a stick to move, the right side to look, and buttons to shoot, jump, use, reload, change weapon and pause.

**Game settings → Phone controls** decides:

- when they show: **on touch screens** (phones and tablets; not computers with a mouse), **always**, or **never**;
- whether players can turn them on or off and move them themselves;
- their starting layout: **Arrange the controls…**

![Phone controls settings](docs/manual/images/phone-settings.jpg)

![Arranging the controls](docs/manual/images/phone-layout.jpg)

Drag each control to where thumbs rest. On the right: size, how see-through they are, look speed, how far the stick needs to go, the dead zone, left-handed (stick on the right), shooting automatically at enemies under the crosshair, aim help, and vibration.

![Playing on a phone](docs/manual/images/phone-game.jpg)

Players can change all of this in the game's **Options** (title screen or pause menu), if you allow it.

---

## 15. Exporting your game

Press **Export** in the top bar.

![The Export window](docs/manual/images/export.jpg)

1. **What the game plays:** every map in order, a campaign, an episode, or one map.
2. **The system:** web page, Windows, macOS, Linux or Android.
3. **Game title, version, made by, icon** (one of your pictures) and a **description** for the title screen. **Start full screen** for desktop versions.
4. **Checks** lists anything that stops the export (in red) or that you may want to fix (in yellow).
5. **Export** saves the file to your downloads.

**Play it as players will** runs the game from its title screen first.

| System | You get | How players run it |
| --- | --- | --- |
| **Web page** | `Game.html` | Double-click it. Works offline in any modern browser, on computers and phones. You can also put it on a website. |
| **Windows** | `Game.exe` | Double-click it. It opens the game in its own window (using Microsoft Edge, which every Windows 10 and 11 has). Saves are kept. |
| **macOS** | `Game (Mac).zip` | Unzip; open the app. A READ ME inside explains the first launch and how to make a DMG. |
| **Linux** | `Game.sh` | Run it; it installs the game for that user with a menu entry and opens it in Chromium, Chrome, Brave or Edge (or the default browser). |
| **Android** | `Game (Android Studio project).zip` | Open it in Android Studio (free) and build the APK there. A READ ME inside lists the steps, including signing for the Play Store. |

![Android export settings](docs/manual/images/export-android.jpg)

Good to know:

- **Windows** may say "Windows protected your PC" because the program is not signed (signing needs a paid certificate). Players choose **More info → Run anyway**. On some PCs, Smart App Control blocks unsigned programs completely; share the web page too, for them.
- **macOS:** the first time, players right-click the app and choose **Open** (on macOS 15 and later: System Settings → Privacy & Security → **Open Anyway**). The READ ME explains it.
- **Android:** the app id (like `com.yourname.yourgame`) can never change once the game is on a store. Raise the version number by one for every update.
- Every exported game contains the whole project, so it can always be opened again as a project (see below). If you share a game, people can open it in Simple FPS Maker too.

---

## 16. Importing

**Open a game or backup as a project:** on the home screen, **Import project**, and choose a `.sfm` backup or any exported game (`.html`, `.exe`, `.sh`, Mac `.zip`, Android `.zip`). If the project is already there, you choose between a copy and replacing it.

**Bring parts into the open project:** in the Maps tab (**Bring in maps from another project…**) or the Episodes & campaigns tab, choose a backup or an exported game, then tick the maps, episodes, story sequences and documents you want.

![Bringing in parts of another project](docs/manual/images/import-parts.jpg)

- What they use comes with them: an episode brings its maps; a map brings its story, pictures and sounds.
- Nothing in your project is replaced. Things with the same name get a number.
- One **Ctrl+Z** takes it all back out.

---

## 17. Keyboard shortcuts

**Editor**

| Keys | Does |
| --- | --- |
| V M R H S D W B F C G E P O I | Map tools (see [Building a map](#3-building-a-map)) |
| Ctrl+S | Save |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+A | Select the whole floor |
| Delete | Clear what is selected |
| Esc | Clear the selection; cancel picking on the map |
| F5 | Play |
| Space + drag, middle mouse drag, arrow keys | Move around the map (or use the scroll bars or the Grab tool) |
| Mouse wheel | Zoom |
| + / − / 0 | Zoom in / zoom out / fit the map |
| Shift+G / Shift+H / Shift+C | Show the grid / heights / ceilings |
| Shift+Page Up / Page Down | Show the floor above / below |
| Page Up / Page Down | Move what is selected up or down a floor |
| [ and ] | Smaller / bigger brush |

**Game**

| Keys | Does |
| --- | --- |
| W A S D, mouse | Move, look |
| Click | Shoot |
| Space | Jump (or shoot, in the alternative layout; V jumps) |
| E | Use: doors, switches, notes, computers, artifacts |
| R / T / 1-6 | Reload / next weapon / choose a weapon |
| J | Journal |
| Esc, P | Pause |

---

## 18. Tips and troubleshooting

- **The game won't start:** look at Problems. A map needs a player start, and the start must have room to stand.
- **"An area cannot be reached":** connect it with a corridor, a door or stairs. Windows don't count as connections, on purpose.
- **A wall sign or wall computer won't place:** they go on open floor right beside a wall; the arrow in Properties shows which wall.
- **A hidden enemy never appears:** make an event with **Show a hidden object** and pick it.
- **The story text isn't read aloud:** the device has no voice for it, or the browser blocks speech; recordings always work.
- **Exported game is big:** pictures and sounds make most of the size. Use the Asset Library to remove ones you don't use.
- **Back up** before big changes: **Backup** in the top bar.

---

*Simple FPS Maker is open source under the MIT licence. All built-in textures, sprites, sounds and icons are original and made for this project.*
