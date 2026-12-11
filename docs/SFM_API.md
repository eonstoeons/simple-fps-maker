# window.sfm reference

`window.sfm` is Simple FPS Maker - Retro's scripting API (version 12). Scripts, tests and
AI helpers use it in the browser console or through a browser driver such as
Playwright. Every change it makes goes through the editor's own commands, so
**Ctrl+Z** undoes it.

This page covers the rules every call keeps (version 12), dialogue and narration
(version 9), water (version 10), the player's hands and floors that hurt
(version 11), and a [Reference](#reference) of every call. A guided tour of
building maps is in [MAP_SCRIPTING.md](MAP_SCRIPTING.md), getting an AI helper
to build in your game is in [AI_GUIDE.md](AI_GUIDE.md), and the Animation
studio's API is in [STUDIO_API.md](STUDIO_API.md).

## Rules every call keeps (version 12)

**Wrong input throws.** An unknown texture, object type, key colour, option or
setting, or a value of the wrong kind, throws an `Error` that says what was
wrong and lists what is allowed (or where to find it):

```js
sfm.paint(cells, 'wall', 'wall_rusty_hospital');
// Error: "wall_rusty_hospital" is not a texture. Did you mean 'wall_rust', …? Use an id from sfm.textures(), …
sfm.placeDoor(9, 4, { key: 'green' });
// Error: sfm.placeDoor: opts.key must be 'red', 'blue', 'yellow' or null, not "green". See sfm.help('placeDoor').
sfm.setGameSettings({ enemies: { spider: { health: 5 } } });
// Error: setGameSettings: "spider" is not an enemy. Use one of: soldier, zombie, demon, …
```

**"Can't do that here" answers false or null, and says why.** A door in empty
space, an object in a wall, a corridor between two points of empty space or
stairs from a cell to itself change nothing and answer `false` (or `null` for
calls that return an id). `sfm.lastError()` then gives the reason; after a call
that worked it is `null`:

```js
if (!sfm.placeDoor(40, 40)) console.log(sfm.lastError());
// { code: 'empty_space', message: 'There is nothing at (40, 40): it is empty space.', hint: 'A door goes in a doorway: …' }
```

The codes are fixed words: `off_map`, `too_small`, `empty_space`,
`not_in_wall`, `not_open_floor`, `door_cell` (an enemy in a doorway), `no_wall_beside`, `no_wall_that_side`,
`not_from_a_room`, `same_point`, `exit_in_the_way`, `no_floor_above`, `no_such_floor`,
`no_such_thing`, `not_a_switch`, `not_a_door`, `nothing_selected`,
`nothing_copied`, `nothing_there`, `nothing_given`, `wrong_cell`, `cannot_add_floor`,
`import_failed`, `no_such_preset`, `no_window_here`, `no_such_problem`, `no_fix`, `cannot_fix`,
`no_project`, `saving`, `no_such_objective`, the game's `not_ready`, `cannot_play`,
`already_playing`, `timeout`, `not_here`, `no_such_cutscene`, `no_such_dialogue`,
`no_dialogue`, `no_choices`, `no_such_choice`, `not_multiplayer`, `not_dead`, `too_soon`,
the online game's `not_host`, `no_invite`, `not_connected`, `bad_slot`, `no_such_player`, `bad_invite`,
`cannot_save` and `no_quick_save` (quick save and load), `nothing_to_skip`,
`busy` (the owner is drawing on the map with the mouse, or dragging out a room,
corridor, selection or object, or has the map's right-click menu open, or is
changing a slider or number in Properties, or is being asked whether to recover
unsaved changes: every call that changes the project, map, floor, selection or
view does nothing until they are done; calls that only read still work),
`project_changed` (a batch was still running when the project it began on was
replaced: every change is refused until its function ends),
`held` (the editor held the change back and did not make it: an AI batch is
still working, or the map is a locked generated map; the message says which),
`already_there`, `not_there` and `not_campaign` (a map's place in an episode; only Campaign maps go in one),
`failed` (any other refusal; the message says why), and `bad_input` (or
`error`) after a throw. `sfm.help('lastError')` explains each one.
A call asked for something that is already so (the same room twice, the same
object) answers `true` (or the id): the map is as asked.

**Same input, same result.** Calls never read the editor's brush or tool
options, and never change them. An option you leave out gets a fixed default:
`wall_concrete`, `floor_concrete`, `ceil_panels`, `door_metal`, `trim_step`,
floor height 0, room height 8, corridor and stairs width 1, stairs step 1.
`copyArea` keeps its own copy, so the editor's Ctrl+C is not touched either.
The editor's mouse hints ("Objects go on open floor…") never pop up during a
call.

**One request, one undo step.** `sfm.batch(label, fn)` runs `fn` (plain or
`async`); everything it changes becomes ONE undo step called `label`. If `fn`
throws, what it changed so far is undone and the error is passed on. It returns
what `fn` returns. `sfm.changes()` tells what the last few batches changed:

```js
sfm.batch('AI: build the hospital', () => {
  sfm.createRoom(2, 2, 14, 10, { wall: 'wall_hospital' });
  sfm.createRoom(20, 2, 10, 10);
  sfm.connect({ x: 14, y: 6 }, { x: 21, y: 6 });
});
sfm.history().undo.at(-1);   // 'AI: build the hospital' — one Ctrl+Z takes it all away
sfm.changes().at(-1);        // { label, ok, maps, floors: [{ cells: { added, removed, changed, area }, things: { added, … } }], other }
```

`placeTeleporter` and `placeDoor` with `remote: true` are one undo step each
too. `undo()` and `redo()` throw inside a batch.

**Async batches and the owner.** A batch whose function is `async` (it waits for
something, such as an AI answer) keeps running after `batch` returns its promise.
Meanwhile:

- **One batch at a time.** Another batch that waits too (an `async` function, or
  one that returns a promise) is refused with "another batch … is still running".
  Await the first one, or start the second with the `sfm` the first one's function
  is given (`await s.batch(…)`): then it is part of the first. A batch that does
  not wait, started meanwhile by other code (a second request), is an undo step
  of its own, kept if the waiting batch fails, with its own record in
  `sfm.changes()`.
- **The owner's editing waits.** The editor shows "AI script working… Stop". The
  owner can look around, pan and zoom, but their changes (drawing, Properties,
  Ctrl+Z…) are refused with a short note until the batch ends, so nothing of theirs
  is ever mixed into it or taken back with it. A batch that fails is taken back
  whole; one that succeeds is one undo step.
- **Stop ends a batch that is still waiting.** Everything it changed is taken back
  at once, and every change it asks for after that is refused with `stopped` until
  its function ends; its record in `sfm.changes()` says it did not finish.
- **A batch belongs to the project it began on.** If that project is replaced while
  the batch runs (the owner opens it again, another copy of it or another project,
  recovers unsaved changes, or closes it), the batch ends there: nothing of it is in
  the project open now, and every change asked for is refused with `project_changed`
  until its function ends. Open or create the project before the batch, not inside it.

**Locked maps.** A map made by Pure Boomer Shooter Mode (`sfm.getLevel().generated.locked`
is `true`) refuses every change to its content, from scripts too: rooms, cells,
objects, light, weather, size, floors, and setting `generated` yourself. The call
answers `false` (or `null`), and `sfm.lastError()` says `held` with "sfm.… was not
done: this map is made by the generator and locked…". `replaceTexture(…, { map: 'all' })` leaves
locked maps as they are. Renaming it, choosing what it is for, its music,
duplicating and deleting it still work. To change it, make an editable copy
in the editor (Make an editable copy on the map's strip).

**Help.** `sfm.help()` lists every call in one line each; `sfm.help('createRoom')`
shows one call in full: its arguments with types, defaults and allowed values,
what it returns and an example. The [Reference](#reference) below is the same
text.

**From the command line.** `npm run sfm -- run my-map.js --out "My Map.sfm" --check --play`
opens the app without a window, runs the script's default export
`async (sfm) => { … }` inside one batch, prints the map checker's problems and a
short play-test, and writes the `.sfm` file. `npm run sfm -- help createRoom`
prints the help. See [tools/sfm.mjs](../tools/sfm.mjs) and the example
[tools/examples/two-rooms.js](../tools/examples/two-rooms.js).

## Dialogue and narration (version 9)

A **speaker** is someone who talks: a name, a colour, a portrait or an intercom
look, and a voice. A **dialogue** is a list of **lines**. A line can offer up to
six **choices**, and each choice can lead to another line. Lines and choices can
depend on **conditions** and can turn **flags** on or off. Flags are named
switches for the whole game. They carry on to the next map, are kept in quick
saves, and can start events.

Speakers and dialogues belong to the project, so every map can use them. Events
(the things that start a dialogue) belong to one map.

### A whole scene

```js
const sfm = window.sfm;
const control = sfm.addSpeaker('Control', { style: 'radio', radio: true, pitch: 0.8 });
const d = sfm.addDialogue('Intercom');                 // the game waits while it plays
sfm.addLine(d, 'This is Control. Can you hear me?', { speaker: control });
const ask = sfm.addLine(d, 'The east door is sealed. Want me to open it?', { speaker: control });
const yes = sfm.addLine(d, 'Opening it now.', { speaker: control, set: { door_open: true }, next: 'end' });
const no = sfm.addLine(d, 'Suit yourself.', { speaker: control });
sfm.addChoice(d, ask, 'Open it', { goto: yes });
sfm.addChoice(d, ask, 'Leave it shut', { goto: no });
sfm.triggerDialogue(d, { enter: { x: 12, y: 5, w: 2, h: 8 } });   // when the player walks in here
// The flag can do more: open a door when it turns on.
sfm.story.addEvent('Open up', { kind: 'flag', flag: 'door_open' }, [{ do: 'door', floor: sfm.floors()[0].id, x: 23, y: 8, open: true }]);
```

A complete worked example (two rooms, the intercom, a door the flag opens, a person to
talk to, a goodbye at the exit, checked and play-tested) is
[tools/dialogue-demo.mjs](../tools/dialogue-demo.mjs): `npm run build`, then
`npm run map:dialogue -- "Dialogue Demo.sfm"`.

### Speakers

`addSpeaker(name, options)` returns the speaker's id. Its options are:

| Option | Default | Means |
| --- | --- | --- |
| `style` | `'box'` | `'box'`: a dialogue box with a portrait. `'radio'`: an intercom or radio, with no face and a green screen look |
| `portrait` | `null` | One of your own pictures (an asset id), shown beside their lines |
| `color` | `'#ffcf5a'` | The colour of their name |
| `speak` | `true` | Read their lines aloud with the device's voice. `false`: text only |
| `voice` | `''` | A device voice name (`speechSynthesis.getVoices()`); `''` is the device's usual voice |
| `pitch` | `1` | 0 to 2 |
| `rate` | `1` | Speed, 0.5 to 2 |
| `radio` | `false` | A gritty radio sound. Recordings go through a real radio filter. Browsers cannot change the sound of the device voice, so for it the radio sound is static and squelch clicks around the voice |

`speakers()` lists them.

### Dialogues and lines

`addDialogue(name, { pause, skippable })` returns the dialogue's id. Both
options default to `true`.

- `pause: true` freezes the game while the dialogue plays. The player reads at
  their own pace, and Space, Enter, E or a click goes on.
- `pause: false` plays the dialogue over the action. Lines go on by themselves
  once they have been said and read. Choices still stop the game until the
  player picks one.
- `skippable: true` lets the player skip with Esc.

`addLine(dialogueId, text, options)` adds a line and returns its id. Its
options are:

| Option | Means |
| --- | --- |
| `speaker` | A speaker's id or name. Leave it out (or pass `null`) for a narrator with no name |
| `audio` | One of your own sounds, played instead of the device voice |
| `voiced` | `false`: never read this line aloud |
| `when` | A condition (below). A line whose condition is not met is passed over |
| `set` | Flags to turn on or off when the line shows, such as `{ met_guard: true, alarm: false }` |
| `actions` | Event actions to do when the line shows, such as `[{ do: 'door', floor, x, y, open: true }]` |
| `next` | What comes after the line: `'next'` (the default), `'end'`, or a line id |
| `after` | Put the new line after this line id, instead of at the end |

`setLine(dialogueId, lineId, patch)` changes a line. It takes the same options,
plus `text`.

`addChoice(dialogueId, lineId, text, { goto, when, set })` adds a choice to a
line and returns its id. `goto` is the line the choice leads to; leave it out
and the dialogue ends. Add the line a choice leads to before the choice.
`when` hides the choice unless its condition is met, and `set` turns flags on or
off when the player picks it.

`dialogues()` lists every dialogue with its lines and choices.

### Conditions

| Condition | True when |
| --- | --- |
| `{ if: 'flag', flag: 'name' }` | The flag is on |
| `{ if: 'no_flag', flag: 'name' }` | The flag is off |
| `{ if: 'key', key: 'red' }` | The player has the key (`red`, `blue` or `yellow`) |
| `{ if: 'killed', thing: id }` | That enemy is dead |

A flag name is stored in lower case, with letters, digits and underscores.
`'Door Open'` becomes `door_open`.

### Starting a dialogue

`triggerDialogue(dialogueId, on, { once, name })` makes an event on the current
map that starts the dialogue, and returns the event's id. `once` (default
`true`) means only the first time. `on` is one of these:

| `on` | Starts when |
| --- | --- |
| `'start'` | The map starts |
| `'finish'` | The player reaches the exit. The map ends after the dialogue |
| `'all_killed'` | Every enemy is dead |
| `{ enter: { x, y, w, h } }` | The player walks into the area |
| `{ use: thingId }`, `{ pickup: thingId }`, `{ kill: thingId }`, `{ read: thingId }`, `{ artifact: thingId }` | The player uses, picks up, kills, reads or takes it |
| `{ door: { x, y } }` | The door opens |
| `{ time: seconds }` | So many seconds into the map |
| `{ flag: 'name' }` | The flag turns on |

These work in events and cutscenes too:

- the event action `{ do: 'dialogue', id }`;
- the cutscene step `{ do: 'dialogue', id }`. The cutscene waits for the
  dialogue, and skipping the cutscene stops it;
- the action `{ do: 'flag', flag, on }`, which turns a flag on or off.

A **person to talk to** is an object of type `npc`. The player talks to them by
pressing E (or tapping Use) next to them:

```js
sfm.placeThing(9, 8, 'npc', { angle: 180, props: { name: 'Ann', dialogue: d, color: 1 } });
```

Its props are:

- `name`: shown as "Talk to Ann";
- `dialogue`: the dialogue's id;
- `color`: the built-in person's clothes, 0 to 7;
- `art`: one of your own sprites, used instead of the built-in person.

A **friendly creature** talks the same way: a person from the creature library
(such as `enemy_ppl_scientist`), or any creature made friendly with
`friendly: true`. Its props `name` and `dialogue` work as a person's:

```js
sfm.placeThing(14, 8, 'enemy_ppl_scientist', { props: { name: 'Dr. Vance', dialogue: d } });
sfm.placeThing(16, 9, 'enemy_soldier', { props: { friendly: true, name: 'Sergeant Cole', dialogue: d } });
```

### Playing and testing

| Call | Does |
| --- | --- |
| `play.dialogue()` | The line on screen: `{ id, name, line: { text, … }, speaker, choices, holds }`, or `null` |
| `play.talk(dialogueId)` | Start a dialogue now |
| `play.dialogueNext()` | Go on to the next line (as Space does) |
| `play.choose(i)` | Pick choice `i` (from 0) |
| `play.said()` | The lines said on this map, in order |
| `play.voices()` | What was read aloud or played: `{ kind, text, voice, pitch, rate, radio }` |
| `play.state().story.flags` | The flags that are on |

Online co-op games never stop for a dialogue: the host's game sends each line to
every player, lines go on by themselves, and only the host answers choices
(`play.talk` returns false on the other players' computers). Dialogues do not play
in deathmatch, team deathmatch or horde.

Players choose subtitles (on by default), text size and text speed in the pause
menu. With subtitles off, a spoken line shows who is talking, not the words.

## Water (version 10)

Water goes on floor cells of the floor being edited. **Shallow** water (4 height
steps deep or less) is waded through; **deep** water is swum in, with a breath
meter and drowning. A wall is 8 steps tall.

```js
sfm.setWater(area, { depth, colour, current, hazard, sink, keepFloor });
sfm.getWater(x, y); // { depth, color, current?, hazard?, sink? } or null
```

`area` is a rectangle `{ x, y, w, h }` or a list of cells `[{ x, y }, …]`. Only
the options you give change; new water starts shallow and clear. `null` instead
of the options drains the water. It returns `true` when something changed, and
**Ctrl+Z** undoes it.

| Option | Values |
| --- | --- |
| `depth` | `'shallow'` (3), `'deep'` (16), or a number of height steps, 1 to 64 |
| `colour` (or `color`) | `'clear'`, `'murky'`, `'sewer'`, `'blood'` |
| `current` | `{ dir: 'north' \| 'east' \| 'south' \| 'west', speed }` or `{ angle, speed }` (0 east, 90 south), speed in cells a second (up to 8; 2 if left out); `null` for none |
| `hazard` | `'slime'`, `'acid'`, `'lava'` (the water hurts, like a floor that hurts), or `null` |
| `sink` | `true`: bodies and items sink to the bottom. Otherwise they float on deep water |
| `keepFloor` | `true`: leave the floor where it is (see below) |

**The floor moves, the top stays.** Painting water digs the floor down by its
depth, so the top of the water is level with where the floor was. A new depth
moves the bottom; draining fills the floor back in. So water painted on a flat
room makes a pool or a channel at once. With `keepFloor: true` the floor stays
put and the water rises above it (for a pool you have already shaped with
`setHeights`).

Doors, windows and lifts never hold water. The water's top is the floor's
height plus the depth, so water deeper than the room is tall fills it to the
ceiling: an underwater passage.

### A pool with an underwater passage

```js
const sfm = window.sfm;
await sfm.newProject('Pools', 'empty');
const cells = (x0, y0, x1, y1) => {
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};
sfm.createRoom(2, 2, 30, 14, { roomHeight: 24 });          // inside x 3..30, y 3..14
sfm.paint([...cells(18, 3, 20, 6), ...cells(18, 9, 20, 14)], 'wall');  // a wall with a gap at y 7..8
sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep' });          // a pool, 16 deep
sfm.setWater({ x: 21, y: 5, w: 3, h: 6 }, { depth: 'deep', sink: true });
sfm.setWater(cells(18, 7, 20, 8), { depth: 'deep' });                  // the gap: flooded…
sfm.select(cells(18, 7, 20, 8));
sfm.setHeights({ ceilingHeight: -8 });                                 // …with a low ceiling: swim under
sfm.setWater({ x: 7, y: 3, w: 2, h: 12 }, { depth: 'shallow', colour: 'murky' });
sfm.setWater({ x: 7, y: 9, w: 2, h: 6 }, { current: { dir: 'south', speed: 2 } });
sfm.setWater({ x: 10, y: 11, w: 3, h: 3 }, { depth: 8, colour: 'sewer', hazard: 'acid' });
sfm.placePlayerStart(4, 8, 0);
sfm.placeThing(28, 8, 'exit');
sfm.problems();                                                        // [] — swimming counts as a way through
```

`npm run map:water` (tools/water-demo.mjs) builds a bigger demo and saves it to
your Downloads folder.

### Playing and testing

| Call | Does |
| --- | --- |
| `play.simulate({ rise: 1 }, s)` | Swim up (`-1` swims down) for `s` seconds, as holding Space or C does. `jump` kicks upward, or climbs out at the top |
| `play.state().water` | `{ in, deep, swimming, under, breath, color, muffled }`: in water, deep, swimming, the eyes under water, seconds of air left (12 when full), the water's colour, sound muffled |
| `play.state().hazard` | `'acid'` and so on while in water that hurts |
| `play.state().audio.recent` | The last sounds played, including `water_in`, `water_out`, `wade`, `swim`, `bubbles`, `gasp`, `drown` |

Enemies: Hellhounds, Stalkers and Bloaters swim after the player; the others
wade but stay out of deep water. Rockets and fireballs slow down under water.

## Hands and floors that hurt (version 11)

### The player's hands

The hands holding every weapon in first person can have any skin: people of
every skin tone, machines, creatures, or a colour of your own. Gloves, sleeves,
size on screen and left-handed are set the same way.

```js
sfm.handLooks();   // { skins, gloves, sleeves, finishes, size: [60, 140], current }
sfm.setHands({ skin: 'skin7', gloves: 'tactical', sleeve: 'black' });   // returns the hands now
sfm.setHands({ skin: 'steel', gloves: 'none', sleeve: 'armor' });       // a robot
sfm.setHands({ skin: '#5aa0c8', finish: 'skin' });                      // a blue alien, own colour
sfm.setHands({ size: 85, left: true });                                 // smaller, left-handed
```

| Field | Values |
| --- | --- |
| `skin` | People `skin1` (very light) to `skin9` (deep); machines `steel`, `gunmetal`, `chrome`, `brass`, `android`; creatures `alien_green`, `alien_grey`, `alien_blue`, `alien_violet`, `undead`, `demon`, `orc`, `lizard`, `stone`, `shadow`, `ice`; or a colour `'#rrggbb'` |
| `finish` | How an own colour is shaded: `'skin'`, `'metal'` or `'matte'` |
| `gloves` | `'none'`, `'fingerless'` (fingertips stay bare), `'military'`, `'tactical'`, `'leather'`, `'work'`, `'scifi'`, `'gauntlet'` |
| `sleeve` | `'olive'`, `'black'`, `'navy'`, `'desert'`, `'grey'`, `'white'`, `'red'`, `'brown'`, `'armor'`, `'bare'` (bare arms in the skin colour), or `'#rrggbb'` |
| `size` | The weapon and hands on screen, 60 to 140 percent (100: as drawn) |
| `left` | `true`: left-handed (every weapon is held the other way round) |
| `x`, `y` | Move the weapon and hands right and down on screen (−60 to 60, pixels of a 640 × 400 view; 0: as drawn) |
| `sway` | How much they sway with walking and breathing, 0 to 200 percent (0: steady) |

An unknown skin, glove or sleeve throws an error that lists the right names. They
are kept in `gameSettings().hands` and go into exported games.

### Floors that hurt

A floor painted with the `floor_lava`, `floor_acid` or `floor_slime` texture
hurts by itself; `setHazard` is only needed to make another floor hurt.
`setHazard(cells, null)` on a lava floor keeps the texture and makes it harmless
(the cell's `hazard` is then `'none'`).

Enemies standing on a floor that hurts, or in water that hurts, take the same
damage every second. `setGameSettings({ hazardEnemies: false })` turns that off.

## Exporting several formats at once

`exportFormats` runs the same export session as the Export window. One snapshot
of the project is taken when it starts, and every file is made from it. Edits
made while it runs never get into the files, and the project itself is never
changed. The one exception: the first Android app export saves a signing key in
the project.

```js
sfm.exportFormatList()   // [{ id: 'html', name: 'Web page', file: '.html', available: true }, ...,
                         //  { id: 'dmg', available: false, reason: 'A disk image can only be made on a Mac...' }]
const r = await sfm.exportFormats({ formats: ['html', 'sfm', 'zip'], zip: { kind: 'complete' }, data: true })
r.summary                // 'Export complete: 3 of 3 files made...'
r.jobs                   // [{ format, file, status: 'completed', bytes, checks: [...], notes: [...], attempts, base64 }, ...]
```

- **Formats:** `html`, `windows`, `mac`, `linux`, `android`, `sfm` (the
  editable project) and `zip` (a package). `dmg` is refused with the reason:
  it can only be made on a Mac.
- **One file per format:** each format is its own job. If one fails, the others
  are still made: `status` is `'failed'` and `error` says why in plain words.
  The Export window's **Retry** makes only the failed job again.
- **The `scope` option:**
  - `'project'` (the default)
  - `'maps'`, `'campaigns'` or `'packs'`, with their `ids`: each becomes its
    own set of files
  - `'projects'`, with saved project ids: each project is exported as last
    saved
- **`zip`:** `{ kind: 'playable' | 'editable' | 'complete' | 'custom', parts }`.
  The parts are `project`, `assets`, `builtins`, `html`, `builds`, `docs` and
  `metadata`.
- **`checks` and `notes`:** `checks` lists what was verified before a file was
  marked completed. `notes` says what could not be checked here, such as a
  program a browser cannot start.
- **`data: true`:** adds each file as `base64`. Leave it out for big exports.
- **Busy:** a second call while an export is running returns null, and
  `lastError()` has the code `busy`.

## Version History and backups (sfm.backups)

Version History keeps earlier versions of a project in this browser. They are
stored apart from the saved project, each one read back and checked, with its
own pictures and sounds. It is the same history as the editor's
**History → Version History** window.

```js
await sfm.backups.create('Before my big change')   // a manual backup (unsaved changes included)
const list = await sfm.backups.list()               // newest first: { id, kind, reason, label, validated, restorable, ... }
const c = await sfm.backups.compare(list[1].id, 'now') // { same, sections: [{ title, lines }], notCompared }
await sfm.backups.restore(list[1].id)               // the current state is kept first; undo starts again
await sfm.backups.duplicate(list[1].id)             // a project of its own
sfm.backups.settings({ every: 5, keepAuto: 30 })    // backup settings (this browser)
```

- **When versions are made:** a version is made automatically:
  - when a project is opened;
  - every few minutes while editing, but only when something changed;
  - before every risky change: generating, replacing on every map, deleting a
    map, floor, episode, campaign, picture or sound, resizing a map, placing,
    renumbering or fixing checkpoints, changing the checkpoint behavior,
    importing, restoring, and replacing or deleting a project;
  - before `sfm.batch`. A burst of batches within 30 seconds shares one
    version, unless the owner edited by hand in between.
- **Checks before risky changes:** a risky change made through an edit must
  pass a check before it goes in. The project must still have its maps and
  its start map, and it must still load. If the check fails, nothing changes:
  a script's call throws, and the owner gets a note.
- **Clean-up:** by default each project keeps 20 automatic versions, 10 made
  before risky changes and 5 recovery copies. Older versions that duplicate
  another version go first. Manual versions, and the newest good version of
  each project, are never cleaned up.

## Reference

Every call, made from the same table as `sfm.help()` (src/api/help.ts). Types
are written like TypeScript: `integer` is a whole number, `CellPos` is a cell
`{ x, y }`, and `opts.name` is an option of the options object.

<!-- reference:start (made from src/api/help.ts; do not edit by hand) -->

### Help and undo

#### `help(name?)`

This reference: every call in one line, or one call in full.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | optional | A call, such as 'createRoom', 'play.start' or 'story.addDocument'. Left out: list every call. |

Returns: string: the text to read.

```js
console.log(sfm.help('createRoom'))
```

#### `lastError()`

Why the last call could not do what it was asked, or null after a success.

Returns: { code, message, hint } | null. code is a fixed word such as 'empty_space', 'off_map', 'not_open_floor' or 'bad_input'; the notes list them all.

Calls that cannot work here answer false or null and set this. Wrong input (an unknown texture, type, colour or option) throws an Error instead, and sets this too. The codes: 'off_map' (the place is not on the map), 'too_small' (a room smaller than the smallest one), 'empty_space' (nothing is built there), 'not_in_wall' (it must go in a wall), 'not_open_floor' (it must go on open floor), 'door_cell' (an enemy in a doorway), 'no_wall_beside' (no wall next to it to go on), 'no_wall_that_side' (no wall on the side asked), 'not_from_a_room' (a corridor between two points of empty space), 'same_point' (from a place to itself), 'exit_in_the_way' (the exit is on that cell), 'no_floor_above' (there is no floor above), 'no_such_floor' (no floor with that id), 'cannot_add_floor' (no more floors fit on this map), 'no_window_here' (a window needs open floor on two opposite sides), 'wrong_cell' (the cell is not the kind the call starts from), 'no_such_thing' (no object with that id on this map), 'not_a_switch' (the object is not a switch), 'not_a_door' (the cell is not a door or lift), 'nothing_selected' (no cells are selected), 'nothing_copied' (nothing was copied to paste), 'nothing_there' (only empty space there), 'nothing_given' (an empty list was given), 'no_such_problem' (no problem with that id), 'no_fix' (that problem has no one-click fix), 'cannot_fix' (the fix could not be made here), 'no_project' (no project is open), 'saving' (a save is still going on), 'import_failed' (the file could not be read), 'no_such_preset' (no export preset with that name or id), 'no_such_objective' (no objective with that id), 'not_ready' (the game cannot start yet; the message says what to fix), 'cannot_play' (the game cannot start now), 'already_playing' (a game is running already), 'timeout' (the game did not answer in time), 'not_here' (not in this game or mode), 'no_such_cutscene' (no cutscene with that id on this map), 'no_such_dialogue' (no dialogue with that id), 'no_dialogue' (no dialogue is on screen), 'no_choices' (the line on screen has no choices), 'no_such_choice' (no choice with that number), 'not_multiplayer' (only in a multiplayer match), 'not_dead' (the player is alive), 'too_soon' (the player cannot come back yet), 'not_host' (only the host of an online game can do that), 'no_invite' (the invite code could not be made), 'not_connected' (the reply code did not connect (the message says why)), 'bad_slot' (the host cannot kick themselves), 'no_such_player' (nobody is in that slot), 'bad_invite' (that invite code cannot be used (the message says why)), 'cannot_save' (the game cannot be saved now (the player is dead, the map is finished, or a cutscene or conversation is on)), 'no_quick_save' (there is no quick save to go back to), 'nothing_to_skip' (no story screen, document or artifact view is showing), 'busy' (the owner is drawing on the map with the mouse (painting, or dragging out a room, corridor, selection or object), or using the map's right-click menu or a slider or number in Properties, or is being asked whether to recover unsaved changes: every call that changes something does nothing until they are done), 'project_changed' (a batch was still running when the project it began on was replaced (opened again, another copy, recovered changes, another project): every change is refused until its function ends), 'stopped' (the owner pressed Stop while the batch ran: everything it changed was taken back, and every change is refused until its function ends), 'held' (the editor held that change back and did not make it: an AI batch is still working, or the map is a locked generated map (the message says which)), 'already_there' (the map is in that episode already), 'not_there' (the map is not in that episode), 'not_campaign' (only Campaign maps go in an episode), 'failed' (any other refusal; the message says why), 'bad_input' (wrong input: the call threw), 'error' (something else went wrong: the call threw).

```js
if (!sfm.placeDoor(9, 4)) console.log(sfm.lastError().message)
```

#### `batch(label, fn)`

Run fn; every change it makes becomes ONE undo step called label. If fn throws, its changes are undone.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `label` | `string` | required | The name of the undo step, e.g. "AI: build the hospital". |
| `fn` | `function` | required | Does the work: (sfm) => { … } or async (sfm) => { … }. It gets sfm as its argument. |

Returns: What fn returns (a Promise of it when fn is async). If fn throws, the error is passed on after the undo.

One batch at a time: while an async batch waits, another batch that waits too (an async fn, or one returning a promise) is refused; wait for the first, or start it with the sfm fn is given (await s.batch(…)) to make it part of the first. One that does not wait, started meanwhile by other code (not with that sfm), is an undo step of its own, kept if the waiting batch fails. A batch inside a batch is part of the outer one's undo step; if it fails, only its own changes are undone. While an async batch waits, the owner's editing waits too (the editor shows 'AI script working… Stop'; their changes are refused with a short note). Stop ends it: everything it changed is taken back, and every change it asks for after that is refused (lastError 'stopped') until its function ends. A batch is bound to the project open when it began: if that project is replaced while it runs (opened again, another copy of it, recovered changes, another project, or closed), the batch ends there, nothing of it is in the project open now, and every change asked for is refused (lastError 'project_changed') until its function ends. So open or create the project before the batch, not inside it. undo() and redo() cannot be used inside a batch. sfm.changes() then tells what the batch changed.

```js
sfm.batch('AI: two rooms', () => {
  sfm.createRoom(2, 2, 10, 8);
  sfm.createRoom(14, 2, 10, 8);
  sfm.connect({ x: 10, y: 5 }, { x: 15, y: 5 });
});
```

#### `changes()`

What the last few batches changed: maps, floors, cells and objects added, removed or changed.

Returns: { label, time, ok, error?, maps: { added, removed }, floors: [{ map, mapName, floor, floorName, status, cells: { added, removed, changed, area }, things: { added, removed, changed } }], other }[], oldest first (up to 10).

```js
sfm.changes().at(-1).floors[0].things.added
```

#### `undo()`

Undo the last step, as Ctrl+Z does.

Returns: void

Throws inside sfm.batch (the batch is one step: throw inside it to undo all of it).

```js
sfm.undo()
```

#### `redo()`

Redo the last undone step, as Ctrl+Y does.

Returns: void

```js
sfm.redo()
```

#### `history()`

The names of the steps Undo and Redo would take, oldest first.

Returns: { undo: string[], redo: string[] }

```js
sfm.history().undo.at(-1)   // "AI: two rooms"
```

#### `isDirty()`

Whether the open project has changes that are not saved.

Returns: boolean

```js
if (sfm.isDirty()) await sfm.save()
```

### Projects

#### `newProject(name, template?)`

Make a new project from a template, save it and open it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | The project name. |
| `template` | `string` | `'starter-room'` | What the first map starts as. A template id (sfm.templates() lists them). To start from: 'starter-room', 'two-rooms', 'courtyard-house', 'empty'. The 'game' templates are small ready-to-play games in a style: 'horror', 'classic', 'military', 'scifi', 'fantasy', 'survival'. |

Returns: Promise<void>

```js
await sfm.newProject('Hospital', 'empty')
```

#### `openProject(id)`

Open a project kept in this browser.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | Its id, from sfm.listProjects(). |

Returns: Promise<void>

```js
await sfm.openProject(sfm.listProjects()[0].id)
```

#### `listProjects()`

The projects kept in this browser.

Returns: { id, name, updatedAt, … }[]

```js
sfm.listProjects().map((p) => p.name)
```

#### `save()`

Save the open project in this browser.

Returns: Promise<boolean>: true when saved; false when it was not (no project, a save already running, it was saved in another tab or window meanwhile, or storage failed): sfm.lastError() says why.

When another tab or window saved the project meanwhile, nothing is replaced: the owner is asked which version to keep.

```js
await sfm.save()
```

#### `backupFile()`

The open project as a backup file (.sfm), for a script to write to disk. The owner opens it with Open → Import.

Returns: Promise<{ name, base64, bytes }>

```js
const f = await sfm.backupFile();   // in Node: fs.writeFileSync('My Game.sfm', Buffer.from(f.base64, 'base64'))
```

#### `importBackup(base64)`

Add a project from a backup file (.sfm, or an exported game .html) given as base64, and open it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `base64` | `string` | required | The file, base64-encoded. |

Returns: Promise<string | null>: the new project id, or null when the file cannot be read (sfm.lastError() says why).

If this browser already has that project, the import is added as a copy.

```js
const id = await sfm.importBackup(base64)
```

#### `getProject()`

A copy of the open project (changing it does nothing).

Returns: Project | null

```js
sfm.getProject().levels.map((l) => l.name)
```

#### `templates()`

The templates a new project or map can start from. group 'start': a plain start; group 'game': a small ready-to-play game in a style.

Returns: { id, name, description, group: 'start' | 'game' }[]

```js
sfm.templates()
```

### Releases (export and import)

#### `importPreview(from, pick?)`

What importing from another project would bring in, without changing anything: the preview the Import window shows.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `string` | required | A project id from sfm.listProjects() (not the open one), or a backup file (.sfm, or an exported game .html) as base64. |
| `pick` | `{ … }` | `{}` | What to bring in, by ids in the other project (left out: everything). A campaign brings its episodes and maps, an episode its maps; what they use comes too. |
| `pick.maps` | `string[]` | optional | Map ids. |
| `pick.campaigns` | `string[]` | optional | Campaign ids. |
| `pick.episodes` | `string[]` | optional | Episode ids. |
| `pick.sequences` | `string[]` | optional | Story sequence ids. |
| `pick.documents` | `string[]` | optional | Document ids. |

Returns: Promise<{ from, maps, campaigns, episodes, story: { sequences, documents, dialogues, speakers }, assets, sameAssets, settings, conflicts: { what, from, to }[], unsupported, missing, notes, count } | null>: names as they will be here; conflicts are the renamed ones ("Hospital" → "Hospital (Imported)"); sameAssets are pictures and sounds already here byte for byte (not copied again).

Unknown ids are refused with the list of what the other project has.

```js
const other = sfm.listProjects().find((p) => p.name === 'Hospital Pack').id
const p = await sfm.importPreview(other)
p.conflicts   // [{ what: 'map', from: 'Hospital', to: 'Hospital (Imported)' }]
```

#### `importProject(from, pick?)`

Import from another project the same safe way as the Import window: nothing here is replaced, and it is one undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `string` | required | A project id from sfm.listProjects() (not the open one), or a backup file (.sfm, or an exported game .html) as base64. |
| `pick` | `{ … }` | `{}` | What to bring in, by ids in the other project (left out: everything). |
| `pick.maps` | `string[]` | optional | Map ids. |
| `pick.campaigns` | `string[]` | optional | Campaign ids. |
| `pick.episodes` | `string[]` | optional | Episode ids. |
| `pick.sequences` | `string[]` | optional | Story sequence ids. |
| `pick.documents` | `string[]` | optional | Document ids. |

Returns: Promise<{ …the preview (sfm.importPreview), imported: number } | null>: what came in; null when nothing did (the project is as it was).

A name already used here gets " (Imported)" (then " (Imported 2)"), and every reference inside what comes in is updated. A picture or sound is shared with one here only when its file is the same byte for byte; a matching file name never merges two. All or nothing: if it cannot finish, the files it stored are removed again.

```js
const r = await sfm.importProject(other, { campaigns: [campaignId] })
r.imported   // maps, episodes, campaigns, sequences and documents added
```

#### `exportPreset.save(name, selection?)`

Save a named export preset in the project: what an exported game includes, by stable ids (a preset with that name is changed, keeping its id).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name, like "itch demo" (up to 60 letters). |
| `selection` | `{ … }` | `{}` | What to include. Ticking a map or an episode brings what it belongs to (its episode, its campaign); ticking inside a campaign keeps only what is ticked in it. The story, pictures and sounds they use always come. |
| `selection.campaigns` | `string[]` | optional | Campaign ids. |
| `selection.episodes` | `string[]` | optional | Episode ids. |
| `selection.maps` | `string[]` | optional | Map ids. |
| `selection.horde` | `boolean` | `false` | Every Horde map. |
| `selection.arena` | `boolean` | `false` | Every Deathmatch or Team map. |

Returns: { id, name, campaigns, episodes, maps, horde, arena } | null

Saved with the project (one undo step). One-click Export, and sfm.exportGame() without a preset, still include everything.

```js
sfm.exportPreset.save('itch demo', { campaigns: [campaignId], maps: [firstMapId] })   // Campaign 1, first map only
```

#### `exportPreset.list()`

The project's export presets, each with what it includes now and its problems (content it names that was deleted).

Returns: { id, name, campaigns, episodes, maps, horde, arena, includes: { campaigns, episodes, maps } (names), problems: string[] }[]

```js
sfm.exportPreset.list().map((p) => p.name)   // ['itch demo']
```

#### `exportPreset.delete(preset)`

Delete an export preset.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `preset` | `string` | required | Its name or id. |

Returns: boolean: true when done (or already so), false when it cannot find that preset; sfm.lastError() says why.

```js
sfm.exportPreset.delete('itch demo')
```

#### `exportSummary(preset?)`

What an export holds, as the Export window's summary shows it: everything, or what a preset includes; with the checks.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `preset` | `string` | optional | A preset name or id (left out: everything). |

Returns: { summary: { campaigns, episodes, campaignMaps, coopMaps, hordeMaps, deathmatchMaps, teamMaps, uniqueMaps, assets }, includes: { campaigns, episodes, maps } (names), plays, problems: { severity, message }[], stuck: { mapId, map, mode, reason }[] } | null. uniqueMaps counts each map once, whatever its types. stuck: the maps a player could not finish (the playability check; strict for the preset of a game pack).

```js
sfm.exportSummary('itch demo').summary.uniqueMaps   // 1
```

#### `exportGame(opts?)`

Export the game as one web page (.html), as Export does: everything, or what a saved preset includes. For a script to write to disk.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | Options. |
| `opts.preset` | `string` | optional | A preset name or id (left out: everything). |

Returns: Promise<{ name, base64, bytes, summary, stuck: { mapId, map, mode, reason }[] } | null>: null when a check stops the export (sfm.lastError() lists the problems). stuck: maps a player could not finish (the playability check); they do not stop an ordinary export, but a game pack's preset refuses them.

The page works offline on its own. Only the web page: for the other systems, the editable project (.sfm) or a ZIP package, several at once, use sfm.exportFormats.

```js
const f = await sfm.exportGame({ preset: 'itch demo' })   // in Node: fs.writeFileSync(f.name, Buffer.from(f.base64, 'base64'))
```

#### `exportFormatList()`

Every format the Export window lists, and whether this app can make it here (a .dmg cannot: it needs a Mac).

Returns: { id, name, file, available, reason? }[]

```js
sfm.exportFormatList().filter((f) => f.available).map((f) => f.id)   // ['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip', 'itch', 'steam']
```

#### `exportFormats(opts)`

Make several formats in one export session, as Export selected does: one snapshot of the project for every file, each file checked before it counts as made, a failed one never losing the others.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | required | What to make. |
| `opts.formats` | `string[]` | required | Format ids: 'html', 'windows', 'mac', 'linux', 'android', 'sfm' (editable project), 'zip' (package), 'itch' (itch.io upload folders and butler commands), 'steam' (SteamPipe content folders and app build script). Nothing is uploaded. |
| `opts.scope` | `'project' \| 'maps' \| 'campaigns' \| 'packs' \| 'projects'` | `'project'` | What to export: this project, or each chosen map, campaign, game pack or saved project as its own set of files. |
| `opts.ids` | `string[]` | optional | The maps, campaigns, game packs or projects (by id) for those scopes. |
| `opts.preset` | `string` | optional | Scope 'project': a saved export preset (name or id) for what the games include. |
| `opts.androidKind` | `'apk' \| 'studio'` | `'apk'` | Android: a signed app, or an Android Studio project. |
| `opts.zip` | `{ kind?, parts? }` | `{ kind: 'complete' }` | The package: kind 'playable' \| 'editable' \| 'complete' \| 'custom'; custom parts from 'project', 'assets', 'builtins', 'html', 'builds', 'docs', 'metadata'. |
| `opts.sfmWithoutKey` | `boolean` | `false` | The editable project without the Android signing key. |
| `opts.data` | `boolean` | `false` | Also return each made file's bytes as base64 (big: the game files are tens of MB). |

Returns: Promise<{ summary, notes, jobs: { id, unit, format, status, step, file, bytes, error, checks, notes, attempts, ms, base64? }[] } | null>: status 'completed', 'failed' (error says why) or 'skipped' (step says why). Null when it cannot start (sfm.lastError()).

Formats that cannot be made here (a .dmg) are refused with the reason. The Export window shows the same session: its files can be downloaded there too. Exporting never changes the project, except that the first Android app export keeps a new signing key in it.

```js
const r = await sfm.exportFormats({ formats: ['html', 'sfm', 'zip'], data: true })   // in Node: for (const j of r.jobs) if (j.base64) fs.writeFileSync(j.file, Buffer.from(j.base64, 'base64'))
```

### Maps and floors

#### `addMap(template?, name?)`

Add a map to the project and switch to it. Maps play in order.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `template` | `string` | `'empty'` | What it starts as. A template id (sfm.templates() lists them). To start from: 'starter-room', 'two-rooms', 'courtyard-house', 'empty'. The 'game' templates are small ready-to-play games in a style: 'horror', 'classic', 'military', 'scifi', 'fantasy', 'survival'. |
| `name` | `string` | optional | Its name (default: "Map 2" and so on). |

Returns: string: the new map id.

```js
const second = sfm.addMap('empty', 'The Basement')
```

#### `switchMap(id)`

Edit another map of the project.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The map id (sfm.getProject().levels[i].id). |

Returns: void

```js
sfm.switchMap(sfm.getProject().levels[0].id)
```

#### `getLevel()`

A copy of the map being edited: size, floors, cells, objects, atmosphere, story.

Returns: Level | null

```js
const { width, height } = sfm.getLevel()
```

#### `floors()`

The floors (storeys) of the current map, bottom to top, and which one is being edited.

Returns: { id, name, elevation, current }[]

```js
sfm.floors().find((f) => f.current).id
```

#### `switchFloor(which)`

Edit another floor of the current map.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `which` | `string \| integer` | required | A floor id, or its number from the bottom (0 = lowest). |

Returns: boolean: true when done (or already so), false when it cannot find that floor; sfm.lastError() says why.

```js
sfm.switchFloor(1)
```

#### `addFloor(where?)`

Add an empty floor on top of the building (or below it) and switch to it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `where` | `'top' \| 'bottom'` | `'top'` | Where it goes. |

Returns: string | null: the new floor id, or null when no more floors fit (sfm.lastError() says why).

```js
const upstairs = sfm.addFloor('top')
```

#### `setEnvironment(patch)`

The current map's atmosphere: sky, fog, darkness, light colour, music, rain. Only what is given changes.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | What to change. |
| `patch.sky` | `'sunny' \| 'cloudy' \| 'dusk' \| 'night'` | optional | The sky where ceilings are open (the fog colour follows it unless fogColor is given). |
| `patch.fogColor` | `string` | optional | A colour '#rrggbb'. |
| `patch.fogDensity` | `number` | optional | 0 (no fog) to 100 (very thick). |
| `patch.ambientLight` | `number` | optional | The darkest anything gets, 0 to 100. |
| `patch.lightTint` | `string` | optional | A colour '#rrggbb' mixed into all light ('#ffffff': none). |
| `patch.music` | `string \| null` | optional | One of your own sounds (an asset id from sfm.sounds()), or null for none. For a built-in tune use setMapMusic('hospital-ward'). |
| `patch.rain` | `boolean` | optional | Rain falls wherever the ceiling is open to the sky. |
| `patch.weather` | `string` | optional | Weather besides the rain: an id from sfm.weatherKinds() ('none' takes it away). A storm turns the rain on too. |
| `patch.weatherStrength` | `number` | optional | How strong the weather is, 0 to 100 (50 when not set). |
| `patch.acoustics` | `{ … } \| null` | optional | How the map sounds (environmental audio), replacing what it had: { room, size, decay, reflections, absorption, materials }. room: a kind of place from sfm.audioSettings().rooms (missing: worked out from the map); size, decay, reflections and absorption in percent (100: as found); materials: texture id → material from sfm.audioSettings().materials. null: all automatic. |

Returns: boolean: true when done (or already so).

Anything out of range (a sky that is not one of the four, fogDensity over 100, a music id that is not a sound of the project) throws, and nothing changes.

```js
sfm.setEnvironment({ sky: 'night', fogDensity: 30, rain: true })
```

#### `setWeather(kind, strength?)`

The current map's weather: snow, a storm (lightning, thunder, wind and rain), a blizzard, hail, a sandstorm, falling ash… It shows wherever the ceiling is open to the sky.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `kind` | `string` | required | An id from sfm.weatherKinds(), e.g. 'snow', 'storm', 'sandstorm'; 'none' for no weather. |
| `strength` | `number` | `50` | How strong, 0 to 100. |

Returns: boolean: true when done (or already so).

A storm also turns the rain on. Rain stays its own switch (setEnvironment({ rain })).

```js
sfm.setWeather('snow', 70)
```

#### `weatherKinds()`

Every kind of weather a map can have (for setWeather): id, name and what it does.

Returns: { id, name, hint }[]

```js
sfm.weatherKinds().map((w) => w.id)
```

#### `problems()`

The map checker: what is wrong with the current map (as in the Problems panel).

Returns: { id, severity: 'error' | 'warning' | 'info', message, hint?, at?, floorId?, fix: string | null }[]

Fix every error and warning; an info is only a note. `fix` says what sfm.fixProblem(id) would do (null: fix it by hand).

```js
sfm.problems().filter((p) => p.severity !== 'info')
```

#### `fixProblem(problem)`

Fix a problem as the "Fix it" button in the Problems panel does, as one undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `problem` | `string \| Problem` | required | The problem's id from sfm.problems() (e.g. 'no-start' or 'locked-no-key:204'), or the problem itself. |

Returns: { problem, did } | null: the id and what was done, or null when it has no one-click fix or cannot be fixed here; sfm.lastError() says why (no_such_problem, no_fix, cannot_fix).

Fixes: 'no-start' puts a player start in the first room, 'no-exit' an exit at the farthest spot the player can reach, 'locked-no-key' a key before the door, 'door-frame' removes a door not set in a wall. Problems with ids starting 'play-' (can the map be finished) are fixed as sfm.fixMap does, one at a time. It may switch to the floor it fixed.

```js
for (const p of sfm.problems()) if (p.fix) console.log(sfm.fixProblem(p.id)?.did)
```

#### `checkMap(mapId?)`

Can this map be finished? The deep check of keys, switches, doors, story events, solid objects and drops with no way back, on every difficulty.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map to check (from sfm.maps()). |

Returns: { mapId, name, ok, finishable, modes: { mode, ok, finishable, failures: { code, message, at? }[], warnings: { code, message, at? }[] }[] } | null: ok false when it can't be finished (failures say why and where); warnings are advice; finishable false with ok true: the checker couldn't prove it (too many switches and story steps): play it through.

Checked in each mode the map is for (Campaign or Co-op, Deathmatch, Team, Horde). Jumping counts when the game allows it. Codes include key-behind-own-door, door-never-opens, switch-behind-door, blocked-by-object, trap (a place with no way out), door-to-nowhere, too-complex (it can't prove it: play it through).

```js
const r = sfm.checkMap(); if (!r.ok) console.log(r.modes[0].failures.map((f) => f.message))
```

#### `fixMap(mapId?)`

Check the map and repair what stops it being finished, as one undo step (the "Check and fix map" button).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map to fix (from sfm.maps()). |

Returns: { mapId, ok, finishable, fixed: string[], left: string[] } | null: what was done, one sentence each, and what is left to fix by hand.

Repairs: moves a key to before its door, puts in a switch for a door that has none (or moves one that is behind its door), takes away a solid object in the way, adds a teleporter out of a pit with no way back, puts a health pack in an empty sealed room, moves a start or item to where the player gets to. The map is not changed when there is nothing to fix. Ctrl+Z undoes it.

```js
console.log(sfm.fixMap().fixed)
```

#### `checkCampaign(campaignId?)`

Check every map of a campaign, in order, as it is played: which can't be finished.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `campaignId` | `string` | `the first campaign, else every episode, else the start map` | The campaign's id (what sfm.story.addCampaign returned, or sfm.getProject().campaigns). |

Returns: { ok, maps: { mapId, name, mode, ok, failures }[], problems: string[], unproven: string[] } | null: problems has one sentence for each map that can't be finished; unproven, one for each the checker couldn't prove either way.

```js
const r = sfm.checkCampaign(); if (!r.ok) console.log(r.problems)
```

#### `placeCheckpoints(mapId?, opts?)`

Place checkpoints on a Campaign or Co-op map, between the start and the exit along the way through, by the same rules as the map generator (one undo step: "Place checkpoints for me").

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |
| `opts` | `{ … }` | `{}` | The options. |
| `opts.density` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | How many: Normal is about 1 on a small map, 2-3 medium, 3-5 large, 5-7 huge. |

Returns: { mapId, placed: { id, n, floor, x, y, angle, reason }[], order: { id, n }[], target, skipped: string[], warnings: string[] } | null: the checkpoints added (reason: why there, such as "just past the red door"), every checkpoint's number after, how many were aimed for, places one was wanted but none could safely go, and warnings.

Checkpoints go after keys, locked doors, switches, one-way drops and lifts, before the boss, and every so often on long stretches; never in fights, ambush areas, doorways, hazards, water, lifts, side rooms, dead ends or secrets, the open space round the player start (what it sees within 16 cells with no door, wall or step down between), or next to the start or the exit. Each faces the way on. Checkpoints already on the map stay where they are and all are numbered in the order the player reaches them. Fails (null, not_here) on Deathmatch, Team and Horde maps.

```js
const r = sfm.placeCheckpoints(undefined, { density: 'normal' }); console.log(r.placed.map((c) => `${c.n}: ${c.reason}`))
```

#### `checkCheckpoints(mapId?)`

Check a map's checkpoints, in plain words (it changes nothing).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |

Returns: { mapId, ok, safe, checked, passed: string[], failed: { rule, severity: 'error' | 'warning', message, id?, n?, at?: { floor, x, y }, fix: 'move' | 'remove' | 'turn' | 'renumber' | null, suggestion? }[], warnings: (same)[], suggestions: string[], numbering: { byPath, ok, why?, order: { id, n, was, place: 'main' | 'branch' | 'unreachable' | 'unused' }[], warnings: string[] } } | null: safe false when a checkpoint is unreachable or could leave a player unable to finish after dying; warnings are advice; numbering: the order by the player's path (n) against the numbers now (was), byPath false when the numbers were set by hand, ok false (why) when the map has no way through to number them by.

Rules: every checkpoint can be reached; the exit can still be reached after coming back to it (co-op: also later); numbers go up along the way to the exit; none can be reached before the progress it comes after (a key, a door, a switch, a story step); on the main way; not in a doorway, hazard, water, lift, fight, trap or crowded spot or the open space round the start, or next to the start or exit; facing the way on (not a wall, and not back the way the player came); not two in one room.

```js
const r = sfm.checkCheckpoints(); if (!r.ok) console.log([...r.failed, ...r.warnings].map((f) => f.message))
```

#### `renumberCheckpoints(mapId?)`

Number the checkpoints in the order the player reaches them (nothing moves; one undo step: "Renumber checkpoints by player progression"). A map whose numbers were set by hand goes back to path order.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |

Returns: { mapId, ok, changed, order: { id, n }[], notes: string[] } | null: how many numbers changed, the order after, and notes (side branches, unreachable checkpoints); ok false: the map has no way through to number them by (the note says why) and the numbers stay.

The editor does this by itself about half a second after any change that could alter the way through, on every Campaign and Co-op map (not on one whose numbers were set by hand). The rule: where the player first passes each checkpoint on the way from the start to the exit, keys, doors, switches, story steps, stairs and lifts included; one off the way is numbered where its branch leaves it; one that can't be reached goes last. Each map counts from 1.

```js
sfm.renumberCheckpoints()
```

#### `fixCheckpoints(mapId?, opts?)`

Fix checkpoint problems (one undo step: "Fix checkpoint problems"): turn, renumber, and when asked move or remove.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |
| `opts` | `{ … }` | `{}` | What it may do besides turning and renumbering. |
| `opts.move` | `boolean` | `false` | Move a checkpoint in a bad spot to the nearest safe one. |
| `opts.remove` | `boolean` | `false` | Remove a checkpoint with no safe spot nearby (the rest are renumbered). |

Returns: { mapId, fixed: string[], left: string[], safe } | null: what was done, one sentence each, and what is left.

```js
console.log(sfm.fixCheckpoints(undefined, { move: true }).fixed)
```

#### `checkSpawns(mapId?)`

Check every spawn point of a map with the game's own collision (the "Check spawn points" button): the player start, co-op, deathmatch and team starts, checkpoints and teleporter landing spots, in every mode the map is for. It changes nothing.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |

Returns: { mapId, ok, checked, unsafe, ms, spawns: { id, type, kind: 'start' | 'coop' | 'dm' | 'red' | 'blue' | 'checkpoint' | 'landing', label, floor, x, y, modes, ok, reasons: { code, text }[], why, safe: { floor, x, y, steps } | null }[] } | null: every spawn point, each with ok, the reasons it is unsafe in plain words (code: wall, ceiling, no_floor, pit, door, doorway, window, prop, enemy, player, hazard, deep_water, lift, stuck, cut_off, outside), and for an unsafe one the nearest safe spot (null: none near).

A spawn point is safe when the player's whole body fits there (the game's player size, every wall, ceiling, closed door and solid object), there is solid floor under it that does not hurt, and a real step away from it is possible. Enemies count for the starts players are on as the map begins. The same check runs on every generated map, and the Problems panel lists unsafe ones (id 'spawn-unsafe:<thing id>').

```js
const r = sfm.checkSpawns(); for (const s of r.spawns.filter((s) => !s.ok)) console.log(s.why, s.safe)
```

#### `fixSpawns(mapId?, opts?)`

Move each unsafe spawn point of a map to its nearest safe spot (the "Fix spawn points" button), as one undo step ("Fix spawn points"). Every move is said in Activity and on screen.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | `the open map` | The map (from sfm.maps()). |
| `opts` | `{ … }` | `{}` | The options. |
| `opts.only` | `string[]` | optional | Only these spawn points (thing ids from sfm.checkSpawns()). |

Returns: { mapId, moved: { id, label, kind, from: { floor, x, y }, to: { floor, x, y }, steps, why }[], left: (as checkSpawns)[], said } | null: what moved where and why, and what is still unsafe (to be moved by hand). Null when nothing could be moved to a safe spot.

The nearest safe spot is found by walking over open floor from the spawn point: never through a wall, a door or a window, never into a secret area or onto a floor that hurts, and a team start stays nearer its own side. A move that would not make it safe is not made. sfm.undoSpawnFix() or sfm.undo() puts them back.

```js
const r = sfm.fixSpawns(); console.log(r.moved.map((m) => `${m.label}: ${m.to.x}, ${m.to.y}`))
```

#### `undoSpawnFix()`

Take the last spawn fix back (the "Undo spawn fix" button), when it is the last change.

Returns: string | null: what it said; null when the last change was not a spawn fix.

```js
sfm.fixSpawns(); sfm.undoSpawnFix()
```

### Map types and modes

#### `mapTypes(mapId?)`

What a map is for: Campaign (story maps in episodes), Co-op, Deathmatch, Team deathmatch and Horde. A map can be for several.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | optional | The map (default: the current map). |

Returns: { campaign, coop, deathmatch, team, horde }: each true or false.

```js
sfm.mapTypes().horde
```

#### `setMapTypes(mapId, types)`

Change what a map is for (as Map properties → "This map is for" does). Types left out stay as they are. One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mapId` | `string` | required | The map. |
| `types` | `{ … }` | required | The types to change, e.g. { horde: true, campaign: false }: campaign, coop, deathmatch, team, horde. |

Returns: { campaign, coop, deathmatch, team, horde }: the map's types now.

Only Campaign maps go in episodes; taking Campaign off a map in an episode keeps it there and the checker says the campaign skips it. While multiplayer is off, the multiplayer types are kept, not used.

```js
sfm.setMapTypes(sfm.getLevel().id, { deathmatch: true, team: true })
```

#### `mapsByType(type)`

The maps marked for a type, in the project order.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `type` | `'campaign' \| 'coop' \| 'deathmatch' \| 'team' \| 'horde'` | required | The type. |

Returns: { id, name }[]

```js
sfm.mapsByType('horde').map((m) => m.name)
```

#### `setMultiplayer(on)`

MULTIPLAYER on or off (the switch at the top of Game settings). On adds Co-op, Horde and Deathmatch to the game's title screen; off hides them in the game and the editor. Nothing is deleted.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `on` | `boolean` | required | true: on. |

Returns: boolean: the new state.

```js
sfm.setMultiplayer(true)
```

#### `newMap(opts?)`

A new map made for a type, with its starter markers, as the Maps panel's New map buttons make it. It becomes the current map.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | What to make. |
| `opts.type` | `'campaign' \| 'coop' \| 'horde' \| 'arena'` | `'campaign'` | campaign: Campaign + Co-op, a player start. coop: Co-op only. horde: Horde, a player start and 2 Horde entries. arena: Deathmatch + Team, 4 Deathmatch starts. |
| `opts.name` | `string` | optional | Its name (default: "Map 2" and so on). |
| `opts.template` | `string` | `'starter-room'` | What it starts as. A template id (sfm.templates() lists them). To start from: 'starter-room', 'two-rooms', 'courtyard-house', 'empty'. The 'game' templates are small ready-to-play games in a style: 'horror', 'classic', 'military', 'scifi', 'fantasy', 'survival'. |

Returns: { id, name, types, markers }: markers counts its objects by type, e.g. { player_start: 1, horde_spawn: 2 }.

```js
const pit = sfm.newMap({ type: 'arena', name: 'The Pit' })
```

#### `addMapToEpisode(episodeId, mapId, opts?)`

Put a map in an episode. Only Campaign maps go in episodes; makeCampaign: true makes it one too (one undo step).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `episodeId` | `string` | required | The episode (sfm.story.episodes()). |
| `mapId` | `string` | required | The map. |
| `opts` | `{ … }` | `{}` | Where. |
| `opts.index` | `integer` | optional | Its place, from 0 (default: at the end). |
| `opts.makeCampaign` | `boolean` | `false` | Make it a Campaign map if it is not. |

Returns: boolean: false if it is there already or is not a Campaign map (sfm.lastError() says why).

```js
sfm.addMapToEpisode(ep, sfm.getLevel().id, { index: 0 })
```

#### `removeMapFromEpisode(episodeId, mapId)`

Take a map out of an episode. The map stays in the project.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `episodeId` | `string` | required | The episode. |
| `mapId` | `string` | required | The map. |

Returns: boolean: false if it was not in the episode.

```js
sfm.removeMapFromEpisode(ep, mapId)
```

#### `moveMapInEpisode(episodeId, mapId, index)`

Move a map to another place in its episode (the order players play them in).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `episodeId` | `string` | required | The episode. |
| `mapId` | `string` | required | The map. |
| `index` | `integer` | required | Its new place, from 0. |

Returns: boolean: false if it is not in the episode.

```js
sfm.moveMapInEpisode(ep, mapId, 0)
```

### Building

#### `createRoom(x, y, w, h, opts?)`

A rectangular room with its walls. The floor inside runs from x+1 to x+w-2 and y+1 to y+h-2.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Left edge (its wall), in cells. |
| `y` | `integer` | required | Top edge (its wall), in cells. |
| `w` | `integer` | required | Width with the walls, 3 or more. |
| `h` | `integer` | required | Height with the walls, 3 or more. |
| `opts` | `{ … }` | `{}` | How it looks. |
| `opts.wall` | `string` | `'wall_concrete'` | Wall texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.floor` | `string` | `'floor_concrete'` | Floor texture id (sfm.textures(), or your own from sfm.art()); 'open' makes a hole down to the floor below, never 'sky'. |
| `opts.ceiling` | `string` | `'ceil_panels'` | Ceiling ('sky': open to the sky) texture id (sfm.textures(), or your own from sfm.art()). |
| `opts.floorHeight` | `number` | `0` | Floor height in steps (8 steps = one wall). |
| `opts.roomHeight` | `number` | `8` | Floor to ceiling in steps (at least 6, the player). |

Returns: boolean: true when done (or already so), false when it cannot build there (too small, or not inside the map); sfm.lastError() says why.

Rooms that overlap or touch join up (walls only go where the map was empty). Options left out use the defaults, never the editor's brush.

```js
sfm.createRoom(2, 2, 12, 10, { roomHeight: 24, wall: 'wall_brick' })   // inside x 3..12, y 3..10
```

#### `addRoomPreset(x, y, w, h, preset, opts?)`

A furnished room in a style (office, lab, ward, bunker, cave…): its walls, floor, ceiling, light and furniture in one go.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Left edge (its wall), in cells. |
| `y` | `integer` | required | Top edge (its wall), in cells. |
| `w` | `integer` | required | Width with the walls, 3 or more. |
| `h` | `integer` | required | Height with the walls, 3 or more. |
| `preset` | `string` | required | The style: 'office', 'security', 'server', 'cellblock', 'apartment', 'shop', 'restaurant', 'cafeteria', 'classroom', 'police', 'fire_station', 'library', 'bathroom', 'locker_room', 'garage', 'parking', 'subway', 'street', 'courtyard', 'rooftop', 'atrium', 'garden', 'ruined_building', 'storage', 'warehouse', 'engine', 'factory', 'racked_store', 'loading_bay', 'generator', 'control', 'mine', 'maintenance', 'bunker', 'armory', 'barracks', 'command', 'checkpoint', 'hangar', 'depot', 'trench', 'field_tent', 'motor_pool', 'extraction', 'military_facility', 'ward', 'morgue', 'operating', 'clinic', 'asylum', 'classroom_abandoned', 'hotel_room', 'sewer', 'catacomb', 'chapel', 'ritual', 'flesh_pit', 'fungal', 'quarantine', 'abandoned_hospital', 'abandoned_house', 'lab', 'reactor', 'ship_corridor', 'ship_bridge', 'observation_deck', 'cryo_bay', 'hive', 'corrupted_lab', 'terraform', 'teleporter', 'holo_suite', 'alien_world', 'space_station', 'alien_facility', 'cyberpunk', 'hall', 'castle_hall', 'throne_room', 'dungeon_cell', 'tower', 'temple', 'crypt', 'village_house', 'magic', 'old_library', 'tavern', 'stable', 'longhouse', 'castle_keep', 'ruin', 'jungle_ruin', 'crystal_cave', 'bronze_house', 'market', 'palace', 'minoan', 'tomb', 'harbour_store', 'egypt_street', 'riverbank', 'desert_village', 'pyramid', 'necropolis', 'temple_court', 'meso_street', 'ziggurat', 'palace_court', 'bronze_fort', 'citadel', 'harbour', 'indus_street', 'farm_village', 'canal', 'ancient_battlefield', 'caravan', 'quarry', 'copper_mine', 'bronze_workshop', 'shipyard', 'cave', 'cabin', 'yard', 'cavern', 'volcanic_cave', 'forest', 'autumn_forest', 'ancient_forest', 'redwood', 'coastal_forest', 'rainforest', 'jungle', 'bamboo', 'savanna', 'grassland', 'alpine', 'desert', 'rocky_desert', 'canyon', 'badlands', 'salt_flat', 'oasis', 'mountain', 'snowy_peak', 'snowfield', 'tundra', 'glacier', 'swamp', 'marsh', 'mangrove', 'delta', 'river', 'lake', 'waterfall', 'beach', 'sea_cliff', 'atoll', 'ocean', 'reef', 'abyss', 'volcanic', 'lava_field', 'wasteland', 'fern_forest', 'jurassic', 'cretaceous', 'fern_prairie', 'nesting', 'floodplain', 'volcanic_island', 'prehistoric_coast', 'ancient_river', 'swamp_forest', 'tar_pit', 'fossil_bed', 'dino_cave', 'predator', 'migration', 'watering_hole', 'steppe', 'mammoth_plain', 'glacial_valley', 'permafrost', 'megafauna_forest', 'ice_cave', 'corridor', 'escape', 'crawlspace', 'stairwell', 'shaft', 'chamber', 'arena', 'boss_arena', 'sunken_hall', 'trap_room', 'puzzle_room', 'treasure', 'vault', 'observation', 'walkway', 'cliff_path', 'village_street', 'ship_deck', 'scaffold_yard'. sfm.roomPresets() describes them. |
| `opts` | `{ … }` | `{}` | Changes to the style. |
| `opts.wall` | `string` | optional | Wall texture id instead of the style's. |
| `opts.floor` | `string` | optional | Floor texture id instead of the style's. |
| `opts.ceiling` | `string` | optional | Ceiling texture id instead of the style's ('sky': open to the sky). |
| `opts.floorHeight` | `number` | `0` | Floor height in steps (8 steps = one wall). |
| `opts.roomHeight` | `number` | `8` | Floor to ceiling in steps (at least 6, the player). |

Returns: boolean: true when done (or already so), false when it cannot build there (too small, or not inside the map); sfm.lastError() says why.

The furniture stands in the corners and along the walls, with the middle of each wall, the cell inside it and the cells in front of doorways left clear, so the room can be walked through. It is all ordinary objects: move or delete any of it. Some styles have a centre (see sfm.roomPresets()): in a room at least 4 × 4 inside, the middle, inside a one-cell ring along the walls, gets its own floor, raised (a dais), sunk (a pit, maybe of lava or acid, which hurt) or under water up to the ring. The ring stays dry and level.

```js
sfm.addRoomPreset(2, 2, 12, 9, 'lab')
```

#### `roomPresets()`

The room styles addRoomPreset and buildLevel take.

Returns: { id, name, group, description, wall, floor, ceiling, centre? }[]. group: the list it is shown in ('Modern', 'Nature'…). centre, for styles with one: { floor?, height?, water?: { depth, color }, side? }: the middle's floor texture, how many height steps it is raised (more than 0) or sunk (less than 0), the water filling it up to the ring, and the texture of the step.

```js
sfm.roomPresets().filter((p) => p.centre?.water).map((p) => p.id)
```

#### `buildLevel(plan, opts?)`

A whole map from a short plan: named rooms, links between them (corridors, doors, locked doors with their keys), objects by room, a start and an exit.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `plan` | `{ … }` | required | What to build. |
| `plan.name` | `string` | `'Map 1'` | The map name. |
| `plan.width` | `integer` | `48` | Map width in cells, 8 to 512. |
| `plan.height` | `integer` | `48` | Map height in cells, 8 to 512. |
| `plan.environment` | `{ … }` | optional | Sky, fog, darkness, rain, as setEnvironment takes (and checked the same way). |
| `plan.rooms` | `{ … }[]` | required | Rooms: { id, x, y, w, h, preset?, wall?, floor?, ceiling?, light?, floorHeight?, ceilingHeight? }. x, y, w, h include the walls. Rooms may share a wall but not overlap. A preset (see sfm.roomPresets()) gives a room its look and furniture. light is 0 to 100; floorHeight -64 to 122 and ceilingHeight up to 128, at least 6 above the floor (in steps; 8 = one wall). |
| `plan.links` | `{ … }[]` | optional | Links: { from, to, door?, key?, width?, wall?, floor?, ceiling? }. A corridor from room `from` to room `to`, 1 to 3 cells wide; door: true (or a door texture id) puts a door where it meets `to`; key: 'red' \| 'blue' \| 'yellow' locks it and puts the key in `from`. |
| `plan.things` | `{ … }[]` | optional | Objects: { type, room, count?, props? }. count is 1 to 50. type is a thing type (enemy_zombie, weapon_shotgun, pickup_health…) or a decoration (deco_crate); they are spread over the room's free cells. Enemies face the start. props are the settings that type has (see setThingProps). |
| `plan.start` | `string` | required | The room the player starts in (as near its middle as there is free, dry floor that does not hurt, facing the first link). Keys, objects and the exit also go only on such floor. |
| `plan.exit` | `string` | optional | The room with the level exit (put at its spot farthest from the start). |
| `opts` | `{ … }` | `{}` | Where it goes. |
| `opts.replace` | `boolean` | `false` | true: replace the open map; false: add it as a new map and open it. |

Returns: { mapId, notes, problems }: notes say in plain words what in the plan could not be done; problems are the map checker's (as sfm.problems()).

One undo step. Corridors run straight between rooms that face each other, else with one bend; they use the default look unless a link gives one. Unknown textures, a misspelt key in a room, link or object, and a number out of its range throw; an unknown room, preset or object is left out and named in notes. Check notes and problems, then play-test.

```js
sfm.buildLevel({
  rooms: [
    { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
    { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
  ],
  links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],
  things: [{ type: 'enemy_zombie', room: 'lab', count: 3 }, { type: 'weapon_shotgun', room: 'lobby' }],
  start: 'lobby',
  exit: 'lab',
})
```

#### `connect(from, to, opts?)`

A corridor between two points (an L shape). It cuts through walls on the way.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `CellPos` | required | Where it starts, { x, y }: in a room, or on its wall. |
| `to` | `CellPos` | required | Where it ends, { x, y }. |
| `opts` | `{ … }` | `{}` | How it looks. |
| `opts.width` | `integer` | `1` | Width in cells, 1 to 4. |
| `opts.bend` | `'horizontal-first' \| 'vertical-first'` | `'horizontal-first'` | Which way it goes first. |
| `opts.wall` | `string` | `'wall_concrete'` | Wall texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.floor` | `string` | `'floor_concrete'` | Floor texture id (sfm.textures(), or your own from sfm.art()); 'open' makes a hole down to the floor below, never 'sky'. |
| `opts.ceiling` | `string` | `'ceil_panels'` | Ceiling texture id (sfm.textures(), or your own from sfm.art()). |

Returns: boolean: true when done (or already so), false when it cannot dig one there (both ends in empty space, or off the map); sfm.lastError() says why.

New floor takes the height of the room it starts in.

```js
sfm.connect({ x: 12, y: 6 }, { x: 19, y: 6 }, { width: 2 })
```

#### `createStairs(from, to, opts?)`

Straight stairs from one point towards another, one stair per cell.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `CellPos` | required | The first stair, { x, y }. The stairs start from the floor height just before it. |
| `to` | `CellPos` | required | The last stair (it sets the direction and length). |
| `opts` | `{ … }` | `{}` | How they rise and look. |
| `opts.direction` | `'up' \| 'down' \| 'next-floor'` | `'up'` | 'next-floor': climb exactly to the floor above (as many stairs as needed). |
| `opts.stepHeight` | `1 \| 2` | `1` | Height of each stair in steps (the player climbs up to 2). |
| `opts.width` | `integer` | `1` | Width in cells, 1 to 4. |
| `opts.step` | `string` | `'trim_step'` | Riser texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.wall` | `string` | `'wall_concrete'` | Wall (built beside the stairs) texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.floor` | `string` | `'floor_concrete'` | Floor texture id (sfm.textures(), or your own from sfm.art()); 'open' makes a hole down to the floor below, never 'sky'. |
| `opts.ceiling` | `string` | `'ceil_panels'` | Ceiling texture id (sfm.textures(), or your own from sfm.art()). |

Returns: boolean: true when done (or already so), false when it cannot build them (the same point twice, off the map, or no floor above); sfm.lastError() says why.

```js
sfm.createStairs({ x: 8, y: 5 }, { x: 15, y: 5 }, { stepHeight: 2 })
```

#### `addStep(at, opts?)`

One step, as a click with the Stairs tool's "One step at a time": a new step on open floor (it climbs east), or, right in front of the top step of a staircase, the next step of it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `at` | `CellPos` | required | Where the step goes, { x, y }: open floor, or the cell just past the top step of a staircase. |
| `opts` | `{ … }` | `{}` | How high and wide, and how it looks. |
| `opts.stepHeight` | `1 \| 2` | `1` | How much higher than the floor (or the step before) it is, in height steps (the player climbs up to 2). |
| `opts.width` | `integer` | `1` | Width in cells, 1 to 4 (the next step of a staircase is as wide as it). |
| `opts.step` | `string` | `'trim_step'` | Riser texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.wall` | `string` | `'wall_concrete'` | Wall (built beside it) texture id (sfm.textures(), or your own from sfm.art()); never 'open' or 'sky'. |
| `opts.floor` | `string` | `'floor_concrete'` | Floor texture id (sfm.textures(), or your own from sfm.art()); 'open' makes a hole down to the floor below, never 'sky'. |
| `opts.ceiling` | `string` | `'ceil_panels'` | Ceiling texture id (sfm.textures(), or your own from sfm.art()). |

Returns: boolean: true when done (or already so), false when it cannot put a step there (off the map, a wall, door, window, lift or opening there, another staircase's step, too little headroom, or the stairs already reach the floor in front); sfm.lastError() says why.

Each call is one undo step. Steps that reach the floor above open it over them, as dragged stairs do.

```js
sfm.addStep({ x: 8, y: 5 }); sfm.addStep({ x: 9, y: 5 }); sfm.addStep({ x: 10, y: 5 })
```

#### `placeDoor(x, y, opts?)`

A door in a doorway: across a corridor, or in a wall between two rooms.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `opts` | `{ … }` | `{}` | Lock and look. |
| `opts.key` | `'red' \| 'blue' \| 'yellow' \| null` | `null` | The key it needs (null: none). |
| `opts.remote` | `boolean` | `false` | true: it opens only with a linked switch or button (linkSwitch). |
| `opts.texture` | `string` | `'door_metal'` | Door texture id (sfm.textures(), or your own from sfm.art()). |

Returns: boolean: true when done (or already so), false when it cannot go there (empty space, off the map, or out in the open with no wall beside it); sfm.lastError() says why.

```js
sfm.placeDoor(15, 6, { key: 'red' })
```

#### `placeWindow(x, y, size?)`

Cut a window into a wall that has open floor on both sides.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `size` | `'small' \| 'large'` | `'small'` | How tall it is. |

Returns: true, or a string saying why it cannot go there (also in sfm.lastError()).

```js
sfm.placeWindow(13, 5)
```

#### `paint(cells, what, texture?)`

Paint cells as wall, floor or ceiling, or erase them to empty space.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |
| `what` | `'wall' \| 'floor' \| 'ceiling' \| 'erase'` | required | What they become. 'ceiling' only repaints the ceiling of open cells. |
| `texture` | `string` | optional | The texture (default: 'wall_concrete', 'floor_concrete' or 'ceil_panels', never the editor's brush). |

Returns: boolean: true when done (or already so), false when it cannot paint there (all the cells are off the map, or a ceiling with no open floor); sfm.lastError() says why.

Objects in cells that become wall or empty space are removed.

```js
sfm.paint([{ x: 5, y: 3 }, { x: 5, y: 4 }], 'wall', 'wall_brick')
```

#### `fill(x, y, layer, texture?)`

Paint-bucket fill from a cell: the connected floor, wall run or ceiling with the same texture.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `layer` | `'floor' \| 'wall' \| 'ceiling'` | required | What to fill. 'floor' on empty space fills the enclosed empty area with floor. |
| `texture` | `string` | optional | The texture (default: 'floor_concrete', 'wall_concrete' or 'ceil_panels'). |

Returns: boolean: true when done (or already so), false when it cannot fill from there (off the map, or the wrong kind of cell); sfm.lastError() says why.

```js
sfm.fill(5, 5, 'floor', 'floor_tile')
```

#### `getCell(x, y)`

A copy of one cell of the floor being edited.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: { kind: 'empty' | 'wall' | 'floor', wall, floor, ceiling, floorHeight, ceilingHeight, light, door, … } | null (off the map)

```js
sfm.getCell(4, 4).kind
```

#### `textures(filter?)`

The built-in textures, searchable: by words (name, tags such as cracked, rust or hospital, packs), category, the surface they suit, or pack.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `filter` | `string \| { … }` | optional | Words to search for (name, tags, packs), or the options below. Left out: every texture. |
| `filter.search` | `string` | optional | Words that must all appear in its id, name, category, tags or packs, e.g. 'cracked concrete'. |
| `filter.category` | `'wall' \| 'floor' \| 'ceiling' \| 'door' \| 'trim'` | optional | Its category. |
| `filter.surface` | `'wall' \| 'floor' \| 'ceiling' \| 'step' \| 'door'` | optional | A surface it suits (as the editor's lists offer them): walls take wall, trim and door textures; steps (the faces of raised floors) take trim and wall ones. |
| `filter.pack` | `string` | optional | A genre pack: 'urban', 'industrial', 'military', 'classic', 'horror', 'scifi', 'nature', 'postapoc', 'medieval', 'fantasy', 'ancient', 'hunting', 'prehistoric'. |
| `filter.match` | `'all' \| 'any'` | `'all'` | 'all': every search word must match; 'any': at least one (those matching more words come first). |

Returns: { id, name, category, surfaces, packs, tags, avg }[], best matches first (whole words, and the words together in the name, count most): surfaces are the ones it suits; avg is its average colour. An empty list when nothing matches.

'sky' (a ceiling open to the sky) and 'open' (a floor with a hole) are allowed too, and your own from sfm.art(). Condition words (cracked, damaged, rust, worn, stained, broken, abandoned, clean…) are tags: search for them.

```js
sfm.textures({ surface: 'floor', search: 'cracked concrete' }).map((t) => t.id)
```

#### `replaceTexture(from, to?, opts?)`

Replace a texture wherever it is used: on one surface or all, in some rooms or everywhere, on this map or every map. With from null: every missing texture (a broken reference). One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `string \| null` | required | The texture to replace, or null for every texture that does not exist. |
| `to` | `string` | optional | The texture to put in its place. Left out with from null: the default of each surface (wall_concrete, floor_concrete, ceil_panels, door_metal, trim_step). |
| `opts` | `{ … }` | `{}` | Where. |
| `opts.surface` | `'wall' \| 'floor' \| 'ceiling' \| 'step' \| 'door'` | optional | Only this surface (step: the faces of steps, raised or sunken floors, holes and window frames). Left out: all. |
| `opts.rooms` | `'selection' \| { … } \| { … }[]` | optional | Only these rooms on the floor being edited: a cell in the room { x, y }, a rectangle { x, y, w, h } (walls on its edge), a list of them, or 'selection'. Their walls, doors and windows count too. |
| `opts.map` | `string` | optional | A map id, or 'all' for every map. Left out: the open map (all its floors). |

Returns: { replaced, surfaces: { wall, floor, ceiling, step, door }, maps: [{ id, name, replaced }] } (counts of uses changed; 0 when nothing used it; a floor cell counts as a step use only where its face shows, though flat cells take the new texture too, for steps made later), or null when the rooms are not there (sfm.lastError() says why).

'sky' only goes on ceilings and 'open' only on floors (give surface). A from that is no texture and is used nowhere throws (a typo). Replacing floor_lava, floor_acid or floor_slime on a floor made to hurt with it (setHazard) takes the hurt with it: the floor then hurts only if its new picture does, so it never burns without looking like it.

```js
sfm.replaceTexture('floor_concrete', 'floor_tile_cracked', { surface: 'floor' })
sfm.replaceTexture(null) // every missing texture back to the default
```

#### `applyRoomStyle(rooms, style, opts?)`

Give existing rooms a room style's look (sfm.roomPresets()): floor, ceiling, walls and light, and its furniture only when asked; or a look of your own ({ floor, ceiling, wall, light }). One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `rooms` | `'selection' \| { … } \| { … }[]` | required | A cell in the room { x, y } (the room round it, as selectRoom picks it: up to walls, doors, windows and openings or corridors one or two cells wide), a rectangle { x, y, w, h } (walls on its edge, like createRoom: good for one corridor), a list of them, or 'selection'. |
| `style` | `string \| { … }` | required | A room style id from sfm.roomPresets(), or a look of your own from the library (sfm.textures()). |
| `style.floor` | `string` | optional | Floor texture id. |
| `style.ceiling` | `string` | optional | Ceiling texture id ('sky': open to the sky). |
| `style.wall` | `string` | optional | Wall texture id. |
| `style.light` | `number` | optional | Light level, 0 (dark) to 100. |
| `style.lightFx` | `'flicker' \| 'pulse' \| 'strobe' \| 'fire' \| null` | optional | A light effect, or null for steady light. |
| `opts` | `{ … }` | `{}` | What to change. |
| `opts.surfaces` | `('floor' \| 'ceiling' \| 'walls')[]` | `['floor', 'ceiling', 'walls']` | Which surfaces. |
| `opts.light` | `boolean` | optional | The style's light level and light effect (flicker…; steady when it has none). Left out: true when surfaces is left out, false when it is given (so { surfaces: ['floor'] } changes only the floor). A look of your own's light and lightFx are used when you give them. |
| `opts.furniture` | `boolean` | `false` | Add the style's furniture where it fits (corners and walls, wall middles kept clear). |

Returns: { style, rooms, cells, walls, furniture }: the style id (null for a look of your own), open floor cells and wall cells changed, objects added; or null when a room is not there (sfm.lastError() says why).

A wall between two rooms is one cell: its other side changes too. The faces of steps and raised floors take the walls' texture, as in a room just built. Doors, windows, holes in the floor, floors that hurt (lava, acid, slime keep their look), heights, water and objects stay; a style's raised or sunken centre is only made by addRoomPreset. Furniture goes only inside the room (never in a corridor), keeps off doorways, lifts, water, hazards, holes and stairs, and a piece that would block a way through the room (to a door, an opening, the start, the exit or a key) is left out. A ceiling open to the sky gets the style's ceiling like any other (it is closed over): to keep it open, leave 'ceiling' out of opts.surfaces, or open it again with setTexture('ceiling', 'sky').

```js
sfm.applyRoomStyle({ x: 13, y: 2, w: 3, h: 10 }, 'abandoned_hospital') // a corridor, its walls on the rectangle's edge
```

#### `resetRoomTextures(rooms, opts?)`

Put rooms' floor, ceiling and walls back to the default textures: the ones a new room gets (floor_concrete, ceil_panels, wall_concrete). One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `rooms` | `'selection' \| { … } \| { … }[]` | required | The rooms, as applyRoomStyle takes them. |
| `opts` | `{ … }` | `{}` | What to change. |
| `opts.surfaces` | `('floor' \| 'ceiling' \| 'walls')[]` | `['floor', 'ceiling', 'walls']` | Which surfaces. |

Returns: { rooms, cells, walls }: cells changed; or null when a room is not there (sfm.lastError() says why).

Maps and templates have no textures of their own to go back to: the default is the built-in one every new room starts with (with walls, the faces of steps go back to wall_concrete too). A ceiling open to the sky is closed over with ceil_panels too: to keep it open, leave 'ceiling' out of opts.surfaces. Light, doors, objects and holes in the floor stay.

```js
sfm.resetRoomTextures({ x: 6, y: 6 })
```

### Selected cells

#### `select(cells)`

Select cells, for setHeights, setLight and setTexture.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |

Returns: void

```js
sfm.select([{ x: 4, y: 4 }, { x: 5, y: 4 }])
```

#### `selectRoom(x, y)`

Select the room around a cell: its open floor up to the walls, doors, windows and openings or corridors one or two cells wide round it (a corridor is an area of its own); rugs, pools, stairs and a room style's centre in it included.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: number: how many cells were selected.

```js
sfm.selectRoom(6, 6)
```

#### `setHeights(h)`

Set the floor and/or ceiling height of the selected cells.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `h` | `{ … }` | required | The heights, in steps (8 steps = one wall). |
| `h.floorHeight` | `number` | optional | Floor height. |
| `h.ceilingHeight` | `number` | optional | Ceiling height. |

Returns: boolean: true when done (or already so), false when it cannot change them (nothing selected); sfm.lastError() says why.

```js
sfm.select(cells); sfm.setHeights({ floorHeight: 16 })
```

#### `setLight(light)`

Set how bright the selected cells are.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `light` | `number` | required | 0 (dark) to 100 (bright). |

Returns: boolean: true when done (or already so), false when it cannot change them (nothing selected); sfm.lastError() says why.

```js
sfm.selectRoom(6, 6); sfm.setLight(40)
```

#### `setTexture(slot, texture)`

Give the selected cells a wall, floor or ceiling texture (without changing what they are).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `slot` | `'wall' \| 'floor' \| 'ceiling'` | required | Which texture. |
| `texture` | `string` | required | A texture id ('sky', open to the sky, only for a ceiling; 'open', a hole, only for a floor). |

Returns: boolean: true when done (or already so), false when it cannot change them (nothing selected, or no open floor for a floor or ceiling texture); sfm.lastError() says why.

```js
sfm.selectRoom(6, 6); sfm.setTexture('floor', 'floor_tile')
```

### Special cells

#### `setLift(cells, lift?)`

Make floor cells a lift (null: stop being one). Joined lift cells with the same settings move together.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |
| `lift` | `{ … } \| null` | `{}` | The lift, or null to remove it. |
| `lift.to` | `number` | `one wall (8) above where it rests` | The other end of its trip, as a floor height in steps. |
| `lift.wait` | `number` | `3` | Seconds it waits at the far end. |
| `lift.speed` | `number` | `16` | Steps per second. |
| `lift.touch` | `boolean` | `false` | true: it goes when stepped on (otherwise E, or a linked switch). |

Returns: boolean: true when done (or already so), false when it cannot make any of them a lift (none is open floor; doors and windows do not count); sfm.lastError() says why.

A lift needs headroom at the top: ceiling at least its top height + 6.

```js
sfm.setLift([{ x: 10, y: 5 }, { x: 11, y: 5 }], { to: 16 })
```

#### `setSecret(cells, on?)`

Mark floor cells as a secret area (counted on the score screen when the player steps in).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |
| `on` | `boolean` | `true` | false: no longer secret. |

Returns: boolean: true when done (or already so), false when it cannot change any of them (none is open floor); sfm.lastError() says why.

```js
sfm.setSecret([{ x: 20, y: 4 }, { x: 21, y: 4 }])
```

#### `setHazard(cells, kind, texture?)`

Make floors hurt every second (null: stop). Enemies on them are hurt too.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |
| `kind` | `'slime' \| 'acid' \| 'lava' \| null` | required | What kind. |
| `texture` | `boolean` | `true` | Also paint the matching floor texture. |

Returns: boolean: true when done (or already so), false when it cannot change any of them (none is open floor); sfm.lastError() says why.

A floor painted with floor_lava, floor_acid or floor_slime hurts by itself; null on one makes it harmless. With texture false the floor keeps its picture: sfm.problems() points out a built-in floor that hurts but looks harmless. A restyle or reset keeps the picture of a floor that hurts.

```js
sfm.setHazard(cells, 'lava')
```

#### `setLightEffect(cells, fx)`

Light that changes in floor cells (null: steady light). Neighbouring cells move together.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `cells` | `CellPos[]` | required | A list of cells [{ x, y }, …] on the floor being edited. |
| `fx` | `'flicker' \| 'pulse' \| 'strobe' \| 'fire' \| null` | required | The effect. |

Returns: boolean: true when done (or already so), false when it cannot change any of them (none is open floor); sfm.lastError() says why.

```js
sfm.setLightEffect(cells, 'flicker')
```

#### `setWater(area, opts?)`

Water over floor cells (null instead of options: drain it). Only the options given change.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `area` | `{ x, y, w, h } \| CellPos[]` | required | A rectangle { x, y, w, h } or a list of cells [{ x, y }, …]. |
| `opts` | `{ … } \| null` | `{}` | The water, or null to drain it. |
| `opts.depth` | `number \| 'shallow' \| 'deep'` | optional | 'shallow' (3, waded), 'deep' (16, swum) or steps 1 to 64 (more than 4 is swum in). |
| `opts.colour` | `'clear' \| 'murky' \| 'sewer' \| 'blood'` | optional | Its colour. |
| `opts.color` | `'clear' \| 'murky' \| 'sewer' \| 'blood'` | optional | The same as colour. |
| `opts.current` | `{ … } \| null` | optional | { dir: 'north' \| 'east' \| 'south' \| 'west', speed } or { angle, speed } (cells a second, up to 8; 2 if left out). null: none. |
| `opts.hazard` | `'slime' \| 'acid' \| 'lava' \| null` | optional | The water hurts. |
| `opts.sink` | `boolean` | optional | Bodies and items sink instead of floating. |
| `opts.keepFloor` | `boolean` | optional | Leave the floor where it is (normally new water digs the floor down by its depth). |

Returns: boolean: true when done (or already so), false when it cannot change any of them (doors, windows and lifts never hold water); sfm.lastError() says why.

```js
sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep', colour: 'murky' })
```

#### `getWater(x, y)`

The water in a cell of the floor being edited.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: { depth, color, current?, hazard?, sink? } | null (dry)

```js
sfm.getWater(14, 5)
```

#### `copyArea(area)`

Copy part of the floor being edited, with the objects in it (sfm keeps its own copy; the editor's Ctrl+C is not touched).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `area` | `{ x, y, w, h } \| CellPos[]` | required | A rectangle { x, y, w, h } or a list of cells [{ x, y }, …]. |

Returns: { w, h } | null: the size copied, or null when there is nothing there (sfm.lastError() says why).

```js
sfm.copyArea({ x: 2, y: 2, w: 14, h: 10 })
```

#### `pasteArea(x, y)`

Paste what copyArea copied, with its top-left corner at x, y (on any floor or map).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: boolean: true when done (or already so), false when it cannot paste (nothing copied yet); sfm.lastError() says why.

Links between copied switches and doors, and teleporters and their destinations, are kept.

```js
sfm.pasteArea(2, 14)
```

### Objects

#### `effects()`

The placeable effects: fires, a brazier, a fire barrel, smoke, steam vents, dripping water or blood, sparking wires, electrical arcs, dust motes, fireflies, flies, falling leaves, mist, toxic gas, embers, lava, spores, spell glows, portals, rune and summoning circles, a barrier, bleeding and breathing walls, a creature nest, dark mist, shadows, ghosts, wisps, a shaking (possessed) object and a fear zone. Place one with placeThing(x, y, 'decoration', { props: { art: id } }).

Returns: { id, name, stands?, mount? }[]: stands: a brazier or barrel stands there too (solid); mount: 'wall' (drawn on the wall beside it) or 'flat' (on the floor).

props.size scales an effect (1: as made). A possessed object shakes the decorations next to it; near a fear zone the screen edges darken and the view sways.

```js
sfm.placeThing(5, 5, 'decoration', { props: { art: 'emit_brazier', size: 1.2 } })
```

#### `placePlayerStart(x, y, angle?)`

Put the player start (there is one per map) on an open floor cell.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `angle` | `number` | optional | Which way the player faces: 0 east, 90 south, 180 west, 270 north. |

Returns: boolean: true when done (or already so), false when it cannot go there (not open floor); sfm.lastError() says why.

```js
sfm.placePlayerStart(4, 6, 0)
```

#### `placeThing(x, y, type, opts?)`

Put an object on an open floor cell (one per cell: it replaces what is there).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `type` | `string` | required | The object type, e.g. 'weapon_shotgun', 'enemy_zombie', 'key_red', 'exit', 'switch' (sfm.thingTypes()), or 'enemy_' + a creature id from sfm.creatures(). |
| `opts` | `{ … }` | `{}` | Facing and settings. |
| `opts.angle` | `number` | optional | Facing: 0 east, 90 south, 180 west, 270 north. Switches, buttons, signs and stations face the wall they hang on. |
| `opts.props` | `{ … }` | optional | Its settings, e.g. { ambush: true }, { exit: true }: only ones that type has (see setThingProps). A 'decoration' needs art: a prop id from sfm.props() or your own sprite, e.g. { art: 'prop_id' }. |

Returns: string | null: its id, or null when it cannot go there (a wall, empty space, no wall to hang on); sfm.lastError() says why.

Enemies face the player start unless angle is given. Wall objects (switch, button, sign, terminal, charger, medic_station…) need a wall beside the cell. A 'checkpoint' is numbered by itself in the order the player reaches it (props.order: 1, 2, 3…, across all floors; on a Campaign or Co-op map with a way to the exit the numbers follow the player's path about half a second after the change, see sfm.renumberCheckpoints); give props.order to put it at that number instead (the others move to make room, and the map then keeps its numbers as set until sfm.renumberCheckpoints()).

```js
const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 })
```

#### `things()`

The objects on the floor being edited.

Returns: { id, type, x, y, angle }[] (x, y are the centre: cell + 0.5)

```js
sfm.things().filter((t) => t.type.startsWith('enemy_')).length
```

#### `thingTypes()`

Everything placeThing can put down: type, name and library tab.

Returns: { type, name, tab }[]

Creatures from the library are in sfm.creatures(), and props in sfm.props().

```js
sfm.thingTypes().map((t) => t.type)
```

#### `creatures(filter?)`

The creature library (monsters, animals, people from the creature packs). Place one with placeThing(x, y, 'enemy_' + id).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `filter` | `string \| { … }` | optional | Words to search for (name, family, group, tags, packs), or the options below. |
| `filter.search` | `string` | optional | Words that must all appear in its name, family, group, tags or packs. |
| `filter.group` | `string` | optional | A group id: 'undead', 'demons', 'insects', 'aliens', 'mutants', 'humans', 'robots', 'fantasy', 'bosses', 'animals', 'dinosaurs', 'people'. |
| `filter.pack` | `string` | optional | A genre pack, e.g. 'horror', 'boomer', 'military', 'scifi', 'fantasy', 'survival', 'ancient', 'prehistoric', 'urban'. |
| `filter.temper` | `'hostile' \| 'defensive' \| 'skittish' \| 'passive' \| 'friendly'` | optional | How it treats the player. |
| `filter.moves` | `'walk' \| 'fly' \| 'swim' \| 'static'` | optional | How it gets about. |

Returns: { id, type, name, group, family, temper, moves, packs, tags, enemy, boss, size, radius, height, flyHeight, numbers }[]: type is what placeThing takes; enemy is false for creatures that do not count as enemies (animals, people); size is its picture in tiles (2 or 3 for big ones); radius in cells and height in steps (8 a wall); numbers are its starting health, damage, speed, aggression, sight

hostile attacks on sight; defensive fights back when hurt or crowded; skittish runs away; passive wanders and grazes; friendly never attacks. Change one's numbers with setGameSettings({ enemies: { [id]: { health: 80 } } }).

```js
sfm.creatures({ group: 'animals', temper: 'passive' }).map((c) => c.id)
```

#### `props(filter?)`

The prop library (furniture, machines, plants, lamps… from the prop packs). Place one with placeThing(x, y, 'decoration', { props: { art: id } }).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `filter` | `string \| { … }` | optional | Words to search for (name, group, tags, packs), or the options below. |
| `filter.search` | `string` | optional | Words that must all appear in its name, group, tags or packs. |
| `filter.group` | `string` | optional | Its group's name, e.g. 'Furniture'. |
| `filter.pack` | `string` | optional | A genre pack, e.g. 'horror', 'scifi', 'military'. |
| `filter.mount` | `'stand' \| 'wall' \| 'floor' \| 'ceiling' \| 'ceiling_flat'` | optional | Where it goes: standing up, flat on the wall beside it, flat on the floor, hanging from the ceiling, or flat on the ceiling. |

Returns: { id, name, group, mount, views, solid, size, light, packs, tags }[]: views is 5 when it looks different from each side; light is { color, radius, flicker } or null

A wall prop hangs on the wall the angle points at (or the nearest one); solid props block the way unless props.solid is false.

```js
sfm.props({ mount: 'wall' }).map((p) => p.id)
```

#### `weapons(filter?)`

The weapon library: firearms, bows, melee, thrown, energy and magic weapons from the weapon packs. Place one with placeThing(x, y, 'weapon_' + id), give one in play with play.give(id).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `filter` | `string \| { … }` | optional | Words to search for (name, group, tags, packs, notes), or the options below. |
| `filter.search` | `string` | optional | Words that must all appear in its name, id, group, tags, packs or notes. |
| `filter.group` | `string` | optional | Its group's name, e.g. 'Pistols', 'Swords', 'Bows'. |
| `filter.pack` | `string` | optional | A theme, e.g. 'military', 'western', 'horror', 'scifi', 'fantasy', or a pack file, e.g. 'firearms-pistols'. |
| `filter.tags` | `string[]` | optional | Words it must have every one of, e.g. ['scope']. |
| `filter.kind` | `'firearm' \| 'shotgun' \| 'launcher' \| 'energy' \| 'magic' \| 'melee' \| 'bow' \| 'crossbow' \| 'thrown'` | optional | How it is used. |
| `filter.base` | `string` | optional | The game's own weapon it works like, e.g. 'sniper'. |

Returns: { id, type, name, kind, base, group, pack, packs, tags, ammo, numbers, scope?, burst?, spinUp?, pellets?, heavyDamage?, notes }[]: type is what placeThing takes; base is the game's own weapon it works like (its number key); numbers are its damage, shots per second, magazine, reload, range and start in this project

A pack weapon works like its base (a pistol, a bow, the knife…) with its own pictures, numbers and sound. Change its numbers or start with it: setGameSettings({ weapons: { [id]: { damage: 30, start: true } } }). Melee weapons with a heavy attack use it on the aim control (right mouse button). Thrown weapons use their own ammunition (rocks, javelins, stars, darts, blowdarts, harpoons): their pickups give some.

```js
sfm.weapons({ group: 'Pistols' }).map((w) => w.id)
```

#### `setThingProps(id, patch)`

Change an object's settings. undefined removes one.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The object id (placeThing returned it). |
| `patch` | `{ … }` | required | Settings: strings, numbers or booleans, e.g. { health: 200, ambush: true, hard: false }. |

Returns: boolean: true when done (or already so), false when it cannot find that object on this floor; sfm.lastError() says why.

Any object: easy, medium, hard, insane (false leaves it out on that difficulty), modes, hidden. Enemies: ambush, health, damage, speed, aggression, sight, boss, name, friendly (true: it never attacks, counts as no enemy, and the player can talk to it); a friendly one (made friendly, or a library person such as enemy_ppl_scientist) also dialogue: what it says when the player talks to it (E). Switch and button: exit. Teleporter: to. Teleport destination: name. Decoration: art, size, solid. Sign and sign post: template, text, fg, bg, border, font, icon, size, image. Document: doc, art. Terminal and computer: doc. Artifact: name, text, detail, art, image, collect, key, sequence, sound. Person (npc): name, dialogue, art, color. A setting that type does not have throws (with the ones it has); undefined removes any. A name over 40 letters throws (the boss bar and the words a person says show 40).

```js
sfm.setThingProps(boss, { name: 'The Warden', boss: true })
```

#### `removeThing(id)`

Remove an object from the floor being edited.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The object id. |

Returns: boolean: true when done (or already so), false when it cannot find that object on this floor; sfm.lastError() says why.

```js
sfm.removeThing(id)
```

#### `linkSwitch(switchId, x, y)`

Link (or unlink, if already linked) a door or lift cell to a switch or button.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `switchId` | `string` | required | The switch or button id. |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: boolean: true when done (or already so), false when it cannot link them (no such switch on this floor, or the cell is not a door or lift); sfm.lastError() says why.

```js
sfm.linkSwitch(sw, 16, 4)
```

#### `linkDoor(switchId, x, y)`

The same as linkSwitch: link (or unlink) a door or lift cell to a switch or button.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `switchId` | `string` | required | The switch or button id. |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |

Returns: boolean: true when done (or already so), false when it cannot link them; sfm.lastError() says why.

```js
sfm.linkDoor(sw, 16, 4)
```

#### `placeTeleporter(x, y, destX, destY, opts?)`

A teleporter pad at x, y and where it sends the player (destX, destY), in one undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `integer` | required | Cell column, from 0 at the left. |
| `y` | `integer` | required | Cell row, from 0 at the top. |
| `destX` | `integer` | required | Destination cell column. |
| `destY` | `integer` | required | Destination cell row. |
| `opts` | `{ … }` | `{}` | Where and facing. |
| `opts.destFloor` | `string \| integer` | `this floor` | The destination floor (id or number from 0). |
| `opts.angle` | `number` | `0` | Which way the player faces on arrival. |

Returns: { teleporter, destination } | null: both ids, or null when either cannot go there (nothing is placed then; sfm.lastError() says why: `exit_in_the_way` when either would go on an exit's cell and replace it).

```js
sfm.placeTeleporter(3, 9, 13, 18, { angle: 180 })
```

### Game settings

#### `gameSettings()`

A copy of the project's game settings: difficulty, weapons, enemies, player, power-ups, hands…

Returns: GameSettings

```js
sfm.gameSettings().enemies.zombie.health
```

#### `setGameSettings(patch)`

Change game settings; the parts left out stay as they are. One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | Any of: difficulty, weapons, enemies, player, powerups, hazards, hazardEnemies, hands, barrels, multiplayer, flashlight, aim (the same shape as gameSettings()), stuckHelp (true or false: help for a player who is stuck, on unless turned off), and preventResourceSoftlocks (true or false: a player who dies alone in a campaign comes back, at a checkpoint or the start of the map, with at least half the start health, one pickup plus one magazine of ammo for each weapon they started the map with, and a knife if they have no melee weapon; it only tops up what is missing, so dying on purpose gains nothing; on for new projects and generated games, off for projects made before it; never in deathmatch, team or horde), and checkpointRespawn ("normal" or "persistent": what dying alone does in the whole game. "normal", the default, Normal Checkpoints: back to the latest checkpoint with the game as it was then. "persistent", Persistent World Respawn: back to the latest checkpoint, or the start of the map before one, with the world as it is now; enemies defeated stay defeated, doors opened stay open, items taken stay taken and objectives done stay done; health goes back to the start health, weapons, keys and ammo stay as they are; an arena or trap that shut the player in opens and shuts again when they go back in. Co-op always keeps the world; deathmatch, team and horde have no checkpoints. Players can switch it for their own game in the pause menu). |

Returns: void

player.startWeapon: the weapon in hand when the game starts (and after a respawn), always carried, e.g. setGameSettings({ player: { startWeapon: "shotgun" } }); null: automatic (the pistol, else the first gun it starts with). Unknown parts throw with the allowed names: enemies are soldier, zombie, demon, skitter, boss, alien, gunner, hound, bloater; weapons are the keys of gameSettings().weapons. A number out of its range (an enemy health of 0, a player speed of 500…) throws naming the range, and nothing changes; what is kept is what the game plays (whole numbers where it uses them). Multiplayer match rules (the game's defaults; the host can change them for one match on the setup screen): deathmatch and team { fragLimit (0: no limit), timeLimit (minutes, 0: no limit), respawnTime (s, at least 1.2), spawnProtection (0–3 s, firing ends it), startWith: 'start' | 'pistol' | 'all', powerups, tie: 'sudden' | 'draw' }, team { autoBalance, goal: 'kills' | 'hill' | 'points' | 'flag' (King of the Hill: a team alone in the hill scores a point a second; Domination: each control point a team holds scores a point a second; Capture the Flag: bring the other team's flag to your own while yours is at home), hillScore, pointScore (points to win), flagScore (captures to win; 0: no limit for each) }, horde { waves (0: endless), refill: 'none' | 'ammo' | 'all', toughen (% more health each wave), lives (0: unlimited), revive }, coop { revive, scaleEnemies, scaleHealth, scaleCount }. Example: sfm.setGameSettings({ multiplayer: { deathmatch: { fragLimit: 0, timeLimit: 0 } } }) plays until the host ends the match (Esc → End the match).

```js
sfm.setGameSettings({ enemies: { zombie: { health: 40 } }, aim: { mode: 'hold' } })
```

#### `powerUps()`

Every power-up: its object type, what it does, and its settings. A timed one lasts its seconds, or (settings.lasts) 'round': until the end of the round (the map; Horde: the wave; deathmatch and team: the match) or 'game': the entire game (it comes along to every later map). Set it with setGameSettings({ powerups: { speed: { lasts: 'game' } } }), or seconds: setGameSettings({ powerups: { speed: { seconds: 15 } } }) (lasts: null goes back to the seconds). A placed one can have its own: setThingProps(id, { lasts: '60' }) ('15', '30', '60', 'round' or 'game').

Returns: { id, type, name, hint, fields, settings }[]

```js
sfm.powerUps().map((p) => p.type)
```

#### `hazards()`

Floors that hurt: slime, acid and lava, with their texture and damage per second.

Returns: { id, name, texture, damage, … }[]

```js
sfm.hazards()
```

#### `setAllowJump(on)`

The "Players can jump" setting for the whole game.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `on` | `boolean` | required | true: players can jump. |

Returns: void

```js
sfm.setAllowJump(true)
```

#### `hud()`

The game's HUD: style, crosshair (style, colour, size), the helpers it shows, the boss bar's look and the end credits.

Returns: { style, crosshair, crosshairColor, crosshairSize, hitMarkers, damageMarkers, warnings, compass, minimap, objectives, enemyHealth, collectibles, shake, bossBar, credits }

```js
sfm.hud().style
```

#### `hudStyles()`

The HUD styles, crosshairs and boss bar looks there are (ids, names, what they look like), and the crosshair size limits.

Returns: { styles, crosshairs, bossBars, crosshairSize }

```js
sfm.hudStyles().styles.map((s) => s.id)
```

#### `setHud(patch)`

Change the HUD (Game settings → HUD). Only what is given changes. One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | What to change. |
| `patch.style` | `'standard' \| 'boomer' \| 'pixel' \| 'military' \| 'minimal' \| 'scifi' \| 'horror' \| 'fantasy'` | optional | The look: the same numbers in different frames, colours and letters. |
| `patch.crosshair` | `'dot' \| 'cross' \| 'circle' \| 'none'` | optional | The crosshair. |
| `patch.crosshairColor` | `string` | optional | Its colour, '#rrggbb'. |
| `patch.crosshairSize` | `number` | optional | Its size, 50 to 200 percent. |
| `patch.hitMarkers` | `boolean` | optional | A small cross on the crosshair when a shot hits (red when it kills). |
| `patch.damageMarkers` | `boolean` | optional | Red marks show which way an attack came from. |
| `patch.warnings` | `boolean` | optional | Low health and low ammunition warnings. |
| `patch.compass` | `boolean` | optional | A compass strip across the top (with objective markers). |
| `patch.minimap` | `boolean` | optional | A small round map in the top right corner (what the player has seen), turning with them. |
| `patch.objectives` | `boolean` | optional | The map's objectives on screen, with a marker on the next. |
| `patch.enemyHealth` | `boolean` | optional | A health bar over an enemy the player hits. |
| `patch.collectibles` | `boolean` | optional | The collectibles counter (artifacts that can be taken). |
| `patch.shake` | `boolean` | optional | The screen shakes a little when the player is hurt. |
| `patch.bossBar` | `'auto' \| 'classic' \| 'segmented' \| 'thin' \| 'ornate'` | optional | The boss bar's look ('auto': it follows the style). |
| `patch.credits` | `string` | optional | End credits rolled when the player finishes the game, one line per line (empty: none). Up to 6000 letters. |

Returns: void

```js
sfm.setHud({ style: 'scifi', crosshair: 'cross', crosshairColor: '#7ff6ff', compass: true })
```

#### `audioSettings()`

The environmental audio settings (Game settings → Sounds) with the defaults filled in, and what each can be: kinds of place, materials, kinds of sound, qualities and ranges.

Returns: { environment, reverb, spatial, occlusion, footsteps, doors, ambience, quality, sounds, rooms, materials, categories, qualities, limits }

```js
sfm.audioSettings().rooms
```

#### `setAudio(patch)`

The environmental audio: reverb, reflections and echoes from each map, walls and doors muffling sounds behind them, direction, footsteps, door sounds, ambience and quality. Only what is given changes; null puts a setting back to its default.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | What to change. |
| `patch.environment` | `boolean \| null` | optional | Reverb, reflections and echoes worked out from each map (default true). |
| `patch.reverb` | `number \| null` | optional | Their strength, 0 to 200 percent (default 100). |
| `patch.spatial` | `boolean \| null` | optional | Direction: round corners from the opening, duller from behind, passing sounds change pitch (default true). |
| `patch.occlusion` | `boolean \| null` | optional | Walls, floors and closed doors muffle sounds behind them (default true). |
| `patch.footsteps` | `boolean \| null` | optional | The player's footsteps and landings, by what the floor is made of (default true). |
| `patch.doors` | `boolean \| null` | optional | Doors sound as they open and close (default true). |
| `patch.ambience` | `number \| null` | optional | Rain, weather and other ambience, 0 to 200 percent (default 100). |
| `patch.quality` | `'low' \| 'medium' \| 'high' \| null` | optional | Fewer reflections and a shorter reverb on 'low' (default 'medium'); players can change it. |

Returns: the environmental audio settings now (as audioSettings() without the lists)

```js
sfm.setAudio({ reverb: 150, footsteps: false })
```

#### `setSoundTweak(key, tweak)`

How one kind of sound or one sound plays in the environment: its volume, reverb, reach, muffling by walls, direction, pitch variation and stereo width. A weapon's own is in setGameSettings({ weapons: { pistol: { sound: { … } } } }).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `key` | `string` | required | 'cat:' and a kind from audioSettings().categories ('cat:gunshot', 'cat:footstep'…), or a sound id ('pistol', 'step-metal', 'door-open'). |
| `tweak` | `{ … } \| null` | required | How it plays; null: as it comes. |
| `tweak.volume` | `number` | optional | 0 to 200 percent. |
| `tweak.reverb` | `number` | optional | Its reverb, reflections and echoes, 0 to 300 percent. |
| `tweak.range` | `number` | optional | How far it carries, 2 to 96 cells (the game: 24). |
| `tweak.occlusion` | `number` | optional | How much walls muffle it, 0 to 200 percent. |
| `tweak.spatial` | `boolean` | optional | false: plain distance and side, as the game always had. |
| `tweak.environment` | `boolean` | optional | false: no reverb, reflections or echoes. |
| `tweak.pitchVar` | `number` | optional | Random pitch change each time, 0 to 20 percent. |
| `tweak.width` | `number` | optional | How wide its reflections spread, 0 to 100 percent. |

Returns: boolean: true when done.

```js
sfm.setSoundTweak('cat:footstep', { volume: 80, reverb: 50 })
```

#### `handLooks()`

The looks the player's hands can have: skins, gloves, sleeves, finishes, size limits, and the current hands.

Returns: { skins, gloves, sleeves, finishes, size, current }

```js
sfm.handLooks().skins.map((s) => s.id)
```

#### `setHands(patch)`

The player's hands in first person. Only what is given changes.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | The hands. |
| `patch.skin` | `string` | optional | A skin id from handLooks().skins, or a colour '#rrggbb'. |
| `patch.finish` | `'skin' \| 'metal' \| 'matte'` | optional | How an own colour is shaded. |
| `patch.gloves` | `string` | optional | A glove id from handLooks().gloves. |
| `patch.sleeve` | `string` | optional | A sleeve id from handLooks().sleeves, or '#rrggbb'. |
| `patch.size` | `number` | optional | 60 to 140 percent. |
| `patch.left` | `boolean` | optional | Left-handed. |
| `patch.x` | `number` | optional | Move right on screen, −60 to 60. |
| `patch.y` | `number` | optional | Move down on screen, −60 to 60. |
| `patch.sway` | `number` | optional | 0 (steady) to 200 percent. |

Returns: HandSettings: the hands now.

```js
sfm.setHands({ skin: 'skin7', gloves: 'tactical', sleeve: 'black' })
```

#### `setEndless(patch)`

Endless mode (Game settings → Endless): an Endless button on the title screen that plays generated maps one after another, harder as the run goes on, and an optional Random map button. Only what is given changes. One undo step.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | What to change. |
| `patch.on` | `boolean` | optional | The Endless button on the title screen. |
| `patch.randomMap` | `boolean` | optional | Also a Random map button: one random map, then back. |
| `patch.themes` | `string[]` | optional | The themes maps are made in (sfm.generator.themes()); empty: any. |
| `patch.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | optional | The size of the first maps; it grows every 3 steps. |
| `patch.complexity` | `integer` | optional | The complexity of the first maps, 1 to 5. |
| `patch.climb` | `0 \| 1 \| 2` | optional | How fast it gets harder: 0 every 5 maps, 1 every 3, 2 every 2. |
| `patch.keepWeapons` | `boolean` | optional | Keep weapons, ammunition and health between maps. |
| `patch.music` | `boolean` | optional | Music that fits each map. |
| `patch.route` | `'straightforward' \| 'exploring' \| 'complex'` | optional | How easy the way round each map is (straightforward: the default). |
| `patch.layout` | `'straightforward' \| 'exploring' \| 'complex'` | optional | The same as route. |
| `patch.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | optional | How many checkpoints each map has ('normal': the default). How a player comes back at one is the game's Checkpoint behavior (sfm.setGameSettings({ checkpointRespawn })). |
| `patch.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | optional | How many enemies each map has ('normal': the default), apart from how tough they are. |
| `patch.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | optional | Power-ups placed where they help on each map, each lasting this long (false: off, the default). Ones that last the entire game come along to every later map of the run. |

Returns: { on, randomMap, themes, size, complexity, climb, keepWeapons, music, route?, checkpoints?, enemyDensity?, powerups? }

```js
sfm.setEndless({ on: true, themes: ['zombie', 'hell'], climb: 2 })
```

### Pictures

#### `art()`

The project's own pictures (textures and sprites).

Returns: AssetMeta[]

```js
sfm.art().filter((a) => a.kind === 'texture').map((a) => a.id)
```

#### `addArt(name, kind, rows, category?)`

Make a square pixel-art picture from rows of colours, as a texture or a sprite.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `kind` | `'texture' \| 'sprite'` | required | A texture for walls and floors, or a sprite for objects and looks. |
| `rows` | `string[][]` | required | Rows of colours '#rrggbb' ('' is see-through). As many rows as columns, every row the same (16 or 32 is usual; 4096 at most). |
| `category` | `'wall' \| 'floor' \| 'ceiling'` | optional | For a texture: which library list it shows in. |

Returns: Promise<string | null>: its id.

Original art only: no pictures from other games or asset sites.

```js
const id = await sfm.addArt('Moss', 'texture', rows, 'wall')
```

#### `addSheet(name, png, sheet)`

Add a sprite sheet (a PNG data URL and its frames and animations) to the project.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `png` | `string` | required | The picture: 'data:image/png;base64,…'. |
| `sheet` | `{ … }` | required | { frameW, frameH, animations: [{ name, frames, fps, loop }] } (docs/SPRITE_SHEETS.md). frameW and frameH: 4 to 512 pixels. |

Returns: Promise<string>: its id.

A picture over 4096 pixels across, or a frame bigger than the picture, throws saying so.

```js
const id = await sfm.addSheet('Stomper', png, { frameW: 32, frameH: 48, animations: [{ name: 'idle', frames: [0], fps: 4, loop: true }] })
```

#### `setLook(look, assetId)`

Use one of your sprites (or sheets) as the look of an enemy, a weapon in hand or an object.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `look` | `string` | required | What gets the look: 'enemy_<id>', 'hand_<weapon>' or an object type (studio.looks() lists them). |
| `assetId` | `string \| null` | required | Your sprite id, or null for the built-in look. |

Returns: void

```js
sfm.setLook('enemy_zombie', id)
```

### Music and sounds

#### `sounds()`

The project's sounds and music: imported files, and tunes made in the app (they have a recipe and no file).

Returns: AssetMeta[]

```js
sfm.sounds().filter((a) => a.recipe).map((a) => a.name)
```

#### `musicLibrary()`

The built-in tunes (made by the app, nothing recorded): use one as it is, or start your own from it.

Returns: { id, name, genre, mood, energy, description, tags }[]

```js
sfm.musicLibrary().filter((t) => t.genre === 'horror').map((t) => t.id)
```

#### `musicStyles()`

The moods and styles makeMusic takes, each with a line on how it sounds.

Returns: { moods: { id, name, description }[], genres: { id, name, description }[] }

```js
sfm.musicStyles().genres.map((g) => g.id)
```

#### `makeMusic(opts?)`

Make a tune and add it to the project's music (one undo step): from nothing, from a built-in tune, or from one of the project's tunes.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | What the tune is like. Anything left out comes from "from", or is chosen for you. |
| `opts.from` | `string` | optional | A built-in tune id (sfm.musicLibrary()) or one of the project's tunes to start from. |
| `opts.mood` | `'dread' \| 'tense' \| 'eerie' \| 'sad' \| 'calm' \| 'heroic' \| 'driving' \| 'frantic' \| 'mysterious' \| 'triumphant'` | `'tense'` | How it feels. |
| `opts.genre` | `'horror' \| 'industrial' \| 'action' \| 'military' \| 'scifi' \| 'retro' \| 'fantasy' \| 'survival' \| 'menu'` | `'horror'` | Its style (sfm.musicStyles() says how each sounds). |
| `opts.energy` | `number` | `50` | How much is going on, from 0 (sparse) to 100 (everything playing). |
| `opts.tempo` | `number` | optional | Beats a minute, 40 to 220 (left out: chosen from the mood and style). |
| `opts.seed` | `integer` | optional | Any whole number: the same seed always makes the same tune (left out: a new one each time). |
| `opts.name` | `string` | optional | Its name in the project (up to 80 letters). |

Returns: string: the tune's id, for setMapMusic or setTitleMusic.

A tune is a few hundred bytes in the project: the game makes it into sound when the map starts (a moment). In the game it has three layers that follow the action: calm while exploring, tense when enemies are awake, full in a fight; and short stings for secrets, keys, bosses, the exit and death. The same tune twice gives the one already there.

```js
sfm.setMapMusic(sfm.makeMusic({ mood: 'dread', genre: 'industrial', energy: 40 }))
```

#### `musicVariation(from, n?)`

Another tune in the same style as a built-in tune or one of the project's tunes (added like makeMusic).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `from` | `string` | required | A built-in tune id or one of the project's tunes. |
| `n` | `integer` | `1` | Which variation: 1, 2, 3… (each is different; the same n gives the same tune). |

Returns: string: the new tune's id.

```js
sfm.musicVariation('hospital-ward', 2)
```

#### `setMapMusic(id)`

The current map's music, played over and over while the map is played.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string \| null` | required | One of the project's sounds or tunes (sfm.sounds()), a built-in tune id like 'hospital-ward' (sfm.musicLibrary(); it is added to the project's music first), or null for none. |

Returns: boolean: true when set (or already so).

```js
sfm.setMapMusic('hospital-ward')
```

#### `setTitleMusic(id)`

The title screen's music (in a campaign, the campaign's own title music is used instead when it has one).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string \| null` | required | One of the project's sounds or tunes (sfm.sounds()), a built-in tune id like 'hospital-ward' (sfm.musicLibrary(); it is added to the project's music first), or null for none. |

Returns: boolean: true when set.

```js
sfm.setTitleMusic(sfm.makeMusic({ genre: 'menu', mood: 'mysterious' }))
```

### Dialogue

#### `addSpeaker(name, opts?)`

Someone who speaks in dialogues: a name, a look and a voice.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Their name. |
| `opts` | `{ … }` | `{}` | Look and voice. |
| `opts.style` | `'box' \| 'radio'` | `'box'` | 'box': a dialogue box with a portrait; 'radio': an intercom voice, no face. |
| `opts.portrait` | `string \| null` | `null` | One of your pictures (sfm.art()), shown beside their lines. |
| `opts.color` | `string` | `'#ffcf5a'` | The colour of their name, '#rrggbb'. |
| `opts.speak` | `boolean` | `true` | Read their lines aloud with the device's voice. |
| `opts.voice` | `string` | `''` | A device voice name, up to 200 letters ('': the usual one). |
| `opts.pitch` | `number` | `1` | 0 to 2. |
| `opts.rate` | `number` | `1` | Speed, 0.5 to 2. |
| `opts.radio` | `boolean` | `false` | A gritty radio sound. |

Returns: string: their id.

A pitch, rate or colour out of range, or a portrait that is not one of your pictures, throws.

```js
const control = sfm.addSpeaker('Control', { style: 'radio', radio: true })
```

#### `speakers()`

Every speaker.

Returns: Speaker[]

```js
sfm.speakers().map((s) => s.name)
```

#### `addDialogue(name, opts?)`

A new, empty dialogue (add lines with addLine).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `opts` | `{ … }` | `{}` | How it plays. |
| `opts.pause` | `boolean` | `true` | Freeze the game while it plays. |
| `opts.skippable` | `boolean` | `true` | Esc skips it. |

Returns: string: its id.

```js
const d = sfm.addDialogue('Intercom')
```

#### `addLine(dialogueId, text, opts?)`

Add a line to a dialogue.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue (its id or name). |
| `text` | `string` | required | What is said. |
| `opts` | `{ … }` | `{}` | Who says it, and what happens. |
| `opts.speaker` | `string \| null` | optional | A speaker id or name (null: a narrator). |
| `opts.audio` | `string \| null` | optional | One of your sounds, played instead of the device voice. |
| `opts.voiced` | `boolean` | optional | false: never read aloud. |
| `opts.when` | `{ … } \| null` | optional | A condition: { if: 'flag', flag } \| { if: 'no_flag', flag } \| { if: 'key', key } \| { if: 'killed', thing } (thing: the id placeThing gave an enemy on one of the project's maps). |
| `opts.set` | `{ … } \| { flag, on }[]` | optional | Flags to turn on or off, e.g. { met_guard: true }. |
| `opts.actions` | `{ … }[]` | optional | Event actions, e.g. [{ do: 'door', floor, x, y, open: true }]. |
| `opts.next` | `string` | optional | 'next' (default), 'end' or a line id. |
| `opts.after` | `string` | optional | Put it after this line id instead of at the end. |

Returns: string: the line id.

Anything the game would change when the project is opened again throws: text over 2000 letters, more than 20 flags in set or 20 actions, audio that is not one of your sounds, more than 400 lines in a dialogue.

```js
const ask = sfm.addLine(d, 'Want me to open it?', { speaker: control })
```

#### `setLine(dialogueId, lineId, patch)`

Change a line: any of the addLine options, and text.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue. |
| `lineId` | `string` | required | The line. |
| `patch` | `{ … }` | required | What to change. |
| `patch.text` | `string` | optional | What is said. |
| `patch.speaker` | `string \| null` | optional | A speaker id or name. |
| `patch.audio` | `string \| null` | optional | One of your sounds. |
| `patch.voiced` | `boolean` | optional | false: never read aloud. |
| `patch.when` | `{ … } \| null` | optional | A condition. |
| `patch.set` | `{ … } \| { flag, on }[]` | optional | Flags to turn on or off. |
| `patch.next` | `string` | optional | 'next', 'end' or a line id. |

Returns: void

The same limits as addLine.

```js
sfm.setLine(d, ask, { next: 'end' })
```

#### `addChoice(dialogueId, lineId, text, opts?)`

A choice the player can pick after a line (up to 6 per line).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue. |
| `lineId` | `string` | required | The line it follows. |
| `text` | `string` | required | The choice. |
| `opts` | `{ … }` | `{}` | Where it leads. |
| `opts.goto` | `string \| null` | optional | The line it leads to (add that line first). null: the dialogue ends. |
| `opts.when` | `{ … } \| null` | optional | Show it only when this condition is met. |
| `opts.set` | `{ … } \| { flag, on }[]` | optional | Flags to turn on or off when picked. |
| `opts.actions` | `{ … }[]` | optional | Event actions done when it is picked (after its flags), as story.addEvent takes them; [{ do: 'goto', episode }] goes on to another episode. |

Returns: string: the choice id.

Text up to 200 letters, up to 20 flags in set and 20 actions; more throws. A choice that goes to another episode or map: { actions: [{ do: 'goto', episode: docks }] } (the dialogue ends there; see story.addEvent for goto).

```js
sfm.addChoice(d, ask, 'Open it', { goto: yes })
```

#### `triggerDialogue(dialogueId, on, opts?)`

Start a dialogue when something happens on the current map (makes an event).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue. |
| `on` | `string \| { … }` | required | 'start' \| 'finish' \| 'all_killed' \| { enter: { x, y, w, h } } \| { use \| pickup \| kill \| read \| artifact: thingId } \| { door: { x, y } } \| { time: seconds } \| { flag: name }. |
| `opts` | `{ … }` | `{}` | Event options. |
| `opts.once` | `boolean` | `true` | Only the first time. |
| `opts.name` | `string` | optional | The event's name. |

Returns: string: the event id.

A thingId must be an object on this map (sfm.things()); any other throws.

```js
sfm.triggerDialogue(d, { enter: { x: 12, y: 5, w: 2, h: 8 } })
```

#### `dialogues()`

Every dialogue, with its lines and their choices.

Returns: Dialogue[]

```js
sfm.dialogues()[0].lines.length
```

### Story (sfm.story)

#### `story.addSequence(name, slides?, patch?)`

A story sequence: full-screen slides with text, shown as a map intro or outro, or by an event.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `slides` | `{ … }[]` | `[{}]` | Slides: { title, text, subtext, image, portrait, sound, narration, seconds, fade }. |
| `patch` | `{ … }` | `{}` | More: { advance: 'click' \| 'timed' \| 'narration', music, narration, speak, voice, rate, skippable }. |

Returns: string: its id.

Anything the game would change when the project is opened again throws: a name over 80 letters, more than 200 slides, a title over 200 letters, text over 4000, seconds outside 1 to 120, a picture or sound that is not yours, text that is not a string.

```js
const intro = sfm.story.addSequence('Opening', [{ title: 'Night Shift', text: 'The lights went out.' }])
```

#### `story.addDocument(name, patch?)`

A document the player can read: a note, diary, letter, computer message… Show it with a document or terminal object.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name in the editor (also its title unless title is given). |
| `patch` | `{ … }` | `{}` | { title, text (one page; left out with pages too: one empty page), pages: [{ text, image }] or ['page 1', 'page 2'], kind: 'note' \| 'journal' \| 'diary' \| 'letter' \| 'medical' \| 'research' \| 'classified' \| 'audio' \| 'newspaper' \| 'computer', style, author, date, background, audio }. |

Returns: string: its id.

Page text: "# " starts a heading, **bold**, *italic*, a blank line starts a paragraph. Anything the game would change when the project is opened again throws: a name over 80 letters, a title or author over 120, more than 100 pages, a page over 20000 letters, a picture or sound that is not yours.

```js
const diary = sfm.story.addDocument('Diary', { kind: 'diary', text: 'Day 14. The door will not open.' })
sfm.placeThing(9, 8, 'document', { props: { doc: diary } })
```

#### `story.addEvent(name, trigger, actions, once?)`

An event on the current map: when its trigger happens, its actions run.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `trigger` | `{ … } \| string` | required | { kind: 'start' \| 'enter' \| 'use' \| 'door' \| 'kill' \| 'all_killed' \| 'pickup' \| 'read' \| 'artifact' \| 'time' \| 'finish' \| 'flag', area?, thing?, door?, seconds?, flag? }, or the short forms triggerDialogue takes ('start', { enter: { x, y, w, h } }…). |
| `actions` | `{ … }[]` | required | [{ do: 'message', text } \| { do: 'door', floor, x, y, open } \| { do: 'show' \| 'hide', thing } \| { do: 'sequence' \| 'cutscene' \| 'document' \| 'dialogue', id } \| { do: 'sound', sound } \| { do: 'music', asset } \| { do: 'light', level } (how dark, in %: 0 the map as built, 100 black but for the flashlight and lamps) \| { do: 'give', item } \| { do: 'flag', flag, on } \| { do: 'end' } \| { do: 'goto', episode?, level?, transition? }] |
| `once` | `boolean` | `true` | Only the first time. |

Returns: string: its id.

An area or door needs the floor id (sfm.floors()[i].id); the short forms fill it in from the floor being edited. Every part a trigger needs must be given (an area with x, y, w and h on the map; seconds from 0 to 3600), and each action takes only its own fields: anything else throws. So does anything the game would change when the project is opened again (a message over 600 letters, a light level over 100, a name over 80 letters, an id of nothing, an object that is not on this map). { do: 'goto' } leaves the map for another episode (episode: its id; it starts at its first map, or at level when that map is in it) or another map (level: a map id), with an optional story sequence in between (transition). The map ends as at its exit; when the episode changes, its ending, then transition, then the new episode's card and intro play. It works in events, cutscene steps, dialogue lines and choices (sfm.addChoice opts.actions, sfm.story.setChoiceActions); in co-op it takes every player, in deathmatch modes it does nothing.

```js
sfm.story.addEvent('Lights out', { kind: 'enter', area: { floor, x: 15, y: 5, w: 2, h: 8 } }, [{ do: 'light', level: 90 }, { do: 'message', text: 'The lights die.' }])
```

#### `story.addCutscene(name, steps, skippable?)`

A cutscene on the current map: camera moves, captions, waits and actions. Start it with an event { do: "cutscene", id }.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name. |
| `steps` | `{ … }[]` | required | [{ do: 'camera', floor, x, y, angle, pitch, seconds } \| { do: 'wait', seconds } \| { do: 'fade', out, seconds } \| { do: 'text', text, seconds } \| { do: 'walk', thing, x, y } \| any event action] |
| `skippable` | `boolean` | `true` | The player can skip it. |

Returns: string: its id.

```js
const cut = sfm.story.addCutscene('Look back', [{ do: 'camera', floor, x: 20.5, y: 8.5, angle: 180, pitch: 0, seconds: 1 }, { do: 'text', text: 'Something moves.', seconds: 3 }])
```

#### `story.setMapStory(patch)`

The story sequences shown before (intro) and after (outro) the current map.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | required | What to change. |
| `patch.intro` | `string \| null` | optional | A sequence id, or null for none. |
| `patch.outro` | `string \| null` | optional | A sequence id, or null for none. |

Returns: void

```js
sfm.story.setMapStory({ intro })
```

#### `story.objectives()`

The current map's objectives in order, and whether they come one after another (chain).

Returns: { chain: boolean, list: { id, text, goal, thing, flag, event, optional, marker }[] }

```js
sfm.story.objectives().list.map((o) => o.text)
```

#### `story.addObjective(text, goal?, patch?)`

An objective on the current map ("Find the red key"), shown on the HUD until it is done; it ticks itself off.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `text` | `string` | required | What to do, in a few words (up to 120 letters; a map keeps up to 100 objectives). |
| `goal` | `'take' \| 'kill' \| 'kill_all' \| 'reach' \| 'read' \| 'collect_all' \| 'secrets' \| 'flag' \| 'event' \| 'exit'` | `'exit'` | What finishes it. |
| `patch` | `{ … }` | `{}` | More. |

Returns: string: its id.

take, kill, reach (within 2 cells) and read need thing (an id from sfm.things()); flag needs flag; event needs event (an event id on this map). patch also takes optional (a side objective) and marker (false: no marker). Objectives come one after another unless sfm.story.setObjectiveChain(false).

```js
sfm.story.addObjective('Find the red key', 'take', { thing: keyId })
```

#### `story.setObjectiveChain(on)`

true: the map's objectives show one after another (the next when the last is done); false: all at once.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `on` | `boolean` | required | One after another. |

Returns: void

```js
sfm.story.setObjectiveChain(false)
```

#### `story.removeObjective(id)`

Remove an objective from the current map.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | Its id (from sfm.story.addObjective or sfm.story.objectives()). |

Returns: boolean: false when there is no such objective (sfm.lastError() says so).

```js
sfm.story.removeObjective(id)
```

#### `story.addEpisode(name, levels, patch?)`

An episode: maps played in order, with a title card.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name (up to 80 letters; a project keeps up to 200 episodes). |
| `levels` | `string[]` | required | Map ids in play order. |
| `patch` | `{ … }` | `{}` | More: { description (up to 2000 letters), cover, titleImage, intro, ending, difficulty }. |

Returns: string: its id.

```js
const ep = sfm.story.addEpisode('Episode 1', sfm.getProject().levels.map((l) => l.id), { description: 'The start.' })
```

#### `story.copyEpisode(id, name?)`

Copy an episode, as its Copy button does: copies of its maps and of its own story items, so changing one never changes the other.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The episode. |
| `name` | `string` | `'<name> (copy)'` | The copy's name. |

Returns: string: the copy's id.

```js
const two = sfm.story.copyEpisode(ep, 'Episode 2')
```

#### `story.deleteEpisode(id)`

Delete an episode. It leaves its campaigns; "go to" actions that led there lead nowhere (the game goes on to the next map; the checker says so); its own story items are shared again. Its maps stay.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The episode. |

Returns: void

```js
sfm.story.deleteEpisode(ep)
```

#### `story.setScope(id, episode)`

Where a dialogue, document or story sequence plays: one episode only (in the others it does not start, and the checker warns where it is still used), or every episode.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The dialogue, document or story sequence. |
| `episode` | `string \| null` | required | The episode; null for every episode. |

Returns: void

```js
sfm.story.setScope(talk, ep2)
```

#### `story.moveEvent(eventId, levelId, copy?)`

Move an event of the current map to another map (or copy it), as the event's ⋯ menu in the Story tab does.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `eventId` | `string` | required | An event of the current map. |
| `levelId` | `string` | required | Another map. |
| `copy` | `boolean` | `false` | Copy it instead (the event stays here too). |

Returns: { id, lost }: the event on the other map, and what it referred to that the other map does not have (left empty there), in plain words.

```js
sfm.story.moveEvent(ev, lab, true).lost // ['the object it shows (shotgun)']
```

#### `story.addCampaign(name, episodes, patch?)`

A campaign: episodes played in order, with its own title screen.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `name` | `string` | required | Its name (up to 80 letters; a project keeps up to 100 campaigns). |
| `episodes` | `string[]` | required | Episode ids in play order. |
| `patch` | `{ … }` | `{}` | More: { description (up to 2000 letters), cover, titleImage, titleMusic, intro, ending, difficulty, carryMaps, carryEpisodes, titleCards, stats, preview, transitionMusic }. |

Returns: string: its id.

```js
sfm.story.addCampaign('Relay Station', [ep], { description: 'A short story.' })
```

#### `story.setChoiceActions(dialogueId, choiceId, actions)`

What a dialogue choice does when it is picked (its actions, replaced): e.g. go on to another episode with { do: 'goto', episode }.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue. |
| `choiceId` | `string` | required | The choice (the id sfm.addChoice returned). |
| `actions` | `{ … }[]` | required | Event actions, as story.addEvent takes them; [] for none. |

Returns: void

A goto needs episode (an episode id) or level (a map id), or both when that map is in that episode; transition is an optional story sequence shown in between. Ids that are not there throw, with the nearest ones (or the id, when a name was given). Leave the choice's goto (a line) out, so the dialogue ends there and the map is left.

```js
const docks = sfm.addChoice(d, ask, 'Go to the docks')
sfm.story.setChoiceActions(d, docks, [{ do: 'goto', episode: ep }])
```

### Editor view

#### `getView()`

The map view: pixels per cell and where the map's corner is on the canvas (for tools that must click).

Returns: { zoom, x, y }

```js
sfm.getView().zoom
```

#### `setView(view)`

Move or zoom the map view.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `view` | `{ … }` | required | Any of zoom, x, y. |
| `view.zoom` | `number` | optional | Pixels per cell (3 to 96). |
| `view.x` | `number` | optional | Screen x of the map's corner. |
| `view.y` | `number` | optional | Screen y of the map's corner. |

Returns: void

```js
sfm.setView({ zoom: 24 })
```

#### `setTool(tool)`

Pick the editor's tool, as clicking it in the toolbar does.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `tool` | `'select' \| 'hand' \| 'wall' \| 'floor' \| 'ceiling' \| 'erase' \| 'room' \| 'corridor' \| 'fill' \| 'door' \| 'window' \| 'stairs' \| 'start' \| 'exit' \| 'thing' \| 'pick'` | required | The tool. |

Returns: void

```js
sfm.setTool('select')
```

#### `view.mode()`

Which view is showing: 'map' (the map), 'split' (the map with the 3D view beside it) or '3d' (the 3D view alone).

Returns: 'map' | 'split' | '3d'

```js
sfm.view.mode()
```

#### `view.setMode(mode)`

Show the map, the map with the 3D view beside it, or the 3D view alone, as the Map, Map + 3D and 3D buttons do. Kept in this browser, never in the project.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `mode` | `'map' \| 'split' \| '3d'` | required | The view. |

Returns: void

Turning the 3D view off lets its graphics context go. While a playtest runs it rests, and comes back after.

```js
sfm.view.setMode('split')
```

#### `view.camera()`

The 3D view's camera on the map being edited: x and y in cells, z the eye's height in height steps (8 a wall), yaw and pitch in degrees.

Returns: { x, y, z, yaw, pitch } | null (no map open)

yaw 0 looks east (+x), 90 south (+y); pitch is up (+) or down (−). The first time, it is high over the middle of the map, looking down (as sfm.view.reset() puts it).

```js
sfm.view.camera().yaw
```

#### `view.setCamera(camera)`

Move or turn the 3D view's camera. Anything left out stays as it is.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `camera` | `{ … }` | required | Any of x, y, z, yaw, pitch. |
| `camera.x` | `number` | optional | Cell column (up to 4 cells off the map is allowed). |
| `camera.y` | `number` | optional | Cell row. |
| `camera.z` | `number` | optional | Eye height in height steps: a floor's height plus 5 stands there. Never under the lowest floor (1 step over it at least). |
| `camera.yaw` | `number` | optional | Degrees: 0 east, 90 south, 180 west, 270 north. |
| `camera.pitch` | `number` | optional | Degrees, up (+) or down (−), at most 85 either way. |

Returns: { x, y, z, yaw, pitch }: where it is now (kept over the map and out of the ground)

```js
sfm.view.setCamera({ x: 10.5, y: 6.5, z: 5, yaw: 90, pitch: -10 })
```

#### `view.screenPoint(x, y, z?)`

Where a map spot shows in the 3D view, in page coordinates (for clicking it), or null when it is off the picture, behind the camera or the 3D view is off.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `number` | required | Cell column (3.5 is the middle of column 3). |
| `y` | `number` | required | Cell row. |
| `z` | `number` | `the ground floor under it` | Height in height steps (a floor's height for a spot on it). |

Returns: { x, y } | null

```js
sfm.view.screenPoint(10.5, 6.5, 0)
```

#### `view.reset()`

Reset view: put the 3D view's camera high over the middle of what is built (the map's middle on an empty map), looking down on it, as the Reset view button and the R key over the 3D view do.

Returns: { x, y, z, yaw, pitch }: where it is now

```js
sfm.view.reset()
```

#### `view.sample()`

Read the 3D view's last picture: average brightness, how much of it is not black, the colour at its centre, how many times it was built and drawn, and how long the last build took (ms).

Returns: { brightness, coverage, center: [r, g, b], builds, frames, buildMs } | null (the 3D view is off)

The picture is built again about 200 ms after the map changes (longer on a big map), and drawn only when something changed.

```js
sfm.view.setMode('split')
sfm.view.sample().coverage
```

### Play-testing (sfm.play)

#### `play.start(timeoutMs?)`

Play the current map, as the Play button does, but straight into the map. Resolves once the game is running.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>: false if it cannot start (the map is not ready, or it took too long); sfm.lastError() says why.

At the map's end the game goes on as players get it: through the campaign the map is in (else its episode), with episode endings, cards and intros, else every map in order. On the first map of an episode the Play button shows the episode's title card and intro first; sfm.play.start() does not (sfm.play.startGame() plays the whole game from its title screen). To play this map only, sfm.play.startGame('map:<id>').

```js
await sfm.play.start(); sfm.play.holdTime(true)
```

#### `play.startGame(target?, timeoutMs?)`

Play the whole game from its title screen. Resolves when the title screen shows.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `target` | `string` | `'maps'` | 'maps', 'map:<id>', 'episode:<id>' or 'campaign:<id>'. |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>: false if it cannot start (a game is already running, a map is not ready, or it took too long); sfm.lastError() says why.

```js
await sfm.play.startGame('campaign:' + camp)
```

#### `play.fromTitle(timeoutMs?)`

Play the game as players get it, from its title screen (the toolbar's Play from Title Screen): Campaign, Co-op, Horde, Multiplayer and Join a Game, each when the game has maps for it. Resolves when the title screen shows.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>: false if it cannot start; sfm.lastError() says why.

```js
await sfm.play.fromTitle()
```

#### `play.testMultiplayer(opts?, timeoutMs?)`

Test Multiplayer (the toolbar's button): the multiplayer setup with this map, a mode and bots chosen, as the exported game runs it. Resolves when the setup shows; its Start button starts the match.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | What to test. |
| `opts.mapId` | `string` | optional | The map (default: the current map). |
| `opts.mode` | `'coop' \| 'deathmatch' \| 'team' \| 'horde'` | optional | The mode (default: one the map is for: Horde, Deathmatch, Team, then Co-op). |
| `opts.bots` | `integer` | `3` | Computer players (no more than the mode takes). |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>: false if it cannot start; sfm.lastError() says why.

```js
await sfm.play.testMultiplayer({ mode: 'horde', bots: 2 })
```

#### `play.splitScreen(opts?, timeoutMs?)`

Split-screen on a map: its setup screen, where up to 3 controllers join player 1 (keyboard and mouse) with A, and Start (or the Start button) starts. Co-op by default (any map); a versus mode needs a map made for it. Resolves when the setup shows.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | What to play. |
| `opts.mapId` | `string` | optional | The map (default: the current map). |
| `opts.mode` | `'coop' \| 'deathmatch' \| 'team' \| 'horde'` | `'coop'` | The mode. |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>: false if it cannot start; sfm.lastError() says why.

```js
await sfm.play.splitScreen({ mode: 'coop' })
```

#### `play.split()`

Split-screen: each player's game state (as sfm.play.state() gives it, with `player` 1 to 4, and `match` as sfm.play.match() gives it for that player's game), player 1 first. Empty when no split screen is being played.

Returns: (GameState & { player: number; match: MatchInfo | null })[]

```js
sfm.play.split().map((p) => p.health)
```

#### `play.stop()`

Stop playing and go back to the editor.

Returns: void

```js
sfm.play.stop()
```

#### `play.restart()`

Start the map again from the beginning.

Returns: GameState

```js
sfm.play.restart().health
```

#### `play.setDifficulty(d, timeoutMs?)`

Restart the playtest on another difficulty. Resolves once the new game is running.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `d` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | required | The difficulty. |
| `timeoutMs` | `number` | `10000` | How long to wait. |

Returns: Promise<boolean>

```js
await sfm.play.setDifficulty('hard')
```

#### `play.state()`

Everything about the running game: position, health, weapons, enemies, doors, lifts, water, finished…, and checkpoint (the number of the checkpoint reached, 0: none) with checkpoints (id, n, x, y, floor and lit for each).

Returns: GameState | null (null: not playing)

```js
const s = sfm.play.state(); s.health; s.enemies.filter((e) => e.health > 0).length; s.finished
```

#### `play.aimAssist()`

The enemy controller aim assist would help with now: one in front, in sight and near enough that counts as an enemy (null: none). It says what the game sees, whether or not the game or the player has aim assist on (Game settings → Aiming).

Returns: { id, q } | null: the id of the enemy and how far off its middle the crosshair is (0 on it, 1 at the edge of the help)

```js
sfm.play.face(0); sfm.play.aimAssist()
```

#### `play.hear(x, y, z?)`

How a sound at a place would reach the player now (environmental audio): its level, how muffled it is by walls, doors and floors, and the way it came. Null before the sound has started (after the first click or key).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `number` | required | Map x (cells). |
| `y` | `number` | required | Map y (cells). |
| `z` | `number` | optional | Its height in height steps (8 a storey); missing: chest high on the floor there nearest the player. |

Returns: { vol, occlusion, lowpass, via, path } | null: vol 0 … 1, occlusion 0 (clear) … 1, lowpass in Hz, via 'direct' | 'opening' | 'door' | 'wall' | 'floor', path in cells

```js
sfm.play.hear(12.5, 6.5).via
```

#### `play.acoustics()`

The place the player is in as the environmental audio hears it: its kind (small-room, corridor, warehouse, outdoor…), reverb time, reflections and echoes, and the last sounds placed with their muffling. Null before the sound has started.

Returns: { on, room, outdoor, material, rt60, wetDb, early, echoes, size, quality, last, … } | null

```js
sfm.play.acoustics()?.room
```

#### `play.setAudioPrefs(prefs)`

The player's own environmental audio choices in the running game, as Options → Sound sets them.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `prefs` | `{ … }` | required | What to change. |
| `prefs.reverb` | `number` | optional | Reverb, reflections and echoes, 0 to 1.5 (1: as the game has them). |
| `prefs.spatial` | `boolean` | optional | 3D sound: direction round corners, duller from behind, passing sounds change pitch. |
| `prefs.quality` | `'auto' \| 'low' \| 'medium' \| 'high'` | optional | The audio quality ('auto': the game's). |
| `prefs.ambience` | `number` | optional | Rain, weather and other ambience, 0 to 1.5. |

Returns: boolean: true when done.

```js
sfm.play.setAudioPrefs({ reverb: 0.5, quality: 'low' })
```

#### `play.holdTime(on?)`

Stop game time running by itself, so only simulate() and fire() move it: tests give the same result on any computer.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `on` | `boolean` | `true` | false lets time run again. |

Returns: void

```js
sfm.play.holdTime(true)
```

#### `play.simulate(controls, seconds)`

Hold controls for some seconds of game time (runs at once), then draw a frame.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `controls` | `{ … }` | required | Held: forward, strafe, turn (−1 to 1), pitch (look down −1 / up 1), run, fire, aim (booleans), rise (swim up 1 / down −1). Pressed once: use, jump, reload, weapon (an id), cycle (1 or −1), lookX, lookY. |
| `seconds` | `number` | required | How long, 0 to 600. |

Returns: GameState

```js
sfm.play.simulate({ forward: 1, run: true }, 1.5)
```

#### `play.face(angle, pitch?)`

Turn to face a compass angle.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `angle` | `number` | required | 0 east, 90 south, 180 west, 270 north. |
| `pitch` | `number` | `0` | Look up (+) or down (−), in radians: −1.15 to 1.15 (as far as the mouse goes; more is kept to that). |

Returns: GameState

```js
sfm.play.face(0)
```

#### `play.teleport(x, y, floor?)`

Move the player (map units: the centre of cell 3, 4 is 3.5, 4.5). A testing tool: it puts the player exactly there, without the spawn safety check every real spawn, respawn and teleporter gets, so a test can stand anywhere on purpose.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `number` | required | Map x. |
| `y` | `number` | required | Map y. |
| `floor` | `integer` | `0` | The floor's number from 0. |

Returns: GameState

```js
sfm.play.teleport(9.5, 6.5)
```

#### `play.use(seconds?)`

Press E once (doors, switches, buttons, people) and let time pass.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `seconds` | `number` | `0.05` | How long to let pass, 0 to 600. |

Returns: GameState

```js
sfm.play.use(1)
```

#### `play.fire(seconds?, controls?)`

Hold fire for some seconds (with any other controls), then draw a frame.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `seconds` | `number` | `0.05` | How long, 0 to 600. |
| `controls` | `{ … }` | `{}` | Other controls held at the same time. |

Returns: GameState

```js
sfm.play.fire(0.5)
```

#### `play.drawAndRelease(seconds, controls?)`

Draw a bow for some seconds, then let go (it shoots). Other weapons just fire for that long.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `seconds` | `number` | required | How long to draw, 0 to 600. |
| `controls` | `{ … }` | `{}` | Other controls held at the same time. |

Returns: GameState

```js
sfm.play.drawAndRelease(1.2)
```

#### `play.slot(n)`

Press a number key: 1 to 9, or 10 for 0. Pressing it again picks the next weapon in that slot.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `n` | `integer` | required | 1 to 10. |

Returns: GameState

```js
sfm.play.slot(3)
```

#### `play.flashlight()`

Turn the flashlight on or off (like F). Does nothing when the game has no flashlight.

Returns: GameState

```js
sfm.play.flashlight().torch.on
```

#### `play.give(weapon)`

Give the player a weapon (a test helper).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `weapon` | `string` | required | A weapon id: one of the game's own, e.g. 'shotgun', or from the weapon library (sfm.weapons()), e.g. 'compact_pistol'. |

Returns: GameState

A weapon library weapon a map never places loads its pictures when given: wait until state().picturesLoading is 0 before checking what is drawn.

```js
sfm.play.give('shotgun')
```

#### `play.setCondition(health, armor?)`

Set the player's health (and armor).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `health` | `number` | required | Health. |
| `armor` | `number` | optional | Armor. |

Returns: GameState

```js
sfm.play.setCondition(100, 50)
```

#### `play.damage(amount)`

Hurt the player.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `amount` | `number` | required | How much. |

Returns: GameState

```js
sfm.play.damage(30)
```

#### `play.setReserve(ammo, n)`

Set how much spare ammunition of one kind the player has.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `ammo` | `'bullets' \| 'shells' \| 'rockets' \| 'heavy' \| 'grenades' \| 'cells' \| 'arrows' \| 'bolts' \| 'rocks' \| 'javelins' \| 'stars' \| 'darts' \| 'blowdarts' \| 'harpoons'` | required | The kind (the last six: what thrown weapons from the weapon library use). |
| `n` | `number` | required | How many. |

Returns: GameState

```js
sfm.play.setReserve('shells', 20)
```

#### `play.wakeAll()`

Every enemy notices the player at once.

Returns: GameState

```js
sfm.play.wakeAll()
```

#### `play.moveEnemy(id, x, y, floor?)`

Move an enemy (map units).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The enemy id (play.state().enemies[i].id). |
| `x` | `number` | required | Map x. |
| `y` | `number` | required | Map y. |
| `floor` | `integer` | `0` | Floor number from 0. |

Returns: GameState

```js
sfm.play.moveEnemy(sfm.play.state().enemies[0].id, 8.5, 6.5)
```

#### `play.navDistance(x, y, z?)`

How many steps an enemy at x, y, z would walk to reach the player (−1: no way there).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `number` | required | Map x. |
| `y` | `number` | required | Map y. |
| `z` | `number` | `0` | Height. |

Returns: number

```js
sfm.play.navDistance(20.5, 8.5)
```

#### `play.automap()`

What the automap (Tab) shows: the player's floor, seen cells, doors, lifts, exits, teleporters.

Returns: { floor, seen: number[], … }

```js
sfm.play.automap().seen.length
```

#### `play.quickSave()`

Quick save (like F5).

Returns: boolean: false when it cannot save now (dead, finished, in a cutscene); sfm.lastError() says why.

```js
sfm.play.quickSave()
```

#### `play.quickLoad()`

Go back to the last quick save (like F9).

Returns: GameState | null (null: no quick save, or it was made on another map; sfm.lastError() says why)

```js
sfm.play.quickLoad()
```

#### `play.playCutscene(id)`

Play one of the map's cutscenes now.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `id` | `string` | required | The cutscene id. |

Returns: boolean: true when it plays (or waits for the one playing), false when the running map has no such cutscene; sfm.lastError() says why.

```js
sfm.play.playCutscene(cut)
```

#### `play.skipCutscene()`

Skip the cutscene playing now (like Esc).

Returns: void

```js
sfm.play.skipCutscene()
```

#### `play.dialogue()`

The dialogue line on screen, with its speaker and choices.

Returns: { id, name, line, speaker, choices, holds } | null

```js
sfm.play.dialogue()?.line.text
```

#### `play.talk(dialogueId)`

Start a dialogue now.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `dialogueId` | `string` | required | The dialogue. |

Returns: boolean: true when it starts (or waits for the one on screen), false when the game has no such dialogue or cannot show one here; sfm.lastError() says why.

```js
sfm.play.talk(d)
```

#### `play.dialogueNext()`

Go on to the next line (as Space does).

Returns: void

```js
sfm.play.dialogueNext()
```

#### `play.choose(i)`

Pick a choice of the line on screen.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `i` | `integer` | required | The choice, from 0. |

Returns: boolean: true when picked, false when no line with that choice is on screen; sfm.lastError() says why.

```js
sfm.play.choose(0)
```

#### `play.said()`

The dialogue lines said on this map, in order.

Returns: { … }[]

```js
sfm.play.said().length
```

#### `play.voices()`

What was read aloud or played as voices so far (the last 200).

Returns: { kind, text, voice, pitch, rate, radio }[]

```js
sfm.play.voices()
```

#### `play.match()`

A multiplayer game: the mode, the match (scores, clock, wave) and everyone in it.

Returns: { mode, fighters, … } | null

```js
sfm.play.match()
```

#### `play.respawn()`

Come back after dying in a multiplayer game (when the wait is over).

Returns: boolean: true when back, false when not in a multiplayer game, not dead or the wait is not over; sfm.lastError() says why.

```js
sfm.play.respawn()
```

#### `play.players()`

Everyone in the online game (or bots game) of the open Multiplayer menu, as the in-game menu lists them.

Returns: { slot, name, host, bot, me, team, ping, status }[]: ping in milliseconds (null: not measured yet); status: "joining…", "not answering", … or null. Empty when no Multiplayer menu is open.

```js
sfm.play.players()
```

#### `play.invite()`

Host of an online game (in the lobby or mid-map): make a fresh invite code, like Invite a player. The code before it (not used yet) stops working; players already in stay.

Returns: Promise<string | null>: the invite code (SFM1-I-…), null when not the host or it could not be made; sfm.lastError() says why.

The other player pastes it with sfm.play.join(code) (or Join a game) and sends back the reply code. An invite can be used for 30 minutes.

```js
const code = await sfm.play.invite()
```

#### `play.acceptReply(reply)`

Host: paste the reply code to the newest invite. The player joins the lobby, or the map being played (near the host in co-op, at a free start otherwise).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `reply` | `string` | required | The reply code (SFM1-R-…) the other player sent back. |

Returns: Promise<boolean>: true once connected; false when not the host, the code is not a reply to this invite, or the connection failed; sfm.lastError() says why in plain words.

```js
await sfm.play.acceptReply(reply)
```

#### `play.kick(slot)`

Host: kick a player (they are told the host removed them) or take a bot out, by slot. The in-game menu asks first; this does not.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `slot` | `integer` | required | The slot, from sfm.play.players(). |

Returns: boolean: false when not the host, slot 0 (the host) or nobody in that slot; sfm.lastError() says why.

```js
sfm.play.kick(1)
```

#### `play.join(invite)`

Join a game: paste the host’s invite code (the Multiplayer menu must be open, not in a game). Resolves with the reply code for the host.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `invite` | `string` | required | The invite code (SFM1-I-…) from the host. |

Returns: Promise<string | null>: the reply code (SFM1-R-…); null when the invite is not one, has expired, or no Multiplayer menu is open; sfm.lastError() says why.

Once the host pastes the reply, this player is in their lobby, or straight in the map when the host is playing.

```js
const reply = await sfm.play.join(code)
```

#### `play.hurtFighter(slot, amount, by?)`

Hurt a bot (or this computer’s player) in a multiplayer game this computer runs: to try down, not out (co-op and horde), where a team mate can revive them.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `slot` | `integer` | required | The slot (sfm.play.match().fighters). |
| `amount` | `number` | required | Damage (armour takes a third, as for players). |
| `by` | `integer` | optional | The slot of the fighter who did it, so a kill scores for them (to try play to score and sudden death). |

Returns: boolean: false when not in a multiplayer game, nobody is in that slot, it is a player at another computer, or they are already down; sfm.lastError() says why.

```js
sfm.play.hurtFighter(1, 1000)
```

#### `play.setRain(on)`

Turn rain on or off in the running game (not the map setting: see setEnvironment).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `on` | `boolean` | required | Rain or not. |

Returns: void

```js
sfm.play.setRain(true)
```

#### `play.setWeather(kind, strength?)`

Change the weather in the running game (not the map setting: see setWeather).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `kind` | `string` | required | An id from sfm.weatherKinds(). |
| `strength` | `number` | `50` | 0 to 100. |

Returns: GameState: fx.weather says what is falling, the wind, lightning strikes so far.

```js
sfm.play.setWeather('storm', 80)
```

#### `play.effect(kind, x, y, height?)`

Make an effect at a map position in the running game: 'sparks', 'dust', 'splinter', 'dirt', 'glass', 'smoke', 'blast', 'explosion', 'blood', 'ichor', 'heal', 'sparkle', 'ghost', 'curse', 'holy'…

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `kind` | `string` | required | An effect kind (as in the game state's fx.kinds), or 'explosion' (a fireball with debris and smoke). |
| `x` | `number` | required | Map x (cells, may be fractional). |
| `y` | `number` | required | Map y. |
| `height` | `number` | `3` | Height above the floor there, in height steps (8 = one wall). |

Returns: boolean: true (an unknown kind is an error).

```js
sfm.play.effect('explosion', 6.5, 4.5)
```

#### `play.fear(seconds?, strength?)`

The fear screen effect: a dark red edge that swells with a slow heartbeat and a wavering picture. Never a bright or fast flash.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `seconds` | `number` | `3` | How long. |
| `strength` | `number` | `1` | 0 to 1 (above 0.5 adds a little grain). |

Returns: GameState: fx.fear is the seconds left.

```js
sfm.play.fear(4, 0.8)
```

#### `play.setPreset(preset)`

The picture style of the running game.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `preset` | `'dos' \| 'enhanced' \| 'hires'` | required | The style. |

Returns: void

```js
sfm.play.setPreset('dos')
```

#### `play.addSprite(x, y, floor?)`

Put a test sprite in the running game (for picture tests).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `x` | `number` | required | Map x. |
| `y` | `number` | required | Map y. |
| `floor` | `integer` | `0` | Floor number from 0. |

Returns: void

```js
sfm.play.addSprite(8.5, 6.5)
```

#### `play.sample()`

Brightness and coverage of the last picture drawn (for picture tests).

Returns: { … }

```js
sfm.play.sample()
```

#### `play.limitGpu(limits)`

For tests: pretend the graphics card holds at most this many pictures in one texture array (every card holds 256, most 2048), from the next play start. The game then spreads the pictures over more arrays (up to 14), creatures first, and shrinks big props before leaving anything out.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `limits` | `{ layers: number \| null }` | required | layers: the most in one array; null: as the card says. |

Returns: void

```js
sfm.play.limitGpu({ layers: 256 })
```

#### `play.gpu()`

How the running game's pictures sit on the graphics card: the layer limit, the layers in each texture array, the bigger pictures (and their size) and any shrunk to fit, big prop views drawn as one smaller picture to fit (merged), any left out, whether the card is being reset (lost), and whether the picture could not be made again after a reset (failed).

Returns: { limit, arrays, big, bigSize, shrunk, merged, dropped, lost, failed }

```js
sfm.play.gpu()
```

### Title screens (sfm.shell)

#### `shell.screen()`

What the game's own screens show while playing from the title screen.

Returns: 'title' | 'campaigns' (Campaign Select) | 'multiplayer' | 'sequence' | 'card' | 'play' | 'episode-done' | 'the-end' | null

```js
sfm.shell.screen()
```

#### `shell.skipStory()`

Close a story screen, document or artifact view (as if the player clicked on).

Returns: boolean: false when nothing is showing to skip (sfm.lastError() says why)

```js
sfm.shell.skipStory()
```

#### `shell.position()`

Where in the game the player is: episode and map.

Returns: { episode, level, levelId } | null

```js
sfm.shell.position()
```

#### `shell.journal()`

The documents read so far.

Returns: string[]

```js
sfm.shell.journal()
```

### Map generator

#### `generator.themes()`

The themes the generator can use (the ones of the installed asset packs).

Returns: { id, name, description, settings }[]

```js
sfm.generator.themes().map((t) => t.id)
```

#### `generator.settings()`

The kinds of place a map can be (indoor complex, town, caves…).

Returns: { id, name, hint }[]

```js
sfm.generator.settings()
```

#### `generator.options()`

Every option, its default and a plain explanation, with the modes, sizes, complexity steps, layouts, personalities, encounters and room kinds.

Returns: { defaults, explain, modes, sizes, complexity, layouts, personalities, encounters, rooms, locks, score }

```js
sfm.generator.options().explain.personality
```

#### `generator.preview(opts?)`

The map some options make, checked and scored, without adding it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options (all optional). |
| `opts.theme` | `string` | `'horror'` | A theme id from sfm.generator.themes(), or 'random'. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | `'campaign'` | What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue. |
| `opts.setting` | `'random' \| 'indoor' \| 'town' \| 'wilderness' \| 'caves' \| 'fortress' \| 'ruins' \| 'arena' \| 'mixed'` | `'random'` | The kind of place. |
| `opts.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | `'medium'` | How big, and how long it plays (about 4, 10, 20 and 25+ minutes). |
| `opts.complexity` | `integer` | `3` | 1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets). |
| `opts.difficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How many and how tough the enemies are (supplies follow). |
| `opts.weapons` | `'theme' \| 'game' \| 'any'` | `'theme'` | Weapons that fit the theme, only your game's, or any. |
| `opts.mixIn` | `string \| null` | `null` | A second theme for one part of the map, or null. |
| `opts.boss` | `boolean` | `false` | Campaign and co-op: a boss fight before the exit. |
| `opts.monsters` | `boolean` | `false` | Deathmatch and team: monsters as well. |
| `opts.hybrid` | `boolean` | `false` | Horde and deathmatch: one map for both modes. |
| `opts.weather` | `string` | `'auto'` | A weather kind ('storm', 'snow', 'mist'…) or 'auto'. |
| `opts.mood` | `'auto' \| 'day' \| 'dusk' \| 'night' \| 'dark'` | `'auto'` | The light. |
| `opts.maze` | `boolean` | `false` | Campaign: more corridors and turns. |
| `opts.code` | `string` | `a fixed code` | The map code ("K7QM-29XA"): the same code and options make the same map. |
| `opts.music` | `boolean` | `true` | Add music that fits the map (a built-in tune if one fits, else one made from the code). |
| `opts.musicMood` | `string` | `'auto'` | A mood from sfm.musicStyles(), or 'auto' (fitted to the map). |
| `opts.chaos` | `integer` | `20` | randomMap only: 0 (sensible) to 100 (wild). |
| `opts.layout` | `'auto' \| 'branching' \| 'hub' \| 'ring' \| 'horseshoe' \| 'grid' \| 'lanes' \| 'line' \| 'straightforward' \| 'exploring' \| 'complex'` | `'auto'` | How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map. |
| `opts.personality` | `string` | `'auto'` | 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'. |
| `opts.sketch` | `string[] \| null` | `null` | Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none). |
| `opts.place` | `string` | `'auto'` | What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena. |
| `opts.placeName` | `string` | `none` | Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking. |
| `opts.breadcrumbs` | `boolean` | `false` | Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same. |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde. |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same. |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones. |
| `opts.form` | `string` | `'auto'` | Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'. |
| `opts.hordeStyle` | `'auto' \| 'arena' \| 'laststand' \| 'barricade' \| 'stages' \| 'boss'` | `'auto'` | Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss). |

Returns: { ok, simplified, summary, score: { total, parts }, notes, failures, warnings, resolved, music, options, ms }. notes: plain words on the weak parts. resolved: what random and auto became. simplified: a note when the map had to be made simpler than asked so it can surely be finished, else null.

Cheap: nothing is added or saved. Every map has passed the checks (reachable exit and keys, the mode’s markers, supplies, frame budget) unless ok is false.

```js
sfm.generator.preview({ theme: 'scifi', mode: 'deathmatch', size: 'small', code: 'K7QM-29XA' }).summary.line
```

#### `generator.candidates(opts?, count?)`

Several maps for the same options (codes one after another), best hand-made feel score first, none added.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options (all optional). |
| `opts.theme` | `string` | `'horror'` | A theme id from sfm.generator.themes(), or 'random'. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | `'campaign'` | What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue. |
| `opts.setting` | `'random' \| 'indoor' \| 'town' \| 'wilderness' \| 'caves' \| 'fortress' \| 'ruins' \| 'arena' \| 'mixed'` | `'random'` | The kind of place. |
| `opts.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | `'medium'` | How big, and how long it plays (about 4, 10, 20 and 25+ minutes). |
| `opts.complexity` | `integer` | `3` | 1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets). |
| `opts.difficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How many and how tough the enemies are (supplies follow). |
| `opts.weapons` | `'theme' \| 'game' \| 'any'` | `'theme'` | Weapons that fit the theme, only your game's, or any. |
| `opts.mixIn` | `string \| null` | `null` | A second theme for one part of the map, or null. |
| `opts.boss` | `boolean` | `false` | Campaign and co-op: a boss fight before the exit. |
| `opts.monsters` | `boolean` | `false` | Deathmatch and team: monsters as well. |
| `opts.hybrid` | `boolean` | `false` | Horde and deathmatch: one map for both modes. |
| `opts.weather` | `string` | `'auto'` | A weather kind ('storm', 'snow', 'mist'…) or 'auto'. |
| `opts.mood` | `'auto' \| 'day' \| 'dusk' \| 'night' \| 'dark'` | `'auto'` | The light. |
| `opts.maze` | `boolean` | `false` | Campaign: more corridors and turns. |
| `opts.code` | `string` | `a fixed code` | The map code ("K7QM-29XA"): the same code and options make the same map. |
| `opts.music` | `boolean` | `true` | Add music that fits the map (a built-in tune if one fits, else one made from the code). |
| `opts.musicMood` | `string` | `'auto'` | A mood from sfm.musicStyles(), or 'auto' (fitted to the map). |
| `opts.chaos` | `integer` | `20` | randomMap only: 0 (sensible) to 100 (wild). |
| `opts.layout` | `'auto' \| 'branching' \| 'hub' \| 'ring' \| 'horseshoe' \| 'grid' \| 'lanes' \| 'line' \| 'straightforward' \| 'exploring' \| 'complex'` | `'auto'` | How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map. |
| `opts.personality` | `string` | `'auto'` | 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'. |
| `opts.sketch` | `string[] \| null` | `null` | Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none). |
| `opts.place` | `string` | `'auto'` | What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena. |
| `opts.placeName` | `string` | `none` | Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking. |
| `opts.breadcrumbs` | `boolean` | `false` | Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same. |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde. |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same. |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones. |
| `opts.form` | `string` | `'auto'` | Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'. |
| `opts.hordeStyle` | `'auto' \| 'arena' \| 'laststand' \| 'barricade' \| 'stages' \| 'boss'` | `'auto'` | Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss). |
| `count` | `integer` | `4` | How many, 1 to 12. |

Returns: { code, ok, score, line, notes }[]

```js
const best = sfm.generator.candidates({ theme: 'fantasy', size: 'medium' }, 6)[0]; sfm.generateMap({ theme: 'fantasy', size: 'medium', code: best.code })
```

#### `generator.plan(opts?)`

The plan behind a map before its rooms are built: areas (job, archetype, zone, height), links (open, locked, shortcut), zones and keys.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options (all optional). |
| `opts.theme` | `string` | `'horror'` | A theme id from sfm.generator.themes(), or 'random'. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | `'campaign'` | What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue. |
| `opts.setting` | `'random' \| 'indoor' \| 'town' \| 'wilderness' \| 'caves' \| 'fortress' \| 'ruins' \| 'arena' \| 'mixed'` | `'random'` | The kind of place. |
| `opts.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | `'medium'` | How big, and how long it plays (about 4, 10, 20 and 25+ minutes). |
| `opts.complexity` | `integer` | `3` | 1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets). |
| `opts.difficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How many and how tough the enemies are (supplies follow). |
| `opts.weapons` | `'theme' \| 'game' \| 'any'` | `'theme'` | Weapons that fit the theme, only your game's, or any. |
| `opts.mixIn` | `string \| null` | `null` | A second theme for one part of the map, or null. |
| `opts.boss` | `boolean` | `false` | Campaign and co-op: a boss fight before the exit. |
| `opts.monsters` | `boolean` | `false` | Deathmatch and team: monsters as well. |
| `opts.hybrid` | `boolean` | `false` | Horde and deathmatch: one map for both modes. |
| `opts.weather` | `string` | `'auto'` | A weather kind ('storm', 'snow', 'mist'…) or 'auto'. |
| `opts.mood` | `'auto' \| 'day' \| 'dusk' \| 'night' \| 'dark'` | `'auto'` | The light. |
| `opts.maze` | `boolean` | `false` | Campaign: more corridors and turns. |
| `opts.code` | `string` | `a fixed code` | The map code ("K7QM-29XA"): the same code and options make the same map. |
| `opts.music` | `boolean` | `true` | Add music that fits the map (a built-in tune if one fits, else one made from the code). |
| `opts.musicMood` | `string` | `'auto'` | A mood from sfm.musicStyles(), or 'auto' (fitted to the map). |
| `opts.chaos` | `integer` | `20` | randomMap only: 0 (sensible) to 100 (wild). |
| `opts.layout` | `'auto' \| 'branching' \| 'hub' \| 'ring' \| 'horseshoe' \| 'grid' \| 'lanes' \| 'line' \| 'straightforward' \| 'exploring' \| 'complex'` | `'auto'` | How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map. |
| `opts.personality` | `string` | `'auto'` | 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'. |
| `opts.sketch` | `string[] \| null` | `null` | Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none). |
| `opts.place` | `string` | `'auto'` | What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena. |
| `opts.placeName` | `string` | `none` | Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking. |
| `opts.breadcrumbs` | `boolean` | `false` | Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same. |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde. |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same. |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones. |
| `opts.form` | `string` | `'auto'` | Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'. |
| `opts.hordeStyle` | `'auto' \| 'arena' \| 'laststand' \| 'barricade' \| 'stages' \| 'boss'` | `'auto'` | Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss). |

Returns: { nodes: { id, kind, role, archetype, zone, depth, floorHeight, rect }[], links: { from, to, type, key, width, length, rise, traversal }[], zones, start, exit, problems }

problems is empty for a plan that passed: every area reachable in key order, no key behind its own door, no dead ends in versus maps.

```js
sfm.generator.plan({ mode: 'team', layout: 'lanes' }).links.length
```

#### `generateMap(opts?)`

Generate a whole map and add it to the project (one undo step), then open it.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options (all optional). |
| `opts.theme` | `string` | `'horror'` | A theme id from sfm.generator.themes(), or 'random'. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | `'campaign'` | What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue. |
| `opts.setting` | `'random' \| 'indoor' \| 'town' \| 'wilderness' \| 'caves' \| 'fortress' \| 'ruins' \| 'arena' \| 'mixed'` | `'random'` | The kind of place. |
| `opts.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | `'medium'` | How big, and how long it plays (about 4, 10, 20 and 25+ minutes). |
| `opts.complexity` | `integer` | `3` | 1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets). |
| `opts.difficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How many and how tough the enemies are (supplies follow). |
| `opts.weapons` | `'theme' \| 'game' \| 'any'` | `'theme'` | Weapons that fit the theme, only your game's, or any. |
| `opts.mixIn` | `string \| null` | `null` | A second theme for one part of the map, or null. |
| `opts.boss` | `boolean` | `false` | Campaign and co-op: a boss fight before the exit. |
| `opts.monsters` | `boolean` | `false` | Deathmatch and team: monsters as well. |
| `opts.hybrid` | `boolean` | `false` | Horde and deathmatch: one map for both modes. |
| `opts.weather` | `string` | `'auto'` | A weather kind ('storm', 'snow', 'mist'…) or 'auto'. |
| `opts.mood` | `'auto' \| 'day' \| 'dusk' \| 'night' \| 'dark'` | `'auto'` | The light. |
| `opts.maze` | `boolean` | `false` | Campaign: more corridors and turns. |
| `opts.code` | `string` | `a fixed code` | The map code ("K7QM-29XA"): the same code and options make the same map. |
| `opts.music` | `boolean` | `true` | Add music that fits the map (a built-in tune if one fits, else one made from the code). |
| `opts.musicMood` | `string` | `'auto'` | A mood from sfm.musicStyles(), or 'auto' (fitted to the map). |
| `opts.chaos` | `integer` | `20` | randomMap only: 0 (sensible) to 100 (wild). |
| `opts.layout` | `'auto' \| 'branching' \| 'hub' \| 'ring' \| 'horseshoe' \| 'grid' \| 'lanes' \| 'line' \| 'straightforward' \| 'exploring' \| 'complex'` | `'auto'` | How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map. |
| `opts.personality` | `string` | `'auto'` | 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'. |
| `opts.sketch` | `string[] \| null` | `null` | Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none). |
| `opts.place` | `string` | `'auto'` | What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena. |
| `opts.placeName` | `string` | `none` | Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking. |
| `opts.breadcrumbs` | `boolean` | `false` | Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same. |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde. |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same. |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones. |
| `opts.form` | `string` | `'auto'` | Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'. |
| `opts.hordeStyle` | `'auto' \| 'arena' \| 'laststand' \| 'barricade' \| 'stages' \| 'boss'` | `'auto'` | Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss). |
| `opts.checkpointRespawn` | `'normal' \| 'persistent'` | optional | Campaign and co-op: how a player comes back at a checkpoint after dying, for the whole game (Game settings, Checkpoint behavior): 'normal' (Normal Checkpoints: the world as it was at the checkpoint) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Not for deathmatch, team or horde. Checkpoints themselves are the same either way. |

Returns: { mapId, ok, simplified, summary, score: { total, parts }, notes, failures, warnings, resolved, music, options, ms } (null when it cannot: sfm.lastError() says why). notes: plain words on the weak parts. resolved: what random and auto became. simplified: a note when the map had to be made simpler than asked so it can surely be finished, else null.

Its notes become story documents and its music a made tune in the project. Change anything after: it is an ordinary map.

```js
sfm.generateMap({ theme: 'horror', mode: 'campaign', size: 'small', complexity: 3, code: 'K7QM-29XA' })
```

#### `generateRun(opts?)`

Generate a run of maps as a new episode, in order, harder as it goes.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options for every map, and the run’s own. |
| `opts.theme` | `string` | `'horror'` | A theme id from sfm.generator.themes(), or 'random'. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | `'campaign'` | What the map is for: start to exit, a team campaign, waves, everyone for themselves, red against blue. |
| `opts.setting` | `'random' \| 'indoor' \| 'town' \| 'wilderness' \| 'caves' \| 'fortress' \| 'ruins' \| 'arena' \| 'mixed'` | `'random'` | The kind of place. |
| `opts.size` | `'small' \| 'medium' \| 'large' \| 'huge'` | `'medium'` | How big, and how long it plays (about 4, 10, 20 and 25+ minutes). |
| `opts.complexity` | `integer` | `3` | 1 (simple: one level, clear paths) to 5 (epic: keys, loops, heights, secrets). |
| `opts.difficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How many and how tough the enemies are (supplies follow). |
| `opts.weapons` | `'theme' \| 'game' \| 'any'` | `'theme'` | Weapons that fit the theme, only your game's, or any. |
| `opts.mixIn` | `string \| null` | `null` | A second theme for one part of the map, or null. |
| `opts.boss` | `boolean` | `false` | Campaign and co-op: a boss fight before the exit. |
| `opts.monsters` | `boolean` | `false` | Deathmatch and team: monsters as well. |
| `opts.hybrid` | `boolean` | `false` | Horde and deathmatch: one map for both modes. |
| `opts.weather` | `string` | `'auto'` | A weather kind ('storm', 'snow', 'mist'…) or 'auto'. |
| `opts.mood` | `'auto' \| 'day' \| 'dusk' \| 'night' \| 'dark'` | `'auto'` | The light. |
| `opts.maze` | `boolean` | `false` | Campaign: more corridors and turns. |
| `opts.code` | `string` | `a fixed code` | The map code ("K7QM-29XA"): the same code and options make the same map. |
| `opts.music` | `boolean` | `true` | Add music that fits the map (a built-in tune if one fits, else one made from the code). |
| `opts.musicMood` | `string` | `'auto'` | A mood from sfm.musicStyles(), or 'auto' (fitted to the map). |
| `opts.chaos` | `integer` | `20` | randomMap only: 0 (sensible) to 100 (wild). |
| `opts.layout` | `'auto' \| 'branching' \| 'hub' \| 'ring' \| 'horseshoe' \| 'grid' \| 'lanes' \| 'line' \| 'straightforward' \| 'exploring' \| 'complex'` | `'auto'` | How the areas hang together (lanes: three routes, for team games). 'straightforward', 'exploring' and 'complex' are taken as route (the way round; an explicit route wins) and leave the floor plan to the map. |
| `opts.personality` | `string` | `'auto'` | 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena', 'hybrid', two joined with '+', or 'auto'. |
| `opts.sketch` | `string[] \| null` | `null` | Designer-guided: rows of letters, one per area slot (R room, Y yard, C cave, S start, E exit, B boss, '.' none). |
| `opts.place` | `string` | `'auto'` | What the map is of: a place kind id that fits the theme ('hospital', 'mall', 'monastery'…), or 'auto' (from the code). Deathmatch, team and horde maps rebuild it as an arena (its courtyard, its hub); 'none' for a plain arena. |
| `opts.placeName` | `string` | `none` | Deathmatch, team and horde: a proper name for the place (a campaign's own name for it), used in the map's name. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is. straightforward: one clear main way, 0-1 keys (2 on large maps) near it, short side rooms, no maze. exploring: more side rooms and keys, still clear. complex: every key the complexity allows, loops and backtracking. |
| `opts.breadcrumbs` | `boolean` | `false` | Campaign and co-op: a trail of small health vials along the way on; the rest of the map stays the same. |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | `'normal'` | Campaign and co-op: checkpoints on the way to the exit, after keys, locked doors and fights and before the boss, numbered in the order the player reaches them. Never in deathmatch, team or horde. |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, apart from how tough they are (that is the difficulty): sparse (fewer, more quiet rooms), normal (the balanced amount for the difficulty), increased (more fights and bigger groups, breathers kept) or heavy (big fights with reinforcements, patrols in corridors and guarded side rooms, up to half again the size's usual most). Never changes an enemy's health, damage or speed. Deathmatch and team: the monsters, when monsters is on. The walls stay the same. |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help: before the boss and hard fights (defensive), at big fights (offensive), before floors that hurt (the suit), on dark or long stretches (utility), and some off the main way for explorers; spread over the arena in deathmatch, team and horde. Each lasts the duration given: 15, 30 or 60 seconds, until the end of the round, or the entire game / campaign. Never on or by an enemy, a door, a start, a key or another object. Placed after the map is made, so the rest of the map stays the same; the same code places the same ones. |
| `opts.form` | `string` | `'auto'` | Campaign and co-op places: the building's outline: 'L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter', or 'auto'. |
| `opts.hordeStyle` | `'auto' \| 'arena' \| 'laststand' \| 'barricade' \| 'stages' \| 'boss'` | `'auto'` | Horde: the survival style: entries all round (arena), hold the middle with a fallback (laststand), many close entries (barricade), entries opening in later waves (stages), a boss entry (boss). |
| `opts.count` | `integer` | `4` | How many maps, 2 to 20. |
| `opts.varyThemes` | `boolean` | `false` | A different theme on each map. |
| `opts.sameMusic` | `boolean` | `true` | One music style across the run. |
| `opts.name` | `string` | `'Generated run <code>'` | The episode name. |
| `opts.checkpointRespawn` | `'normal' \| 'persistent'` | optional | Campaign and co-op: how a player comes back at a checkpoint after dying, for the whole game (Game settings, Checkpoint behavior): 'normal' (Normal Checkpoints: the world as it was at the checkpoint) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Not for deathmatch, team or horde. Checkpoints themselves are the same either way. |

Returns: { episodeId, mapIds, summaries } (null when it cannot: sfm.lastError() says why)

Difficulty and complexity climb over the run; no tune plays on two maps in a row. A run is an episode: mode 'campaign' (the default) or 'coop'; Horde, Deathmatch and Team are refused (use generateMap or generatePack for those).

```js
sfm.generateRun({ theme: 'military', count: 5, varyThemes: true })
```

#### `randomMap(opts?)`

A random map, always right for its mode, with any options locked to values you give.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | What to keep. |
| `opts.mode` | `'campaign' \| 'coop' \| 'horde' \| 'deathmatch' \| 'team'` | optional | Lock the mode. |
| `opts.locks` | `{ … }` | optional | Options to keep as given, e.g. { theme: 'zombie', size: 'small' }. |
| `opts.chaos` | `integer` | `30` | 0 (random but sensible) to 100 (wild mixes, still playable). |
| `opts.code` | `string` | optional | A code, for the same random map again. |
| `opts.music` | `boolean` | optional | Music on or off. |
| `opts.route` | `'straightforward' \| 'exploring' \| 'complex'` | `'straightforward'` | Campaign and co-op: how easy the way round is; never left to chance. |
| `opts.layout` | `'straightforward' \| 'exploring' \| 'complex'` | optional | The same as route (the word the owner spec uses). |
| `opts.checkpoints` | `'off' \| 'few' \| 'normal' \| 'many'` | optional | Campaign and co-op: how many checkpoints, kept as given (left out: the random choice may pick Few, Normal or Many). |
| `opts.enemyDensity` | `'sparse' \| 'normal' \| 'increased' \| 'heavy'` | `'normal'` | How many enemies, kept as given (never left to chance). |
| `opts.powerups` | `'15' \| '30' \| '60' \| 'round' \| 'game' \| false` | `false (off)` | Power-ups placed where they help, each lasting this long, kept as given (never left to chance). |
| `opts.checkpointRespawn` | `'normal' \| 'persistent'` | optional | Campaign and co-op: how a player comes back at a checkpoint after dying, for the whole game (Game settings, Checkpoint behavior): 'normal' (Normal Checkpoints: the world as it was at the checkpoint) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Not for deathmatch, team or horde. Checkpoints themselves are the same either way. |

Returns: { mapId, ok, simplified, summary, score: { total, parts }, notes, failures, warnings, resolved, music, options, ms } (null when it cannot: sfm.lastError() says why). notes: plain words on the weak parts. resolved: what random and auto became. simplified: a note when the map had to be made simpler than asked so it can surely be finished, else null.

```js
sfm.randomMap({ mode: 'horde', locks: { theme: 'zombie' }, chaos: 60 })
```

#### `generatePack(opts?)`

Generate a whole game: a campaign with episodes, horde, deathmatch and team maps in one world, music, the title-screen modes and export presets (one undo step).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `opts` | `{ … }` | `{}` | The options (all optional). |
| `opts.title` | `string` | `'My Game'` | The game title: the campaign is named after it (a new project takes it as its game title). |
| `opts.name` | `string` | optional | The same as title. |
| `opts.description` | `string` | `''` | A line about the game. |
| `opts.cover` | `string \| null` | `null` | A picture asset id for the campaign's card and title screen. |
| `opts.seed` | `string` | `'PACK'` | The same seed and options make the same pack. |
| `opts.theme` | `string` | `'zombie'` | A theme: 'zombie', 'horror', 'military', 'scifi', 'fantasy', 'ancient', 'prehistoric', 'industrial', 'postapoc', 'urban', 'western', 'hell', 'wilderness', or 'random' (Random Everything). |
| `opts.theme2` | `string \| null` | `null` | A second theme mixed into the campaign's world. |
| `opts.themeMode` | `'one' \| 'matching' \| 'random'` | `'one'` | One theme for everything; the campaign's places reused as horde and arena maps, each in its own look; or a random theme per horde and arena map. |
| `opts.campaign` | `boolean \| { … }` | `{ count: 5, layout: straightforward, coop: true }` | false: no campaign. Or { enabled, count (1-30), layout ('straightforward' \| 'exploring' \| 'complex'), checkpoints ('off' \| 'few' \| 'normal' \| 'many', default 'normal'), difficulty, coop }. The campaign is gameplay only (no people, dialogue, notes or cutscenes): add your own story afterwards. story (true/false) is still accepted from older scripts and changes nothing. |
| `opts.horde` | `integer \| { … }` | `2` | Horde maps (0-10), or { count, difficulty, waves }. |
| `opts.arena` | `{ … }` | optional | Short form: { count, team }: count deathmatch maps, and team maps (true: as many, or a number). |
| `opts.deathmatch` | `integer` | `2` | Deathmatch maps, 0 to 10. |
| `opts.team` | `integer` | `0` | Team maps (red against blue), 0 to 10. |
| `opts.size` | `'small' \| 'medium' \| 'large'` | `'small'` | How big every map is. |
| `opts.hordeDifficulty` | `'easy' \| 'medium' \| 'hard' \| 'insane'` | `'medium'` | How hard the horde maps are. |
| `opts.hordeWaves` | `integer` | `10` | Waves to survive on a horde map (the game's Horde setting; 0: endless). |
| `opts.music` | `boolean` | `true` | Fitting music on every map. |
| `opts.export` | `'full' \| 'demo' \| 'selected'` | `'full'` | Export presets made: the full game and a demo always; 'selected' adds one with the maps in selected. |
| `opts.selected` | `string[]` | optional | Map ids for the 'selected' preset (default: every map of the pack). |
| `opts.checkpointRespawn` | `'normal' \| 'persistent'` | optional | With a campaign: how a player comes back at a checkpoint after dying, for the whole game: 'normal' (Normal Checkpoints) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Co-op always keeps the world. |

Returns: { packId, title, campaignId, episodeIds, campaignMapIds, hordeMapIds, deathmatchMapIds, teamMapIds, music: { mapId: musicAssetId }, presets: { id, name }[], theme, modes, ok, summary, problems, leftOut } (null when it cannot or a check fails: sfm.lastError() says why)

Every map is checked (finishable, starts and entries in reach, music there) and the pack as a whole (campaign order, title-screen menus, the full export). Horde and arena maps are standalone maps with their own types. A new project's blank Map 1 makes way. Nothing is added when a check fails, when a campaign map cannot be made to pass, or when nothing is chosen (campaign off and no other maps). The same choices again make a new pack with its own campaign. It can take a few seconds per map.

```js
sfm.generatePack({ title: 'Dead Harbour', theme: 'zombie', themeMode: 'matching', campaign: { count: 5 }, horde: { count: 2 }, arena: { count: 2, team: true } })
```

#### `packs()`

The game packs in the project (made with Generate game pack), newest last. ok and problems are as of now: a map deleted since makes ok false and is named ("Campaign map 2 of 2 was deleted from the project.").

Returns: { packId, title, campaignId, episodeIds, campaignMapIds, hordeMapIds, deathmatchMapIds, teamMapIds, music: { mapId: musicAssetId }, presets: { id, name }[], theme, modes, ok, summary, problems, leftOut }[]

```js
sfm.packs().map((p) => p.summary)
```

#### `checkPack(packId)`

Check a game pack again as it is now: every map and the pack as a whole. Changes nothing.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `packId` | `string` | required | The pack, from sfm.packs(). |

Returns: { ok, summary, problems: string[], maps: { levelId, name, mode, ok, problems }[] } (null when there is no such pack)

```js
sfm.checkPack(sfm.packs()[0].packId).summary
```

### Version History (backups)

#### `backups.list(projectId?)`

The versions of the open project (or of a project id) kept in Version History, newest first.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `projectId` | `string` | optional | Another project (also a deleted one). Left out: the open project. |

Returns: Promise<Version[] | null>: each { id, projectId, projectName, createdAt, kind, reason, label, validated, restorable, unsaved, partial, maps, bytes, missingFiles, problem }. kind: auto | generation | ai | destructive | manual | migration | emergency.

Versions are made when a project is opened, before risky changes (generating, every-map changes, checkpoint changes, imports, deleting a map, restoring), before sfm.batch (one per 30 seconds of script changes), every few minutes while editing (only when something changed), and by sfm.backups.create. It waits for versions still being written.

```js
const [newest] = await sfm.backups.list(); newest.reason   // 'Before Campaign Generation'
```

#### `backups.create(label?)`

Make a manual backup of the open project now, unsaved changes included (Create Backup in the editor).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `label` | `string` | optional | Its name in Version History. |

Returns: Promise<Version | null>: { id, projectId, projectName, createdAt, kind, reason, label, validated, restorable, unsaved, partial, maps, bytes, missingFiles, problem }. kind: auto | generation | ai | destructive | manual | migration | emergency.

Manual backups are never cleaned up automatically. It is stored, read back and checked before it is listed as restorable.

```js
await sfm.backups.create('Before my big change')
```

#### `backups.auto()`

Make the automatic (periodic) backup now, instead of waiting for it.

Returns: Promise<Version | null>: { id, projectId, projectName, createdAt, kind, reason, label, validated, restorable, unsaved, partial, maps, bytes, missingFiles, problem }. kind: auto | generation | ai | destructive | manual | migration | emergency. (null when nothing changed since the newest version, or it could not be kept: sfm.lastError() says which)

```js
await sfm.backups.auto()
```

#### `backups.restore(versionId)`

Restore a version into the open project and save it. The current state is kept as a version first.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `versionId` | `string` | required | A version id from sfm.backups.list(). |

Returns: Promise<boolean>: true when restored; false when nothing changed (sfm.lastError() says why).

The chosen version is checked and prepared apart first; if anything fails, the project stays exactly as it was. Undo starts again after a restore. Its pictures and sounds come back with it.

```js
await sfm.backups.restore(id)
```

#### `backups.compare(versionId, other)`

Compare two versions, or a version with 'now' (the open project): a readable summary, not raw data.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `versionId` | `string` | required | The older version id. |
| `other` | `string` | required | Another version id, or 'now'. |

Returns: Promise<{ same, sections: { title, lines }[], notCompared } | null>

same is true only when every part of both is the same. notCompared names what it cannot judge (how pictures look, whether maps can be finished).

```js
const c = await sfm.backups.compare(id, 'now'); c.sections
```

#### `backups.duplicate(versionId, name?)`

Make a version a project of its own (with its pictures and sounds). The original project is not changed.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `versionId` | `string` | required | A version id from sfm.backups.list(). |
| `name` | `string` | optional | The new project name. |

Returns: Promise<string | null>: the new project id.

```js
const copyId = await sfm.backups.duplicate(id)
```

#### `backups.rename(versionId, label)`

Give a version a name of its own ('' takes it away).

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `versionId` | `string` | required | A version id from sfm.backups.list(). |
| `label` | `string` | required | The name. |

Returns: Promise<boolean>

```js
await sfm.backups.rename(id, 'Good boss fight')
```

#### `backups.remove(versionId)`

Delete one version. The newest good version of a project is always kept.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `versionId` | `string` | required | A version id from sfm.backups.list(). |

Returns: Promise<boolean>: false when it may not be deleted (sfm.lastError() says why).

```js
await sfm.backups.remove(id)
```

#### `backups.usage()`

How much browser storage Version History uses, and how many versions of each kind.

Returns: Promise<{ bytes, versions, auto, manual, beforeOps, recovery, failed, projects: { id, name, versions, bytes }[], quota? }>

```js
const u = await sfm.backups.usage(); u.bytes
```

#### `backups.settings(patch?)`

The backup settings (how often, how many to keep); give some to change them. Kept in this browser.

| Argument | Type | Default | Means |
| --- | --- | --- | --- |
| `patch` | `{ … }` | optional | Settings to change. |
| `patch.every` | `integer` | optional | Minutes between automatic backups while editing (0: none). Default 10. |
| `patch.keepAuto` | `integer` | optional | Automatic backups kept per project. Default 20. |
| `patch.keepBeforeOps` | `integer` | optional | Backups made before risky changes kept per project. Default 10. |
| `patch.keepRecovery` | `integer` | optional | Recovery copies kept per project. Default 5. |

Returns: { every, keepAuto, keepBeforeOps, keepRecovery }

```js
sfm.backups.settings({ every: 5 })
```

#### `backups.status()`

The last version made in this tab, and the last problem making one (null: none).

Returns: { last: Version | null, problem: string | null }

```js
sfm.backups.status().problem
```

<!-- reference:end -->
