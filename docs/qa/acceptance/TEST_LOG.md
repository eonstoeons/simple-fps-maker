# Acceptance test log: THE SIGNAL BELOW

The brief: [docs/catalog/requests/acceptance-signal-below-2026-12-07.md](../../catalog/requests/acceptance-signal-below-2026-12-07.md).
Format: Part 16 of the brief. Severities are the brief's; tests/BUGS.md maps them to tests/BAR.md
(USABILITY counts as LOW there unless it blocks a beginner).

**Phase A** (this log, 2026-12-07): the asset inventory, the project and campaign, all of Mission 01, and its playtest.
Phase B (another tester): Missions 02 and 03, the whole campaign play-through, the export.

## How it was tested

- Everything was built through the visible editor with Playwright (mouse clicks, drags, key presses, typing) in
  headless Chrome, 1600 × 940. The specs are in `tests/acceptance/signal-below/`, run with
  `playwright.acceptance.config.ts`.
- The only `window.sfm` calls are read-only: `sfm.getView()` to aim the mouse at a map cell, and `getCell`,
  `getLevel`, `getProject`, `things`, `problems` and `play.state` to check what happened. Each entry says when it used one.
- Nothing in `src/` was changed. Many builders were changing `src/` during this test, so each entry names the
  build it ran on.

### Builds

| build | made | from | served at |
|---|---|---|---|
| A | 2026-12-07 01:32 (local time) | the working tree at that moment (git f36f727 plus uncommitted builder changes, incl. STY-30's "Play this map only" and STY-31's "Go to another episode or map" action) | `.agents/acceptance/dist`, http://localhost:5267 |

## Result marks

tested manually = done by UI automation (clicks and keys) and seen to work · tested automatically = a check in a spec ·
verified by reading source · not tested · failed · blocked.

---

## Entries

### T-1 · 01:40 · all missions · Part 3, the asset inventory · build A
- **Action:** opened every library tab by clicking it, typed searches into each search box, opened Game settings → Sounds and the Music window (`00-inventory.spec.ts`).
- **Expected:** the library shows what exists, with counts. **Actual:** as expected. Counts and names are in [ASSET_INVENTORY.md](ASSET_INVENTORY.md).
- **Result:** tested manually. No console errors. Shots: `shots/inv-*.png`.

### T-2 · 01:42 · campaign · Part 4, the project, three missions and the campaign · build A
- **Action:** Home → New project "THE SIGNAL BELOW" (Empty) → Save; Maps tab → double-click → rename "M01 THE ARRIVAL"; Add map ×2 ("M02 CONTAINMENT", "M03 THE SOURCE", Empty); Episodes tab → New episode ×3, named "MISSION 01 — THE ARRIVAL" etc., each with only its own map; New campaign "THE SIGNAL BELOW" with the three episodes in order; every "What the player keeps" switch on; Save; Backup (`01-campaign.spec.ts`).
- **Expected:** 3 maps, 3 episodes with one map each, 1 campaign. **Actual:** as expected (read-only check: `sfm.getProject()`). Shots: `shots/p4-*.png`.
- **Result:** tested manually; passed. Backup: `.agents/acceptance/signal-below-01-campaign.sfm`. Bug found on the way: ACC-1.

