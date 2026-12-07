# Acceptance test log: THE SIGNAL BELOW

The brief: [docs/catalog/requests/acceptance-signal-below-2026-12-07.md](../../catalog/requests/acceptance-signal-below-2026-12-07.md).
Format: Part 16 of the brief. Severities are the brief's; tests/BUGS.md maps them to tests/BAR.md
(USABILITY counts as LOW there unless it blocks a beginner).

**Phase A** (this log, 2026-12-07): the asset inventory, the project and campaign, all of Mission 01, and its playtest.
**Phase B** (2026-12-07, build B): reruns of Mission 01's playtests, then Missions 02 and 03 built and played; see
"Phase B entries" at the end. Phase C: the whole campaign play-through and the export.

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
| B | 2026-12-07 04:07:46 (local time) | the working tree at that moment (git ded5f58 plus 6 uncommitted files): STY-30/31 (campaign Play, "Go to another episode or map"), STY-44 ("What they say"), EDT-38 (Level Exit tool), the simpler Stairs tool, ACC-5/6/7 fixes; story phase 2 (STY-34/35/43) still being built | `.agents/acceptance/dist`, http://localhost:5267 (index-QZuDDBki.js) |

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
  either. A player who relied on F5 loses everything since the map started: the death screen offers only Restart.
- **Repro:** `05-m01-playtest.spec.ts` ("Quick save with F5" and "Quick load with F9 after a death" results).
- **Workaround (tested manually, T-7):** pause (Esc) → **Quick save** works ("Game saved. F9 loads it."); after a
  death, **Esc** (the pause menu opens over the death screen) → **Load** brings the player back to the save. The death
  screen's own "Load your save (F9)" button cannot be clicked straight away: ACC-7.
- **Console error:** none.
- **Likely cause (verified by reading source and the served bundle):** `src/player/Session.tsx` key handler, first two
  lines: `if (e.code === 'F5' || e.code === 'F9') e.preventDefault();` and then
  `if (e.defaultPrevented || isPadKey(e)) return;` — the handler cancels F5/F9 itself and then returns because the
  event is cancelled, so the quick save/load code further down is never reached (also on the end-of-map screen).
  `tests/e2e/critic-world-heldout.spec.ts` presses F5 then F9 and expects "Game loaded."; it should fail on this code
  (not run here: the normal suite is off limits for this test).
- **Fixed?** No. **Retest:** `05-m01-playtest.spec.ts`.

### ACC-7 · 03:35 · Mission 01 · after dying, the mouse is still captured: "Load your save" cannot be clicked · MEDIUM (USABILITY) · build A
- **Action:** play with the mouse captured (click the view), save from the pause menu, die; on the "You died" screen
  click **Load your save (F9)**.
- **Expected:** a cursor, and the click loads the save.
- **Actual:** the game keeps the mouse captured after death, so there is no cursor and the click never reaches the
  button (in the automated run the browser reported the click landing on **Restart**, where the hidden pointer was
  frozen, and the player stayed dead). With F9 broken too (ACC-6), the only way back to a save is to know to press
  **Esc** first: the pause menu opens and its **Load** works. "or press Enter" on the death screen restarts the whole
  map instead. `shots/acc7-death-screen.png`; run log 08:34:59–08:35:08 UTC ("05b:").
- **Repro:** `05b-m01-death.spec.ts` (results "Quick load with F9 after a death", "The death screen's 'Load your save',
  clicked straight away", "Loading the quick save after a death: Esc, then the Load button").
- **Workaround:** Esc, then Load in the pause menu. **Console error:** none.
- **Likely cause (verified by reading source):** `src/player/Session.tsx` releases pointer lock for story screens, the
  pause menu and the end-of-map screen (`if (locked() && g?.finished) document.exitPointerLock()`), but not when the
  player dies; the death screen's buttons need a free mouse.
- **Severity:** MEDIUM while ACC-6 is open (a beginner who saved has no visible way back); LOW once F9 works.
- **Fixed?** No. **Retest:** `05b-m01-death.spec.ts`.

### T-8 · 03:45 · Mission 01 · Part 12, save, close, reopen, edit and play again · build A
- **Action (`06-m01-reopen.spec.ts`, run 08:44 UTC):** Open → Import the backup of 04 → Save → the toolbar's **Open**
  (home screen) → the project's card → compare; then **reload the browser page** → compare; then an edit after
  reopening (Objects → Health vial at 24,24 in reception) → Save → Open → the card → compare; then Episodes tab →
  the campaign's **Play** → title screen → Start → leave → close and reopen → Play again → the title screen.
  The comparison is a read-only digest of `sfm.getProject()`: maps and floors, episodes and their maps, the campaign,
  speakers, dialogues (lines, choices, conditions), documents (title and length), events (trigger and actions),
  cutscenes (steps), objectives, start weapons, My files, every placed thing (219, with position, hidden, sign words),
  the 17 doors (texture and key), and broken references (event music, dialogue, cutscene, shown/hidden things,
  document links).
- **Results:**
  - Close and reopen from the home screen: **identical** (tested manually). The home card read "THE SIGNAL BELOW ·
    3 maps · saved just now".
  - Browser page reload: the editor opened the project by itself (screens: loading → editor); **identical**; Problems
    empty; no broken references (tested manually). `shots/p12-02-reopened.png`.
  - Edit after reopening: the new health vial was there after closing and reopening, and nothing else changed (tested
    manually).
  - The campaign's Play: "**Not ready to play yet** — M02 CONTAINMENT: There is no player start. M03 THE SOURCE: There is
    no player start." (`shots/p12-03-campaign-not-ready.png`). Expected while Missions 02 and 03 are empty maps; the
    message is clear. MISSION 01's own Play (Episodes tab) opened the title screen (Difficulty, Start, Options, Back to
    the editor), and Start put the player at the entrance (19.5, 44.5) after the episode card.
  - Progress after reopening: **no Continue** on the title screen. Not a bug: playing from the editor keeps no game save
    (verified by reading source: `GameShell.tsx` `const saved = inEditor ? null : readSave(…)`). The exported game is
    where Continue lives: phase B.
  - Backup: `.agents/acceptance/signal-below-06-m01-reopened.sfm` (11598 bytes). Console errors: none.
