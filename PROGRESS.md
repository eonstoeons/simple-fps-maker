# Progress

Status of each phase against [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md). Newest first.

## Gameplay first: the Campaign Generator writes no story. Built

Date: 2026-12-11. On the feature branch.

The owner asked for the Campaign Generator to generate the gameplay first and let users create the story: a whole
campaign of any length in one go, with no automatic story (no storyline, cutscenes, dialogue, people, notes, lore,
story objectives or intro and ending cards), every customization kept, the story tools in the editor kept, and no
claim of success when a map failed.

### What was there already (kept)

- Every choice of the window except the three story ones: presets, genres, horror kind, outbreak start, length (1 to
  100), size, difficulty, enemy density, power-ups, checkpoints and respawn, Fighting, Exploring, Horror, seed, the
  description box, the plan with lock and new version per map and per episode, Build episode N only.
- Fail-closed building (a map that cannot be finished after four tries stops the build; nothing is added).
- The story tools (cutscenes, dialogue, speakers, documents, events, objectives) for the creator's own story.
- The Storytelling Director itself (the library default when a caller does not ask for gameplay only).
- Plans saved before: they open; building them again makes their maps gameplay only.

### What changed

- `campaigngen/gameplay.ts` (new): a gameplay-only planner (episodes, map kinds never twice in a row, boss fights
  at episode ends and the last map, rising threat) and empty mission stories. `CampaignSettings.gameplayOnly`.
- `build.ts`: gameplay-only builds write no story, place no notes or landmarks, add no chapter, intro or ending cards
  and no narrator; weapons grow stronger over 3 or more maps; a revisited place gets its own layout.
- Map generator: `notes: false` places no notes (scene props instead); absent, maps are made exactly as before.
- Window: Narrator, Story and Documents controls removed; Generate N maps (one step) beside Plan first; the plan shows
  Maps (World and people, Checks and the dates removed); a note says to add your own story afterwards.
- Game pack: its campaign is gameplay only; the Story checkbox is replaced by a note (`campaign.story` still read).
- Description check: story requests on a gameplay-only campaign are "not done", never "done" (GP-1).

## Describe exactly what you want; weapons that fit the era; four old bugs. Built

Date: 2026-12-10. On the feature branch.

The owner asked for natural-language instructions in the Campaign Generator and the Full Game Generator (offline, no
pretending to be an LLM; controls only, text only or both; explicit numbers beat defaults, the owner's own choices are
kept, clashes are said, nothing is silently ignored; a "what I understood" summary; the result checked against the
request), weapons and items that fit the theme's era, and fixes for ARCH-3, ARCH-5, LEN-2 and VOICE-1.

### What was there already (kept)

- Every choice, preset, slider and seed of both windows, the plan tabs, chapter and mission regeneration, building.
- Theme weapons, weapon mixes, supplies by difficulty, enemy density, campaign weapons (WPV).
- Plans and packs saved before read back the same (`brief` and `tune` only exist when a description asked for something).

### What changed

- `src/project/request/` (new): reader, apply, steering, checks, further campaigns. `DescribeParts.tsx` (new): the box,
  What I understood, the report. Both windows use them; the campaign window has a "Your description" tab.
- Story planner: an optional steer (culprit, reveal, chapters, named people, the player). World: the stated setting
  is the first place; a modern setting picks a modern era.
- Map generator: enemies to avoid or prefer, weapons by era (`eraArms.ts`), a weapon power cap for campaigns whose
  weapons grow stronger; fantasy slings and javelins; scarcer post-apocalyptic ammunition.
- Bugs: VOICE-1 (an intro repeating the last ending when a place's name is four words), LEN-2 (a field around a
  Segmented named its first button with the whole label), ARCH-3 (the test's click spot), ARCH-5 (one stale
  expectation after GEO-4; Erase this cell on a stair now flattens the staircase like the eraser and Del).

### Tests

- New: `request/interpret.test.ts` (22), `request/pack-era.test.ts` (11), `tests/e2e/describe-request.spec.ts` (3).
- Passed: campaigngen 95/95 (VOICE-1 fixed), pack, weapons and supplies suites, generator core and API 123/123,
  stairs unit 37/37, stairs e2e 6/6, campaign-length, game-pack, campaign-gen, view3d-build Play from here,
  gauntlet-editor stairs (ARCH-5).

## Level design: complexity shapes the map, the way to the exit stays clear, floors follow complexity. Built, waiting for the owner's review

Date: 2026-12-09. On the feature branch after the split-screen round.

The owner sent two briefs: level design, navigation, flow and adjustable complexity (a clear main way at every
setting, optional complexity off it, dead ends with a purpose, no needless backtracking), and floors by complexity
(Normal 2-3 floors, Complex 3-4, Very Complex 4-5, Simple at most 2; small maps, the setting and the mode keep it
sensible). Both ask to improve the existing generator, not rebuild it.

### What was there already (kept)

- Complexity 1-5 (Simple, Standard, Layered, Complex, Epic): keys, loops, height levels, shapes, secrets, balconies.
- Layout (Straightforward, Some exploring, Complex): how many keys and how far off the way; Straightforward is the default.
- Pacing curve, designed combat beats, signs, breadcrumbs, checkpoints, the strict playability gate, repairs, the score.
- Storeys: floors above rooms, galleries, buildings up to five floors, capped by size and setting.

### What changed

- route.ts: how far the keys take a player off the way to the exit. generateMap passes over a variation over the
  Layout's limit (Straightforward 30 cells and 1.5x the direct walk, Exploring 60 and 2x, Complex no limit) for the
  next one, as it does for other shortfalls (LVX-1).
- populate.ts: a side room with one way in, or a part of a floor above, that holds nothing gets one small reward at
  its far end, from its own random stream after everything else (LVX-2).
- storeys.ts: a building's height follows the complexity (3: two or three floors, 4: three or four, 5: four or five)
  under the same size and setting caps; complexity 2 now and then gets one room with a floor above on Medium maps and
  bigger; complexity 1 stays on one floor (LVX-3).
- rules.ts hints and MANUAL.md say what each complexity does to floors.

### Measured (324 maps before and after, same codes)

- Keys too far off the way: 7 of 180 default and 4 of 72 Exploring maps before, 0 after. Every map passed its checks
  before and after; scores unchanged.
- Floors (average, complexity 1-5): medium 1.0, 1.25, 1.75, 2.4, 2.7 (before 1.0, 1.0, 1.8, 2.3, 2.3); large 1.0,
  1.3, 2.6, 2.75, 3.25 (before 1.0, 1.0, 3.0, 2.5, 2.8); small at most 3. Indoor, fortress, town and mixed maps at
  complexity 5 mostly four or five; caves, ruins and the wilds mostly one.

### Not done

- A second way between floors (LVX-4): each storey has one flight; the bridges that would join floors are still off.
- Floors above are optional only (keys and exit stay on the ground floor), by design for a clear main way.

### Tests

- New: src/project/generator/complexity-design.test.ts 8/8 (90 maps over complexity 1-5, three sizes and themes; the
  roundabout maps from before; rewards in dead ends and floors above; floors by complexity; the same map again; save
  and load with every floor; the bot plays a map of each complexity and a four-floor one to the exit).
