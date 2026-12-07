# Handoff: THE SIGNAL BELOW, phase A → phase B

Phase A (2026-12-07) built the project, the campaign and all of MISSION 01 through the visible editor, and played
Mission 01 with the real controls. Phase B builds Missions 02 and 03, plays the whole campaign, and exports it.
Results and bugs: [TEST_LOG.md](TEST_LOG.md) (entries T-1… and ACC-1…), the ACC rows in `tests/BUGS.md`, assets in
[ASSET_INVENTORY.md](ASSET_INVENTORY.md).

## What is built

- Project **THE SIGNAL BELOW** with 3 maps: `M01 THE ARRIVAL` (built), `M02 CONTAINMENT` and `M03 THE SOURCE` (empty
  48 × 48 maps, no player start yet).
- 3 episodes, one map each: MISSION 01 — THE ARRIVAL, MISSION 02 — CONTAINMENT, MISSION 03 — THE SOURCE; 1 campaign
  "THE SIGNAL BELOW" with the three in order and every "What the player keeps" switch on (health, weapons, ammo between
  maps and between episodes).
- **M01 THE ARRIVAL:** 2 floors (Ground floor at 0, Floor 2 at 10), joined by one staircase (stairwell x 43–44,
  y 23–28, 2 wide; the top step is level with Floor 2's landing).
  - Ground floor, 11 rooms: exterior entrance (player start 19,44, facing north), main reception, security checkpoint,
    security office, employee corridor, administration offices, medical room, storage room (**yellow-key door** at
    36,14: the optional locked room), maintenance room, elevator lobby (window from reception), stairwell.
  - Floor 2, 8 rooms: stairwell landing, upper security office, records room, communications room, employee break
    room, observation room, restricted hallway (behind the **red-key "research access door"** at 43,34), research
    elevator (the exit, 34,44).
  - 17 doors. Keycards: **red key = SECURITY KEYCARD — LEVEL 1** (upper security office, 35,23), yellow key =
    storage (maintenance, 44,6). Keys are colours only (no named cards); see ASSET_INVENTORY.md.
  - Enemies: 4 zombies, 1 soldier, 1 hidden skitter (maintenance, the optional hidden encounter), 2 hidden hellhounds
    (restricted hallway, the scripted ambush). Weapons: knife (start), pistol (security office), shotgun (storage).
    Pickups: bullets ×2, shells, helmet, armour, health pack, large medkit, health vial ×2, battery.
  - Story: 4 documents (RECEPTIONIST NOTE, SECURITY INCIDENT REPORT on a wall computer, MISSING PERSONS REPORT,
    PERSONAL JOURNAL) plus a computer console "CONTAINMENT STATUS"; 9 wall signs; 2 radio speakers; dialogues
    "Emergency transmission" (3 lines) and "Radio check-in" (6 lines, 3 choices, a line said only without
    `has_keycard` and one said only with the red key); cutscenes "Opening" and "Ending"; 9 events (E0–E8, see
    TEST_LOG T-5); 7 objectives (5 in order, 2 side); flags `has_keycard` and `signal_discovered` (the campaign-wide
    SIGNAL_DISCOVERED; flag names are stored lower case). Two tunes in My files: *Lost Signal* and *Reactor Breach*.
  - Game settings: start with the knife only.

## Backups (open with Open → Import)

All in `.agents/acceptance/` (not in git):

| file | holds |
|---|---|
| `signal-below-01-campaign.sfm` | the project, 3 empty maps, 3 episodes, the campaign |
| `signal-below-02-m01-floors.sfm` | + Mission 01's two floors, rooms, doors, stairs |
| `signal-below-03-m01-things.sfm` | + enemies, weapons, pickups, keys, signs, documents |
| `signal-below-04-m01-story.sfm` | + speakers, dialogues, cutscenes, events, objectives, start weapon: **Mission 01 complete; start phase B from this one** |
| `signal-below-05-m01-played.sfm` | the same project saved after the playtest (the playtest changes nothing) |
| `signal-below-06-m01-reopened.sfm` | after Part 12's close/reopen checks, with one extra health vial at 24,24 in reception (Part 12's "edit after reopening"); start phase B from 04 unless that vial is wanted |

## Replaying phase A

