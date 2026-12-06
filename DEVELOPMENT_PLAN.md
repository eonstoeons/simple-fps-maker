# Development plan

The master specification is version 3 ([docs/MASTER_SPEC.md](docs/MASTER_SPEC.md)), sent
by the owner on 2026-12-05. It has twelve phases (section 28). This file says how each
one will be built here. On 2026-12-06 the owner dropped the AI tool (Phase 7), asked for
classic shooter features in its place, and added online play as a later phase (13), which
was then asked for early and built in 0.8.0. It changes only when the plan changes. Day-to-day status goes in
[PROGRESS.md](PROGRESS.md).

The first plan (spec v1, seven phases) is kept in `docs/spec-history/`. Its Phase 1
was built before v3 arrived. That work carries over into the phases below.

**Working rules from the owner**:
- One round at a time. The owner reviews the working app, and the next round starts only
  when they say so.
- Top priority: **the map editor and the game work together beautifully**. What you
  draw is exactly what you play.
- Exports: build and test HTML first, then set up desktop packaging.

## Status at a glance

| Phase | What it covers | Status |
| --- | --- | --- |
| 1 | Foundation: projects, saving, undo, data model, 64-floor architecture, responsive shell | Done (Phase 1 of the first plan, plus floors and the phone layout) |
| 2 | Rendering and vertical engine | Prototype done: walls, floors, ceilings, textures, movement, collision, doors, sprites, light, floors, stairs, the weapon in hand, muzzle-flash light |
| 3 | Desktop and mobile editor | Desktop done. Phone layout and touch drawing done; needs testing on real devices |
| 4 | Assets and importing | Done in 0.5.0: pixel art maker, pictures as pixel art, sounds and recording, music, sprite sheets, looks, adjusted textures, favourites and collections, copying between projects |
| 5 | Gameplay | Done for review: six weapons, four enemies with AI, ammunition, health, armor, keys and locked doors, switches and buttons, level exit and next map, four difficulty levels, game settings without code |
| 6 | Storytelling and events | Done for review (0.6.0): signs, documents, computers, artifacts, story sequences with narration and the device's voice, events, cutscenes, map openings and endings, journal |
| 7 | Classic features (replaces AI editing, dropped by the owner) | Done for review (0.7.0): lifts, secret areas, the automap, floors that hurt, exploding barrels, teleporters, copy and paste, twelve power-ups with settings, light effects, quick save, a boss. `window.sfm` version 5 and a guide so coding agents can build maps |
| 8 | Episodes and campaigns | Done for review (0.6.0): episodes, campaigns, title screen, difficulty choice, title cards, what is kept, score screens, Continue |
| 9 | Touchscreen game controls | Done for review (0.6.0): layout editor for the creator and the player, size, see-through, sensitivity, dead zone, left-handed, aim help, auto-fire, vibration. Needs testing on real phones |
| 10 | Exports: HTML, Windows, macOS, Linux, Android | Done for review (0.6.0): HTML, Windows .exe, Mac app zip, Linux .sh, Android Studio project; import of every one. APK export built in 0.8.0 (a shell app built on GitHub, signed in the browser; see EXPORT_GUIDE.md E) |
| 11 | Demonstration level | Not started |
| 12 | Final Alpha checks | Not started |
| 13 | Online play with a share code | Done for review (0.8.0), asked for early by the owner: Advanced mode with deathmatch, team deathmatch, co-op (campaign or one mission) and horde, bots, online games for up to 8 players with invite and reply codes and no server; the host's copy is sent to players with another version |

## Phase 1: Foundation

Project creation and saving, crash recovery, backups, undo and redo, the data model,
**maps of up to 64 floors**, and a shell that works on computers and phones.
Built: Phase 1 of the first plan, the floors model and the small-screen layout.

## Phase 2: Rendering and vertical engine

- WebGL 2 renderer working from a **space model** (ARCHITECTURE.md): rooms above rooms,
  stairs between floors, holes, balconies, open sky.
- Three visual styles: Authentic DOS Era, Enhanced 90s, High-Resolution Retro.
- Movement and collision with the same rules as the editor's reachability check.
- Doors, sprites, lighting, fog, sky, rain.
- Proof of 64 floors: a 64-floor tower is checked, climbed and timed in the tests.

Still to do here: sprites with transparency sorting for many objects, per-cell light in
the game (coloured light), animated textures, and splitting very big maps into chunks.

## Phase 3: Desktop and mobile editor