- Generator, storeys, checkpoints, playability and devqa unit tests (174 files): 513 passed, 167 skipped (measurement
  runs), 22 failed: 21 in devqa-adv-maps (the same 21 fail on e281366: pre-existing), 1 generator.test timeout under
  load (passes alone, 3.1 s new and old: LVX-7).
- Browser: generator, campaign generation, Endless, places, Keep and play, Generate screen, accessibility: 22 of 23
  (genfix-keep-play needed its stale health numbers fixed, LVX-5; pbs-mode fails the same on e281366, LVX-6).

### Also fixed this round (owner reports)

- The Generate window opens at the top on the theme (it scrolled to the settings on a short screen): GENTOP-1.
- Move up and Move down in the Maps panel move a map past the one shown next to it in its own section (an imported
  map seemed not to move): MOVE-1. Maps-list browser tests 30/30.

## Controllers: "Controller detected" and split-screen for up to 4 players (v1.1 alpha). Built, waiting for the owner's review

Date: 2026-12-09. On the feature branch after the v1.1 alpha checkpoint.

The owner asked: when a controller is plugged in, a box that pauses (except online) and asks whether to play
split-screen multiplayer or on your own; up to 4 players split-screen (co-op or versus), player 1 on the keyboard
and mouse and the rest on controllers, for editing maps as well as playing games and tests, with controls for
everything this needs.

### What works

- **"Controller detected"** (padPrompt.ts, ControllerPrompt.tsx): on the title screen and during any map, once per
  controller while the page is open. **A** on my own, **X** split-screen, **B**/Esc not now, **Back** "Don't ask
  again" (kept on this computer), D-pad shows the controller buttons. The game waits while it asks, except online,
  where the game goes on and split-screen is not offered.
- **Split-screen** (SplitScreen.tsx): a setup screen with four seats. Controllers join with A, leave with B, pick a
  colour with the D-pad; Y changes the mode, X the map, Start starts. Co-op on any map; deathmatch, team and horde on
  maps made for them, with bots. Two players side by side or one above the other; three: player 1 on top; four: a
  quarter each. Each player has their own view and HUD and their own controller; the keyboard and mouse are player
  1's; notes, computers and dialogues open for the player who used them.
- **In the editor** (builder PADB, src/editor/coop/): the box offers A build with this controller (the 3D view,
  flying with the stick, RT uses the tool, LT erases, A picks up, View undoes, Start the controller menu), X build
  together, Y play this map split-screen. **Build together** splits the 3D view for 2 to 4 people (keyboard and mouse
  plus controllers), all building the same map at once with one shared undo; View + X plays the map together and
  building goes on after.
- It runs the same game as online play, joined inside the page (splitLobby.ts), so co-op campaigns, revive, late join,
  bots and every mode work as they do online.
- **Pause:** Start on any controller (or Esc) pauses everyone, in one menu: Resume, the players (each can leave),
  the controller buttons, change the game or map, leave. **Joining later:** Start on a controller not playing.
  **End of a map:** one shared menu (next map, play again, change, leave).
- Getting there: the title screen's **Split-screen** button, the box's X (playtests play the map being tested), and
  `sfm.play.splitScreen()` / `sfm.play.split()` (API reference and help updated).
- Manual: "Controller detected" under Controllers, and a new "Split-screen" part in section 20.

### Fixed on the way

- SPLIT-1 (pre-existing, online too): with 3+ players on a map with one start, guests' games placed everyone
  differently from the host's, and a guest could start inside another player. Fixed in Game.pickStart.
- SPLIT-2 (mine, before shipping): Start pressed to start or join split-screen paused everyone at once.

### Tests

- New: split.test.ts (7), match-start-agree.test.ts (6), editor/coop/padBuild.test.ts (18), pad-build.spec.ts (4), split-screen.spec.ts (5 browser tests with stand-in
  controllers: the box pauses and resumes, Don't ask again, online, split from the box with 3 players and each
  controller moving only its own player, the shared pause, joining a running game, the title screen).

### Honest limits

- Each extra player is another game running in the page: slower computers run fewer players more smoothly.
- Not yet checked in an exported game file (it is part of the same game screens).

## Hands, arrows, floors that hurt, the asset catalog, and easier for beginners and AI (0.10, fourth part). Built, waiting for the owner's review

Date: 2026-12-06. On `main` after 0.9.0 (commits ff291b4, e16fd93, 666af4b and after).

The owner sent the master asset catalog and specification (realistic first-person hands,
every weapon and creature, a staged asset library, then a UI/UX, beginner and AI-workflow
overhaul with test scenarios), and asked: arrows that fly straight, hand skin tones for
every kind of player character, and lava and hazard floors that really hurt.

### What works

- **Arrows and bolts** fly point first along their path (they were drawn side-on).
- **Floors that hurt:** a lava, acid or slime *texture* now hurts by itself (before, only a
  hazard set on the cell did). Enemies get hurt too (Game settings → Power-ups → "Enemies
  get hurt too"). `setHazard(null)` on a lava floor makes it harmless.
- **Hands** (Game settings → Hands): 25 skins (9 human tones, 5 machine finishes, 11
  creatures), own colour with a skin/metal/glossy finish, 8 gloves, 10 sleeves, size,
  across/down position, sway, left-handed. `sfm.setHands`. All 28 weapons (174 pictures)
  were re-rendered from the Blender models with realistic hands (fingers, nails,
  knuckles, a sleeve cuff), each weapon held its own way, and the hand pixels take the
  chosen colour in the game and in exports. 30 new reload pictures: pistol, shotgun,
  rifle, SMG, rocket launcher, magnum, double barrel, grenade launcher (3 each), minigun,
  sniper, plasma (2 each).
- **Asset catalog:** `npm run catalog` writes docs/ASSET_CATALOG.md from
  docs/catalog/catalog.json: 3,119 entries with honest statuses (352 in the game, the rest
  planned, 23 blocked and why).
- **Start screen:** six ready-to-play games (Horror hospital, Classic demon base, Military
  bunker, Sci-fi station, Fantasy keep, Survival outpost), each three rooms with a red-key
  door, enemies, weapons, an exit and matching sky, light, flashlight and hands. One click
  on the home screen, or in New project. A "Make it with AI" card explains the AI way and
  copies a prompt (the app calls no AI).
- **Building:** Room tool **Style** with 17 furnished rooms (office, lab, ward, morgue,
  storage, security, warehouse, bunker, armory, server, engine, cave, hall, cabin, cell
  block, yard, corridor); furniture keeps out of doorways. Stairs dragged into a room at
  another height meet it.
- **Editor:** Ctrl+K finds a command by what you type; ? shows the keys. Settings → Show:
  **Just the basics** hides rarely needed tabs. Weak / Normal / Strong for every enemy and
  weapon. Search matches every word, with synonyms, in every tab. **Fix it** buttons on
  problems; new story checks. Labels on the left rail; "My files". The floor strip sits
  beside the map. A new map opens with room to draw; Fit, then the whole map. Placed
  objects are selected and documents open to write in. Silent failures now say why. The
  Door tool gives an existing door a key. A dropped floor texture paints one room. Back
  to the editor sits under Resume in the pause menu. Messages sit at the top and don't
  stack. Export warns about a last map with no exit and shows the game's size. The
  bottom panel shrinks when there is little to show.
- **AI path (sfm API version 12):** clear errors with "did you mean"; `lastError()`;
  `help()`; `batch()` (one undo step, listed in Activity in plain words with Show);
  `changes()`; `fixProblem()`; **`buildLevel(plan)`** (a whole map from rooms, links,
  locked doors, objects, start and exit); `addRoomPreset()`; no settings leaking between
  scripts and the editor; `npm run sfm` runs a script file; docs/AI_GUIDE.md.
- **Sounds:** the stalker, heavy gunner, hellhound and bloater now growl now and then.
- **Music made in the app** (src/music, all code, nothing recorded): 38 built-in tunes in 9
  styles (horror, industrial, action, military, sci-fi, retro, fantasy, survival, menu) and
  10 moods, or a new tune from a mood, a style and an energy; "another like this" makes
  variations. A tune is a few hundred bytes in the project, with no sound file. In the game
  it has three layers in step (calm, tension, fight) that crossfade as the action changes:
  tension when enemies are awake, the fight layer when one is close, a boss is up or the
  player is hurt, and back down a step after 6 quiet seconds. Stings in the tune's own key
  mark a secret, a key, a boss, the exit and death. Title screens, campaign cards and story
  sequences play tunes too, and exported games make them in the page. The Music window
  (Atmosphere → Music…, My files → Make music, Ctrl+K) lists and plays them.
  `sfm.musicLibrary()`, `makeMusic()`, `musicVariation()`, `setMapMusic()`,
  `setTitleMusic()`, `sounds()`, `musicStyles()`.
- **Workflow checks:** the specification's eight scenarios (a beginner's first game, a
  hand-built level, an AI helper's file, AI and hand edits together, finding assets, a
  story, recovering after a crash, an exported game played to the end) are browser tests
  (tests/e2e/scenarios.spec.ts). They found and fixed: Import now opens the project; a wall
  computer clicked onto a wall goes in front of it; library pictures show big on hover.

