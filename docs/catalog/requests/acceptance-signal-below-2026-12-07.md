# Acceptance test: "THE SIGNAL BELOW" (owner request, 2026-12-07)

The owner reported that campaign missions weren't linking together when they tested. They asked for this full acceptance test and said to **"record and fix any and all bugs and issues it may find."** Their brief is condensed below. Every requirement and every quoted text is kept.

They want it kept as a **permanent acceptance-test project**, replayed after every big update.

## Ground rules
- Act as an independent game developer, level designer, narrative designer, QA tester and usability tester.
- **Build the campaign through the visible app:** mouse and keyboard on menus, panels, buttons, the asset browser, the level editor, the Story section and Export.
  - Browser automation that clicks and types in the visible UI counts.
  - Building it by injecting project data, editing files or calling hidden APIs (`window.sfm` creation calls) does **not** count.
- Source, the console, project data and read-only API calls may be used for **diagnosis and verification** only.
- If a feature can't be set up through the UI, record that failure. Don't work around it and call it a success.
- If cursor or keyboard control isn't available, say so; never pretend.
- Mark each result as one of:
  - tested manually;
  - tested automatically;
  - verified by reading source;
  - not tested;
  - failed;
  - blocked.

  A function in the source, a button in the UI, a build that passes, or a working editor preview is not proof.
- **Testing loop:** act → observe → compare → record → investigate → fix (when authorised and practical) → repeat → test for regressions → update the log. Don't move past a critical failure without recording it, and prioritise blockers.
- Never erase evidence. Record the original failure, then the fix and the retest.

## Part 1: what it must exercise
1. A new project.
2. A campaign.
3. Three separate missions (episodes).
4. Several floors in levels.
5. Connected rooms and corridors.
6. Stairs and vertical travel.
7. Wall, floor and ceiling assets.
8. The built-in sprite and texture library.
9. Decorations.
10. Several enemy types.
11. Several weapons.
12. Health, armour and ammo.
13. Keycards and locked doors.
14. Switches, generators and interactive objects.
15. Dialogue.
16. Branching choices.
17. Cutscenes.
18. Scripted triggers.
19. Primary and secondary objectives.
20. Signs and environmental storytelling.
21. Notes, journals and terminals.
22. Boss encounters.
23. Episode transitions.
24. Saving and reopening.
25. A standalone HTML export.
26. Testing the export on its own.
27. Recording every success, failure, bug and limitation.

Use only assets that exist; inspect the library and record substitutions.

## Part 2: the concept
- **THE SIGNAL BELOW.** First-person survival horror and retro FPS: an abandoned research facility with industrial horror, biological experiments, underground labs and supernatural contamination.
- **Gameplay:** exploration, combat, resource management, environmental storytelling and scripted cinematic sequences.
- **Premise:** Research Facility 09 has gone silent. The transmission: "Emergency transmission... This is Research Facility 09. Containment has failed. Something is coming through the lower levels. If anyone can hear this, do not follow the signal. Do not—" (it cuts out). The facility was experimenting with an unknown signal that affects living things, electronics and perception, and it went catastrophically wrong.
- **Telling the story:** use a cohesive story across the three missions:
  - environmental storytelling, signs, notes and journals, terminals;
  - audio transmissions, NPC dialogue where available, cutscenes;
  - scripted encounters and bosses;
  - locked areas, keycards, hidden rooms and optional discoveries;
  - mission transitions.

  Reveal it gradually, and don't rely only on documents.

## Part 3: inspect the asset library first
Make an **asset inventory** with: name, category, exists?, usable?, which mission, substitute needed? Cover:
- **Weapons:** knife, pistol, shotgun, assault rifle, minigun, rocket launcher, and other firearms and melee.
- **Enemies:** zombies, soldiers, demons, spiders or skitters, mutants, others, bosses.
- **Environment:**
  - walls: research facility, concrete, industrial;
  - floors: metal, concrete;
  - ceilings: panels, industrial;
  - doors and security doors, stairs, elevators, windows, glass;
  - vents, pipes, machinery.
- **Decorations:**
  - desks, chairs, medical beds, computers, monitors;
  - cabinets, storage containers, shelves, carts;
  - lab and medical equipment;
  - barrels, crates, electrical equipment;
  - warning signs, lights, emergency lights, cables, debris.
- **Pickups:**
  - health packs and small health, armour;
  - pistol, shotgun, rifle and heavy ammo;
  - batteries if supported;
  - weapons, keys and keycards.
