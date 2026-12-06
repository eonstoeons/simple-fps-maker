# window.sfm reference

`window.sfm` is Simple FPS Maker's scripting API (version 11). Scripts, tests and
AI helpers use it in the browser console or through a browser driver such as
Playwright. Every change it makes goes through the editor's own commands, so
**Ctrl+Z** undoes it.

This page covers dialogue and narration (version 9), water (version 10), and the player's
hands and floors that hurt (version 11). The rest of the
API (rooms, objects, game settings, play-testing) is in
[MAP_SCRIPTING.md](MAP_SCRIPTING.md), and the Animation studio's API is in
[STUDIO_API.md](STUDIO_API.md).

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