### Tests

Unit tests 377; browser tests 137 passed + 8 skipped (manual pictures) at the last full
run. New: genres, build-level, ux-shell, ux-map, ux-library, api-errors, hands, scenarios,
music-game, music-editor, and the music engine's own tests (src/music).

### Not done yet, or limits

- Music: no singing or speech. Horror, industrial, sci-fi and retro sound best; action
  rock and metal are the weakest (synth guitars). Tunes are 22 to 60 second loops, so a
  long map hears the same loop many times. A tune takes about a second to make when a map
  starts (the map plays at once; the music joins). Nobody has listened to all 38 with
  human ears yet.
- Weak hand pictures: the two minigun reload frames look much alike; crossbow reload
  fists are blocky at game size; the grenade launcher reload is subtle.
- Hands are one look for all weapons; grips are part of each weapon's picture, so
  one- or two-handed holds and hiding one hand can't be switched.
- Textures, Floors and Ceilings tabs were not merged (it would break saved layouts).

## Water (0.10, third part). Built, waiting for the owner's review

Date: 2026-12-06. On `main` after 0.9.0, inside the app (the source is here).

The owner asked for water areas painted like floors that hurt, shallow (wading) and deep
(swimming, breath, drowning), an animated see-through surface in four colours, an
underwater view (tint, fog, wobble, muffled sound, bubbles, slower movement and
projectiles), currents, splash and bubble effects and sounds, enemies that swim or keep
out, things that float or sink, water that hurts, `sfm.setWater` documented, and a real
browser test with a shallow channel, a deep pool with an underwater passage and an acid
pool.

### What works

- **Editor:** select floors → **Water** in the Properties panel: Dry / Shallow / Deep,
  depth, colour (clear, murky, sewer, blood), hurts (slime, acid, lava), current (a
  direction and speed), bodies and items float or sink. Painting water digs the floor
  down so the top stays level with where the floor was; Dry fills it back in. Undoable.
  The map shows water with wave marks and current arrows.
- **Map checker:** swimming up and climbing out counts, so a pool is not a trap and a
  place reached only by swimming (an underwater passage) counts as reachable.
- **Wading:** slower the deeper it is, splashy steps, ripples; hauling out of a channel
  deeper than a step works.
- **Swimming:** Space/V up, C down (controller A and R3; phones tap Jump), or look up or
  down while moving; float at the top; climb out at an edge or leap with Jump. A breath
  meter (12 seconds) shows under water; then drowning hurts every second; coming up
  gasps and refills it.
- **Under water:** the view is tinted by the water's colour, foggy, and wobbles; all game
  sound is muffled; bubbles rise; rockets and fireballs slow down.
- **Surface:** a retro pixel water picture made in code (no outside art), scrolling in two
  layers, see-through by colour, with a gentle wave.
- **Currents** push the player; **hurting water** uses the hazard system (the hazard suit
  protects). Water works with lighting, light effects, secrets and events as any floor.
- **Sounds** made in code: into and out of water, wading, swimming, bubbles, a gasp,
  drowning.
- **Enemies:** Hellhounds, Stalkers and Bloaters swim after the player; the others wade but
  stay out of deep water. Items and bodies float on deep water unless it is set to sink.
- **Scripting:** `setWater`, `getWater`, `play.simulate({ rise })`, `play.state().water`
  (API version 10) in [docs/SFM_API.md](docs/SFM_API.md); manual section 22; a worked
  example: `npm run map:water` (tools/water-demo.mjs).
- Fixed on the way: a ceiling lower than the room beside it no longer leaves a gap of sky
  above it.

### Tested

- Unit tests: saving, loading and repairing water; editor patches; where swimmers can go
  (out of a pool, out of a channel, through a passage); swimming limits.
- Browser (`tests/e2e/water.spec.ts`), on a map with a shallow murky channel with a
  current, a deep pool with an underwater passage to a second pool, and an acid pool:
  wading speed and sounds, the current, swimming, the underwater view and muffling, the
  breath meter, drowning, the gasp, the passage, climbing out, floating and sunk items,
  acid; a Hellhound swims after the player while a zombie stays out; the editor's Water
  controls, undo and draining.

### Known limits

- Bodies float only in how they are drawn.
- An enemy that cannot swim may wait at the shore when its way to the player is through
  deep water.
- Water cannot be changed while playing (no event action for it yet).

## Dialogue and narration (0.10, second part). Built, waiting for the owner's review

Date: 2026-12-06. On `main` after 0.9.0, inside the app (the source is here).

The owner asked for dialogue boxes in play and cutscenes (typewriter text, speaker name,
portrait, a retro look, a radio or intercom look), subtitles on by default with sizes, a
voice per line (device voice with voice, pitch and speed per character and a radio
option, or a recording, or none), dialogue trees (lines, choices, branches, conditions,
flags), people to talk to with the use key, triggers (events, cutscene steps, pickups,
areas, map start and end), pausing or playing over the action, an editor in the Story
tab, saving in projects and exports, `window.sfm` commands, and a real browser test.