- **Story assets:** notes, journals, terminals, computers, signs, audio logs, interactive objects.
- **Audio:** facility ambience, machinery, alarms, doors, weapons, enemies, horror ambience, music, radio transmissions.

Keep one visual style that gets more disturbing nearer the source. Don't hunt endlessly; use the best available.

## Part 4: the campaign structure
- **The campaign:** THE SIGNAL BELOW, with exactly three missions:
  1. MISSION 01 — THE ARRIVAL
  2. MISSION 02 — CONTAINMENT
  3. MISSION 03 — THE SOURCE
- **Each mission has its own:**
  - level setup, environment, enemies, weapons and pickups;
  - objectives, documents, dialogue, cutscenes and triggers;
  - keycards and locked doors;
  - completion conditions, ending and episode settings.
- Don't configure everything globally; share only what is meant to be campaign-wide. Check that editing one mission doesn't change another.

## Part 5: MISSION 01, THE ARRIVAL
The reception and administration building. The player enters through the damaged main entrance. It's dark, partly powered and apparently abandoned. The player must find a security keycard to reach the lower research levels.

**Floor 1 (reception and administration):**
1. exterior entrance
2. main reception
3. security checkpoint
4. security office
5. employee corridor
6. administration offices
7. medical room
8. storage room
9. maintenance room
10. elevator lobby
11. stairwell

Make it understandable, with no traps and visual landmarks. Use several floor and ceiling variations.

**Floor 2 (restricted administration):**
1. upper security office
2. observation room
3. employee break room
4. records room
5. communications room
6. restricted hallway
7. stairwell landing
8. locked research access door

Connect the floors with real stairs or the supported vertical system, and check the player can walk between them.

**Enemies:**
- a few zombies;
- at least one more threatening type;
- one scripted ambush;
- one optional hidden encounter.

Place them deliberately, not in every room.

**Weapons:** a starting knife or melee weapon, a pistol, a shotgun and extra ammo. Place them logically, for example the pistol in the security office, the shotgun in a locked storage room or locker, and ammo in storage. Test that each can be picked up and used.

**Keycard:**
- SECURITY KEYCARD — LEVEL 1, in the security office or similar.
- At least two locked doors: one needs Level 1, the other is an optional locked room.
- Check that:
  - the door won't open without the card;
  - the card can be collected and registers;
  - the right door accepts it and unlocks on use;
  - the door behaves correctly afterwards.
- If there's a setting for whether the card is kept or used up, record the choice.

**Documents:**
1. RECEPTIONIST NOTE: "Nobody told us what was happening downstairs. They told us to keep the lobby open and send everyone home. Then the alarms started. I saw something moving behind the glass in the elevator shaft."
2. SECURITY INCIDENT REPORT: "Security personnel responded to an unauthorized containment access event. All lower-level doors have been placed under restricted access. Level 1 security authorization is now required."
3. MISSING PERSONS REPORT: "Several employees have failed to report for scheduled shifts. Communications with the lower research departments remain unavailable."
4. PERSONAL JOURNAL: "The signal is getting louder. I can hear it even when the monitors are switched off. Something is answering from below."

**Signs** (real signs, or record the limitation):
- RESEARCH FACILITY 09
- RESTRICTED ACCESS
- AUTHORIZED PERSONNEL ONLY
- SECURITY OFFICE
- MEDICAL
- STORAGE
- MAINTENANCE
- EMERGENCY EXIT
- LOWER LEVEL ACCESS

**Opening cutscene:**
1. Fade in.
2. Show the facility name.
3. Play the emergency transmission.
4. Show subtitles.
5. Show the mission title.
6. Fade into play.

Establish the entrance with the camera if supported. Never claim a camera works unless it plays.

**Radio dialogue:**
- RADIO OPERATOR: "Are you inside the facility?"
- A: "I'm at the main entrance."
- B: "Something is moving in here."
- C: "Who are you?"

Give each a valid response. Make one response depend on having the security keycard, if conditions are supported. Check every choice.

**Events:**
1. Entering reception: ambient audio, show the objective, the opening radio message.
2. Entering the security office: a sound, reveal the keycard, update the objective.
3. Collecting the keycard: a notice, update the objective, enable the restricted door.
4. Entering the restricted corridor: an alarm, an enemy ambush, an audio cue.
5. Reaching the elevator: the completion message, the ending sequence, the transition to Mission 02.

**Ending:** the lower elevator opens. A damaged monitor shows "CONTAINMENT STATUS: CRITICAL", the screen flickers, something moves behind the elevator doors, then the transition to Mission 02.

