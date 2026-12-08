# Building with an AI helper

You can build your game by hand in the editor, or ask an AI helper (such as
Claude Code, Codex or Claude in Chrome) to build parts of it for you. Both work
on the same project, and you can mix them: build a room by hand, ask the helper
for a second one, change it by hand, and so on.

The helper uses `window.sfm`, the editor's scripting API. Everything it does
goes through the same undo history as your mouse, and each request becomes ONE
undo step, so **Ctrl+Z takes a whole request back**. Simple FPS Maker - Retro has no AI
inside it and needs no keys or accounts: the helper is a separate program you
choose.

There are two ways to work.

## 1. Files: the helper hands you a .sfm file

The helper writes a short script, runs it with `tools/sfm.mjs` (no window
opens), and gives you a `.sfm` file. You open it with **Open → Import**.

To have it change a map you already have: click **Backup** in the editor, give
the helper that `.sfm` file, and ask it to work on it. It runs its script with
`--in` (your file) and `--out` (the new file), and you import the new one.

Good for: whole maps, big changes, work while you are away.

Copy and paste to the helper (in this repository's folder):

> Read docs/AI_GUIDE.md, docs/MAP_SCRIPTING.md and AGENTS.md. Then build me a
> map: [say what you want: rooms, enemies, keys, mood]. Write it as a script
> like tools/examples/two-rooms.js and run it with
> `npm run sfm -- run <your script> --out "<map name>.sfm" --check --play`.
> Fix every problem the checker reports, and tell me in plain words what you
> built and whether the play-test could finish the map.

To change a map you have:

> Here is my map: "<path to my backup>.sfm". [Say what to change.] Use
> `npm run sfm -- run <your script> --in "<my backup>.sfm" --out "<new name>.sfm" --check --play`.
> Don't change anything I didn't ask for.

## 2. Live: the helper works in the editor you have open

The helper drives the editor in your own browser tab. You see each change
appear at once, and you can undo it, change it, or carry on by hand. There is no
server: the page is the file `Simple FPS Maker - Retro.html` on your computer.

### With Claude in Chrome (a browser extension)

1. Open `Simple FPS Maker - Retro.html` in Chrome and open your project.
2. The page is a file on your computer, so the extension needs permission for
   files: go to `chrome://extensions`, click **Details** under Claude, and turn
   on **Allow access to file URLs**.
3. Ask Claude (in the extension) to build, using the prompt below.

> In my open Simple FPS Maker - Retro tab, use `window.sfm` (run JavaScript in the
> page). Start with `sfm.help()` to see what it can do. Wrap each of my requests
> in `sfm.batch('AI: <what it is>', () => { … })` so I can undo it in one step.
> When a call returns false or null, read `sfm.lastError()` for the reason.
> Check `sfm.problems()` when you are done. Now: [say what you want].

### With a coding agent (Claude Code, Codex) and Playwright

The agent connects to a Chrome you start yourself, with a "remote debugging"
port. Chrome only allows this with a separate profile folder, so the editor
there starts with no projects: bring yours in with **Open → Import** (from a
Backup), and make a Backup again when you are done.

1. Start a second Chrome window like this (Windows, in Command Prompt; your
   usual Chrome can stay open):

   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="%LOCALAPPDATA%\sfm-chrome"
   ```

2. In that window, open `Simple FPS Maker - Retro.html` and your project.
3. Give the agent the prompt below. While the port is open, programs on your
   computer can control that Chrome window, so close it when you are done.

> Connect to my Chrome with Playwright:
> `const browser = await chromium.connectOverCDP('http://localhost:9222')`,
> find my page with
> `browser.contexts().flatMap((c) => c.pages()).find((p) => decodeURI(p.url()).endsWith('Simple FPS Maker - Retro.html'))`
> (the URL spells the spaces as %20, so decode it first), and call `window.sfm`
> in it with `page.evaluate`. Don't open a new browser and don't reload my page.
> Read docs/AI_GUIDE.md and `sfm.help()` first. Wrap each request in
> `sfm.batch('AI: <what it is>', …)`, read `sfm.lastError()` when a call returns
> false or null, and check `sfm.problems()` at the end. Now: [say what you want].

## What to expect

- **One request, one undo step.** The step is named after the request (for
  example "AI: build the hospital"). If the helper's code fails half way, what it
  did is taken back by itself.
- **It never changes your tools.** The helper does not use or change your
  brush, textures or tool options, and its changes look the same every time.
- **Mistakes are explained.** A wrong texture or object name stops with a
  message that lists the right ones; a door in empty space or an object in a
  wall is refused, and `sfm.lastError()` says why. Good helpers read these and
  fix their own mistakes.
- **You stay in charge.** Save or make a Backup before a big request. If you
  don't like a change, press Ctrl+Z.
- **You can keep working while the helper works.** A request can take a while
  (the helper may be waiting for an answer). Meanwhile you can draw, paint and
  save as usual. Each of your own changes gets its own undo step, and stays even
  if the request fails: only the helper's changes are taken back. While you hold
  the mouse button down to draw, have the map's right-click menu open, or drag a
  slider or type a number in Properties, the helper changes nothing: its calls
  are refused with the reason `busy`, and a project it was already opening waits
  until you are done.
- **Ctrl+Z ends a request that is still waiting.** If a request seems stuck,
  press Ctrl+Z. What it changed so far becomes one undo step (press Ctrl+Z again
  to take it back), and anything it does after that gets undo steps of its own.
- **One request at a time.** If the helper starts a second request that also
  has to wait while the first one is still running, the second is refused with
  a message saying so; it can try again when the first has finished.

## For the helper

- The API reference: `sfm.help()` (every call), `sfm.help('createRoom')` (one
  call in full), or [SFM_API.md](SFM_API.md#reference).
- How to build maps that play well: [MAP_SCRIPTING.md](MAP_SCRIPTING.md).
- The quickest way to a whole map: `sfm.buildLevel(plan)`. Describe the rooms (each
  can take a room style from `sfm.roomPresets()`: office, lab, ward, bunker, cave…),
  the links between them (with doors and locked doors; the key goes in the room
  you come from), what goes in each room, the start and the exit. It answers with
  `notes` (what it could not do, in plain words) and `problems` (the map checker).
  Example: [tools/examples/build-level.js](../tools/examples/build-level.js).
  `sfm.addRoomPreset(x, y, w, h, 'lab')` adds one furnished room.
- Two texture ids are not pictures: `'sky'` (open to the sky) goes only on a
  ceiling, and `'open'` (a hole to the floor below) only in a floor. A call that
  puts either anywhere else throws. So does a name or text longer than the game
  keeps (the error gives the limit), rather than being cut when the project is
  opened again.
- Map size: 8 to 512 cells a side (`plan.width` and `plan.height` in buildLevel).
  What a map costs follows what is built on it, not its size: a big map that is
  mostly open ground is cheap. A whole 512 × 512 floor packed with furnished rooms
  takes about a second to save and open; several such floors take much longer.
  A 512 × 512 map can have up to 4 floors.
- Music needs no files: `sfm.setMapMusic('hospital-ward')` uses a built-in tune
  (`sfm.musicLibrary()` lists them), and `sfm.makeMusic({ genre, mood, energy })`
  makes a new one. In the game it follows the action by itself.
- The project's rules (original art only, a clean map checker, a play-test from
  start to exit): [AGENTS.md](../AGENTS.md).
- `sfm.changes()` says what the last requests changed; use it to tell the owner
  in plain words what you did.
- Notes, diaries and computer messages: `sfm.story.addDocument(name, { text })`.
  Left without text it starts as one empty page, as in the editor.
- Branching stories across episodes: an action `{ do: 'goto', episode }` (or
  `level: mapId`, with an optional `transition` story sequence) leaves the map for
  that episode or map, with the episode ending and the next intro in between. Use
  it in events, cutscene steps, dialogue lines and choices:
  `sfm.addChoice(d, line, 'Go to the docks', { actions: [{ do: 'goto', episode: docks }] })`
  or `sfm.story.setChoiceActions(d, choice, [...])`. Try it with the Play button
  (`sfm.play.start()`), which follows the map's campaign, and from the title screen
  with `sfm.play.startGame('campaign:' + id)`.
- More weapons: `sfm.weapons('revolver')` or `sfm.weapons({ group: 'Swords' })` lists
  the weapon library (firearms, bows, melee, thrown, energy and magic weapons).
  Put one on the map with `sfm.placeThing(x, y, 'weapon_' + id)`, start the game
  with it with `sfm.setGameSettings({ weapons: { [id]: { start: true } } })`, and
  try it with `sfm.play.give(id)`. Each works like one of the game's own weapons
  (its `base`: its number key, its ammunition) with its own pictures, numbers and
  sound. Melee weapons with a heavy attack use it on the right mouse button;
  thrown weapons use their own ammunition (rocks, javelins…), given by their pickups.

## Floors, ceilings and room looks

Everything comes from the built-in library: search it, never make up an id.

- `sfm.textures({ surface: 'floor', search: 'cracked concrete' })` finds textures
  by words (names and tags: materials, colours, condition words such as cracked,
  rust, damp, worn, abandoned), by the surface they suit (`floor`, `ceiling`,
  `wall`, `step`, `door`), by category or by pack (`horror`, `medieval`, `scifi`…).
  Best matches come first. Every word must match; `match: 'any'` finds those
  with some of the words, most first. Nothing found is an empty list.
- `sfm.applyRoomStyle(rooms, style)` gives existing rooms a look in one undo step:
  a room style from `sfm.roomPresets()` (floor, ceiling, walls and light;
  `{ furniture: true }` adds its furniture), or a look of your own such as
  `{ floor, ceiling, wall, light }`. A room is a cell in it `{ x, y }`, a
  rectangle `{ x, y, w, h }` (good for one corridor), a list, or `'selection'`.
  From a cell, the room is the open floor round it up to its walls, doors,
  windows and any opening or corridor one or two cells wide: two rooms joined by
  `sfm.connect` stay two rooms, and the corridor is an area of its own (a cell
  in it names it). Stairs, pools, rugs and a raised centre are part of the room.
  `sfm.selectRoom(x, y)` and a double-click in the editor pick the same cells.
  `{ surfaces: ['floor'] }` changes only the floor (the light too only with
  `light: true`). Furniture keeps every way through the room open, and floors
  that hurt (lava, acid, slime) keep their look.
- `sfm.replaceTexture(from, to, { surface, rooms, map })` swaps a texture
  everywhere it is used, on one surface, in some rooms or on every map
  (`map: 'all'`). `sfm.replaceTexture(null)` repairs every missing texture
  (a broken reference), with the default of each surface.
- `sfm.resetRoomTextures(rooms)` puts a room's floor, ceiling and walls back to
  the defaults a new room gets (floor_concrete, ceil_panels, wall_concrete).

The owner's six examples, one call each (after finding the room's cell or rectangle):

```js
// The best match for the owner's words: one with every word, else the one with the most.
const find = (surface, words) => {
  const t = sfm.textures({ surface, search: words })[0] ?? sfm.textures({ surface, search: words, match: 'any' })[0];
  if (!t) throw new Error(`No ${surface} texture matches "${words}": try other words, or look through sfm.textures({ surface: '${surface}' }).`);
  return t.id;
};

// "Make this corridor look like an abandoned hospital."
sfm.applyRoomStyle({ x: 2, y: 2, w: 16, h: 5 }, 'abandoned_hospital');

// "Give this room cracked concrete floors and a stained suspended ceiling."
sfm.applyRoomStyle({ x: 5, y: 12 }, { floor: find('floor', 'cracked concrete'), ceiling: find('ceiling', 'stained suspended') });

// "Make the laboratory floor sterile white epoxy and use illuminated modular ceiling panels."
sfm.applyRoomStyle({ x: 14, y: 10 }, { floor: find('floor', 'sterile white epoxy'), ceiling: find('ceiling', 'illuminated modular') });

// "Make the basement dark, damp and abandoned with a damaged concrete floor and exposed concrete ceiling."
sfm.applyRoomStyle({ x: 27, y: 12 }, {
  floor: find('floor', 'damaged damp concrete'),
  ceiling: find('ceiling', 'exposed concrete'),
  wall: find('wall', 'cracked concrete'),
  light: 25,
});

// "Create a medieval dungeon using stone flooring and vaulted stone ceilings."
// The dungeon_cell style is stone flagstones (floor_dungeon) under a vault (ceil_vault), lit by torches.
sfm.createRoom(2, 18, 10, 8);
sfm.applyRoomStyle({ x: 4, y: 20 }, 'dungeon_cell', { furniture: true });
// (or a look of your own: { floor: find('floor', 'stone dungeon'), ceiling: find('ceiling', 'vaulted stone') })

// "Use metal grating floors and industrial steel ceiling panels for this factory."
sfm.applyRoomStyle({ x: 16, y: 20 }, { floor: find('floor', 'metal grating'), ceiling: find('ceiling', 'industrial steel') });
```

Each answers what it changed (`cells`, `walls`, `furniture`), or `null` with
the reason in `sfm.lastError()` when the cell is not inside a room.