Desktop editor (done in the first plan's Phase 1). Phone and tablet layout: library and
properties slide over the map, one-finger drawing, two-finger pinch and pan,
press-and-hold menu (done). Still to do: testing on real phones and tablets, larger touch
targets for precise work, a phone-friendly way to type names, and drag-and-drop of
textures by touch.

## Phase 4: Assets and importing (done in 0.5.0)

Bigger built-in library (all original). Importing images (PNG, JPEG, WebP, GIF), sound
(WAV, MP3, OGG) and sprite sheets, with size and format checks. Texture adjustments
(tint, brightness, scale). Assets are stored inside the project and its backup file.

Built (0.5.0): 65 built-in textures (45 new) and 19 built-in props, all made in code;
search in every library tab, favourites and named collections kept across projects; copying pictures and
sounds from another project; dropping files on the library; checked picture imports;
sound import and microphone recording, map music and replacing any game sound; sprite
sheets (frame size, frame choice and order, named animations with speed and looping, live
preview, checks) used for animated decorations and as the look of enemies, weapons in hand
and pickups; adjusted textures (brightness, contrast, saturation, tint, turn, flip,
shift, and 1/2, 1, 2 or 4 cells per repeat). Also four skies (sunny, cloudy, dusk,
night) that light every place open to the sky.

Not here: character artwork belongs with storytelling (Phase 6); exporting imported
assets inside games comes with exports (Phase 10).

Built early (0.4.0, the owner asked for it): a simple **pixel art maker**. It makes 16, 32
or 64 pixel textures and sprites with pencil, eraser, fill, colour picker, line,
rectangle, mirror drawing, flips and undo. It can import any picture and turn it into pixel
art (size and number of colours), and it downloads PNG files at real size or 8 times bigger.
Textures paint walls, floors and ceilings; sprites become decorations. The full "sprite
drawing and animation studio" in spec section 27 stays on the future roadmap.

## Phase 5: Gameplay

Six weapons, four enemy types with simple AI, health, armor, ammunition, pickups, keys and
locked doors, switches, interactions, an exit, the game HUD, and difficulty settings.
Every difficulty level is tested.

Built (0.3.0): the six weapons with original art and sounds, health packs and armor,
damage with armor, death and restart, jumping (with a creator switch), two keyboard layouts.

Built (0.4.0): soldier, zombie, fire demon and skitter (our own monster) with original art,
animations, sounds and AI; ammunition (bullets, shells, rockets) shared by weapons; keys and
locked doors; switches and buttons linked to doors on the map; doors that open only with a
switch; the level exit and the "map complete" screen leading to the next map; Easy, Medium,
Hard and Insane with every multiplier the spec lists; Game settings for difficulty,
weapons, enemies and starting ammo; per-enemy numbers, ambush, and "appears on"
difficulty boxes for every object. Every difficulty is tested.

Not yet: explosive barrels and other interactive props (Phase 6 events may cover them),
and a difficulty choice on the start screen of an exported game (Phase 10: the setting
is stored now).

## Phase 6: Storytelling and events

Signs, journals, documents, artifacts, computer terminals, picture story sequences,
optional narration, simple cutscenes, and an event system ("when the player does X,
then Y"), all set up with forms rather than code.

## Phase 7: Classic features (in place of AI editing)

The owner dropped the built-in AI tool on 2026-12-06 and asked for these instead,
built in 0.7.0:

1. Lifts (with switches, touch or E, wait time and speed).
2. Secret areas, counted on the score screen.
3. An in-game map (Tab), and a computer map power-up that shows it all.
4. Floors that hurt: slime, acid, lava, with a hazard suit.
5. Exploding barrels that set each other off.
6. Teleporters with destinations, across floors.
7. Copy and paste parts of a map (Ctrl+C, Ctrl+X, Ctrl+V).
8. Twelve power-ups, each with its own settings in Game settings.
9. Flickering, pulsing, strobing and fire light; quick save and load (F5, F9); a boss
   enemy and boss bars for any enemy.

`window.sfm` keeps growing so that scripts and outside coding agents (such as Codex)
can build maps: see docs/MAP_SCRIPTING.md.

## Phase 8: Episodes and campaigns

Episodes (ordered maps with names), campaigns (ordered episodes), transitions between
maps, difficulty per campaign, and what the player keeps between maps (health, weapons,
ammunition). Tested with a complete multi-episode campaign.

## Phase 9: Touchscreen game controls

Builds on the prototype's stick, look area, use and pause buttons. Fire, jump, reload
and weapon switching are built, and in 0.6.0 the layout editor, left-handed mode, sensitivity,
aim help, auto-fire and vibration. Still to do: testing in exported games on real phones.

## Phase 10: Exports

In the owner's order: standalone HTML first (built and checked), then the desktop
pipeline, then Android APK. Campaign exports and export checks. See EXPORT_GUIDE.md.

Built in 0.6.0 without any build machine: an exported game is the app itself with the
project inside, and the desktop versions wrap that page with a small launcher (Windows),
an app bundle (macOS) or a self-extracting script (Linux). Android is an Android Studio
project, because building an APK needs a JDK and the Android SDK.

**APK export (asked for on 2026-12-06, built in 0.8.0).** A small shell APK is built once
on GitHub's build machines (the owner chose that over installing Java and the Android SDK on
this PC) and shipped inside the app; each export puts the game in it and signs it in the
browser, so creators need no tools. Checked on GitHub with apksigner, aapt2, zipalign and an
Android 14 emulator; not yet on a real phone.

## Phase 11: Demonstration level

An abandoned hospital built in this editor with this project's own art: several
floors, stairs, textures, weapons, enemies, story items, narration, events,
difficulty, and an episode, all with this project's own art.

## Phase 12: Final Alpha checks

Usability, bugs, speed, desktop and phone editing, touch gameplay, scripted map building,
moving projects between devices, exports, documentation, a known-bugs list, and a
check of every Alpha requirement.

## Phase 13: Online play with a share code (built in 0.8.0)

Asked for by the owner on 2026-12-06; built in 0.8.0 together with bots, deathmatch, team
deathmatch, co-op and horde, all behind Advanced mode. See ARCHITECTURE.md, "Multiplayer
and online play", and MANUAL.md chapter 20. The original note:
Two people play together by swapping codes (a lobby share code), with no Cloudflare
and no game server. It should work when both have the same game, even with different
versions of the same map: the host's map is used and sent to the guest when the two
differ. Honest limits to check first: across the internet, browsers usually need a
public address lookup (STUN), and some networks need a relay server.