## Part 6: MISSION 02, CONTAINMENT
The lower research and containment levels, more damaged, with emergency lights, more and more dangerous creatures, and the signal experiments revealed.

**Floor 1 (research labs):**
1. elevator arrival
2. main research corridor
3. Lab A
4. Lab B
5. medical examination room
6. specimen storage
7. research office
8. security station
9. maintenance corridor
10. stairwell

**Floor 2 (containment):**
1. containment corridor
2. specimen chambers
3. observation room
4. control room
5. decontamination room
6. medical storage
7. generator room
8. security checkpoint
9. restricted stairwell

**Floor 3 (lower maintenance):**
1. electrical room
2. generator chamber
3. underground service tunnel
4. storage
5. elevator control
6. restricted access corridor

Use real stairs or lifts, and make every required area reachable.

**Keycard:**
- RESEARCH KEYCARD — LEVEL 2 for at least one important door.
- Keep Level 1 from Mission 01 if carryover is supported.
- Test the cards separately: Level 1 must not open a Level 2 door unless set to.

**Enemies:**
- zombies;
- skitters or spiders;
- demons or stronger creatures;
- one stronger encounter;
- one scripted ambush;
- a boss or mini-boss.

Examples: a zombie in a lab, skitters from a containment chamber, an ambush in the maintenance corridor, a strong creature guarding the generator room. Test that each spawns, moves, attacks, takes damage and dies.

**Weapons and pickups:**
- pistol and shotgun ammo;
- an assault rifle (or the nearest, recorded) and its ammo;
- health, armour and other supplies.

Balance them.

**Documents:**
1. RESEARCH JOURNAL: "The signal was first detected beneath the facility. It appears to be transmitting from somewhere that does not exist on our geological scans."
2. PATIENT EXAMINATION REPORT: "Subject demonstrates abnormal neurological activity. Subject repeatedly describes hearing voices from below the containment level."
3. CONTAINMENT BREACH REPORT: "Containment procedures failed. Multiple specimens have escaped. All personnel are instructed to avoid the lower service corridors."
4. AUDIO TRANSMISSION: "We thought it was a recording. It isn't. It knows when we're listening."
5. DIRECTOR'S MESSAGE: "All research personnel are to cease communication with external authorities. The project cannot be allowed to become public."

**Signs:**
- BIOLOGICAL RESEARCH
- SPECIMEN STORAGE
- CONTAINMENT
- AUTHORIZED PERSONNEL ONLY
- DECONTAMINATION
- GENERATOR ROOM
- DANGER — BIOHAZARD
- EMERGENCY LOCKDOWN
- LEVEL 2 ACCESS REQUIRED

**Cutscene:** after the research terminal is used, reveal that the signal comes from beneath the facility. Use text or dialogue, audio, transitions and a final warning: "THE SIGNAL IS NOT COMING FROM THE FACILITY." / "THE FACILITY IS TRANSMITTING IT."

**Dialogue** with a surviving researcher or radio operator:
- RESEARCHER: "You shouldn't have come down here."
- A: "What happened?"
- B: "Where is everyone?"
- C: "What is the signal?"

Each choice gets an answer. If the player has the Research Journal, one answer acknowledges it, if conditions are supported.

**Events:**
1. Research corridor: an alarm, the objective, environment audio.
2. Lab: a cutscene or message, reveal evidence, update the objective.
3. Research terminal: show the terminal text, a cutscene, and set the campaign variable SIGNAL_DISCOVERED = true.
4. Containment: an ambush, close or lock the entrance if supported, alarm audio.
5. Generator power restored: change the lighting if supported, activate the elevator, update the objective, unlock the next area.
6. Boss or mini-boss defeated: a defeat sequence, unlock the lower elevator, update progress.

**Ending:** the deepest elevator opens, the lights below flicker in sequence, and the radio says "You found it. Now whatever you do, don't let it hear you." Then the transition to Mission 03.

## Part 7: MISSION 03, THE SOURCE
The lowest levels, distorted and unnatural. The facility was built around something underground, and the signal is audible everywhere. The player finds the source and decides what to do.

**Floor 1 (lower access):**
1. elevator arrival
2. security corridor
3. storage
4. maintenance room
5. medical preparation room
6. stairwell
7. restricted access door

**Floor 2 (the deep facility):**
1. underground corridor
2. abandoned lab
3. research archive
4. signal monitoring room
5. generator chamber
6. security room
7. stairwell or vertical link

**Floor 3 (the source):**
1. final access corridor
2. preparation room
3. ritual or reactor chamber
4. boss arena
5. control platform
6. exit route
7. final elevator or escape