### What works

- Built on what was there: story events start dialogues (a new action), cutscenes have a
  dialogue step that waits, the device voice code is the one slides already used, and
  the player's Voices switch and volume apply.
- **Story tab:** Dialogues and Speakers lists (all maps). The speaker window (name,
  colour, dialogue box with portrait or radio/intercom, device voice, pitch, speed,
  gritty radio sound, Hear the voice). The dialogue window: lines with a speaker or the
  narrator, choices with where they go, then-next, spoken or not, and under More… a
  recording, a condition, flags and actions. Drag or arrows to reorder; **Play it**
  previews in place. Everything is undoable.
- **Conditions:** a flag on or off, has a key, an enemy is dead. **Flags** carry to the
  next map and into quick saves; restarting a map puts them back as they were when it
  started. New event trigger: **a flag is turned on**; new action: **turn a flag on or
  off**; new trigger: **the player reaches the exit** (the map ends after its dialogue).
- **Person to talk to** (Story objects): a built-in person in 8 colours or an own
  sprite; E talks; they turn to the player; the map checker warns when they have nothing
  to say.
- **In the game:** the box types out (speed: slow, normal, fast, at once); Space, Enter,
  E or a click shows it all, then goes on; 1–6 or W/S + Space answer; Esc skips if
  allowed. Dialogues that pause hold the game; others play over the action and go on
  by themselves. **Subtitles** (on), **text size** and **text speed** are in the pause
  menu and remembered.
- **Scripting:** `addSpeaker`, `addDialogue`, `addLine`, `setLine`, `addChoice`,
  `triggerDialogue`, `play.dialogue/talk/dialogueNext/choose/said/voices` (API version
  9), in [docs/SFM_API.md](docs/SFM_API.md). Manual section 21. A worked example:
  `npm run map:dialogue` (tools/dialogue-demo.mjs).
- The map checker counts a switch-only door that an event opens as openable.
- Online co-op: dialogues never stop the game; the host's game sends every line to the
  other players (read-only, read aloud on their computers too) and the host answers
  choices. Tested with two browsers in `multiplayer.spec.ts`.

### Tested

- Unit tests: lines, branches, conditions, flags, loops that never end, saving and
  loading, repairing broken data, the game's queue of dialogues.
- Browser (`tests/e2e/dialogue.spec.ts`): a scene written by script (an intercom voice,
  two lines, one choice, two branches) started by walking into an area; the text, the
  voice's pitch, speed and radio setting, subtitles off and text size, both branches and
  their flags, a flag starting another event; a person talked to with E, over the
  action, with a line skipped by its condition; the editor (speaker, lines, a choice,
  reorder, preview, undo).

### Known limits

- Browsers don't let a page filter the device voice. The radio sound for it is static
  and squelch clicks around the voice; recordings get a real radio filter.
- Device voices differ between computers and phones, and some Android web views have
  none. Then the words still show (also with subtitles off).
- The built-in person is the multiplayer fighter figure in a colour; own sprites can
  replace it.

## Animation studio: animated sprites drawn inside the app (0.10, first part). Built, waiting for the owner's review

Date: 2026-12-06. On `main` after 0.9.0; the version number changes when 0.10 is released.

The owner asked for an animated sprite editor inside the app: canvas sizes 16–256 and
custom; pencil, eraser, fill, line, rectangle, ellipse, select and move, picker, mirror,
undo; palettes; at least 3 layers with show/hide and opacity; frames, a timeline, onion
skin, a preview, copying frames; enemy sets (idle, walk, attack, hurt, death) from the
front, side and back with the side mirrored, and an 8-direction choice; weapon sets (idle,
fire, reload) standing on the bottom of the screen; importing pictures and sheets;
exporting a sheet with its data, single frames and a big copy; saving and loading studio
files; a `window.studio` API; the sheet format written down; and a test that draws a
4-frame walk by script, exports and imports it, and sees it walk in a map.

### What works

- **Asset Library → Animation studio…** (also **Animate…** in the pixel art maker, and
  right-click → **Open in the Animation studio…** on a sprite). Pick object, enemy or
  weapon, a size (16, 32, 64, 128, 256 or typed, 4–512) and, for enemies, the views
  (front; front, side and back; 8 directions). The animations are laid out, empty.
- Tools: pencil, eraser, fill, line, rectangle, ellipse (outline or filled), select and
  move, colour picker, mirror drawing, four brush sizes, onion skin, grid, zoom, undo and
  redo (60 steps). Keys: B E G L R O V I, Ctrl+Z / Ctrl+Y, `,` `.` frames, Space play.
- Six palettes plus your own colours. Layers (3 to start, up to 16): show/hide, opacity,
  add, move, merge, delete.
- Film-strip timeline: animations with their speed and loop, + Animation, add, duplicate,
  move, copy, paste, mirror, clear and delete frames. The preview plays the animation;
  a weapon is previewed at the bottom of a game view.
- Enemies seen from the side use the `-side` animation and are mirrored on the other
  side; back and diagonal views likewise. Weapons get a reload animation, played over the
  reload time.
- Save to the project (layers kept, so it reopens with them) and **Use it for** an enemy,
  weapon or object. Downloads: sheet + JSON, sheet ×8, frames (zip), studio file
  (`.sfmsprite`). Open: studio files, sheets with their JSON, plain pictures. Import a
  picture into a frame as pixel art.
- Animations not drawn yet are left out of the game's sheet, so an enemy whose attack is
  not drawn uses its idle or walk frames instead of vanishing. With no death drawing the
  body disappears when it dies.
- `window.studio` (docs/STUDIO_API.md) and `sfm.addSheet` / `sfm.setLook` (API version 8).
  The sheet format is in docs/SPRITE_SHEETS.md. The manual has an Animation studio
  section with pictures.

### Tested

- Unit tests (`src/studio/doc.test.ts`): drawing, frames and layers, animations following
  moved frames, sheets in and out, leaving empty animations out, kept layers repaired,
  view fallbacks.
- Browser (`tests/e2e/studio.spec.ts`): a 4-frame walk drawn by script, exported, imported
  with `addSheet`, used for the zombie, reopened in the studio with its pixels, and
  walking in a map (3+ different frames while chasing); the window with the mouse (draw,
  line, undo, redo, rectangle, fill, duplicate, animations, layers, the close prompt,
  save, reopen, downloads, importing a sheet with its JSON); side views mirrored for the
  other side and a weapon's reload frames.

### Not done yet / limits

- No pressure or smoothing: it is a pixel editor. Selection moves pixels on one layer.
- Importing a sprite sheet without its JSON guesses square frames; the Import a sprite
  sheet window is still there to set them by hand.



Date: 2026-12-06. Version `0.9.0-alpha.prototype`.

