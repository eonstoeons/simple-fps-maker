# How the gauntlet runs

The owner's method (Matt Shumer's Gauntlet Loop): a real bar (tests/BAR.md), work split into small
pieces, fresh critics, and no self-grading. The bug list is tests/BUGS.md.

## Roles

- **Lead** (the coordinating session): splits the work, keeps tests/BUGS.md, decides on evidence.
- **Hunters**, one per piece, fresh context: try to break the piece. Every bug needs a failing
  test, a script reproduction or an exact code trace before anyone fixes it.
- **Builders**: fix bugs, smallest correct fix first, each with a regression test. A builder never
  closes its own bug and never deletes, skips or weakens a test.
- **Critics**, fresh context, never the builder: get the bar, the bug list rows and the hunter's
  original reproduction, but not the builder's summary. They re-run the reproduction, run the
  tests, use the feature in a real browser and look at real screenshots and logs. Where looks or
  feel changed they compare before and after blind, as A and B. They reject anything not truly
  fixed, or fixed by weakening a test.
- **Smoother**, after each round, fresh: checks the fixes work together and nothing else broke.
  It runs the full suite and doesn't redesign anything.

## Pieces

1. App start, home screen, projects, autosave, crash recovery.
2. Map editor: every tool, floors, undo/redo, zoom and pan, the Problems panel.
3. Things: player start, enemies, pickups, decorations, props, triggers, events, links.
4. Pixel art maker, Animation studio, sprite sheets.
5. Story: documents, slides, narration, cutscenes, dialogue, choices, flags, journal.
6. Water and hazards.
7. Music and sound.
8. Episodes and campaigns.
9. Play mode: movement, weapons, enemies, pickups, keys, secrets, death, saves, pause, HUD, automap.
10. Export: web, Windows, Mac, Linux, Android.
11. Import: .sfm, .zip, .json, .html, exported games, backups.
12. Scripting API: `window.sfm` and `window.studio`.
13. Settings and accessibility: keys, mouse, controller, touch, subtitles and text options.
14. Multiplayer.
15. Renderer and performance.

Round 1 hunted pieces 1–3, 5–7, 9 and 11–15 in part (see tests/BUGS.md). Round 2 hunts the gaps:
- 4, 8, 10, 11 and 13 in full;
- soak runs, determinism, browsers, performance numbers, softlock search and old-project compatibility.

## Attacks every hunter tries

- **Edge input:** an empty project or map, a 1-cell map, the biggest map, 0 / max / negative numbers, very long names, emoji, other scripts, duplicate names.
- **Bad files:** corrupt or cut-short .sfm, a zip with no project, the wrong image format, a 0-byte file, a huge image, a non-image renamed .png.
- **Safety:** text such as `<img src=x onerror=alert(1)>` shows as text and never runs.
- **Storage:** full, blocked, private mode, two tabs on one project.
- **Timing:** double-clicks, undo/redo spam, closing mid-save, switching maps mid-play, export during autosave.
- **Long sessions:** 30+ minutes; watch memory and speed.
- **Soak:** seeded random play input and random API calls, 10 minutes each, logging the seed of every failure.
- **Determinism:** the same seed gives the same music, art and levels.
- **Browsers:** every browser installed here, plus phone size and touch emulation.
- **Performance:** record editor fps on a big map, game fps under load, load time, export time and size.
- **Softlocks:** for every test map and campaign, prove the exit and every key are reachable (`navDistance`, `simulate`).
- **Compatibility:** every old project and backup that can be found opens and plays the same.

## Rounds and limits (the owner's)

- At most 6 rounds. Stop early when two rounds in a row find no CRITICAL or HIGH bug.
- If 6 rounds end with CRITICAL or HIGH bugs still open, stop and ask the owner.
- Each round: hunt → build → critic → smoother. The lead reports the round's size (agents, tokens) to the owner.

## Where the evidence lives

- Hunters' reproductions: the frozen review copy `C:\Users\User\Documents\SFM-REVIEW` (git 495a748), files `review-*`.
- Regression tests: `tests/e2e/gauntlet-*.spec.ts` and unit tests named in tests/BUGS.md.
- Run everything with `npm run test:all` (typecheck, unit tests, build, browser tests).