- **Notes:** the first versions of this spec closed the project with a page load to "/" and clicked Open while the app
  was still opening the last project by itself; the home screen then disappeared again. That was the test's timing,
  not something an owner meets: the final spec uses the toolbar's Open button.

### T-6 · 03:46 · Mission 01 · Parts 10 and 14, playing MISSION 01 start to ending with the real controls · build A
- **Action (`05-m01-playtest.spec.ts`):** Open → Import the backup of 04 → Maps → M01 → the editor's **Play**. From
  there only the player's controls: **W** to walk, the **arrow keys** to turn, a **click on the view** to capture the
  mouse, **mouse moves** to look, **mouse button** to shoot, **E** to use, **R** to reload, **1/2/3** for weapons,
  **1–3** to answer the radio, **Esc** for the pause menu. Where to walk is planned from a read-only look at the map
  (`sfm.getLevel()`, `sfm.props()`), and what happened is read from `sfm.play.state()` (read-only). The route:
  entrance → reception (radio) → receptionist note → checkpoint (helmet) → security office (pistol, bullets, the
  wall computer) → employee corridor → the storage door without its key → maintenance (the hidden skitter, the yellow
  key, a battery) → storage (shotgun, shells, bullets) → medical (medkit) → stairwell → Floor 2 → the research access
  door without its card → upper security office → the keycard → records (missing persons report) → comms (radio) →
  the journal → observation (soldier) → break room (armour) → landing (vial) → the research access door with the card
  → the restricted hallway (ambush) → the research elevator (console, exit) → the end screen.
- **Final runs:** 08:28–08:30 UTC and 08:46–08:49 UTC (the confirmation run): both **39 results: 36 passed, 1 failed
  (F5), 2 not tested**; no console errors; game time 3:28 and 2:50; 8 of 8 enemies, 10 of 13 items.