The owner asked for: a flashlight that F turns on and off when the game has one; everything
in the Expanded Asset Library Specification that this round covers (its first-priority
assets, the flashlight system, optional aiming down the sights with a sniper scope,
controllers when one is connected, library packs and tags, search, favourites and recently
used); and a complete bow and crossbow system (7 bows, 8 crossbows, arrows and bolts only,
hold to draw, every number adjustable, reloads, a repeating crossbow, piercing, picking
arrows up again, scopes, editor settings, saving and exporting, tests).

### What works

- **Bows** (key 9; press again for the next): Shortbow, Longbow, Recurve, Compound, Hunting,
  Fantasy and Improvised bow. Hold fire to draw, let go to shoot. A longer draw shoots
  harder, faster and straighter; a bar under the crosshair shows it; a full draw trembles a
  little. The next arrow is nocked by itself.
- **Crossbows** (key 0): Crossbow, Heavy, Repeating (8 bolts before loading), Compact,
  Medieval, Hunting (with a scope), Fantasy and Improvised crossbow. Fire, then a wind and
  load, with its own sound.
- **Arrows and bolts** fly and fall (not instant), stop at walls, go through enemies on the
  weapons that pierce, do more damage on the head (shown as "Head shot!"), sometimes land a
  critical hit, and often drop where they land so they can be picked up again.
- **Every number can be changed** (Game settings → Weapons → Arrows… / Bolts…): damage, rate,
  magazine, reload, range, draw time, how strong a quick shot is (100 = fixed damage), speed,
  drop, wander, head-shot and critical damage, piercing, recovery. A draw time of 0 makes a
  bow shoot the moment fire is pressed.
- **Seven more guns:** Fire axe, Magnum revolver, Double-barrel shotgun, Submachine gun,
  Grenade launcher (grenades bounce and go off after two seconds, or on an enemy), Sniper
  rifle (4× scope) and Plasma rifle (glowing bolts). 28 weapons in all; number keys 1–9 and
  0 pick a group and pressing again picks the next in it.
- **Four more enemies:** Stalker (keeps away, fires energy bolts), Heavy gunner (bursts),
  Hellhound (fast, pounces), Bloater (bursts when it dies and hurts everything close,
  enemies too). They also come in horde mode.
- **Flashlight:** F, a phone button, or D-pad up. On in every game unless the creator turns
  it off. Presets and every look setting; the battery never runs out unless the creator
  wants it to; batteries and recharge stations.
- **Aiming down the sights:** on for new games (hold the right mouse button or Q); every
  ranged weapon aims, the minigun too (Hip-fire only turns it off; old saves keep their
  choice). Zoom, steadier shots, slower walking. Each weapon has its own sight or scope; a
  scope hides the weapon and Shift holds the breath. Right mouse, Q, LT, or a phone button.
  The alternative keyboard layout looks with the arrow keys (keyboard-only play).
- **Max ammo box:** one pickup fills every kind of ammunition and reloads every weapon.
- **Controllers:** work as soon as one is connected, alongside keyboard, mouse and touch;
  the hints switch to controller buttons; settings in the pause menu; rumble when hurt.
- **New things to place:** health vial, medkit, helmet, battery, ammo for every weapon,
  recharge and health stations on walls, and 37 new props in Industrial, Military, Sci-fi
  and Horror packs. Lamps, emergency lights, work lights, braziers and the like **light the
  room** in their own colour.
- **Library:** theme pack buttons on the textures and decorations, search by kind ("metal",
  "hospital"), a "Recently used" row, and the weapons in three groups.
- **Pictures for all 15 bows and crossbows** in the hands (idle, drawing, full draw, release
  and aim for bows; idle, firing, two reload pictures, aim and aim-firing for crossbows),
  on the floor as pickups, and for arrows and bolts in flight, stuck where they land, the
  quiver and the bundle of bolts, and splinters when they break.
- Scripts can do all of it (API version 7): see docs/MAP_SCRIPTING.md.

### Tested

- 184 unit tests.
- Browser tests (features09.spec.ts): every new gun hurts; grenades bounce and go off;
  bows draw and release, a full draw beats a quick one, arrows drop, out of arrows switches
  weapon; fixed damage and no-draw bows; crossbows reload, the heavy bolt goes through two
  targets, the repeater shoots eight, bolts stop at walls and can be picked up, head shots
  do about three times the damage; aiming is off by default and on it zooms and slows; the
  sniper scope; a pretend controller moves, looks, fires and turns on the flashlight, and
  unplugging it stops the player; the flashlight battery, a battery pickup, the recharge and
  health stations; the new enemies attack; the Bloater's burst; the library packs, search
  and recently used; settings kept after saving; a brazier lights a dark room; a project
  with the new things saved, opened again, exported and played as a web page.
- The older tests still pass, with their counts updated for the bigger library.
- Every bow and crossbow was looked at in the game (screenshots of each picture in the
  hands, the pickups on the floor, an arrow in flight), and the new manual pictures were
  taken from the game and checked.

### Not done yet / limits

- **No real controller was tried.** The tests use a pretend one in the browser. The menus
  cannot be worked with a controller yet (Start pauses and resumes; the rest needs a mouse,
  keyboard or touch).
- **Lamp light goes through walls** (a lamp in the next room can brighten this one a little).
  At most the 16 nearest lights count at once.