Make it physically navigable and memorable.

**Enemies:** the strongest types available:
- zombies or mutants;
- skitters;
- demons or supernatural creatures;
- stronger enemies;
- a final boss that feels different from earlier fights (or the strongest substitute, recorded).

**Weapons and pickups:**
- the rest of the arsenal (knife, pistol, shotgun, assault rifle, minigun, rocket launcher); only weapons that work;
- health, armour, ammo, weapon pickups and specials.

Balance the boss around them.

**Documents:**
1. DIRECTOR'S FINAL JOURNAL: "We did not discover the signal. We opened a door and something answered."
2. SIGNAL RESEARCH RECORD: "The transmission is not electromagnetic in the conventional sense. It appears to affect organic matter, electronic systems, and human consciousness simultaneously."
3. FINAL SECURITY REPORT: "All remaining personnel have been ordered to evacuate. No evacuation team has returned."
4. RESEARCHER'S NOTE: "If you can hear it, it can hear you."
5. FINAL TERMINAL MESSAGE: "FACILITY 09 IS NO LONGER UNDER HUMAN CONTROL."

**Signs:**
- LOWER ACCESS
- DO NOT PROCEED
- SIGNAL CHAMBER
- EMERGENCY POWER
- FINAL CONTAINMENT
- FACILITY STATUS: UNKNOWN
- EVACUATION ROUTE
- WARNING: SIGNAL EXPOSURE

**Cutscene before the boss:** the player enters the source chamber, the signal intensifies, "YOU WERE NEVER SUPPOSED TO FIND THIS PLACE." shows, with audio, camera and lighting. Then the boss fight starts.

**Boss tests:** spawning, health, attacks, player damage, death, the defeat trigger and the ending cutscene. If there's no boss setting, use the closest and record it.

**Final choice** after the boss, if supported:
- A — DESTROY THE SOURCE (overload the facility)
- B — CONTAIN THE SOURCE (seal the chamber)
- C — LEAVE IT ALONE (escape)

Each leads to a different ending if branching endings are supported; otherwise record the exact limitation.

**Ending:** the strongest cinematic possible, for example "CONNECTION TERMINATED." / "FACILITY 09 — STATUS: SILENT." / "OTHER SIGNALS DETECTED." The campaign ends properly.

## Part 8: level quality
Real levels, not empty rooms.
- **Room variety:**
  - different sizes, corridors, intersections, dead ends;
  - locked and secret rooms;
  - storage, offices, labs, medical and security rooms, maintenance;
  - stairwells, lift areas, boss arenas.
- **Floors:** every mission has at least two physically connected floors, and at least one has three. Check:
  - stairs can be climbed and floor changes work;
  - there's no falling through;
  - doors lead to the right places;
  - ceilings and floors line up;
  - there are no unreachable rooms and no traps.
- **Decorations** have meaning (beds in medical rooms, desks and computers in offices, shelves and crates in storage, lab gear, machinery in generator rooms, warnings near hazards, security gear at checkpoints, debris in damaged corridors), but don't fill every space with props.
- **Lighting:** dark corridors, emergency lights, flicker if supported, brighter safe rooms, distinct boss arenas and contrast between floors. Never so dark that you can't navigate.

## Part 9: checking weapons, enemies and pickups
- **Each weapon:** pickup, inventory, equip, fire, the right ammo used, damage, reload, switching, behaviour, and carryover by the rules. Several weapons per mission.
- **Each enemy:** spawn, move, detect, attack, take damage, die, drops, and behaviour after reload or a level change.
- **Pickups:** health, armour, ammo, weapons, keycards and supplies update the right stats.

Being placeable is not proof that something works.

## Part 10: keycards, doors and access (critical)
At least Level 1 Security, Level 2 Research and Final Access (if supported), and several locked doors.

**The sequence:**
1. Approach without the card.
2. Try the door.
3. It's denied.
4. Find the card.
5. Collect it.
6. Return.
7. Use the door.
8. It unlocks.
9. Enter.
10. The door stays in the right state.

**Also:** the wrong card, the right card, no card, locked doors after loading a save, carryover between missions, and whether the card is used up or kept. Use the real keycard and access-level settings, not stand-in collectibles; if a workaround is needed, report it.

## Part 11: story and campaign progression
- **Each mission's own content:** dialogue, cutscenes, triggers, objectives, documents, variables and endings.
- **A campaign-wide variable that persists:** SIGNAL_DISCOVERED = true.
- **An earlier decision or discovery** that changes later content, if supported.

