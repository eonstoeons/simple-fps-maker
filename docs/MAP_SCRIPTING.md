# Building maps with a script

This guide is for scripts and coding agents (such as Codex) that build maps for
Simple FPS Maker - Retro. Everything goes through `window.sfm`, the app's automation API
(version 12). It uses the same commands and undo history as the mouse. So a script
cannot make a map the editor can't, and the owner can undo, edit and play
whatever it builds.

The quickest start is the worked example. It builds a small map with a lift,
lava, a secret, a teleporter, a key door, enemies and power-ups, then checks it,
play-tests it and saves it:

```sh
npm install
npm run build                          # makes release/Simple FPS Maker.html
npm run map:example -- "My Map.sfm"    # runs tools/scripted-map.mjs
```

Copy `tools/scripted-map.mjs` to start your own script. Keep it in `tools/` or
`maps/`, never in `src/`.

A shorter way: write only the building part as a module whose default export is
`async (sfm) => { … }`, and let `tools/sfm.mjs` do the rest (open the app,
import a map if you give one, run your code as ONE undo step, check, play-test,
save):

```sh
npm run sfm -- run tools/examples/two-rooms.js --out "Two Rooms.sfm" --check --play
npm run sfm -- run my-part.js --in "My Map.sfm" --out "My Map.sfm"   # add to a map
npm run sfm -- help createRoom                                      # the reference
```