- **Results (all tested manually, i.e. by keys and mouse; the values come from the read-only state):**
  - Opening cutscene: fade, camera at the entrance, caption "RESEARCH FACILITY 09", the three emergency-transmission
    lines as radio subtitles, caption "MISSION 01 — THE ARRIVAL", fade into play: **passed** (`shots/p14-01…04`).
  - Starts with the knife only: **passed**. Mouse look with the captured mouse: **passed** (yaw 306.7° → 324.5°).
  - Event 1 at reception: the objective message "OBJECTIVE: Find the security keycard. The lower levels are locked
    down.", music playing, the radio dialogue: **passed**. Radio answer **A** ("I'm at the main entrance.") → its reply →
    the line said only without the keycard ("Find the SECURITY KEYCARD — LEVEL 1…"): **passed**.
  - Documents with E: RECEPTIONIST NOTE, the SECURITY INCIDENT REPORT on the wall computer, MISSING PERSONS REPORT,
    PERSONAL JOURNAL, and the CONTAINMENT STATUS console: **passed** (`shots/p14-07-receptionist-note.png`, `p14-08-incident-report.png`, `p14-15…`, `p14-16…`, `p14-19-console.png`).
  - Weapons: the pistol picked up; **2** selects it; shots use the magazine (12 → 9); **R** reloads from the spare
    bullets (9 → 12). The shotgun picked up in the locked storage room; **3** selects it; a shot uses a shell (8 → 7);
    **R** reloads; **1** takes the knife: **passed**. Every enemy was fought with keys and mouse: zombies with the knife
    and the pistol, the skitter with the pistol, the soldier and the hounds with the shotgun.
  - Pickups: helmet (armour 0 → 25), medkit (+14/+15 health), armour (25 → 100), health vial: **passed**.
  - Keycards (Part 10): the storage door says "This door is locked. It needs the yellow key." and plays the locked
    sound without the key; the yellow key is picked up and shows as a key icon on the HUD; then "Opened with the yellow key.". The
    research access door refuses with only the yellow key (wrong card) and opens with the red one ("Opened with the
    red key."); it shuts by itself afterwards and opens again with the key from the hallway side: **passed**
    (`shots/p14-09-storage-locked.png`, `p14-17-red-door-open.png`). **Kept or used up: not tested**: the card is
    kept (still held after opening) and there is no setting to use it up.
  - Stairs: walked up from the ground floor (height 0) to Floor 2 (height 10): **passed** (`shots/p14-11-top-of-stairs.png`).
  - Event 2 (upper security office: the "secret" sound and "A SECURITY KEYCARD — LEVEL 1 lies on the desk."), event 3
    (the keycard: notice, flag `has_keycard`, the objective chain moves on): **passed**.
  - Radio in comms, answer **C** ("Who are you?") → its reply → the line said only with the red key ("You have the
    Level 1 card…"): **passed**. The journal sets `signal_discovered` and shows "Something is answering from below.":
    **passed**.
  - Optional hidden encounter (event 6): the skitter appears in maintenance with its sound: **passed**.
  - Event 4, the restricted corridor: "ALARM: CONTAINMENT BREACH IN THE RESTRICTED CORRIDOR.", music playing (the
    state says a tune plays, not which), the hound sound, both hidden hounds appear; the ambush is fought off with the shotgun (health 93, armour 96 after):
    **passed** (`shots/p14-18-ambush.png`).
  - Event 5 at the elevator: "MISSION 01 COMPLETE", then the ending cutscene with "CONTAINMENT STATUS: CRITICAL" and
    "Something moves behind the elevator doors…", then the end screen: **passed** (`shots/p14-caption-1.png`,
    `p14-caption-2.png`, `p14-21-done.png`).
  - The way on to Mission 02: the end screen offers "Next map: M02 CONTAINMENT" and says
    "M02 CONTAINMENT is not ready to play yet: There is no player start." **Passed as far as phase A can go**; the real
    transition is phase B's.
  - **Quick save with F5: failed** (ACC-6). The pause menu's Quick save worked in every run ("Game saved. F9 loads it.").
  - Coming back after a death: not needed in the final runs (no death); tested on its own in T-7.
- **Earlier runs (not counted above), so nobody wonders about the rerun count:** run 1 (07:29) died in the hound
  ambush (the test's aiming was too slow) before the ending; run 2 stopped on a test timeout reading a caption that had
  just gone; run 3 died in the ambush and showed F9 doing nothing (ACC-6); run 4 stopped at the upper security
  office's east door (40,23), where E did not open it for 4 minutes, and its browser kept running after I stopped the
  shell, overlapping run 5 for a few minutes (one browser at a time was broken there; I killed it at 08:13). The door
  problem did not come back in runs 5–8 and I could not find a cause: not logged as a bug, but phase B should watch that
  door. Run 5 died in the ambush and found ACC-7; run 6 played to the end, but the test missed the ending's captions
  (it was watching the cutscene in another loop; fixed in the test, not the app).
- **Notes:** the end screen's "Next map: M02 CONTAINMENT" button is shown as the main (orange) button even though the
  line under it says that map cannot be played yet. Small, not logged.

### T-7 · 03:35 · Mission 01 · dying and coming back (quick save and load) · build A
- **Action (`05b-m01-death.spec.ts`, run 08:34 UTC):** Import the backup of 04 → Play → watch the opening → **F5** →
  **Esc** → pause menu **Quick save** → Resume → walk into reception without shooting until the zombies win → on
  "You died": **F9**; then a plain click on **Load your save (F9)**; then **Esc** and **Load**.
- **Results:**
  - F5: nothing happens, no message: **failed** (ACC-6, again).
  - Pause menu → Quick save: "Game saved. F9 loads it." and its Load button becomes active: **passed**.
  - After dying, the death screen shows Restart and "Load your save (F9)"; the mouse is still captured by the game.
  - F9 on the death screen: still dead: **failed** (ACC-6).
  - Clicking "Load your save" straight away: the click does not reach it: **failed** (ACC-7, `shots/acc7-death-screen.png`).
  - Esc (opens the pause menu) → **Load**: alive again at the saved spot (19.5, 44.6) with the saved health (100):
    **passed** (`shots/p14b-death-after-esc.png`).
  - Console errors: none.

---

## Usability notes (phase A)

Logged as bugs: ACC-4 (objective object list), ACC-5 (signs default to EXIT), ACC-7 (death screen mouse). Smaller
things seen while building and playing, not logged as bugs:

- **Picking an area for an event:** the "pick on the map" banner covers the top rows of the map, so a drag cannot start
  there; dragging from the other corner works (04, event 6's area was drawn from 46,13 to 41,3).
- **Stairs:** nothing on the Stairs tool says it uses the current floor and wall brushes; that is how ACC-2 happens.
- **The door brush is kept** from one door to the next, which helped here (17 doors).
- **Flag names are stored in lower case** (`SIGNAL_DISCOVERED` → `signal_discovered`) without a word; harmless, but a
  maker who reads the name back may wonder.
- **The event music list** names the tunes "Lost Signal (yours)"; built-in tunes must first be put in My files through
  the Music window ("Use on this map") before an event can play them.
- **End screen:** "Next map: M02 CONTAINMENT" is the main button even when the line under it says that map cannot be
  played yet.
- **Campaign Play with unfinished maps** refuses with a clear list ("Not ready to play yet … There is no player
  start"); MISSION 01's own Play still works. Good.

---

## Phase B entries

Phase B ran on **build B** (04:07:46). Times are local (EST); the run log `.agents/acceptance/acceptance-run.log`
stamps UTC (local + 5 h). Same rules as phase A: everything built through the visible editor, read-only `window.sfm`
checks only (named in each entry), nothing in `src/` changed.

### T-9 · 04:13 · Mission 01 · playtest rerun on build B (`05-m01-playtest.spec.ts`) · build B
- **Action:** the phase A playtest unchanged: import the backup of 04 → Play → the whole mission with the real keys and
  mouse (run 04:09:53–04:13:22). Read-only `play.state` checks.
- **Results:** 39 checks: **37 passed, 0 failed, 2 not tested** (keycard "kept or used up": kept, there is no setting;
  "coming back after a death": no death happened in this run, see T-10). Highlights:
  - **Quick save with F5: passed** ("Game saved. F9 loads it."). In phase A this failed (ACC-6).
  - Stairs walked from the ground floor to Floor 2 (z 0 → 10): passed. Every keycard check, event, document,
    combat, the ending cutscene: passed.
  - End screen: "Next map: M02 CONTAINMENT", still with "is not ready to play yet: There is no player start", because the
    run used the phase A backup (M02 empty). Mission 02 is built in T-12…T-14.
  - Seen again: the HUD keys text read `""` while a key was held (the yellow key; `play.state` lists it). Not new;
    phase C should look at the key icons in a screenshot.
- **Result:** tested manually (UI automation); passed. Results: `.agents/acceptance/playtest-m01.json`.

### T-10 · 04:15 · Mission 01 · dying and coming back, rerun on build B (`05b-m01-death.spec.ts`) · build B
- **Action:** as T-7 (run 04:14:38–04:15:38).
- **Results:**
  - F5 at the start: **passed** ("Game saved. F9 loads it.").
  - Pause menu → Quick save: passed (Load enabled).
  - Died at 25.4, 34.5 after 19 s; the death screen shows "Load your save"; **mouse captured: false** (in phase A:
    true, ACC-7).
  - **F9 on the death screen: passed** (alive at the saved spot 19.5, 44.5).
  - Not exercised: clicking "Load your save" itself (F9 had already loaded). Console errors: none.
- **Result:** tested manually; passed. ACC-6 retest passed; ACC-7 retest passed as far as the mouse is concerned
  (`play.state` says the pointer is free); the click on the button is still to be seen (phase C).

### T-11 · 04:20 · Mission 01 · `02-m01-floors.spec.ts` brought up to date with the new Stairs tool · build B
- **Action:** the brief says "To floor above" is gone. The spec now picks the Stairs tool, opens **Optional…**, picks
  Tall and width 2, and drags (Direction left on "Auto").
- **Result:** **not tested** as a rerun (it would overwrite phase A's backup 02, which 03 and 04 build on). The same
  tool path is used and checked in T-12 (two staircases) and T-15.

### T-12 · 04:26 · Mission 02 · Part 6, three floors, rooms, doors, windows, two staircases, start and exit (`07-m02-floors.spec.ts`) · build B
- **Action:** import the backup of 04 (Open → Import), Maps → M02 CONTAINMENT, Floors → add a floor below twice, names
  typed in Properties: **Research labs** (G, top), **Containment** (B1), **Lower maintenance** (B2). Room tool drags with
  room styles (10 rooms on G, 9 on B1, 7 on B2, the brief's list), Door tool clicks (normal, red, blue, two "opens only
  with a switch"), two windows, Player start (G elevator arrival), Level Exit tool (B2 deepest elevator, EDT-38).
  Stairs tool: G↔B1 dragged on B1 (43,38)→(43,43), B1↔B2 dragged on B2 (33,40)→(33,45), 2 wide; shaft walls drawn on
  the floor above. Read-only checks: `getCell`, `getLevel`, `problems`.
- **Expected:** three connected floors, both stairs walkable.
- **Actual:** both staircases rise 0, 2, 4, 6, 8, 10; the floor above gets the opening over the middle three steps
  (G y40–42, B1 y42–44) and keeps the top step. Problems at this stage, all expected: two switch doors not linked yet,
  the red-key door has no key yet, the exit cannot be reached. Console errors: none. Run 04:26:36–04:26:59 (second run;
  the first, 04:23:32, failed on my side: see notes).
- **Result:** tested manually (UI automation); passed. Backup `.agents/acceptance/signal-below-07-m02-floors.sfm`.
  Shots: b07-01…07.
- **Notes (usability):** at the zoom the map opens with, rows 45–47 of a 48-row map sit under the zoom bar, so a drag
  that ends there lands on the bar (my first run's B1↔B2 stairs came out flat). Clicking "Show the whole map" and
  then Zoom out fixes it; the spec now does that whenever it opens a map. My first run also left two cells of G
  unreachable because of where I put a shaft wall; Problems said so clearly ("2 floor cells … cannot be reached").

### T-13 · 04:28 · Mission 02 · Part 6, enemies, the mini-boss, weapons, pickups, keycards, documents, signs (`07-m02-things.spec.ts`) · build B
- **Action:** Objects / Enemies / Decorations tabs, click on the map; Properties for names, health, Hidden, Boss;
  Writing tool for documents (on the floor and a wall terminal) and signs. Read-only `things`/`getLevel` checks.
- **Placed:**
  - **G:** pistol, shotgun, assault rifle, helmet, bullets and shells, a spare red key, a zombie scientist (library
    "undead scientist"), a zombie, a zombie patient, a hidden spider in Lab B, three hidden undead in the maintenance
    corridor. Documents RESEARCH JOURNAL, PATIENT EXAMINATION REPORT, DIRECTOR'S MESSAGE and the console RESEARCH
    TERMINAL 4: SIGNAL ANALYSIS. Signs BIOLOGICAL RESEARCH, SPECIMEN STORAGE, AUTHORIZED PERSONNEL ONLY, EMERGENCY
    LOCKDOWN.
  - **B1:** three hidden skitters, a failed experiment, a zombie, a fire demon in the generator room, the friendly
    researcher (Creatures → People, named RESEARCHER HALE), the blue key, a medkit, health, armour, ammo, a wall switch.
    Documents AUDIO TRANSMISSION and the wall terminal CONTAINMENT BREACH REPORT. Signs CONTAINMENT, DECONTAMINATION,
    DANGER — BIOHAZARD, GENERATOR ROOM, LEVEL 2 ACCESS REQUIRED.
  - **B2:** the mini-boss **SPECIMEN 09-B** (a brute, Boss on, health 600; the library says 500), a zombie worker, a
    spider, health, ammo, a battery.
- **Keycard mapping (Part 6):** **red** = SECURITY KEYCARD — LEVEL 1, **blue** = RESEARCH KEYCARD — LEVEL 2 (the
  "non-red" Level 2 card), yellow = FINAL ACCESS (Mission 03). Keys are not carried from one map to the next (see T-18),
  so Mission 02 has its own spare red card in the security station.
- **Actual:** everything placed where clicked, with the names and health typed. Problems: the two switch doors not
  linked yet, exit unreachable (the boss and generator events come in T-14). Console errors: none.
- **Result:** tested manually; passed. Backup `signal-below-07-m02-things.sfm`. Shots: b07-08…11, b-doc-*.png for
  Mission 02's documents.

### T-14 · 04:34 · Mission 02 · Part 6, the story (`07-m02-story.spec.ts`) · build B
- **Action:** Story tab (map M02 picked), dialogue editor, the researcher's Properties → "What they say" (STY-44), the
  full dialogue editor, story sequence, cutscene and event editors, Game settings → HUD → objectives. Read-only
  `getProject`/`getLevel`/`problems` checks.
- **Built:**
  - **Dialogues.** "Containment radio": three lines from the RADIO OPERATOR; line 2 is "Only said if" SIGNAL_DISCOVERED.
    The preview with every flag off skipped line 2. "Last transmission": one line.
  - **The researcher, in "What they say".** Two lines and three answers: "What happened?" (reply, gives health), "Where
    is everyone?", "What is the signal?" (sets asked_about_signal). Play it: three choices. Then "Open in the full
    editor": a sixth line (his reply) and a 4th answer, "I read your research journal.", **only if the flag
    read_research_journal is on**, going to that line. Afterwards Properties shows "This conversation branches (made
    in the full editor)" instead of the simple list.
  - **Story sequence** THE DESCENT (2 slides, By itself).
  - **Cutscenes.** Containment arrival; Lab B breach; Signal revelation (lights 0 / 60 / 0 "% dark", two captions);
    Mission 02 ending (camera, lights, sound, the "Last transmission" line, fade, MISSION 02 COMPLETE, then **"Go to
    episode: MISSION 03 — THE SOURCE"** with THE DESCENT as the transition).
  - **11 events.** E0 arrival; E1 corridor (sound, music, objective message); E2 Lab B (cutscene); E3 terminal read
    (flag signal_discovered + cutscene); E3b journal read (flag read_research_journal + message); E4 maintenance
    ambush (shows 3 + sound); E5 containment alarm (closes the decontamination door, shows 3 skitters, music,
    message); E6 the generator switch (sound, "Change the darkness" 15, opens the B2 elevator-control door, picked
    after switching floors, and a message); E7 generator chamber (music, message); E8 SPECIMEN 09-B killed (opens the
    deepest elevator, sound, message); E9 the exit reached (message + the ending cutscene).
  - **Objectives** (chained): flag SIGNAL_DISCOVERED; take the blue key; event E6; kill SPECIMEN 09-B; exit; side:
    read the journal; side: take the red key.
- **Actual:** problems none, console errors none. The objective list started empty on M02 (objectives are per map; M01
  keeps its 7). The objective object list still offers every decoration (ACC-4, 271 choices on M03).
- **Result:** tested manually; passed. Backup `signal-below-07-m02-story.sfm`. Shots: b07-12…20, b-cut-*.png,
  b-ev-*.png.
- **Notes:** "Change the darkness" shows its number as "15% dark", but the game treats it as brightness: higher is
  lighter (ACC-11, measured in T-18). The objective's flag box keeps "SIGNAL_DISCOVERED" as typed, while every other
  flag is stored in lower case (ACC-12, T-19).

### T-15 · 04:40 · Mission 03 · Part 7, three floors, rooms, doors, two staircases, start and exit (`08-m03-floors.spec.ts`) · build B
- **Action:** as T-12 for M03 THE SOURCE: floors **Lower access** (F1, top), **Deep facility** (F2), **The source**
  (F3); rooms with styles. The source chamber was drawn with the Room tool's **Room height 24**, for a boss 20 steps
  tall. Doors: blue (RESTRICTED ACCESS), yellow (FINAL ACCESS), two "opens only with a switch". Start on F1, Level
  Exit in F3's final elevator. Stairs F1↔F2 on F2 (27,40)→(27,45), F2↔F3 on F3 (12,8)→(12,13).
- **Actual:** the arena's floor is 0 and its ceiling 24; both staircases reach 10, with openings F1 y42–44 and
  F2 y10–12. Expected problems only. Console errors: none.
- **Result:** tested manually; passed. Backup `signal-below-08-m03-floors.sfm`. Shots: b08-01…06.

### T-16 · 04:42 · Mission 03 · Part 7, enemies, the final boss, weapons, pickups, keycards, documents, signs (`08-m03-things.spec.ts`) · build B
- **Placed:**
  - **F1:** pistol, shotgun, ammo, two zombies, two skitters, a failed experiment, the blue key, RESEARCHER'S NOTE,
    medkit, armour, health; signs LOWER ACCESS, FACILITY STATUS: UNKNOWN, DO NOT PROCEED.
  - **F2:** assault rifle, minigun, two spiders, a zombie patient, a possessed scientist, an abomination, a hell
    knight, the yellow key, SIGNAL RESEARCH RECORD, DIRECTOR'S FINAL JOURNAL, FINAL SECURITY REPORT and the console
    FINAL TERMINAL MESSAGE; signs WARNING: SIGNAL EXPOSURE, EMERGENCY POWER.
  - **F3:** the rocket launcher with rockets, medkits, armour, two skitters, a fire demon, a possessed scientist.
    **THE SOURCE**: the library's Living reactor, named, health 1500 (library 3000), Hidden. Signs FINAL CONTAINMENT,
    SIGNAL CHAMBER, EVACUATION ROUTE.
- **Actual:** placed as clicked. The Living reactor is a library boss: its Boss switch shows "Always" and cannot be
  turned off, which is right (my first run expected an on/off switch and failed on that, not the app). Problems at
  the end: switch doors not linked yet, exit unreachable, "hidden reactor never shown". Info: "A hell knight on Deep
  facility is 8.2 steps tall, but its room is only 8 steps high" (fixed in T-17). Console errors: none.
- **Result:** tested manually; passed. Backup `signal-below-08-m03-things.sfm`. Shots: b08-07…10.

### T-17 · 04:50 · Mission 03 · Part 7, the story and the three endings (`08-m03-story.spec.ts`) · build B
- **Action:** as T-14 for M03, plus fixes found by the Problems tab, all through the UI:
  - The hell knight note: Select tool, drag over the security room, Properties → Ceiling height 10. The note went.
  - "Solid objects stand in the way …" (run 1): the Cave room style had lined the underground corridor with solid
    rocks, some in front of the doors cut later. I clicked each one and pressed Delete (10 removed). Run 3 said the
    same about "the deco_specimen_tank at (23, 19), the organic growth at (31, 19) and the deco_specimen_tank at (31,
    31) and more", all in the corners of the abandoned lab and in nobody's way. The real blocker was a **solid chair
    the Security room style put right in front of the security room door** (37,17), so the FINAL ACCESS card could not
    be reached. I found it by reading the backup (read-only), then deleted it with Select + Delete; Problems went
    clear (ACC-9, ACC-10).
- **Built:**
  - **Dialogue "FINAL DECISION"** (new speaker THE SOURCE). Line 1 from THE SOURCE. Line 2 only if signal_discovered.
    Line 3 (RADIO OPERATOR, "Hale told you the truth…") only if asked_about_signal, the answer given to the researcher
    in Mission 02. Line 4 with three answers that set ending_destroy, ending_contain or ending_leave. The preview with
    flags off: 2 lines and the 3 choices.
  - **The map's ending** AFTERMATH (1 slide, By itself).
  - **Cutscenes:** Into the deep; Never supposed to find this place (camera, light flicker, sound, caption, **shows
    the hidden boss**, music); The source falls; Ending A — Destroy; Ending B — Contain; Ending C — Leave.
  - **11 events.** E0 start; E1 corridor; E2 signal monitoring; E3 the final terminal read (flag + message); E4 the
    chamber (cutscene); E5 THE SOURCE killed (cutscene, opens the reactor chamber door, message); E6 the control
    platform (the decision); E7 / E8 flag ending_destroy / ending_contain → cutscene + end the map; E9 flag ending_leave
    → opens the exit route + message; E10 the final elevator → Ending C's cutscene (then the Level Exit).
  - **Objectives:** blue key, yellow key, E4, kill THE SOURCE, E6, side: the final terminal.
- **Actual:** problems none, console errors none (run 4, 04:49:26–04:50:02).
- **Result:** tested manually; passed. Backup **`signal-below-08-m03-story.sfm`** (both new missions, the one the
  playtests use). Shots: b08-10b…14, b-cut-*.png, b-ev-*.png.

### T-18 · 05:43 · Mission 02 · Parts 9, 10, 11, 14: playing MISSION 02 on its own, start to exit and on into Mission 03 (`09-m02-playtest.spec.ts`) · build B
- **Action:** Open → Import the backup of 08c → Maps → M02 → the editor's **Play**, then only the player's controls
  (W, arrows, mouse look and shooting with the captured mouse, E, R, number keys for weapons and answers, F5, Esc), as
  in T-6. Routes planned from a read-only look at the map; results read from `play.state` (read-only). Route: elevator
  arrival (pistol) → research corridor → security station (red card, rifle, helmet) → research office (director's
  message, the terminal) → Lab A (journal, shotgun) → Lab B → medical → specimen storage → maintenance corridor
  (ambush) → stairs down to B1 → containment corridor (alarm) → red door → the blue door with only the red card →
  specimen chambers → the researcher (three talks) → audio log → control room (breach report, blue card) → generator
  room (fire demon, the switch) → blue door → stairs down to B2 → tunnel, storage → SPECIMEN 09-B → elevator control →
  the deepest elevator (exit) → the end screen → Next map → on into Mission 03.
- **Runs** (my harness, not the app, unless said):
  - 09#1 (04:55–05:01, stopped): pressed the generator switch from 1.5 cells away (use reaches 1.4); counted a spider
    on B2 as one left on B1; the researcher had walked off when the first talk was tried. Harness fixed.
  - 09#2 (05:02): a syntax error in my spec; no browser ran.
  - 09#3 (05:03–05:11, complete): 51 checks, 46 passed, 5 failed. Real: the generator's message (ACC-14). Harness: the
    revelation's first caption missed; the answer key pressed before the line finished typing (digits are ignored
    until then); the boss bar read after the boss was dead; asked_about_signal never asked for; and the darkness
    check compared two different views (62.5 → 26.7, not a valid measurement). All fixed.
  - **09#4 (05:36–05:44, complete, no deaths):** 53 checks, 50 passed, 3 failed: the generator's message (**ACC-14**,
    real), "Change the darkness" (**ACC-11**, real, now measured on the same view) and the deepest elevator door read
    at 0.11 open while still sliding (harness; the player walked through it to the exit a moment later; the check now
    waits).
- **Results of 09#4** (tested manually by keys and mouse; values from the read-only state):
  - Opening: the arrival cutscene, captions "MISSION 02 — CONTAINMENT" and "FACILITY 09 · RESEARCH LEVEL", the radio's
    lines 1 and 3: **passed**. Line 2 ("only if signal_discovered") was **not** said with the flag off, which is right
    when Mission 02 is played on its own: **passed** (the "on" case is phase C's).
  - Starts with the knife only (the project's start weapons): **passed**.
  - Weapons: pistol, assault rifle (**4** selects it, 3 shots use 30 → 27, **R** reloads 27 → 30), shotgun: **passed**.
    Helmet (armour 0 → 25), armour, health, ammo: **passed**.
  - Keycards (Part 10): the red card shows on the HUD as a red key icon (the HUD shows keys as icons; T-9's empty
    "keys text" was not a bug); it opens the security checkpoint ("Opened with the red key."); **the red (Level 1) card
    does not open the Level 2 door** (it stays at 0; in 09#3 the message was "This door is locked. It needs the blue
    key."); the blue card from the control room opens it ("Opened with the blue key."): **passed**.
  - Stairs (Part 9): walked **down** both staircases, G → B1 (z 0 → −10) and B1 → B2 (z −10 → −20): **passed**.
  - Documents with E: DIRECTOR'S MESSAGE, RESEARCH JOURNAL, PATIENT EXAMINATION REPORT, AUDIO TRANSMISSION, the wall
    terminal CONTAINMENT BREACH REPORT and the console RESEARCH TERMINAL 4: SIGNAL ANALYSIS: **passed**.
  - Events: E1 (sound, music, objective); E3 (terminal → signal_discovered and the revelation's two captions "THE
    SIGNAL IS NOT COMING FROM THE FACILITY." / "THE FACILITY IS TRANSMITTING IT."); E3b (journal →
    read_research_journal, "The last page has been torn out."); E2 (Lab B, "SPECIMEN TANK 3 — BREACHED", the hidden
    spider let out); E4 (three hidden undead appear in the maintenance corridor); E5 (the decontamination door shuts
    behind, alarm music, "ALARM: CONTAINMENT FAILURE ON LEVEL B1. DECONTAMINATION SEALED.", three skitters out); E7
    ("SPECIMEN 09-B — CONTAINMENT FAILED.", alarm music); E8 ("SPECIMEN 09-B TERMINATED. The deepest elevator is
    unlocked.", the door opens); E9 at the exit ("MISSION 02 COMPLETE", the ending cutscene with the radio's "…don't
    let it hear you."): **passed**.
  - **E6, the generator lever:** the lever sounds, the elevator-control door on B2 opens, the darkness setting goes
    0 → 15: **passed**. Its message "POWER RESTORED. ELEVATOR CONTROL ONLINE ON LEVEL B2." is **never shown**; the
    player reads "The switch clicks. Nothing seems to happen." instead: **failed, ACC-14** (seen in 09#3 and 09#4).
  - **"Change the darkness" 0 → 15** at the lever: brightness of the same view 28.6 → 28.8 (shots b09-14 / b09-15),
    no darker: **failed, ACC-11** (T-14's measurement in the research office agrees).
  - Combat: every enemy on the route, **16 of 16** by the end screen, the fire demon guarding the generator room,
    no deaths: **passed**.
  - **Mini-boss SPECIMEN 09-B:** the health bar "SPECIMEN 09-B", 600 health as set in Properties, it fought back
    (player 96 → 47), killed: **passed**.
  - **The researcher ("What they say"):** E → "You shouldn't have come down here.", then **four** answers, the 4th "I
    read your research journal." only because the journal was read, and its own reply ("Then you know. It isn't a
    signal. It's a voice, and it has learned our names."): **passed**. "What happened?" → its reply and the health pack
    (95 → 100): **passed**. "What is the signal?" → its reply and **asked_about_signal** set: **passed**.
  - The end screen: "MAP COMPLETE · M02 CONTAINMENT · ENEMIES 16 / 16 · ITEMS 18 / 22 · TIME 5:29 · **Next map: M03
    THE SOURCE**": **passed**.
  - **Transition to Mission 03 (Part 11):** Next map → "EPISODE COMPLETE · MISSION 02 — CONTAINMENT" → Continue → the
    story sequence **THE DESCENT** (2 slides; it is used only by the ending cutscene's "Go to episode" step, so that
    step's transition played) → the episode card "MISSION 03 — THE SOURCE" → Mission 03 starts on Lower access with
    knife, pistol, shotgun and rifle and the flags **asked_about_signal, read_research_journal, signal_discovered**:
    **passed**. Keys are not carried (expected, T-13).
  - Objectives: after the terminal set signal_discovered, the next one, "Take the RESEARCH KEYCARD — LEVEL 2", came up
    (the objective on the flag, stored in lower case by the backup, was done): **passed**. Compare T-19.
  - Quick save with **F5**: "Game saved. F9 loads it." (ACC-6's fix holds): **passed**.
  - Console errors: none.
- The second test in the file (09b, the objective flag typed in capitals) is T-19.
- **Result:** tested manually; **failed** on ACC-14 and ACC-11 (and ACC-12 in 09b); everything else passed. Results:
  `.agents/acceptance/playtest-m02-run4.json` (09#4), `playtest-m02-run2.json` (09#3), `playtest-m02-flag.json`
  (09b). Shots: b09-*.png, b09b-*.png.

### T-19 · 05:44 · Mission 02 · the objective on SIGNAL_DISCOVERED, typed and played at once (`09-m02-playtest.spec.ts`, second test) · build B
- **Action:** import the backup of 08c → M02 → Game settings → HUD → objective 1's flag box (it shows
  `signal_discovered`: the backup stored it in lower case) → type `SIGNAL_DISCOVERED`, as Part 6 writes it → Done →
  Play → walk to the research office and read RESEARCH TERMINAL 4 with E. Read-only: the stored objective
  (`getLevel`) and `play.state`.
- **Expected:** reading the terminal sets the flag and ticks the objective "Find out where the signal comes from".
- **Actual:** stored as typed, `SIGNAL_DISCOVERED`. In play the flag `signal_discovered` came on and the revelation
  cutscene played, but the objective stayed open (objectives before and after: "Find out where the signal comes from
  · Optional: read the research journal · Optional: take the spare SECURITY KEYCARD — LEVEL 1"). In T-18, where the
  objective came from the backup (lower case), it ticked off.
- **Result:** tested manually; **failed** (ACC-12, MEDIUM), the same in runs 09#3 (05:10) and 09#4 (05:44). Shots: b09b-01-objective-flag.png,
  b09b-02-after-terminal.png. Source: HudTab.tsx ~319 stores the text as typed; hudProbe.ts ~100 compares exactly;
  only story.ts's normObjective (~1014) lower-cases it when a project is opened.

### T-20 · 05:52 · Mission 03 · Parts 9, 10, 14, 7: playing MISSION 03 on its own, start to all three endings (`10-m03-playtest.spec.ts`) · build B
- **Action:** Open → Import the backup of 08c → Maps → M03 → the editor's **Play**, then only the player's controls
  (W, A, D, S, arrows, mouse look and shooting with the captured mouse, E, R, number keys, F5, F9, Esc), as in
  T-18. Route: elevator arrival (pistol) → security corridor (shotgun) → the Level 2 door without a card → storage →
  maintenance (the failed experiment, the blue card) → RESEARCHER'S NOTE → medical preparation → the Level 2 door →
  stairs down to the deep facility → the underground corridor → signal monitoring (the FINAL TERMINAL MESSAGE
  console) → research archive (DIRECTOR'S FINAL JOURNAL) → security room (hell knight, the yellow FINAL ACCESS card,
  minigun, FINAL SECURITY REPORT) → abandoned lab (rifle, SIGNAL RESEARCH RECORD) → generator chamber (abomination) →
  stairs down to the source → final access corridor → the FINAL ACCESS door → preparation room (rocket launcher) →
  the source chamber (cutscene, THE SOURCE) → reactor chamber → control platform → **F5, ending A, F9, ending B, F9,
  ending C** (through the exit route and the final elevator to the Level Exit).
- **Runs** (my harness, not the app, unless said):
  - 10#1 (05:11–05:14, stopped): F1 fine (14 checks passed). The player died to the underground corridor's four
    enemies; my harness's "click the view to capture the mouse" then landed on the death screen's **Restart** button,
    which sits under the crosshair, and the map started again from the beginning (ACC-13). Fixed in the harness: the
    pilot does nothing while dead and never clicks a death or end screen.
  - 10#2 (05:16–05:23, stopped): died 3 times in the underground corridor, came back each time with **F9** (passed),
    got through on the 4th try. At THE SOURCE it fired its 9 rockets and then kept pressing R on the empty launcher
    and died 3 times. Fixed: the pilot changes to a weapon with ammo. Also the minigun check held the button 70 ms,
    shorter than its spin-up; it now holds 1.5 s.
  - 10#3 (05:24–05:27, stopped): quick save before the security room made with 36 health; the hell knight killed the
    player 3 times in a row from there. Fixed: the pilot side-steps while shooting (A and D in turn) and backs off (S)
    from an enemy at arm's length.
  - 10#4 (05:28–05:35, complete, no deaths): 48 checks, 44 passed, 4 marked failed, all 4 my harness reading too
    early or in the wrong window: the reactor chamber door read at 0.16 open while still sliding, and the three
    endings' captions counted from after the answer (each ending's cutscene starts at once). The log had every
    caption at the right time. Fixed.
  - **10#5 (05:45–05:52, complete, no deaths): 48 checks, 48 passed.**
- **Results of 10#5** (tested manually by keys and mouse; values from the read-only state; 10#4 agreed apart from the
  harness marks above):
  - Opening "Into the deep": captions "MISSION 03 — THE SOURCE", "FACILITY 09 · LOWER ACCESS", the radio's static
    line; starts on F1 at the elevator with the knife only: **passed**.
  - Weapons: pistol, shotgun, minigun (**5** selects it; held 1.5 s it fired 20 rounds, 120 → 100), assault rifle,
    rocket launcher, each picked up where it was placed: **passed**. The rockets were used on THE SOURCE.
  - Keycards: the Level 2 door stays shut with no card ("This door is locked. It needs the blue key."); the blue card
    shows on the HUD and opens it ("Opened with the blue key."); the yellow FINAL ACCESS card shows and opens the
    FINAL ACCESS door ("Opened with the yellow key."): **passed**.
  - Stairs: walked down F1 → F2 (z 0 → −10) and F2 → F3 (z −10 → −20): **passed**.
  - Documents with E: RESEARCHER'S NOTE, DIRECTOR'S FINAL JOURNAL, FINAL SECURITY REPORT, SIGNAL RESEARCH RECORD and
    the console FINAL TERMINAL MESSAGE: **passed**.
  - Events: E1 (music, objective), E2 ("THE SIGNAL IS EVERYWHERE NOW." with a sound), E3 (final_terminal_read, "The
    screen keeps repeating it."), E4 (the cutscene "YOU WERE NEVER SUPPOSED TO FIND THIS PLACE.", THE SOURCE shown,
    boss music): **passed**.
  - Combat: every enemy on the route, **16 of 16** by the end screen (skitters, the failed experiment, spiders, a
    zombie patient, the possessed scientist, the hell knight, the abomination, a fire demon): **passed**. It was hard
    for my pilot standing still: the underground corridor (four enemies at a doorway) and the hell knight killed it
    in 10#2 and 10#3; side-stepping, it ended every fight before THE SOURCE in 10#5 with 85 health or more. A balance note on my build, not an
    app bug.
  - **Final boss THE SOURCE:** the health bar with its name, 1500 health as set in Properties, it fights back (the
    player went 100 → 69 in about 20 s, and it killed the pilot 3 times in 10#2), killed with the 9 rockets and then
    the minigun: **passed**.
  - **Event 5** (THE SOURCE defeated): the caption "THE SOURCE — SILENCED.", the message "The way to the reactor
    chamber is open.", the reactor chamber door opens (1.0): **passed**.
  - **FINAL DECISION** on the control platform: THE SOURCE's line, the radio's line, the three choices "DESTROY THE
    SOURCE (overload the facility)", "CONTAIN THE SOURCE (seal the chamber)", "LEAVE IT ALONE (escape)": **passed**.
    The two "only if" lines (signal_discovered, asked_about_signal) were left out with the flags off: **passed** (the
    "on" case is phase C's).
  - **Three endings** (F5 before the choice; F9 on the end screen goes back to try the next one: **passed** twice):
    - A, destroy: ending_destroy set, the cutscene captions "OVERLOAD SEQUENCE INITIATED." and "CONNECTION
      TERMINATED.", the AFTERMATH slide, "YOU FINISHED THE GAME!" with 16 / 16 enemies, 24 / 32 items, 5:29.
    - B, contain: "CHAMBER SEALED." and "FACILITY 09 — STATUS: SILENT.", AFTERMATH, the end screen.
    - C, leave: "Get to the final elevator. Don't look back.", the exit route opens, walked to the final elevator:
      "YOU ESCAPED." and "OTHER SIGNALS DETECTED.", then the Level Exit, AFTERMATH, the end screen.
    All three: **passed**. Played on its own, Mission 03 is the last map: the end screen says "YOU FINISHED THE
    GAME!" and offers "Play from the start", "Play this map again" and "Back to the editor" (no next map).
  - Limitation of my build (not the app): all three endings show the same closing story AFTERMATH, the map's ending.
    A cutscene can play a story sequence of its own ("Play a story sequence" step, verified by reading source,
    src/project/story.ts ~691), so per-ending slides were possible; I did not build them.
  - Console errors: none.
- **Result:** tested manually; **passed** (10#5: 48 of 48). New bug: **ACC-13** (LOW, the death screen's Restart
  button under the crosshair). Results: `.agents/acceptance/playtest-m03-run5.json` (10#5, also
  `playtest-m03.json`), `playtest-m03-run4.json` (10#4). Shots: b10-*.png (from 10#5).


## Usability notes (phase B)

Logged as bugs: ACC-9 (the wrong objects named), ACC-10 (style furniture in front of a new door), ACC-11 ("Change
the darkness"), ACC-12 (the objective flag in capitals), ACC-13 (Restart under the crosshair on the death screen),
ACC-14 (a switch's event message replaced by "Nothing seems to happen"). Smaller things, not logged as bugs:

- **The map opens zoomed so that the last rows sit under the zoom bar** on a 48 × 48 map at 1600 × 940; a drag ending
  there lands on the bar. "Show the whole map" then Zoom out shows it all (T-12).
- **Select tool:** a drag that starts on a thing moves the thing; to select a room for Properties → Ceiling height the
  drag must start on an empty cell (T-17). Reasonable, but nothing says so.
- **Room height** on the Room tool (Optional) made the 24-step boss arena in one drag. The Problems tab's info note
  "X is N steps tall, but its room is only M steps high" pointed straight at the one room to raise. Good.
- **"What they say" (STY-44)** made the researcher's talk quick: lines, three answers, a reply each, "Play it". An
  answer cannot be "only if" a flag there; that needs the full editor, and afterwards the simple panel only says
  "This conversation branches (made in the full editor)". Fine for this test; a maker may expect to keep using the
  simple panel.
- **Library bosses** show the Boss switch as "Always": clear.
- **Story tab, per map (STY-43):** the map picker and "Story for: M02 CONTAINMENT (THE SIGNAL BELOW › MISSION 02 —
  CONTAINMENT › map 1 of 1)" made it plain which map's events were being edited; Mission 02's objective list
  started empty while Mission 01 kept its 7.
- **Event actions on another floor:** picking a door on the floor below (E6's elevator-control door) worked by
  switching floors while the pick banner was up ("You can switch floors first.").
- **Keys do not carry between maps** (the campaign carries health, armour, weapons, ammo and flags: `PlayerCarry` in
  runtime/game.ts has no keys; verified by reading source). Part 6 says "keep Level 1 if supported": not supported, so
  Mission 02 has its own spare Level 1 card.
- **Trying every ending:** F5 before the choice, then **F9 on the end screen** goes straight back to the choice
  (T-20). Quick and clear; nothing on the end screen says F9 works there.
- **A switch that works through an event:** the lever in M02's generator room opens the door on B2 through its
  event (E6), so the switch itself has no door link; that is what triggers ACC-14. A maker would not guess that the
  event and the switch's own door links are told apart in play.
