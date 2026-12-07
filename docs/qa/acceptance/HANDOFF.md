# Handoff: THE SIGNAL BELOW, phase B → phase C

Phase A (2026-12-07) built the project, the campaign and all of MISSION 01 and played it. **Phase B** (2026-12-07,
build B) reran Mission 01's playtests, built **MISSION 02 — CONTAINMENT** and **MISSION 03 — THE SOURCE** through the
visible editor, and played each mission on its own with the real controls. Phase C plays the whole campaign and the
export. Results and bugs: [TEST_LOG.md](TEST_LOG.md) (T-1…T-20), the ACC rows in `tests/BUGS.md` (ACC-1…ACC-14),
assets in [ASSET_INVENTORY.md](ASSET_INVENTORY.md).

Build B: 2026-12-07 04:07:46 local, git ded5f58 plus 6 uncommitted files, served from `.agents/acceptance/dist`
(index-QZuDDBki.js). Builders keep changing `src/` (story phase 2, STY-34/35/43, was still being built): **rebuild
before phase C** and note the new build in the log.

## What is built (phase B, build B)

- Project **THE SIGNAL BELOW**: 3 maps, 3 episodes (one map each), the campaign "THE SIGNAL BELOW" with the three in
  order and every "What the player keeps" switch on.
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
- **M02 CONTAINMENT**, 3 floors joined by two staircases (2 wide):
  - **Research labs** (G, top): player start at 27,30 in the elevator arrival. Lab A, Lab B, medical examination,
    specimen storage, main research corridor, research office, security station, maintenance corridor, stairwell.
  - **Containment** (B1, 10 below): control room, observation room (with RESEARCHER HALE and two windows), specimen
    chambers, containment corridor, medical storage, generator room (the switch at 13,30, on the west wall: stand in
    that cell), security checkpoint (**red door** 34,24), restricted stairwell (**blue door** 34,36, LEVEL 2 ACCESS
    REQUIRED), decontamination.
  - **Lower maintenance** (B2, 20 below): service tunnel, storage, electrical room, generator chamber (mini-boss
    **SPECIMEN 09-B**, a brute with 600 health), elevator control (door 20,18 opened by the generator switch on B1),
    restricted access corridor, deepest elevator (door 40,20 opened by the boss's death; **Level Exit 40,12**).
  - Stairs: G↔B1 at x 43–44, y 38–43 (on B1; from G walk north from y 44); B1↔B2 at x 33–34, y 40–45 (on B2; from
    B1 walk north from y 46).
  - Keys: a spare **red** card (SECURITY KEYCARD — LEVEL 1, security station on G) and the **blue** card (RESEARCH
    KEYCARD — LEVEL 2, control room on B1). Weapons: pistol, shotgun, assault rifle.
  - Story: dialogues "Containment radio" (its 2nd line only if signal_discovered) and "Last transmission"; the
    researcher's talk (3 answers from "What they say", a 4th only if read_research_journal); 5 documents and a
    console; story sequence THE DESCENT; 4 cutscenes; 11 events (E0–E9 and E3b); 7 objectives (chained, 2 side). The
    ending cutscene ends with **"Go to episode: MISSION 03 — THE SOURCE"** through THE DESCENT.
- **M03 THE SOURCE**, 3 floors joined by two staircases:
  - **Lower access** (F1, top): start 40,44 in the elevator arrival; security corridor, storage, maintenance (the
    **blue** card), medical preparation, stairwell behind the **blue door** 28,38 (RESTRICTED ACCESS).
  - **Deep facility** (F2): underground corridor, abandoned lab, research archive, signal monitoring (console FINAL
    TERMINAL MESSAGE), generator chamber (abomination), security room (hell knight, the **yellow** FINAL ACCESS card,
    the minigun), lower stairwell.
  - **The source** (F3): final access corridor, preparation room behind the **yellow door** 14,17 (rocket launcher),
    the source chamber (24 high; **THE SOURCE**, the library's Living reactor, 1500 health, hidden until the
    chamber's cutscene), reactor chamber (door 22,31 opened by the boss's death), control platform (the decision),
    exit route (door 40,34 opened by ending C), final elevator (**Level Exit 41,45**).
  - Stairs: F1↔F2 at x 27–28, y 40–45 (on F2; from F1 walk north from y 46); F2↔F3 at x 12–13, y 8–13 (on F3; from
    F2 walk north from y 15).
  - Story: "Static" (radio), **FINAL DECISION** (line 2 only if signal_discovered, line 3 only if asked_about_signal,
    then three answers setting ending_destroy / ending_contain / ending_leave); 4 documents and a console; the map's
    ending story AFTERMATH; 6 cutscenes (three endings); 11 events (E0–E10); 6 objectives.
- Keycard colours: **red = Level 1, blue = Level 2 Research, yellow = Final Access.** Keys are not carried from map to
  map (weapons, ammo, health, armour and flags are).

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
| `signal-below-07-m02-floors.sfm` | + Mission 02's floors, rooms, doors, stairs, start, exit |
| `signal-below-07-m02-things.sfm` | + Mission 02's enemies, mini-boss, weapons, pickups, keys, documents, signs |
| `signal-below-07-m02-story.sfm` | + Mission 02's story: **Mission 02 complete** |
| `signal-below-08-m03-floors.sfm` | + Mission 03's floors, rooms, doors, stairs, start, exit |
| `signal-below-08-m03-things.sfm` | + Mission 03's enemies, final boss, weapons, pickups, keys, documents, signs |
| `signal-below-08-m03-story.sfm` | + Mission 03's story, three endings: **all three missions complete; start phase C from this one** |

## Replaying

```sh
npx vite build --bypass-lock --outDir .agents/acceptance/dist
npx vite preview --outDir .agents/acceptance/dist --port 5267 --strictPort --bypass-lock   # in the background
SFM_PORT=5267 npx playwright test -c playwright.acceptance.config.ts signal-below/09-m02 --output=.agents/acceptance/pw-out
```

Phase A's specs, in order: `00-inventory`, `01-campaign`, `02-m01-floors`, `03-m01-things`, `04-m01-story`, then
`05-m01-playtest`, `05b-m01-death` and `06-m01-reopen` (these three open the backup of 04). Phase B's specs:
`07-m02-floors`, `07-m02-things`, `07-m02-story`, `08-m03-floors`, `08-m03-things`,
`08-m03-story` (each opens the previous backup and saves the next), then `09-m02-playtest` (Mission 02 on its own,
start to exit and on into Mission 03; plus a short second test for ACC-12) and `10-m03-playtest` (Mission 03 on its
own, to all three endings), both opening the backup of 08c. Shared code: `build.ts` (UI building helpers),
`play.ts` (the Pilot: keys and mouse; it no longer shoots friendly people), `playkit.ts` (results, quick save/load,
reading, talking with retries, the end screen), `luma.ts` (screenshot brightness). A single spec runs by name (as
above); each writes notes to `.agents/acceptance/acceptance-run.log` (UTC) and screenshots to
`docs/qa/acceptance/shots/`. The 09 and 10 playtests take about 7–8 minutes each; their results go to
`.agents/acceptance/playtest-m02.json` and `playtest-m03.json`. The combat is not deterministic: a run can die more
than its three tries allow; rerun it. Set `pilot.strafe = true` (10 does) for the harder fights. `play.ts` changed
after Mission 01's last run (T-9): the trigger takes the mouse first and never clicks a death or end screen, the
fight changes weapon when one runs dry, the dodging option; 09#4 and 10#5 ran with it, `05-m01-playtest` has not.
All `signal-below` files type-check clean (a scratch tsconfig over them, 05:44).

## Where Missions 02 and 03 stand (build B)

- **Built** entirely through the visible editor (specs 07-* and 08-*, T-12…T-17); Problems empty after the fixes in
  T-17. On the way: ACC-9 (exit-blocked names the wrong objects) and ACC-10 (room-style furniture left in front of
  doors cut later).
- **Mission 02 played** on its own, start to exit and on into Mission 03 (T-18, run 09#4): 53 checks, 50 passed,
  3 failed: the generator lever's message replaced by "Nothing seems to happen" (**ACC-14**), "Change the darkness"
  makes nothing darker (**ACC-11**), and one door read while still sliding (harness, fixed). 16/16 enemies, the
  mini-boss, the researcher's four answers, both staircases down, right and wrong keycards, THE DESCENT and the
  MISSION 03 card, weapons and flags carried. The objective flag typed in capitals never completes (**ACC-12**, T-19).
- **Mission 03 played** on its own, start to all three endings (T-20, run 10#5, no deaths): **48 of 48 passed**.
  16/16 enemies, THE SOURCE (1500 health) killed, FINAL DECISION's three choices, endings A, B and C each with its own
  cutscene and "YOU FINISHED THE GAME!", F9 on the end screen to try the next ending. (10#4 agreed; its 4 failed marks
  were harness timing, fixed.)
- The combat is hard for the harness's pilot: M03's underground corridor (four enemies at a doorway) and the hell knight
  killed it in earlier runs; it now side-steps while shooting. All three endings share the map's closing story
  AFTERMATH (my build; a per-ending story sequence was possible, T-20).
- ACC-6 (F5/F9) and ACC-7 (death screen mouse) worked in every phase B run (T-10, T-18, T-20); with the mouse now let
  go at death, the death screen's Restart button sits under the crosshair (**ACC-13**).

## Where Mission 01 stands (builds A and B)

- Built through the editor: everything above; Problems empty.
- Build A: played start to ending twice (T-6: 39 checks, 36 passed, 1 failed, F5 = ACC-6, 2 not tested); dying and
  loading (T-7: ACC-6, ACC-7). Save, close, reopen, page reload, edit after reopening: everything kept (T-8).
- Build B reruns: the playtest 37 passed, 0 failed, 2 not tested (T-9; F5 works now); dying and coming back with F9
  on the death screen, mouse free (T-10). Not yet seen: a click on the death screen's "Load your save" button.
- Phase A's bugs now (see `tests/BUGS.md`): ACC-2 critic approved; ACC-1, -3, -4, -5, -6, -7 fixed, awaiting critic;
  ACC-8 (keys can't be "used up") open.
- Watch: in one phase A run the upper security office's east door (Floor 2, 40,23) would not open with E for four
  minutes; never seen again (T-6).

## What phase C must do

1. **Play the whole campaign** with the real controls, from the campaign's own Play (Episodes tab) or the toolbar
   Play on M01, through all three missions to an ending. Reuse `09-m02-playtest.spec.ts` and `10-m03-playtest.spec.ts`
   (their routes, quick saves, fights and answers) after `05-m01-playtest.spec.ts`'s route; the Pilot's `answers`
   pick the dialogue answers. Check on the way:
   - **M01 → M02**: the end screen's Next map (T-9 saw "not ready" only because M02 was empty then); health, weapons,
     ammo carried; `signal_discovered` (from M01's journal) on at M02's start, so the radio's 2nd line ("You read that
     journal upstairs…") **is** said (09 could only show it is skipped when Mission 02 is played on its own).
   - **M02 → M03**: already seen working from Mission 02's exit (T-18: end screen → EPISODE COMPLETE → THE DESCENT →
     the MISSION 03 card → Lower access, weapons and flags carried). In the full run, answer "What is the signal?" to
     the researcher so `asked_about_signal` is on, and check that **both** "only if" lines of FINAL DECISION are said
     on the control platform (10 saw them left out, flags off).
   - Keys are not carried (each mission has its own cards); note it, it is not a bug (T-13).
   - Every ending (A, B, C) ends the campaign: what the end screen offers after M03 (credits / Continue).
2. **The export** (Part 15): Export → standalone HTML → save as `THE_SIGNAL_BELOW_TEST_CAMPAIGN.html` in Downloads;
   play it with the editor closed: the title menu, Mission 01's opening, dialogue choices, keycards (right and wrong
   card), weapons, objectives, documents, the M01 → M02 → M03 transitions, both bosses, an ending; then **Continue**
   on the title screen after closing and reopening the page (Part 12's "progress after reopening", which the editor
   cannot show).
3. **Part 12** for Missions 02 and 03: save, close, reopen, edit something small, play again.
4. **Retest** when builders mark them fixed: ACC-9 … ACC-14 (new in phase B); from phase A, ACC-1, -3, -4, -5 (fixed,
   awaiting critic) and ACC-8 (open). ACC-6 and ACC-7 passed their retests in phase B (T-10, T-18, T-20); a click on
   the death screen's "Load your save" button itself is still to be seen.
5. Watch: the darkness action (ACC-11) makes the "lights flicker" cutscenes look like nothing happens; judge the
   cutscenes by their captions and sounds until it is fixed.