**The transition test** has to happen during play, not by opening Mission 2 in the editor:
1. Complete Mission 1, and Mission 2 loads, automatically or through the set choice.
2. Complete Mission 2, and Mission 3 loads.
3. Check that each time:
   - the right level, enemies, dialogue, cutscene and objectives start;
   - campaign variables persist;
   - episode variables reset or persist as configured;
   - inventory carries over by the rules.

## Part 12: save and load
**Save at:**
1. a new project;
2. the campaign;
3. the end of each mission (1, 2 and 3);
4. project save, close and reopen;
5. editing after reopening;
6. progress after reopening.

**Check that all of these survive:**
- the campaign and episodes;
- story, dialogue links, cutscenes and triggers;
- doors and keycards;
- enemy and weapon placements;
- objectives and documents;
- asset references.

Check for missing assets, broken references and corrupted data.

## Part 13: usability
Record how easy each of these is:
- a campaign, episodes, switching between them, and whether episode settings are obvious;
- floors, rooms, placing assets and finding sprites;
- doors, keycards, weapons, enemies and pickups;
- objectives, dialogue, choices, cutscenes, triggers and connecting events;
- saving, testing and exporting.

Record every UI problem:
- confusing labels, missing controls, unclear settings, needless steps;
- hard asset discovery, room placement or vertical building;
- broken drag and drop, inconsistent selection, misleading previews;
- missing confirmations, poor feedback;
- anything that needs programming;
- anything that would confuse a beginner.

Add recommendations. Don't change the app to hide a usability problem during the test.

## Part 14: playtesting
Play with the real player controls:
- movement, turning, shooting, reloading, switching;
- weapon pickups, combat, health, armour and ammo;
- doors, keycards, stairs, lifts and floors;
- objectives, dialogue and choices, cutscenes, triggers, documents and terminals;
- transitions, the boss and the ending.

Play from start to end. If it can't be finished, say exactly where and why. Never skip a broken part and call it done.

## Part 15: the standalone export (mandatory)
1. Save.
2. Check that all three missions exist.
3. Check that the assets are included.
4. Export through the real Export UI as standalone HTML to the owner's Downloads folder, named **THE_SIGNAL_BELOW_TEST_CAMPAIGN.html**.

If it produces a folder, keep its structure and record it. Never rename a broken export or hand-make a substitute.

**Check the export, with the editor closed:**
- it launches and the menu works;
- Mission 1 starts and the opening cutscene plays;
- dialogue and choices work;
- keycards and locked doors work;
- weapons, pickups and enemies work;
- objectives, documents and triggers work;
- Mission 1 → 2 → 3 transitions work;
- the boss and the ending work.

If the export fails, investigate and fix the real export problem.

## Part 16: the bug log (kept as you go)
**Each entry:**
- id, time and mission;
- feature and exact action;
- expected and actual behaviour;
- repro steps;
- severity;
- screenshot or recording;
- console error;
- likely cause;
- whether it's fixed, and the retest.

**Severity:**
- **CRITICAL:** blocks creating, saving, exporting, starting or completing a mission.
- **HIGH:** major features broken (dialogue, triggers, cutscenes, doors, keycards, transitions).
- **MEDIUM:** inconsistent, or needs confusing workarounds.
- **LOW:** minor visual or layout issues.
- **USABILITY:** works, but is hard or confusing.

## Part 18: final report
- **A. Campaign summary, using real counts:**
  - missions, levels, floors, rooms;
  - enemies, weapons, pickups, keycards, locked doors;
  - documents, dialogue trees and choices, cutscenes, triggers, objectives, endings.
- **B. Asset inventory:** weapons, enemies, textures, sprites, decorations, story assets and audio used, plus what was unavailable and the substitutions.
- **C. Feature results:** TESTED AND PASSED / IMPLEMENTED BUT NOT VERIFIED / FAILED / NOT AVAILABLE / BLOCKED.
- **D. Bugs:** by severity, plus usability, with fixed and remaining.
- **E. Playtest:** playable start to end? If not, the exact point of failure.
- **F. Export:** did it succeed, where is the file, did it launch on its own, and what worked or failed.
- **G. Beginner usability:** what was easy, hard, confusing or impossible, plus recommendations.
- **H. Deliverables:**
  1. the saved project;
  2. the export in Downloads;
  3. the inventory;
  4. the bug report;
  5. the test log;
  6. screenshots;
  7. the final checklist.

  Give real file paths only.

It is complete only when the whole three-mission workflow has been attempted, the playable campaign tested, the export attempted, and an honest report written. Don't stop after Mission 1, after the editor content, or after the export.
