# window.sfm reference

`window.sfm` is Simple FPS Maker's scripting API (version 9). Scripts, tests and
AI helpers use it in the browser console or through a browser driver such as
Playwright. Every change it makes goes through the editor's own commands, so
**Ctrl+Z** undoes it.

This page covers dialogue and narration (new in version 9). The rest of the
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