```sh
npx vite build --bypass-lock --outDir .agents/acceptance/dist
npx vite preview --outDir .agents/acceptance/dist --port 5267 --strictPort --bypass-lock   # in the background
SFM_PORT=5267 npx playwright test -c playwright.acceptance.config.ts signal-below/ --output=.agents/acceptance/pw-out
```

The specs run in order and each opens the previous one's backup: `00-inventory`, `01-campaign`, `02-m01-floors`,
`03-m01-things`, `04-m01-story`, then `05-m01-playtest` (Mission 01 start to ending, about 4–6 minutes),
`05b-m01-death` (die, then the ways back to a save; about 1 minute) and `06-m01-reopen` (Part 12), which all three
open the backup of 04. A single one can be run by name (e.g.
`signal-below/05-m01`). Each writes notes to `.agents/acceptance/acceptance-run.log` and screenshots to
`docs/qa/acceptance/shots/`. The normal suite does not run them (`playwright.config.ts` has its own testDir).
`tests/acceptance/signal-below/play.ts` drives the game with keys and the mouse and plans routes read-only; reuse it
for Missions 02 and 03 (`Pilot.goTo`, `open`, `use`, `fight`, `story`).

## Where Mission 01 stands (build A)

- Built through the editor: everything above; Problems empty.
- Played start to ending with keys and mouse twice in a row with the same result (TEST_LOG T-6): 39 checks, 36 passed,
  1 failed (F5 quick save: ACC-6), 2 not tested (a keycard cannot be "used up": no such setting; no death in those runs).
  Dying and loading a save: T-7 (F9 and the death screen's Load button fail: ACC-6, ACC-7; Esc → Load works).
- Save, close, reopen, page reload, edit after reopening: everything kept (T-8).
- Open bugs from phase A: ACC-1 … ACC-7 in `tests/BUGS.md` (MEDIUM: ACC-1 New episode takes every map, ACC-2 stairs
  built as holes, ACC-6 F5/F9 dead, ACC-7 death screen mouse; LOW: ACC-3 keys cannot be hidden, ACC-4 the objective
  object list, ACC-5 signs default to EXIT).
- Watch: in one playtest run the upper security office's east door (Floor 2, 40,23) would not open with E for four
  minutes; it never happened again in four later runs and no cause was found (T-6).
- Builders were changing `src/` all through phase A: rebuild before phase B and note the new build in the log.

## What phase B must do

1. **Mission 02 — CONTAINMENT and Mission 03 — THE SOURCE** (Parts 6 and 7), through the UI, in `M02 CONTAINMENT` and
   `M03 THE SOURCE`: each needs a player start, at least two floors (one mission with three), Level 2 Research and
   Final Access doors (blue and yellow keys), the bosses, their documents, dialogue, cutscenes, events, objectives.
   Watch for ACC-2 (pick a floor texture before the Stairs tool).
2. **The transition test** (Part 11) in play: Mission 01's exit → Mission 02 → Mission 03, from the campaign
   (Episodes tab → the campaign's Play; it refuses to start while any of its maps has no player start, so finish
   Missions 02 and 03 first). Check `signal_discovered` (set by reading the journal in
   M01) is still on in M02 and that something there depends on it; check the carry rules (health, weapons, ammo).
   Phase A could only see what the end of Mission 01 offers while Mission 02 is empty (TEST_LOG T-6).
3. **The full campaign play-through** with the real controls, start to the final ending (`play.ts`'s `Pilot` walks,
   opens doors, uses things, answers dialogue and fights; give its `answers` and routes per mission). Use the pause
   menu's Quick save while ACC-6 is open.
4. **Part 12** again at the end of Missions 02 and 03 (save, close, reopen, edit, play).
5. **The export** (Part 15): Export → standalone HTML → `THE_SIGNAL_BELOW_TEST_CAMPAIGN.html` in Downloads, then play
   it with the editor closed: menu, Mission 1's opening, dialogue choices, keycards, weapons, objectives, documents,
   the transitions, the boss and the ending. Check the title screen's **Continue** there: the editor keeps no game
   save, so Part 12's "progress after reopening" could only be checked in the export (T-8).
6. Retest ACC-1 … when builders mark them fixed.
