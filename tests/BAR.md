# The bar: what "done" means for Simple FPS Maker

Written 2026-12-06 for the gauntlet, before any fix was judged. Critics judge every fix and
every round against this page, not against what a builder says. Changing a mandatory line
here needs the lead and an independent critic to agree, and the change is noted at the end.

## 1. Every feature does what its label and the docs say

- By hand: every button, menu item, tool, key and setting does what its label, tooltip and
  MANUAL.md say. No dead controls, no control that does something else.
- By script: every `window.sfm` and `window.studio` call does what docs/SFM_API.md and
  docs/STUDIO_API.md say, with the documented errors for bad, missing, wrong-type, huge and
  out-of-order input. Every example in the API help runs.
- Editor, game and exported game agree: what the map editor shows is what the game plays
  (geometry, heights, textures, objects, doors, lifts, water, lights), and the exported game
  plays the same as the playtest.

## 2. Nothing crashes, freezes, loses work or corrupts a save

- No uncaught error, unhandled promise or console error in normal use or under the attacks
  listed in tests/GAUNTLET.md (edge input, bad files, timing, long sessions, two tabs).
- Nothing the owner made is lost without being asked first: drawings, words being typed,
  maps, story, art, sounds, settings. Saving, autosave and crash recovery keep everything.
- A failed or slow script never takes the owner's own edits or undo history with it.
- Saves (project saves, quick saves, Continue saves) load back exactly what was saved.

## 3. Games run start to finish with no softlocks

- Every test map and campaign can be finished: the exit is reachable, every key is reachable
  before its door, no event or cutscene can leave the player stuck, death and restart always
  work. Proven with `navDistance`/`simulate`, not assumed.
- Exported games open from a file with no network and play, save, continue and finish on the
  web target; desktop and Android outputs are checked as far as this PC allows (no Android
  SDK or JDK is installed here; that limit is written down, not hidden).
- Frame rate: 60 frames per second on this PC for a normal map (rooms, a dozen enemies,
  water, rain, fog and dialogue together), measured and recorded with the conditions.

## 4. Old projects and backups open and play as before

- Every template, every project and .sfm backup that can be found, and every saved-game
  format, opens with the same maps, story, art and settings, and plays the same.
- Settings a project stored (such as an aim mode) are kept, even when new games default
  differently.

## 5. Feel

- The editor feels quick and forgiving, like the best level editors: undo for everything,
  Esc never throws work away, shortcuts never fire while typing and always work otherwise,
  the layout stays usable at every window size from a phone to a big screen.
- Games feel as tight as classic early-90s shooters: responsive movement and aim, weapons
  that fire at their set rate, enemies that see, hear, chase and fight fairly, no jitter.
  (Feel only: no copied content, names, art or sounds.)

## Mandatory tests

- `npm run typecheck`, `npm test` (unit), `npm run build`, and the full browser suite
  (`npx playwright test --workers=1`) all pass.
- Every bug fixed in the gauntlet has a regression test (tests/e2e/gauntlet-*.spec.ts or a
  unit test), listed in tests/BUGS.md. No test is deleted, skipped or weakened to pass.

## Severity

- CRITICAL: crash, freeze, data loss, softlock, security hole.
- HIGH: a feature is broken.
- MEDIUM: wrong, but there is a workaround.
- LOW: polish.

## Changes to this page

(none yet)