- Bows have no stamina: a bow can be held drawn as long as you like.
- The thermal-look scope only changes the colours; it does not show hidden enemies.
- A health station's 100 health is counted per player online, not shared.
- The bow and crossbow numbers were set by hand, not tuned by playing.
- Some new pictures are weaker than the rest at game size (the Hellhound seen from the
  front, the Heavy gunner's gun from the front, the weapon rack, the body bag).
- Bow and crossbow pictures: the bows look alike when aimed (seen nearly edge-on), the
  crossbow reload arms are big on screen (most of all the repeater and the compact
  crossbow), the repeater's magazine sits in the middle of its aim view, and the hunting
  crossbow's scope reticle is thin.
- The app file is now about 8.7 MB (5.3 MB before the bow pictures). It still opens
  offline from one file; making the pictures smaller is on the list for the "easy and
  fast" round.

### Questions for the owner

1. The GitHub history question from earlier rounds is still open.

## Multiplayer (Advanced mode), bots, online play, Android app, speed and head bob, better hands (0.8.0). Built, waiting for the owner's review

Date: 2026-12-06. Version `0.8.0-alpha.prototype`.

The owner asked for: a slight head bob, a decently fast player with settings to change the
speed, better-looking hands on the guns; of the suggestions, the APK made with GitHub's
build machines, and horde mode and bots; then online play with a join code, free to host,
up to 8 players for deathmatch and team deathmatch and 8-player co-op for campaigns and
horde, with a co-op campaign or mission choice, all in an Advanced mode. Earlier: online
play with no Cloudflare and no game server, working when two people have different
versions of the same game.

### What works

- **Speed and head bob.** The player walks at 4.4 cells a second and runs at 7.2 (was 3.4
  and 5.6). Game settings → Player → Moving sets both, and the head bob (0 to 100, 35 by
  default). The view now rises and falls a little with each step, and the gun sways with
  it. Players can turn head bob off in Options.
- **Advanced mode** (Game settings → Multiplayer). Off by default. On, the game's title
  screen gets a **Multiplayer** button, the library gets a **Multiplayer** tab (deathmatch,
  red, blue and co-op starts, horde entries), maps get "Can be played in" and every object
  gets "Appears in" (single player, co-op, deathmatch, team, horde).
- **Four modes:** deathmatch (kill and time limits, items come back, weapons can stay),
  team deathmatch (Red against Blue, friendly fire setting), co-op (the whole campaign or
  one mission; shared keys; the exit ends the map for everyone; back after a few seconds)
  and horde (growing waves from the horde entries, a boss every few waves, the dead come
  back when a wave is beaten, everyone down is the end). Every number is in the settings.
- **Bots** (Easy, Normal, Hard): they look for weapons, health and armour, open doors, find
  their way round the map, strafe, keep their distance, and in co-op and horde follow and
  help the players. "Play with bots" runs any mode on one computer.
- **Online, up to 8 players, no server.** The host presses Invite a player and sends the
  invite code by any chat; the player pastes it and sends back a reply code; the host pastes
  that. Once per player. The host can add bots too. If the player has another version of
  the game, the host's copy is sent to them first, so everyone plays the same thing.
- **In the game:** the mode, clock or wave and your place at the top; kills on the right;
  hold Tab for the score table (M is the map); "Back in 3…" after dying; an end screen with
  the scores, Play again and Next map for the host.
- **Android app (.apk) made in the browser**, nothing installed on this PC. The small app
  it is built from was made once on GitHub's build machines, as the owner chose. Export →
  Android app (.apk). The signing key is kept in the project (and its backups), never in
  exported games. Checked on GitHub: the signature verifies, the app installs and shows
  the game on an Android 14 emulator.
- **Hands on the guns:** rebuilt (see below).

### Tested

- 184 unit tests, including the join codes, the online lobby (sending the host's copy,
  refusing a game that is too old or new, a guest leaving) and the match rules; the APK
  packer (manifest patching, alignment, signing).
- Browser tests: deathmatch with three bots (they move, kill and get killed; scores and
  kill feed show), horde with two bots (a wave comes in and is beaten), and two **real
  online games** between two browsers on this PC: deathmatch (the guest gets the host's
  version, they see each other move, the guest's shots hurt the host, the guest leaving is
  noticed) and co-op (the guest kills the host's enemy; the guest reaching the exit ends the
  map for both).

### Not done yet / limits

- **Over the internet**, each browser asks Google's free public STUN server how it looks
  from outside. No game data goes through it, but it is an outside server. "Same network
  only" turns it off. There is no relay server, so some company, school and mobile
  networks cannot connect; those players can still play on the same Wi-Fi.
- Online play was tested between two browsers on one computer, not across two real
  networks, and with two people at most (bots filled the other places).
- Players cannot join a map that has started (they join for the next one). If the host
  leaves, the game ends. Keep the host's game window open and in front: a hidden browser
  tab slows the game down.
- Co-op skips cutscenes, and map events run on the host's computer (things an event gives
  go to the host only). Health and ammunition are not carried from map to map in co-op.
- The .apk has not been tried on a real phone yet, only the emulator.

### Questions for the owner

1. The GitHub history question from earlier rounds is still open.

## Classic features, power-ups, and map building by script (0.7.0). Built, waiting for the owner's review

Date: 2026-12-06. Version `0.7.0-alpha.prototype`.

The owner asked for: an Android APK export (not only the Android Studio zip); GitHub kept
up to date; lifts, secret areas counted on the score screen, an in-game map (Tab), floors
that hurt, exploding barrels, teleporters, and copy and paste; power-ups with adjustable
settings; the earlier suggestions (flickering lights, quick save and load, a boss); no
AI tool. The demo level, the final checks and online play with a share code come later.
The owner then plans to have Codex build a map with the app.

### What works

- **Lifts.** Select floor cells → Special → **Lift**: the height it goes to, how long it
  waits, its speed, and whether it goes when stepped on. Otherwise the player presses E on
  it, or a linked switch or button works it (a switch holds it at the top while on).
  Joined lift cells move together. They carry the player, enemies, pickups and barrels,
  and turn back instead of squeezing anyone. The map checker counts a lift as a way up.
- **Secret areas.** Special → **Secret area**. "You found a secret!", and the score
  screen and the end-of-game totals count them.
- **In-game map.** Tab (or M), the pause menu, or the map button on phones. It shows the
  places the player has seen, doors in their key colours, lifts, teleporters, the exit
  and the player. The **computer map** power-up shows everything.
- **Floors that hurt.** Special → **Floor hurts**: slime, acid or lava, with three new
  textures (the floor flows slowly). Damage per second is in Game settings.
- **Exploding barrels.** Shots, rockets, fireballs and blasts set them off; they set each
  other off one after another and hurt everyone nearby.
- **Teleporters.** A pad and a destination (any floor). The player arrives facing the
  destination's way; whoever stands there is crushed. The map checker counts them as a
  way across and warns when one goes nowhere.
- **Copy and paste.** Ctrl+C / Ctrl+X, then Ctrl+V: the copy follows the mouse until a
  click puts it down (Esc cancels). Objects come with it; switches and teleporters keep
  their links. Also on the right-click menu. Works across floors and maps.
- **Twelve power-ups** in their own library tab: invulnerability, berserk, damage boost,
  speed boots, hazard suit, shadow cloak, light goggles, computer map, mega health,
  backpack, health and armor bonuses. **Game settings → Power-ups** sets how long each
  lasts and how strong it is (0 seconds = the whole map), plus hazard damage and barrel
  strength. Timers and a colour tint show in the game.
- **Light effects.** Special → **Light effect**: flicker, pulse, strobe or fire.
- **Quick save and load.** F5 / F9, the pause menu, and "Load your save" after dying.
- **A boss.** The **Warlord** (new art, drawn at twice the size) fires rocket volleys.
  Any enemy can be made a boss with its own name. A boss bar shows while it fights.
- **Map building by script.** `window.sfm` version 5 covers all of the above, and can
  save and open `.sfm` backup files. [docs/MAP_SCRIPTING.md](docs/MAP_SCRIPTING.md) is a
  guide for Codex and other coding agents, [AGENTS.md](AGENTS.md) their short rules, and
  `npm run map:example` a worked example. It builds a map, checks it, plays it and saves
  it.