`sfm.help()` lists every call; `sfm.help('createRoom')` shows one in full. The
same text is the Reference in [SFM_API.md](SFM_API.md#reference).

## How a script runs

- The app is one HTML file, `release/Simple FPS Maker.html` (also at the root of
  the repository as `Simple FPS Maker - Retro.html`). Open it in Chrome or Chromium with
  Playwright, wait for `window.sfm`, and call it inside `page.evaluate`.
- The project lives in that browser's storage. To hand a map to the owner, save
  a backup file: `await sfm.backupFile()` returns `{ name, base64, bytes }`. Write
  the base64 to disk as a `.sfm` file. The owner opens it with
  **Open → Import**.
- To keep working on a map you were given, `await sfm.importBackup(base64)`
  adds it to the browser and opens it.

## Coordinates and sizes

| What | Value |
| --- | --- |
| Cells | `x` to the right, `y` downwards, from 0. A map is 8 to 512 cells a side (big maps take longer to save and export) |
| Object positions | The centre of cell (3, 4) is (3.5, 4.5). The API takes cell numbers |
| Angles | 0 east, 90 south, 180 west, 270 north |
| Heights | Height steps. **8 steps = one wall.** Rooms are 8 high unless you say otherwise |
| The player | 6 steps tall. Climbs up to **2 steps** at a time and drops any distance |
| Floors (storeys) | Up to 64, stacked. `addFloor('top')`, then `switchFloor(i)` to edit one |
| Objects | **One object per cell.** Placing a second object in a cell replaces the first |

`createRoom(x, y, w, h)` includes its own walls. The floor inside runs from
`x + 1` to `x + w - 2` and from `y + 1` to `y + h - 2`.

## Rules for a map that plays well

The map checker (`sfm.problems()`) reports what is wrong. Fix every `error` and
`warning`; an `info` is only a note. In short:

1. Exactly one player start (`placePlayerStart`), on a floor cell.
2. An exit (`placeThing(x, y, 'exit')`, or a switch with `{ exit: true }`) the
   player can reach.
3. Every floor area reachable. Ledges higher than 2 steps need stairs
   (`createStairs`), a lift (`setLift`) or a teleporter.
4. Keys before their doors: a red-key door needs a red key the player can reach
   first.
5. Switches and buttons hang on a wall. Place them in a cell next to a wall; the
   `angle` picks which wall.
6. A lift needs headroom at the top: ceiling ≥ its top height + 6.
7. A teleporter needs a destination (`placeTeleporter` makes both).

The checker understands lifts and teleporters when it works out what can be
reached.

## The API

Every call works on the map and floor being edited. "Cells" means a list of
`{ x, y }`.

### Projects, maps and floors

| Call | Does |
| --- | --- |
| `await newProject(name, template)` | New project. `templates()` lists the templates: plain starts (`'empty'`, `'starter-room'`, …) and small ready-to-play games in a style |
| `await openProject(id)`, `listProjects()`, `await save()` | Open, list and save projects in this browser |
| `await backupFile()`, `await importBackup(base64)` | Save the project as a `.sfm` file, or open one |
| `addMap(template, name)`, `switchMap(id)` | More maps in one project. They play in order |
| `addFloor('top' \| 'bottom')`, `switchFloor(idOrIndex)`, `floors()` | Floors of the current map |
| `setEnvironment({ … })` | Sky, fog, rain, light and other map settings (see `getLevel().environment`) |
| `getProject()`, `getLevel()`, `getCell(x, y)`, `things()` | Read copies (changing them does nothing) |
| `textures()`, `thingTypes()`, `templates()` | What exists: texture ids, object types, templates |
| `undo()`, `redo()`, `history()` | The editor's undo history |
| `batch(label, fn)`, `changes()` | Everything `fn` does is one undo step called `label` (undone if it throws); what the last batches changed |
| `help()`, `help(name)`, `lastError()` | The reference; why the last call answered false or null |

### Building

| Call | Does |
| --- | --- |
| `buildLevel({ rooms, links, things, start, exit, name, environment }, { replace })` | A whole map from a plan in one go (see the recipe below and `sfm.help('buildLevel')`). Answers `{ mapId, notes, problems }` |
| `addRoomPreset(x, y, w, h, style, { wall, floor, ceiling, floorHeight, roomHeight })` | A furnished room in a style: `sfm.roomPresets()` lists them (office, lab, ward, morgue, storage, security, warehouse, bunker, armory, server, engine, cave, hall, cabin, cellblock, yard, corridor) |
| `createRoom(x, y, w, h, { wall, floor, ceiling, floorHeight, roomHeight })` | A room with walls. `roomHeight` is floor to ceiling in steps |
| `connect(from, to, { width, bend, wall, floor, ceiling })` | A corridor; it cuts through walls on the way |
| `createStairs(from, to, { direction: 'up' \| 'down' \| 'next-floor', stepHeight: 1 \| 2, width })` | Stairs between two points |
| `placeDoor(x, y, { key: 'red' \| 'blue' \| 'yellow' \| null, remote, texture })` | A door in a corridor or doorway. `remote: true` opens only with a switch |
| `placeWindow(x, y, 'small' \| …)` | A window in a wall |
| `paint(cells, 'wall' \| 'floor' \| 'ceiling' \| 'erase', texture)`, `fill(x, y, layer, texture)` | Paint or erase cells |
| `select(cells)`, `selectRoom(x, y)` | Select cells, then: |
| `setHeights({ floorHeight, ceilingHeight })`, `setLight(0…100)`, `setTexture(slot, id)` | Change the selected cells |

### Special cells (version 5)

| Call | Does |
| --- | --- |
| `setLift(cells, { to, wait, speed, touch })` | Cells become a lift. It rests at the cells' floor height and goes to `to` (steps). `wait` seconds at the far end (default 3), `speed` steps per second (16), `touch: true` goes when stepped on (otherwise E or a linked switch). Joined lift cells with the same settings move together. `null` stops it being a lift |
| `setSecret(cells, on)` | A secret area, counted on the score screen when the player steps in |
| `setHazard(cells, 'slime' \| 'acid' \| 'lava' \| null)` | Floors that hurt every second. Also paints the matching floor texture (pass `false` as a third argument to keep the texture). A lava, acid or slime texture hurts by itself; `null` on one makes it harmless. Enemies on it are hurt too (`setGameSettings({ hazardEnemies: false })` stops that) |
| `setLightEffect(cells, 'flicker' \| 'pulse' \| 'strobe' \| 'fire' \| null)` | Light that changes. Neighbouring cells move together |
| `setWater(area, { depth, colour, current, hazard, sink })` (version 10) | Water: `'shallow'` to wade, `'deep'` to swim, or steps. It digs the floor down so the top is where the floor was; `null` drains it. `getWater(x, y)` reads it. See [SFM_API.md](SFM_API.md#water-version-10) |
| `copyArea({ x, y, w, h })` or `copyArea(cells)` | Copy cells and the objects in them |
| `pasteArea(x, y)` | Paste the copy with its top-left corner at x, y. Works on another floor or map too. Links between copied switches and doors, and teleporters and their destinations, are kept |

### Objects

| Call | Does |
| --- | --- |
| `placeThing(x, y, type, { angle, props })` | Place an object. Returns its id, or `null` if it cannot go there |
| `setThingProps(id, patch)`, `removeThing(id)` | Change or remove an object |
| `linkSwitch(switchId, x, y)` | Link (or unlink) a door or lift cell to a switch or button |
| `placeTeleporter(x, y, destX, destY, { angle, destFloor })` | A teleporter pad and where it sends the player (facing `angle`). Returns both ids |

Object types (`thingTypes()` lists them all with names):

- Weapons: `weapon_knife`, `weapon_axe`, `weapon_pistol`, `weapon_magnum`,
  `weapon_shotgun`, `weapon_double`, `weapon_rifle`, `weapon_smg`,
  `weapon_minigun`, `weapon_rocket`, `weapon_grenade`, `weapon_sniper`,
  `weapon_plasma`
- Bows (version 7): `weapon_shortbow`, `weapon_longbow`, `weapon_recurve`,
  `weapon_compound`, `weapon_huntbow`, `weapon_fantasybow`, `weapon_crudebow`
- Crossbows (version 7): `weapon_crossbow`, `weapon_heavyxbow`,
  `weapon_repeater`, `weapon_handxbow`, `weapon_medievalxbow`,
  `weapon_huntxbow`, `weapon_fantasyxbow`, `weapon_crudexbow`
- Enemies: `enemy_soldier`, `enemy_zombie`, `enemy_demon`, `enemy_skitter`,
  `enemy_boss` (the Warlord: a boss bar, rocket volleys), and (version 7)
  `enemy_alien` (the Stalker: energy bolts from a distance), `enemy_gunner`
  (bursts), `enemy_hound` (fast, pounces), `enemy_bloater` (bursts when it
  dies, hurting everything close)
- Pickups: `pickup_vial` (+10), `pickup_health` (+25), `pickup_medkit` (+50),
  `pickup_helmet` (+25 armor), `pickup_armor`, `pickup_battery` (flashlight),
  `ammo_bullets`, `ammo_shells`, `ammo_rockets`, `ammo_heavy`, `ammo_grenades`,
  `ammo_cells`, `ammo_arrows`, `ammo_bolts`, `ammo_all` (the Max ammo box: every ammo type to the maximum), `ammo_pack` (the Ammo pack: half of what each ammo type is missing), `key_red`, `key_blue`, `key_yellow`
- Wall stations (version 7, beside a wall like a switch): `charger` (fills the
  flashlight battery), `medic_station` (heals; holds 100 health)
- Power-ups: `power_invuln`, `power_berserk`, `power_damage`, `power_speed`,
  `power_suit` (hazard suit), `power_invis` (shadow cloak), `power_goggles`,
  `power_map`, `power_mega`, `power_backpack`, `power_health_bonus`,
  `power_armor_bonus`
- Map objects: `switch`, `button` (both on a wall), `exit`, `barrel` (explodes),
  `teleporter`, `teleport_dest`
- Story: `sign`, `sign_post`, `document`, `terminal`, `computer`, `artifact`,
  `npc` (a person the player can talk to: `props.dialogue`), `decoration`
  (needs `props.art`)
- Multiplayer markers (Advanced mode, never seen in the game): `start_dm`,
  `start_red`, `start_blue`, `start_coop` (all face `angle`), `horde_spawn`

Useful `props`:

| Object | Props |
| --- | --- |
| Any object | `easy`, `medium`, `hard`, `insane`: `false` leaves it out on that difficulty |
| Enemies | `ambush: true` (waits until it sees or hears the player), `health`, `damage`, `speed`, `aggression`, `sight` (its own numbers), `boss: true` (any enemy gets a boss bar), `name` (the boss bar's name), `hidden: true` (appears only when an event shows it) |
| Switch, button | `exit: true` ends the map |
| Teleporter | `to`: the id of its `teleport_dest` |
| Person (`npc`) | `name`, `dialogue` (a dialogue id: talking to them starts it), `art`, `color` |

A prop the object does not have (a misspelt one, say) throws and lists the ones
it has; `sfm.help('setThingProps')` lists them for every type.
| Any object (Advanced mode) | `modes`: the modes it appears in, a comma list of `single`, `coop`, `deathmatch`, `team`, `horde` (absent: all) |

### Game settings

`gameSettings()` reads them. `setGameSettings(patch)` changes only the parts
given, as one undo step:

```js
sfm.setGameSettings({
  powerups: { speed: { seconds: 20, amount: 1.6 }, invuln: { seconds: 15 } },
  hazards: { lava: 25 },                          // damage per second
  barrels: { health: 20, damage: 80, radius: 2.5 },
  enemies: { zombie: { health: 40 } },
});
sfm.powerUps(); // every power-up: its object type, what its settings mean, and their values
sfm.hazards();  // slime, acid and lava with their damage
```

The player's hands (version 11): `sfm.setHands({ skin: 'skin7', gloves: 'tactical', sleeve: 'black' })`,
a robot `sfm.setHands({ skin: 'steel' })`, any colour `sfm.setHands({ skin: '#5aa0c8' })`,
`size` (60–140 %) and `left: true`. `sfm.handLooks()` lists every skin, glove and sleeve. See
[SFM_API.md](SFM_API.md#hands-and-floors-that-hurt-version-11).

A power-up's `seconds` of 0 means "until the end of the map".

Bows, crossbows, aiming and the flashlight (version 7):

```js
sfm.setGameSettings({
  weapons: {
    longbow: { damage: 60, archery: { draw: 1.2, minPower: 30, speed: 40, drop: 80 } },
    recurve: { archery: { minPower: 100 } },   // fixed damage: a quick shot does full damage
    shortbow: { archery: { draw: 0 } },        // no drawing: shoots when fire is pressed
    crossbow: { reload: 1.5, archery: { pierce: 2, recover: 80 } },
    sniper: { aim: { on: true, style: 'scope', zoom: 6 } },
  },
  aim: { mode: 'hold' },                         // 'off' (hip-fire only, the default), 'hold' or 'toggle'
  flashlight: { enabled: true, battery: true, capacity: 120, pickup: 50, recharge: 25 },
});
```

`archery` numbers: `draw` seconds to full draw (0: no drawing), `minPower` how
strong a quick shot is in percent (100: fixed damage), `speed` cells a second,
`drop` how much it falls in percent, `spread` degrees of wander, `headshot`
damage times on the head, `crit` percent chance of a critical hit and `critMult`
its damage times, `pierce` how many enemies it goes through, `recover` percent
chance it can be picked up after hitting a wall or the floor. Aim styles: `iron`,
`reflex`, `holo`, `precision`, `zoom`, `energy`, `future`, `scope`,
`longscope`, `thermal`.

Multiplayer (Advanced mode) and the player's speed:

```js
sfm.setGameSettings({
  player: { walkSpeed: 4.4, runSpeed: 7.2, viewBob: 35 },   // cells a second; head bob 0–100
  multiplayer: {
    enabled: true,                                        // the game gets a Multiplayer menu
    deathmatch: { fragLimit: 20, timeLimit: 10, itemRespawn: 30, weaponsStay: true },
    horde: { waves: 10, firstWave: 6, growth: 30, breakTime: 12, bossEvery: 5 },
  },
});
```

### Music (version 12)

The app makes music from code: 40 built-in tunes, or new ones from a mood, a
style and an energy. A tune is a few hundred bytes in the project and needs no
sound file. In the game it follows the action (calm while exploring, tense when
enemies are awake, full in a fight), with short stings for secrets, keys,
bosses, the exit and death.

```js
sfm.musicLibrary().filter((t) => t.genre === 'horror'); // { id, name, genre, mood, energy, description }
sfm.setMapMusic('hospital-ward');                        // a built-in tune, straight onto this map
const pump = sfm.makeMusic({ genre: 'industrial', mood: 'dread', energy: 40 });
sfm.setMapMusic(pump);
sfm.musicVariation(pump, 2);                             // another in the same style
sfm.setTitleMusic('title-theme');                        // the title screen
sfm.musicStyles();                                       // the moods and styles, and how each sounds
sfm.sounds();                                            // the project's sounds and tunes
```

### Animated sprites and looks (version 8)

Draw animations with `window.studio` (see [STUDIO_API.md](STUDIO_API.md)), or
bring a finished sprite sheet (format: [SPRITE_SHEETS.md](SPRITE_SHEETS.md)):

```js
const id = await sfm.addSheet('Stomper', pngDataUrl, {
  frameW: 32, frameH: 48,
  animations: [{ name: 'idle', frames: [0], fps: 4, loop: true }, { name: 'walk', frames: [1, 2, 3, 4], fps: 8, loop: true }],
});
sfm.setLook('enemy_zombie', id);   // every zombie uses it; null goes back to the built-in look
```

Looks: `enemy_<id>` for enemies, `hand_<weapon>` for weapons in hand, and
object types such as `weapon_shotgun` for things lying on the floor
(`studio.looks()` lists them all with the animations each uses).

### Dialogue and story (version 9)

Speakers, dialogues with choices and branches, flags, and people to talk to:
`addSpeaker`, `addDialogue`, `addLine`, `addChoice`, `triggerDialogue`. See
[SFM_API.md](SFM_API.md) for every option and a whole scene, and
`npm run map:dialogue` (tools/dialogue-demo.mjs) for a worked example. Story sequences,
documents, events and cutscenes are under `sfm.story` (`addSequence`,
`addDocument`, `addEvent`, `addCutscene`, `setMapStory`).

### Checking and play-testing

| Call | Does |
| --- | --- |
| `problems()` | The map checker: `{ id, severity, message, hint, at, fix }` |
| `fixProblem(id)` | What the Problems panel's "Fix it" does (a missing start or exit, a key for a locked door), as one undo step. Returns `{ problem, did }`, or null (`lastError()` says why) |
| `await play.start()` | Play the current map. Resolves when the game is running |
| `play.holdTime(true)` | Game time moves only with `simulate`, so a test is the same every run |
| `play.simulate(controls, seconds)` | Run the game. Held: `forward`, `strafe`, `turn` (−1 to 1), `run`, `fire`, `aim`, `rise` (swim up 1 or down −1). Pressed once: `use`, `jump`, `reload`, `weapon` |
| `play.drawAndRelease(seconds)` (version 7) | Hold fire on a bow for `seconds`, then let go |
| `play.slot(n)`, `play.flashlight()` (version 7) | Press a number key (1–9, 0 is 10); press F |
| `play.teleport(x, y, floor)`, `play.face(angle, pitch)` | Move the player (map units: the centre of a cell is x.5, y.5; `floor` is the floor's number from 0) |
| `play.use(seconds)`, `play.fire(seconds)` | Press E, or shoot |
| `play.state()` | Position, health, enemies, doors, `lifts`, `barrels`, `teleporters`, `powers`, `secrets`, `hazard`, `water` (version 10), `finished` … and (version 7) `draw` (how far a bow is drawn), `aim` (`t` how far raised, `zoom`), `torch` (flashlight `on`, `battery`, `charging`), `shotsFlying` (arrows, bolts, grenades, rockets, plasma in the air), `lastShotNote` (`head` or `crit`), `stations` |
| `play.automap()`, `play.quickSave()`, `play.quickLoad()` | The Tab map, F5 and F9 |
| `play.wakeAll()`, `play.give(weapon)`, `play.setCondition(health)` | Test helpers |
| `play.match()`, `play.respawn()` (version 6) | A multiplayer game: the mode, scores, clock or wave, and every player and bot (`fighters`); come back after dying |
| `play.dialogue()`, `play.dialogueNext()`, `play.choose(i)`, `play.talk(id)`, `play.said()`, `play.voices()` (version 9) | The line on screen; go on; answer; start one; what was said; what was read aloud |
| `play.stop()` | Back to the editor |

## Recipes

### The quick way: a whole map from a plan

```js
const { notes, problems } = sfm.buildLevel({
  rooms: [
    { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
    { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
  ],
  links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],
  things: [
    { type: 'weapon_shotgun', room: 'lobby' },
    { type: 'enemy_zombie', room: 'lab', count: 3 },
  ],
  start: 'lobby',
  exit: 'lab',
});
// notes: what it could not do, in plain words. problems: the map checker. Both should be empty.
```

Rooms are rectangles with their walls (they may share a wall, not overlap). A link
digs a corridor (straight when the rooms face each other, else with one bend) and
can put a door where it meets `to`; a `key` locks that door and puts the key in
`from`. Objects are spread over each room's free cells, out of the doorways, and
enemies face the start. It is one undo step. Add `{ replace: true }` as a second
argument to rebuild the open map instead of adding a new one. A fuller example is
[tools/examples/build-level.js](../tools/examples/build-level.js).

### Step by step

One small, complete map, built step by step. It passes the map checker with no
problems. Run it inside `page.evaluate(async () => { const sfm = window.sfm; … })`
after `await sfm.newProject('Recipes', 'empty')`.

```js
const cellsIn = (x0, y0, x1, y1) => {
  const r = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.push({ x, y });
  return r;
};

// A hall with a ledge along its east side, and a lift up to it.
sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 }); // inside x 3..14, y 3..10
sfm.placePlayerStart(4, 6, 0);
sfm.select(cellsIn(12, 3, 14, 10));
sfm.setHeights({ floorHeight: 16 });
sfm.setLift(cellsIn(10, 5, 11, 6), { to: 16 });

// A switch on the north wall at (4, 3) that calls the lift.
const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 });
sfm.linkSwitch(sw, 10, 5);

// A lava moat with firelight.
sfm.setHazard(cellsIn(6, 8, 9, 10), 'lava');
sfm.setLightEffect(cellsIn(6, 8, 9, 10), 'fire');

// A shallow stream that flows south beside the start.
sfm.setWater(cellsIn(3, 3, 3, 7), { depth: 'shallow', colour: 'murky', current: { dir: 'south', speed: 1 } });

// The same hall again further south: copy it, paste it, join them.
sfm.copyArea({ x: 2, y: 2, w: 14, h: 10 });
sfm.pasteArea(2, 14);
sfm.connect({ x: 5, y: 10 }, { x: 5, y: 15 }, { width: 2 });

// A secret room off the ledge, behind a door only that switch opens, with a power-up in it.
sfm.createRoom(18, 2, 6, 6, { floorHeight: 16, roomHeight: 8 }); // inside x 19..22, y 3..6
sfm.connect({ x: 14, y: 4 }, { x: 19, y: 4 }, { width: 1 });
sfm.placeDoor(16, 4, { remote: true });
sfm.linkSwitch(sw, 16, 4);
sfm.setSecret(cellsIn(19, 3, 22, 6));
sfm.placeThing(21, 5, 'power_invuln');

// A boss fight at the far end, and the exit.
const boss = sfm.placeThing(8, 21, 'enemy_boss', { angle: 270 });
sfm.setThingProps(boss, { name: 'The Warden' });
sfm.placeThing(4, 22, 'exit');

// A teleporter from the start hall to the ledge of the second hall.
sfm.placeTeleporter(3, 9, 13, 18, { angle: 180 });
```

## Good habits

- Wrap each request in `sfm.batch('AI: what it is', () => { … })`. It becomes one
  undo step, so the owner takes it all back with one Ctrl+Z, and if your code
  throws half way, what it did is undone.
- When a call answers `false` or `null`, read `sfm.lastError()`: it says why
  (`{ code, message, hint }`). Wrong input (an unknown texture, object type or
  option) throws instead, with the allowed values in the message.
- Check `problems()` after each part of the map, not only at the end.
- Options never carry over: an option you leave out always gets the same default
  (`wall_concrete`, `floor_concrete`, `ceil_panels`, `door_metal`, floor height 0,
  room height 8, corridor and stairs width 1). Calls never use or change the
  editor's brush or tool options, so the same call always builds the same thing.
  Give the textures and heights you want on every call that needs them.
- Copy a room before cutting corridors out of it, or the copy has holes into
  nothing.
- Build big rooms with `roomHeight` 16 to 32 when you plan lifts or ledges.
- Use the built-in textures (`textures()`); don't add pictures from other games
  or asset sites. The project uses its own art only.
- Play-test the route with `play`: start, key, door, lift, exit. Then save with
  `backupFile()`.
