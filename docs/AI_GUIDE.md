# Building with an AI helper

You can build your game by hand in the editor, or ask an AI helper (such as
Claude Code, Codex or Claude in Chrome) to build parts of it for you. Both work
on the same project, and you can mix them: build a room by hand, ask the helper
for a second one, change it by hand, and so on.

The helper uses `window.sfm`, the editor's scripting API. Everything it does
goes through the same undo history as your mouse, and each request becomes ONE
undo step, so **Ctrl+Z takes a whole request back**. Simple FPS Maker has no AI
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
server: the page is the file `Simple FPS Maker.html` on your computer.

### With Claude in Chrome (a browser extension)

1. Open `Simple FPS Maker.html` in Chrome and open your project.
2. The page is a file on your computer, so the extension needs permission for
   files: go to `chrome://extensions`, click **Details** under Claude, and turn
   on **Allow access to file URLs**.
3. Ask Claude (in the extension) to build, using the prompt below.

> In my open Simple FPS Maker tab, use `window.sfm` (run JavaScript in the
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

2. In that window, open `Simple FPS Maker.html` and your project.
3. Give the agent the prompt below. While the port is open, programs on your
   computer can control that Chrome window, so close it when you are done.

> Connect to my Chrome with Playwright:
> `const browser = await chromium.connectOverCDP('http://localhost:9222')`,
> find my page with
> `browser.contexts().flatMap((c) => c.pages()).find((p) => decodeURI(p.url()).endsWith('Simple FPS Maker.html'))`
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
  the mouse button down to draw, the helper changes nothing: its calls are
  refused with the reason `busy`, and a project it was already opening waits
  until you let go.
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
- Music needs no files: `sfm.setMapMusic('hospital-ward')` uses a built-in tune
  (`sfm.musicLibrary()` lists them), and `sfm.makeMusic({ genre, mood, energy })`
  makes a new one. In the game it follows the action by itself.
- The project's rules (original art only, a clean map checker, a play-test from
  start to exit): [AGENTS.md](../AGENTS.md).
- `sfm.changes()` says what the last requests changed; use it to tell the owner
  in plain words what you did.