- Fixed along the way: a level shot flew over barrels (they are lower than the
  player's eyes; they now get the same aim help as enemies). On phones, the pause
  button was hidden under the ammo panel when the phone is held upright. The controls
  hint covered the armor counter on smaller screens.
- The plan: Phase 7 (AI tool) replaced by these features; Phase 13, online play with a
  share code, added for later (DEVELOPMENT_PLAN.md, ARCHITECTURE.md).
- The manual has a new chapter, "Lifts, secrets, teleporters and power-ups", and all
  its pictures were taken again.

### Tested

- 157 unit tests (11 new in `project/features07.test.ts`).
- 57 browser tests (9 new in `features07.spec.ts`), all passing: a lift ride and a
  switch-called lift, secrets and lava and the hazard suit, a barrel chain, a teleporter
  across a gap, power-ups with changed settings, the boss bar and rockets, the automap
  and F5/F9, copy and paste and the Special settings, saving and opening a backup by
  script.
- The phone layout checked in pictures, held upright and sideways: pause, map, ammo,
  timers and boss bar don't overlap.

### Not done yet / limits

- **The APK export is not built.** Making an APK needs the Android build tools once.
  Installing them on this PC was not done without the owner's go-ahead. See the
  question below.
- Quick saves are for the map being played and are lost when the game is closed.
- Lifts move floors only (no moving ceilings or crushers). Teleporters work on the same
  map only.
- Online play, the demo level and the final checks are for later rounds.

### Questions for the owner

1. **Android APK:** may I install Java (JDK 17) and the Android SDK on this PC (about 500 MB,
   and accepting Google's SDK licence)? Or would you rather
   let GitHub's build machines make the small APK base once, which needs nothing on your
   PC? Either way, after that the Export window makes an APK by itself.
2. The GitHub history question from last round is still open.

## Scroll bars and a Grab tool for the map (0.6.1). Built, waiting for the owner's review

Date: 2026-12-06. Version `0.6.1-alpha.prototype`.

The owner asked for "a tool in the map builder box on the sides of the x and y axis to
drag up and down to see different parts of the map and a grab tool to move the 'viewer'
to different parts of the map".

### What works

- **Scroll bars** along the bottom and the right side of the map. Drag the handle to move
  the view; click the bar beside the handle to move a screen at a time (hold to keep
  going); the arrows at the ends nudge it; the mouse wheel over a bar scrolls along it.
  The handle's size shows how much of the map is in view; when all of it is, the handle
  fills the bar and is dimmed. They reach a quarter of a screen past the map's edges,
  and always include wherever the view is.
- **Grab tool (M)**, the hand under the Select arrow: drag the map to move around it.
  It never changes the map or adds an undo step. On a phone it lets one finger move the
  map. While a switch or a story window is waiting for a click on the map, clicks go to
  that instead.
- Space + drag, the middle mouse button and the arrow keys still work with any tool.
- The manual has a new part, "Moving around the map", with a picture.

### Tested

- 146 unit tests (5 new, `editor/map/scroll.test.ts`).
- 48 browser tests (1 new in `editor.spec.ts`): the Grab tool drags the view by exactly
  the mouse's movement and changes nothing; the bottom and side handles dragged with the
  mouse move the view the right way and follow the pointer; an arrow, a click on the bar
  and the mouse wheel over a bar each move it; the zoom never changes.

## Story, episodes and campaigns, phone controls, exports and imports, windows, a manual (0.6.0). Built, waiting for the owner's review

Date: 2026-12-06. Version `0.6.0-alpha.prototype`.
Try it: `Downloads\Simple FPS Maker.html` in Chrome or Edge. The manual is
`Downloads\Simple FPS Maker - Manual.html` and [MANUAL.md](MANUAL.md).

The owner asked for exports and imports, episodes and campaigns, phone game controls,
cutscenes, notes "and all that stuff" (Phase 6), doors and windows in walls ("simple and
not confusing"), the owner's notes kept off the public copy, and a manual with pictures,
on GitHub and on the PC, kept up to date.

### What works

- **Story (Phase 6).** Story tab with six things to place: wall sign, sign on a post,
  document, wall computer, computer console, artifact. Documents in eight kinds and seven
  paper styles, with pages, pictures and an audio log. A journal of everything read (J).
  Artifacts to inspect, take, use as keys. Story sequences: slides with title, small line,
  text, background, portrait, sound, narration or the device's voice (choose a voice and
  speed), on a click, timed or after the voice; skippable or not. Each map's opening and
  ending. Events: 10 kinds of "when" and 16 kinds of "do", once or every time, with areas,
  objects and doors picked on the map. Cutscenes: camera moves, waits, fades, captions,
  enemies walking, and any event action; skipping still does the actions.
- **Episodes and campaigns (Phase 8).** Episodes (maps in order, cover, title card,
  opening and ending), campaigns (episodes in order): difficulty chosen or fixed, what is
  kept between maps and between episodes, title cards, score screens, title picture and
  music, music between maps. Title screen with Continue (saved progress), Options, and the
  end screen. Play any episode or campaign from the editor.
- **Phone controls (Phase 9).** Game settings → Phone controls: when they show (touch
  screens, always, never), whether players may change them, and a layout editor
  (drag, size, see-through, look speed, stick throw, dead zone, left-handed, auto-fire,
  aim help, vibration). Players have the same editor in Options.
- **Exports (Phase 10).** One Export window: what to play, the system, title, version,
  author, icon, description, full screen, Android app id and version code, and checks.
  Web page, Windows `.exe`, Mac app `.zip`, Linux `.sh`, Android Studio project `.zip`.
  "Play it as players will" first. See [EXPORT_GUIDE.md](EXPORT_GUIDE.md).
- **Imports.** Any exported game (all five) opens as a project. "Bring in…" takes maps,
  episodes, story sequences and documents from another project or game, with everything
  they use; names that clash get a number; one Ctrl+Z undoes it.
- **Windows.** Window tool (W), small or large, in a wall with open floor on both sides.
  See and shoot through, not walk through. Click again to fill it in. Doors already went
  on walls (Door tool, D).
- **Manual.** [MANUAL.md](MANUAL.md) with 42 pictures taken from the app
  (`npm run manual:shots`), and a one-file HTML copy (`npm run manual:html`).
- **Owner's notes** are no longer in the public repository's current files (see the
  question below about old versions).

### Tested

- 141 unit tests (13 new in `src/project/story.test.ts`: story data saved and repaired,
  plans for every map, campaigns and targets, export checks, Android app ids, phone layout
  repair and the stick, windows placed, refused, checked and filled in, the event and
  cutscene runner; plus the desktop exporters' own tests).
- 47 browser tests (6 new): a map with an opening, a note, an event and a cutscene played
  through, checking the game is not left paused after the cutscene; signs, a wall computer
  and an artifact used as a key; two episodes in a campaign played to the end screen;
  windows seen and shot through but not walked through; phone controls settings; and
  exporting to all five systems from the released file, playing the exported web page on its
  own, importing every export back and bringing a map with its story into another project.
- I looked at all 42 manual pictures, and at the manual page itself.
- Found and fixed while making the manual: windows were listed as "ceiling too low"
  problems; phones showed two pause buttons on top of each other.

### Questions for the owner

- **Old versions of the owner's notes.** `docs/OWNER_NOTES.md` is gone from the current
  files, but GitHub still has it in the history (older commits and the 0.4.0 and 0.5.0
  zips). Removing it there means rewriting the history and force-pushing, which was not
  allowed this round. A backup of the full history is kept on this PC. Say if it should be done.
- **Android.** The export makes an Android Studio project. To make the APK directly,
  this PC needs a Java JDK and the Android SDK (about 500 MB, and Google's licence).
  Say if they should be installed.

### Not done yet / limits

- The Windows `.exe` has the standard icon; the creator's icon is used on Mac, Linux and
  Android.
- The tests run the Windows, Mac and Linux launchers without opening a window. Opening
  them for real (and on a real Mac or Linux PC) is left to try by hand.
- Unsigned programs: Windows SmartScreen warns, and Smart App Control blocks them;
  macOS asks before the first launch.
- Phone controls have been tested in Chrome's phone mode, not on a real phone.
- Reading aloud uses the device's own voices, which differ between devices.

## Phase 4 finished, four skies, public GitHub repository. Built, waiting for the owner's review

Date: 2026-12-06. Version `0.5.0-alpha.prototype`.
Try it: `Downloads\Simple FPS Maker.html` in Chrome or Edge, or download it from
https://github.com/eonstoeons/simple-fps-maker/releases/latest

The owner asked to finish Phase 4, add skies (sunny, cloudy, dusk, night) wherever there
is no ceiling, and put the project on GitHub as a public MIT repository with a README, a
zip of all files and the standalone HTML file.

### What works

**Four skies**
- Atmosphere (press Esc so nothing is selected) has **Sky**: Sunny, Cloudy, Dusk or Night.
  It shows wherever the ceiling is Open Sky, and it lights those places: bright in the
  sun, dim at night. The fog colour changes to suit it. Rain works with any sky.
- Older projects open with the night sky they had before.

**GitHub**
- https://github.com/eonstoeons/simple-fps-maker, public, MIT licence.
- Each release has two downloads: `Simple-FPS-Maker.html` (the whole app in one file) and
  `simple-fps-maker.zip` (all the source files). The README links to both.

**A bigger built-in library, all made in code**
- 65 textures (45 new): red, grey and painted brick, old stone, marble, cave rock,
  corrugated metal, hazard stripes, machinery and control panels, sci-fi and alien walls,
  wood, logs, posters, a window, graffiti; wood, stone, marble, dirt, sand, grass, snow,
  ice and sci-fi floors; tile, beam, pipe and sci-fi ceilings; security, sci-fi and wood
  doors.
- 19 props in the **Decorations** tab: barrels (one toxic), crates, a floor lamp, a
  street light, a potted plant, a dead tree, a boulder, an office chair, a table, a
  filing cabinet, a computer desk, a trash can, a traffic cone, sandbags, a gurney, a
  pillar and a pile of bones. Players cannot walk through them (except the bones);
  you can change that and their size when one is selected.

**Finding things in the library**
- Every texture tab and the Decorations tab have a **search** box.
- Right-click a texture or prop: **Add to favourites** (shown first, with a star) or
  **Add to a collection…** (a named group, like "Hospital"). **Show** above the list
  filters to favourites or one collection. Both are kept in this browser for every
  project.
- **Copy from another project…** (Asset Library) copies pictures and sounds from any of
  your other projects.
- Files dropped onto the Asset Library are imported.

**Your own sounds**
- Asset Library: **Import sounds** (WAV, MP3, OGG; several at once) or **Record** with
  the microphone. A file that is not a sound, too big (over 20 MB) or too long (over
  10 minutes) is refused with the reason.
- Listen, rename, download or delete each one; the list shows its length and how often it
  is used.
- **Map music:** Atmosphere → Music. It loops while the map is played, quieter in the
  pause menu. Players can turn it off there (remembered).
- **Replace any game sound:** Game settings → **Sounds**. Every weapon, pickup, door,
  switch and enemy sound is listed with a button to hear the game's own; choose one of
  yours instead. Enemy sounds still come from where the enemy is.

**Sprite sheets (animations)**
- Asset Library → **Import a sprite sheet**. The frame size is guessed; change it if
  needed. Click frames in the order they play (Shift-click takes one out), give the
  animation a name (idle, walk, attack, pain, death, fire, or your own), a speed and
  whether it repeats. A preview plays it. Problems (no frames, two animations with the
  same name, frames outside the picture) are listed, and saving waits until they are fixed.
- A sprite sheet placed as a decoration plays its **idle** animation in the game.
- Game settings → **Looks:** use your own sprite or sprite sheet for each enemy (walk,
  attack, pain, death), each weapon in the player's hands (idle, fire) and each pickup,
  weapon, ammo box and key on the floor (idle). Your pictures look the same from every
  side (the built-in enemies have eight sides).

**Adjusting textures**
- Right-click any texture → **Make an adjusted copy…**, or **Adjust a texture…** under
  your textures. Change brightness, contrast, saturation and tint; turn, mirror or shift
  it; and choose how big it is on the map (one repeat covers ½, 1, 2 or 4 cells). Before
  and after pictures and a 4 × 4 cell preview show the result. It is saved as one of your
  textures; the original stays as it was.
- Your own textures can be used for doors too.

**Pictures you import are checked**: PNG, JPEG, WebP or GIF, up to 20 MB and 8192 pixels
across; anything else is refused with the reason.

**All new art is original**: the textures are painted by our script from code, the props
are built from simple shapes by our script and rendered in Blender. No downloads, asset
libraries, reference pictures or AI generation, and nothing from RAYOFDOOM or any game.

### Tested

- 103 unit tests (12 new: sprite sheets, texture adjustments on pixels, sheet checks,
  own sounds and looks in project files, older skies).
- 41 browser tests (7 new, in `assets.spec.ts` and `recording.spec.ts`): the four skies
  measured by brightness; importing, refusing, listening to, searching, using and deleting
  sounds, with the music and the replaced pistol sound checked in the game; a sprite sheet
  made by clicking frames, animating as a decoration (colours seen changing on screen)
  and as a zombie that idles and walks in its own frames; an adjusted, scaled texture
  painted and played; built-in props placed and blocking the player; favourites and
  collections across projects; copying from another project; own looks for the pistol and
  the health pack; a dropped file; a microphone recording (Chrome's fake microphone).
- I looked at screenshots of the four skies, the sprite sheet window, the adjust window,
  the library, Game settings Sounds and Looks, and the new textures and props in the game.

### Questions for the owner

- **Next round.** You wrote "come back to me before phase 5 and make episodes and
  campaigns 8 and exports 9". Phase 5 (gameplay) was built last round, so I read it as:
  stop here, then next round do **Phase 8 (episodes and campaigns)** and **exports**
  (Phase 10 in the plan; Phase 9 is the phone game controls). Is that right?
- **Wall height on one-floor maps (still open).** Walls are 10 steps high. If a room's
  ceiling is set higher than 10, the sky shows between the top of the walls and the
  ceiling. Say if walls should always reach the tallest ceiling.

### Not done yet / limits

- Your own enemy pictures look the same from every side; the built-in enemies have eight.
- Imported sounds and pictures are inside projects and backups; putting them into
  exported games comes with exports.
- Nobody has listened to the imported sounds in a real game yet; the tests check that they
  play, not how they sound.
- Recording was tested with Chrome's fake microphone only.

## Enemies, keys, switches, exit, difficulty and a pixel art maker (0.4.0)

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
- The "abandoned hospital demo" the spec mentions was another program's project with that
  program's art, so it was not used. The Phase 11 demonstration level will be built in
  this editor with this project's own art.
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