### ACC-1 · 01:42 · campaign · Episodes tab → New episode · MEDIUM · build A
- **Action:** with three maps in the project, Episodes & campaigns → **New episode**.
- **Expected:** a new, empty episode (or one that asks which maps), so that "MISSION 01" holds only Mission 01's map.
- **Actual:** the first new episode silently takes **every** map in the project (M01, M02 and M03). Nothing says so. Left as it is, the campaign would play M02 and M03 inside Mission 01, then again in Missions 02 and 03 (the STY-38 trap).
- **Repro:** new project → Add map twice → Episodes tab → New episode → the episode window lists 3 maps (`shots/p4-04-episode-1.png` shows it after the two were taken out by hand; the run log records the 3 it listed).
- **Workaround:** press × ("Take out") on each other map. **Console error:** none.
- **Likely cause:** `CampaignDialogs.tsx` ~206: `episodes.length === 0 ? levels.map((l) => l.id) : []`. Same root as STY-38 (no warning for a map in two episodes).
- **Fixed?** No (not this tester's job). **Retest:** `01-campaign.spec.ts` records which maps the first New episode lists.

### T-3 · 01:49 · Mission 01 · Part 5, both floors, rooms, doors, a window, the stairs · build A
- **Action (`02-m01-floors.spec.ts`):** Maps tab → M01. Room tool with a room style (or wall, floor and ceiling brushes) dragged corner to corner for the 11 ground-floor rooms (exterior entrance, main reception, security checkpoint, security office, employee corridor, administration offices, medical room, storage room, maintenance room, elevator lobby, stairwell); Door tool on the shared walls (10 doors, the storage door with the Yellow key); Window tool between reception and the elevator lobby; player start in the exterior entrance. Floor strip → **+ Above** ("Floor 2", height 10) → the 8 upper rooms (stairwell landing, upper security office, observation room, employee break room, records room, communications room, restricted hallway, research elevator) and 7 doors (the research access door with the Red key); Floors tab → "Opening (hole)" painted over the stairwell, Wall tool round the shaft; back to the ground floor → Stairs tool, "To floor above", Tall steps, width 2, dragged x 43–44 from y 24 to 28.
- **Expected:** two floors joined by stairs whose top step is level with Floor 2. **Actual:** as expected on the run kept: step heights 2, 4, 6, 8, 10; the Floor 2 cell above them is an opening (read-only `getCell`/`getLevel`). Room styles gave every room its own wall, floor and ceiling (e.g. reception tiles, records carpet and wood ceiling, maintenance grating and pipes, the yard grass and open sky). The only problems left are the two "no key yet" warnings (keys come in T-4).
- **Result:** tested manually; passed. Not yet walked: see the playtest entries. Backup: `.agents/acceptance/signal-below-02-m01-floors.sfm`. Shots: `shots/p5-01…05`. Bug found on the way: ACC-2.
- **Note:** the door texture brush stays as it was, so a door clicked without choosing a texture first takes the last one used (e.g. the storage door became a hospital door). Not a bug; the Door tool shows the texture it will use.

### ACC-2 · 01:48 · Mission 01 · Stairs tool after cutting a stairwell opening · MEDIUM · build A
- **Action:** on Floor 2, Floors tab → "Opening (hole)" → paint the stairwell opening; go to the ground floor → Stairs tool → drag the stairs.
- **Expected:** stairs the player can climb (or a warning that the steps will be holes).
- **Actual:** the stairs take the floor brush, which is still "Opening (hole)", so all 10 step cells are built as holes. The Stairs tool's "Floor" picker shows the hole texture, but nothing else says so. The Problems tab then shows "10 openings have nothing underneath on Ground floor" and "8 openings have nothing underneath on Floor 2", which does not say that the stairs are the cause. Cutting the hole above first and then building the stairs up to it is a natural order of work.
- **Repro:** as above; the first run of `02-m01-floors.spec.ts` (06:48 UTC in `.agents/acceptance/acceptance-run.log`) logged the two open-pit problems. Its screenshot was overwritten by the rerun.
- **Workaround:** pick a normal floor texture (and wall texture) before using the Stairs tool. The spec now does that. **Console error:** none.
- **Likely cause:** the Stairs tool uses the current floor brush for its steps without leaving out "open".
- **Fixed?** No. **Retest:** drop the two `brush(...)` lines before `tool(page, 'stairs')` in `02-m01-floors.spec.ts` and read the problems it logs.

### T-4 · 02:05 · Mission 01 · Part 5, enemies, weapons, pickups, keycards, signs, documents, decorations · build A
- **Action (`03-m01-things.spec.ts`):** each object picked from its library tab (Weapons, Objects, Creatures, Decorations, Story) and clicked onto the map; settings in the Properties panel; documents typed into their writing window.
  - Ground floor: Pistol + Bullets (security office); **SECURITY INCIDENT REPORT** on a Wall computer (clicked on the office's west wall); Reception desk with the **RECEPTIONIST NOTE** beside it; Zombie ×3 (reception, administration, corridor); Health vial, Helmet, Health pack, Large medkit; Shotgun + Shells + Bullets in the locked storage room; **Yellow key** + Battery in maintenance with a **hidden Skitter** (the optional hidden encounter); Emergency beacon, Debris, Body bag, Blood pool; 7 wall signs: RESEARCH FACILITY 09, AUTHORIZED PERSONNEL ONLY, SECURITY OFFICE, MEDICAL, STORAGE, MAINTENANCE, EMERGENCY EXIT.
  - Floor 2: **Red key** (= SECURITY KEYCARD — LEVEL 1) in the upper security office; **MISSING PERSONS REPORT** (records room) and **PERSONAL JOURNAL** (communications room) as Documents; Soldier (observation room, the more threatening type), Zombie and Armor (break room), Health vial (landing); 2 **hidden Hellhounds** in the restricted hallway (the scripted ambush); Computer console "CONTAINMENT STATUS: CRITICAL" and the Level exit in the research elevator; signs RESTRICTED ACCESS and LOWER LEVEL ACCESS.
- **Expected:** each object where it was clicked, with its words. **Actual:** as expected: every placement and text checked read-only through `sfm.getLevel()` / `getProject()` (run log, lines "03:"). Signs turn to face away from the wall they were placed by. The Problems tab then lists only "a hidden skitter / hellhound never appears: no event shows it" (the events come in T-5).
- **Result:** tested manually; passed. Not yet seen in play. Backup: `.agents/acceptance/signal-below-03-m01-things.sfm`. Shots: `shots/p5-06…08`, `shots/p5-doc-*.png`. Limitation found: ACC-3.
- **Substitutions:** keycards are the Red / Blue / Yellow keys (no named cards or access levels; see ASSET_INVENTORY.md). Signs are the Story tab's Wall sign with typed words (real signs, not decals).

### ACC-3 · 02:00 · Mission 01 · a key cannot be hidden until an event shows it · LOW · build A
- **Action:** place a Red key, look for "Hidden" in its Properties (as for enemies, weapons and pickups).
- **Expected:** the brief's event 2 "reveal the keycard" needs the key hidden until the player walks into the security office.
- **Actual:** keys have no "Hidden" switch (the Properties panel shows none for keys only), so the keycard can't be revealed by an event. The first run waited for the switch until it was stopped by hand.
- **Repro:** Objects tab → Red key → click the map → Properties: no "Hidden".
- **Workaround:** leave the key in view; event 2 plays a sound and a message instead. **Console error:** none.
- **Likely cause:** `ThingProps.tsx` PickupProps shows `HiddenToggle` only `{!info.key && …}`, probably on purpose (a hidden key that is never shown would lock the door forever), but nothing tells the maker why.
- **Fixed?** No. **Retest:** `03-m01-things.spec.ts` checks `prop-hidden` is absent for the Red key.

### T-5 · 02:26 · Mission 01 · Part 5, the story: radio voices, dialogue with choices, cutscenes, events, objectives, start weapon · build A
- **Action (`04-m01-story.spec.ts`):**
  - **Music window** → search → "Use on this map" for *Reactor Breach* and *Lost Signal* (this is how a built-in tune gets into My files, so an event can play it), then map music back to "No music".
  - **Story → Speakers → New speaker** ×2: "RADIO OPERATOR" and "FACILITY 09 BROADCAST", Looks "Radio or intercom", Gritty radio sound on.
  - **Story → Dialogues → New dialogue** "Emergency transmission" (3 lines by the broadcast) and "Radio check-in": line 1 "Are you inside the facility?" with the brief's three answers A, B and C, each going to its own reply (lines 2–4); the replies go on to line 5 "Find the SECURITY KEYCARD — LEVEL 1…" (**Only said if** the flag `has_keycard` is not set) and then line 6 "You have the Level 1 card…" (**Only said if** the player has the Red key).
  - **Story → Cutscenes:** "Opening" (fade to black 0 s, camera at the entrance looking north, fade back 2 s, caption RESEARCH FACILITY 09, the emergency transmission, caption MISSION 01 — THE ARRIVAL, fade out, camera to the player start, fade back) and "Ending" (camera in the research elevator, caption CONTAINMENT STATUS: CRITICAL, three darkness changes with waits as a flicker, a zombie growl, caption "Something moves behind the elevator doors...", fade to black).
  - **Story → Events:** E0 start → Opening; E1 entering reception → music *Lost Signal*, objective message, the radio dialogue; E2 entering the upper security office → a sound and a message; E3 picking up the red key → a message, flag `has_keycard` on; E4 entering the restricted corridor → music *Reactor Breach*, the hound sound, show both hidden hounds, an alarm message; E5 map finished → MISSION 01 COMPLETE and the Ending cutscene; E6 entering maintenance → show the hidden skitter; E7 reading the personal journal → flag `signal_discovered` on (the campaign-wide SIGNAL_DISCOVERED); E8 entering the communications room → the radio dialogue again (to hear the keycard answer).
  - **Game settings → HUD → Objectives on this map:** 5 in order (get inside, find the upper security office, take the keycard, open the research access door, reach the research elevator) and 2 side objectives (the storage key, the journal). **Game settings → Weapons:** "Start with" unticked for the pistol, so the player starts with the knife only.
- **Expected:** all of it saved, with no problems. **Actual:** as expected; the Problems tab is empty (read-only `sfm.problems()`), the run log has every event as saved. The dialogue window's **Play it** preview was played three times, once per answer: each answer gave its own reply and then the no-keycard line (the preview counts keys as not held). Shots: `shots/p5-09…13`, `p5-sp-*`, `p5-dlg-*`, `p5-cut-*`, `p5-ev-*`.
- **Result:** tested manually; passed. What happens in play: see the playtest entries. Backup: `.agents/acceptance/signal-below-04-m01-story.sfm`.
- **Notes:** flag names are made lower case (`SIGNAL_DISCOVERED` is stored as `signal_discovered`); the event's music list names the tunes "Lost Signal (yours)". The pick banner covers the top rows of the map, so an area that starts there can't be dragged from that corner (the spec drags from the other corner). Bug found on the way: ACC-4.

### ACC-4 · 02:25 · Mission 01 · Game settings → HUD → objective "object" list · LOW (USABILITY) · build A
- **Action:** add an objective "Pick up an object" or "Read a document" and open its object list.
- **Expected:** the keys, documents and enemies to choose from, by name.
- **Actual:** the list has 220 entries, 181 of them "Decoration · Floor 2 · 19,10"-style furniture that the room styles placed. The three documents show only as "Document · Floor 2 · 24,14" (not their titles), so the maker has to know each one's cell to choose the right one.
- **Repro:** `04-m01-story.spec.ts` logs the list (run log, "objective 3 object choices").
- **Workaround:** know the cell of the object. **Console error:** none.
- **Likely cause:** `HudTab.tsx` `thingChoices` lists every thing, decorations included, and names a thing by `props.name` or `props.title`, which document things don't have (their title is on the story document).
- **Fixed?** No. **Retest:** the same log line.

### ACC-5 · 02:33 · Mission 01 · a new wall sign is an EXIT sign whatever it says · LOW (USABILITY) · build A
- **Action:** Story tab → Wall sign → click beside a wall → type "STORAGE" (or "SECURITY OFFICE", "RESTRICTED ACCESS"…) in its Words box; play.
- **Expected:** a sign showing those words (or a clue that its colours and picture come from a template).
- **Actual:** every sign keeps the default template's look: a green board with the running-man emergency-exit picture, so "STORAGE" and "AUTHORIZED PERSONNEL ONLY" look like exit signs. Longer words get small: "RESTRICTED ACCESS" can't be read from the top of the stairs, about two cells away (`shots/acc5-restricted-sign.png`; `shots/acc5-storage-sign.png` shows a short one, readable).
- **Repro:** `03-m01-things.spec.ts` places the nine signs with the default template; `05-m01-playtest.spec.ts` shots p14-09 and p14-11.
- **Workaround:** pick a template (there are STORAGE, SECURITY, RESTRICTED AREA, WARNING…), a colour and "no icon" in the sign's properties. **Console error:** none.
- **Likely cause:** `story.ts` `signStyle` falls back to `SIGN_TEMPLATES[0]` (EXIT, icon "exit") when no template is chosen.
- **Fixed?** No. **Retest:** look at the signs in play.

### ACC-6 · 02:44 · Mission 01 · F5 and F9 (quick save, quick load) do nothing while playing · MEDIUM · build A
- **Action:** play Mission 01 (editor → Play), walk a little, press **F5**; later die and press **F9**.
- **Expected:** F5 shows "Game saved. F9 loads it." and F9 brings the player back to that moment (MANUAL.md, and the
  death screen says "Load your save (F9)").
- **Actual:** F5 shows nothing and saves nothing: after dying, the death screen has only **Restart** (no "Load your
  save" button, which appears only once something is saved) and F9 leaves the player dead
  (`shots/acc6-no-load-after-f5.png`; run log 07:43:42–07:43:57 UTC: "quick save (F5) before the research access door",
  then "died in the ambush", "after F9: still dead"). The browser's own F5 reload is blocked, so nothing else happens
  either. Mission progress up to the death is lost unless the player restarts the whole map.
- **Repro:** `05-m01-playtest.spec.ts` ("Quick save with F5" and "Quick load with F9 after a death" results).
- **Workaround:** pause (Esc) → **Quick save**; after a death, the death screen's **Load your save** button (both
  tested in the next run, see T-6).
- **Console error:** none.
- **Likely cause (verified by reading source and the served bundle):** `src/player/Session.tsx` key handler, first two
  lines: `if (e.code === 'F5' || e.code === 'F9') e.preventDefault();` and then
  `if (e.defaultPrevented || isPadKey(e)) return;` — the handler cancels F5/F9 itself and then returns because the
  event is cancelled, so the quick save/load code further down is never reached (also on the end-of-map screen).
  `tests/e2e/critic-world-heldout.spec.ts` presses F5 then F9 and expects "Game loaded."; it should fail on this code
  (not run here: the normal suite is off limits for this test).
- **Fixed?** No. **Retest:** `05-m01-playtest.spec.ts`.
