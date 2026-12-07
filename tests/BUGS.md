# Gauntlet bug list

The lead keeps this list. Builders report to the lead and critics confirm; nobody closes their own bug.
Every bug here was proven by a hunter with a failing test, a script reproduction or an exact code trace,
against the frozen copy of the last pushed version (git 495a748) unless the row says otherwise.
The hunters' original reproductions are kept in the review copy (SFM-REVIEW) as `review-*` specs.

Severity: CRITICAL (crash, freeze, data loss, softlock, security) · HIGH (feature broken) ·
MEDIUM (wrong, with a workaround) · LOW (polish). See tests/BAR.md.

Status: open · with builder · fixed, awaiting critic · critic approved · reopened · not a bug · blocked.

## Round 1 (2026-12-06): 11 hunters, 142 distinct bugs (duplicates between hunters merged)

### TDY: today's changes (max ammo box, aiming on by default, arrow-key look, the asset tracker)

| id | sev | bug | status | test |
|---|---|---|---|---|
| TDY-1 | MEDIUM | unit suite red: the objects list in things.test.ts lacked the max ammo box | fixed, awaiting critic | src/project/things.test.ts |
| TDY-2 | MEDIUM | `simulate({ pitch })` left the view tilting after it returned | fixed, awaiting critic | aim-inputs.spec.ts |
| TDY-3 | MEDIUM | letting go of a controller trigger lowered the weapon while Q was held (same for touch) | fixed, awaiting critic | aim-inputs.spec.ts |
| TDY-4 | MEDIUM | tracker crashed or corrupted entries on malformed claims, broken PNGs, a bad passes.json | fixed, awaiting critic | scratch run (tracker) |
| TDY-5 | LOW | a claim without a category marked same-named entries in every category | fixed, awaiting critic | scratch run (tracker) |
| TDY-6 | LOW | tracker scored creatures, props and weapons with missing pictures as "in game" | fixed, awaiting critic | scratch run (tracker) |
| TDY-7 | LOW | map scripting docs lacked the max ammo box; stale comment; a test clicked the default; Aiming tab hidden in "Just the basics" | fixed, awaiting critic | features09.spec.ts |
| TDY-8 | MEDIUM | my aiming change: an old project saved before aiming existed now opens with aiming on ("hold"); BAR 4 says old projects keep their choice (saving critic) | fixed, awaiting critic | aiming.test.ts, rules.test.ts |

### WPN: weapons, combat and pickups

| id | sev | bug | status | test |
|---|---|---|---|---|
| WPN-1 | CRITICAL | crash: aiming with a weapon that cannot aim (after quick load, switching, restart) throws every frame | critic approved | gauntlet-combat.spec.ts |
| WPN-2 | HIGH | automatic weapons fire 7-17% slower than their shots-per-second setting | critic approved | gauntlet-combat.spec.ts |
| WPN-3 | HIGH | hopping on lava, acid or slime never hurts | critic approved | gauntlet-combat.spec.ts |
| WPN-4 | MEDIUM | a bow shoots by itself after a restart or respawn mid-draw | critic approved | gauntlet-combat.spec.ts |
| WPN-5 | HIGH | shots and stabs hit enemies on the floor above, through the ceiling | critic approved | gauntlet-combat.spec.ts |
| WPN-6 | HIGH | plasma, arrows, bolts and rockets fly over short enemies (Skitter, Hellhound) | critic approved | gauntlet-combat.spec.ts |
| WPN-7 | LOW | a lit barrel never explodes after a quick load | critic approved | gauntlet-world.spec.ts |
| WPN-8 | MEDIUM | quick load refills a used health station (same as WLD-5) | critic approved | gauntlet-world.spec.ts |
| WPN-9 | LOW | picking up an owned weapon reports the full ammo amount, not what was added | critic approved | gauntlet-combat.spec.ts |
| WPN-10 | MEDIUM | a rocket with range over ~104 vanishes without exploding | critic approved | gauntlet-combat.spec.ts |
| WPN-11 | MEDIUM | online guests' flying shots ignore their damage boost; a forged rocket event can crash the host | critic approved | gauntlet-combat.spec.ts |
| WPN-12 | LOW | `play.give`/`setReserve` cap ammo below the backpack maximum | critic approved | gauntlet-combat.spec.ts |
| WPN-13 | LOW | flying shots set to 0 damage still do 1 | critic approved | gauntlet-combat.spec.ts |
| WPN-14 | HIGH | regression from the WPN-6 fix: plasma, arrows and bolts hit enemies upstairs through a 1-step floor (combat critic) | critic approved | gauntlet-combat.spec.ts |
| WPN-15 | MEDIUM | switching weapons skips the wait: shotgun, switch away and back, the next shot comes after 0.37 s instead of 0.95 s (old) | critic approved | gauntlet-combat.spec.ts |
| WPN-16 | LOW | single-round weapons fire slower than their set rate because the reload is added after the shot wait (rocket 0.5/s, crossbow 0.375/s vs 1) (old) | critic approved (critic 5 rcw) | gauntlet-combat.spec.ts |
| WPN-17 | LOW | spare-ammo list now shows thrown-weapon ammo kinds (darts, rocks…) the player has no weapon for; gameplay.spec "ammunition runs out" fails | fixed, awaiting critic | gameplay.spec.ts |
| WPN-18 | MEDIUM | aiming 12 library weapons hides the target (96–100% of crosshair covered): opaque red-dot lens (military/bullpup/tactical/suppressed rifle, military SMG, auto grenade launcher), scope back with no scope view (scifi sniper, coil rifle), hand over crosshair (throwing rock/star/darts, blowgun) | open | critic5-rcw shots aim-covers-*.png |
| WPN-19 | LOW | fast single-round weapons fire ~9% slower than their "≈ X/s" label (two extra ticks per shot) | open | critic5-rcw-heldout HO7 |
| WPN-20 | LOW | frying pan and spear melee hits land one frame early | open | critic5-rcw |
| WPN-21 | LOW | slingshot stones never leave a pick-up while thrown rocks do (same Rocks ammo) | open | critic5-rcw |
| WPN-22 | LOW | some library weapons are far weaker than their base (blowgun 0.19× hand crossbow, flare pistol 0.3× grenade launcher, gravity gun/soul staff/relic 0.33–0.39× plasma rifle) | open | critic5-rcw |
| WPN-23 | LOW | held picture covers the crosshair when not aiming: repeating crossbow 99%, hunting crossbow 87%, energy pistol 80% | open | critic5-rcw shot held-covers-repeater.png |

### WLD: movement, lifts, doors, water, map flow

| id | sev | bug | status | test |
|---|---|---|---|---|
| WLD-1 | CRITICAL | softlock: standing at a lift's edge lifts the player part-way and leaves them stuck in the air | critic approved | gauntlet-world.spec.ts |
| WLD-2 | CRITICAL | softlock: riding a lift near its edge carries the player into a wall upstairs | critic approved | gauntlet-world.spec.ts |
| WLD-3 | CRITICAL | softlock: a teleporter onto a raised lift puts the player inside the platform | critic approved | gauntlet-world.spec.ts |
| WLD-4 | CRITICAL | softlock: a lift to the floor above cannot be called from the floor above | critic approved | gauntlet-world.spec.ts |
| WLD-5 | MEDIUM | quick load resets the flashlight battery, the breath under water and health stations | critic approved | gauntlet-world.spec.ts |
| WLD-6 | CRITICAL | story flags are lost between campaign episodes (can softlock flag-gated maps) | critic approved | gauntlet-world.spec.ts |
| WLD-7 | CRITICAL | Continue in exported games loses flags, weapons, ammo and health | critic approved | gauntlet-world.spec.ts |
| WLD-8 | LOW | a taken artifact counts as an item found but not in the item total ("2 / 1") | critic approved | gauntlet-world.spec.ts |
| WLD-9 | LOW | a battery that can never be taken counts in the item total | critic approved | gauntlet-world.spec.ts |
| WLD-10 | LOW | kills by lava (or by barrels and bursts) are counted wrongly in the score | critic approved | gauntlet-world.spec.ts |
| WLD-11 | HIGH | a lift held up by a switch stays down for good after something turns it back (found real by the builder) | critic approved | lifts.test.ts, gauntlet-world.spec.ts |
| WLD-12 | HIGH | exit and teleporter pads on a lift stop working once it moves (found real by the builder) | critic approved | gauntlet-world.spec.ts |
| WLD-13 | LOW | hurting floors under a lift hurt enemies standing on it (found real by the builder) | critic approved | gauntlet-world.spec.ts |
| WLD-14 | MEDIUM | regression from the WLD-1 fix: a creature wider than half a cell (boss, T-rex, crocodile…) at a lift's edge stops the lift and is left floating (world critic) | critic approved | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-15 | LOW | a switch-held lift with wait 0 and a rider under a low ceiling bobs up and down nonstop (world critic) | critic approved | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-16 | LOW | loading a quick save made under water plays the jump-in splash; water state is empty until the next frame (world critic) | critic approved | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-17 | LOW | on a lift several cells wide the inward pull shoves the player off the seam between its cells (world critic) | critic approved | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-18 | MEDIUM | a lift that cannot move (a big creature pinned at its edge against a wall) replays its start sound: 300 times in 10 s with wait 0 (story/world critic 2) | critic approved (critic 5 rcw) | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-19 | LOW | what an enemy drops on a raised lift stays in the air when the lift goes down and cannot be picked up | critic approved | gauntlet-world.spec.ts, lifts.test.ts |
| WLD-20 | LOW | arrows and bolts that can be picked back up land at floor height, not on a lift under them (world builder; bow code) | critic approved (critic 5 rcw) | needs a test |

### SAV: saving, undo, project data

| id | sev | bug | status | test |
|---|---|---|---|---|
| SAV-1 | CRITICAL | an edit made while a save is being written is thrown away and marked saved | critic approved | saving-safety.test.ts, gauntlet-saving.spec.ts |
| SAV-2 | CRITICAL | unsaved changes outside the maps (name, settings, story, art, episodes) are never offered after a crash | critic approved | saving-safety.test.ts |
| SAV-3 | CRITICAL | a failed async AI batch wipes the owner's own edits made during it | REJECTED round 6 by saving critic 6 (critic6-sav-heldout 1-9): replaying the owner's steps after a failed AI batch still loses or changes owner work (nested failure over a Room-tool room; AI-added map + owner room both vanish while the toast says kept; paint stroke mid-failure + Ctrl+Z restores AI room; Reset/Room style/Apply-to-rooms/Replace re-run on the older version; fill re-run floods; furnished room loses walls; deleting the AI room leaves a hole; Save-as-copy keeps the AI half room; late notice over Recover lets AI calls run). Probes: map switch/delete sends later AI calls to another map; a second script's room loses cells. 6 rounds done -> OWNER ASKED | gauntlet-saving.spec.ts |
| SAV-4 | CRITICAL | two tabs on one project: the last save silently wins and deletes the other's recovery copy and art | critic approved (critic 4) | saving-safety.test.ts |
| SAV-5 | CRITICAL | `sfm.newProject`/`openProject`/`importBackup` throw away unsaved changes | critic approved | gauntlet-saving.spec.ts |
| SAV-6 | CRITICAL | bringing in a map loses its dialogues, silently | critic approved | saving-safety.test.ts |
| SAV-7 | CRITICAL | F5 during a cutscene or on the score screen reloads the page and loses the run | critic approved | gauntlet-saving.spec.ts |
| SAV-8 | HIGH | duplicating a map breaks its teleporters and events | critic approved | saving-safety.test.ts |
| SAV-9 | HIGH | bringing in a map from a copy of the same project breaks its teleporters and events | critic approved | saving-safety.test.ts |
| SAV-10 | CRITICAL | two async batches at once undo the wrong things | critic approved | gauntlet-saving.spec.ts |
| SAV-11 | HIGH | `importBackup` reports failure when the import only needed repairs (breaks `npm run sfm -- --in`) | critic approved | gauntlet-saving.spec.ts |
| SAV-12 | MEDIUM | Rename or Duplicate of an unreadable project fails silently | critic approved | gauntlet-saving.spec.ts |
| SAV-13 | LOW | script-made events change when the project is reopened (long text cut, light clamped) | critic approved | gauntlet-saving.spec.ts |
| SAV-14 | MEDIUM | a project that needed repairs never offers its recovery copy | critic approved | saving-safety.test.ts |
| SAV-15 | LOW | repairing a broken file can set floors above the height limit | critic approved | saving-safety.test.ts |
| SAV-16 | MEDIUM | picture and sound caches grow for the whole session | critic approved | saving-safety.test.ts |
| SAV-17 | CRITICAL | an AI batch that never finishes leaves the editor with no undo (API hunter A14) | critic approved | gauntlet-saving.spec.ts |
| SAV-18 | HIGH | a huge or hostile .zip is unpacked whole before any size check (found by the builder; now capped at 256 MB a file, 1 GB in all) | critic approved | saving-safety.test.ts |
| SAV-19 | CRITICAL | a file with thousands of maps or giant maps is loaded without limit (found by the builder; now 500 maps and a cell budget, with a repair note) | critic approved | saving-safety.test.ts |
| SAV-20 | MEDIUM | a picture over 8192 pixels is decoded before being refused (found by the builder) | critic approved (critic 4) | saving-safety.test.ts |
| SAV-21 | MEDIUM | saving art, copying assets or importing parts writes into a different project if one is opened during the wait (found by the builder) | critic approved | saving-safety.test.ts |
| SAV-22 | LOW | `sfm.save()` answers false on a two-tab conflict with no `lastError` | critic approved | gauntlet-api.spec.ts |
| SAV-23 | CRITICAL | after a two-tab conflict, Recover then Save silently replaces the newer saved work (saving critic held-out 2) | critic approved | saving-safety.test.ts, gauntlet-saving.spec.ts |
| SAV-24 | LOW | Ctrl+S during a slow save is silently ignored but shows "Saved" (old) | critic approved | saving-safety.test.ts, gauntlet-saving.spec.ts |
| SAV-25 | LOW | the docs don't describe the one-batch-at-a-time rule, owner edits during async batches, or Ctrl+Z ending a waiting batch | critic approved | saving-safety.test.ts, gauntlet-saving.spec.ts |
| SAV-26 | LOW | conflict dialog wording: "theirs" sounds like another person; "drop mine" is not shown as dangerous; buttons wrap | critic approved | saving-safety.test.ts, gauntlet-saving.spec.ts |
| SAV-27 | CRITICAL | a sound or microphone recording that finishes while the owner holds a brush stroke is silently dropped, but "Added sound" is shown; `copyAssetsFrom` and `importParts` likely the same (saving critic 2) | critic approved | critic2-saving-probes.spec.ts |
| SAV-28 | LOW | release/Scripted Example.sfm (pre-aiming) opens with minigun aim on/zoom changed by the new default; aiming stays off so it plays the same | open | critic2 report |
| SAV-29 | LOW | the studio's sheet-PNG path refuses a too-big picture with "could not be read. Use a PNG" (wrong reason) | critic approved | needs a test |
| SAV-30 | LOW | AI_GUIDE.md "What to expect" doesn't say the owner can keep working during a request, or that Ctrl+Z ends a waiting one | critic approved | docs |
| SAV-31 | CRITICAL | "Copy from another project" (and likely Import parts) closes whatever window is open when it finishes: an unsaved pixel-art drawing opened meanwhile is lost (CopyAssetsDialog.tsx:47 closeDialog after await) | critic approved (critic 4) | critic3-ss |
| SAV-32 | MEDIUM | false "saved in another tab or window" with ONE tab: sfm.save/Ctrl+S while the new signing key's save waits (Android export) is refused and offers "Open the other copy (drop mine)" (saveNow reads storedAt before keepSigningKey writes) | critic approved (critic 5) | critic4-ss-heldout 2 |
| SAV-33 | LOW | an old-style (OS/2, 12-byte header) BMP that is too big is refused with a wrong size ("532481 × 1572865") | critic approved (critic 5) | critic4-ss-probe-sav20 |
| SAV-34 | LOW | a slow picture Import that finishes after New texture is opened is dropped silently (both windows share React key 'new') | critic approved (saving critic 6) | critic4-ss probe |
| SAV-35 | LOW | after an Android export's key write and a save both finish, the project stays marked unsaved (keepSigningKey swap() doesn't replace the project object) | critic approved (saving critic 6) | critic5-ss-heldout 8 |
| SAV-36 | LOW | saving is not byte-stable: serialize(normalize(parse(serialize(x)))) reorders keys for templates, so story-goto.test.ts (301f7ce) was loosened from exact text to deep-equal; make re-saving byte-identical and restore the strict check | open | story-goto.test.ts (template round-trip) |
| SAV-37 | MEDIUM | Animation studio: a slow "Picture…" import finishing after the owner closed that drawing and started a new one paints over the new drawing with no message (one studio undo restores it) | open | critic6-sav-probe-sav34 (S5) |
| SAV-38 | LOW | test gaps from saving critic 6 mutants: E9 (SAV-35 swap by identity) and E10 (AI undo/redo after replace) and E13 (save does not remap the batch base) survive the builders' tests; U15 merge "look them over" note unchecked | open | .agents/critic6-sav/e2e-mutants/summary.txt |

### MP: multiplayer

| id | sev | bug | status | test |
|---|---|---|---|---|
| MP-1 | HIGH | guests cannot use step-on lifts | critic approved | gauntlet-multiplayer.spec.ts |
| MP-2 | MEDIUM | levers never look "on" for guests | critic approved | gauntlet-multiplayer.spec.ts |
| MP-3 | HIGH | map events never fire for what a guest does (areas, pickups, reading) | critic approved | gauntlet-multiplayer.spec.ts |
| MP-4 | HIGH | "light" and "hide" actions are not sent; hiding scrambles which enemy is which on guests | critic approved | gauntlet-multiplayer.spec.ts |
| MP-5 | HIGH | an artifact key only works for whoever took it (co-op softlock) | critic approved | gauntlet-multiplayer.spec.ts |
| MP-6 | LOW | each computer has its own copy of a health station | critic approved | gauntlet-multiplayer.spec.ts |
| MP-7 | CRITICAL | security: the host obeys host-only messages from guests (keys, weapons, kills, match over) | critic approved | gauntlet-multiplayer.spec.ts |
| MP-8 | CRITICAL | security: numbers from guests are not checked (NaN health, text positions) | critic approved | net-safety.test.ts |
| MP-9 | MEDIUM | guests can take items from anywhere on the map | critic approved (critic 3) | gauntlet-multiplayer.spec.ts |
| MP-10 | MEDIUM | "I died" counts every time it is sent | critic approved | gauntlet-multiplayer.spec.ts |
| MP-11 | HIGH | malformed messages throw errors on the host and hang a connection | critic approved | net-safety.test.ts |
| MP-12 | MEDIUM | other players jump instead of gliding, walk animation frozen, until they fire | critic approved | gauntlet-multiplayer.spec.ts |
| MP-13 | HIGH | a guest who leaves during loading stays in the game forever (horde never ends) | critic approved | net-safety.test.ts |
| MP-14 | HIGH | Cancel while joining leaves the menu busy for 10 minutes | critic approved | gauntlet-multiplayer.spec.ts |
| MP-15 | LOW | leaving the multiplayer menu leaves a waiting connection open | critic approved | gauntlet-multiplayer.spec.ts |
| MP-16 | LOW | in horde, a revived bot never takes hazard damage again | critic approved | net-safety.test.ts |
| MP-17 | MEDIUM | horde bodies and taken drops pile up for ever (enemy hunter E13) | critic approved | gauntlet-multiplayer.spec.ts |
| MP-18 | MEDIUM | a guest who joins late sees doors and lifts in the wrong state (found real by the builder) | critic approved | gauntlet-multiplayer.spec.ts |
| MP-19 | LOW | a background tab piles up effects from snapshots (found real by the builder) | critic approved | net-safety.test.ts |
| MP-20 | LOW | a used-up invite that failed to connect gives no way forward (found real by the builder) | critic approved | none (browser test missing) |
| MP-21 | LOW | a closed lobby keeps sending notes (found real by the builder) | critic approved | net-safety.test.ts |
| MP-22 | HIGH | one guest message can kill any player or enemy anywhere: no range, wall, damage or rate check on guest hits (cheat; MP critic) | critic approved (critic 3) | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-23 | HIGH | guest rockets are not checked: unknown weapon flies as a rocket, no ownership/ammo/rate limit; 10,000 stall the host ~5 s (MP critic) | critic approved (critic 3) | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-24 | MEDIUM | guest positions have no speed check, so every reach check can be bypassed with one forged position (MP critic) | fixed again (round 4), awaiting a fresh critic | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-25 | LOW | horde drops nobody takes are never cleared (50 after 3 minutes, still rising) | critic approved (critic 3) | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-26 | LOW | `placeTeleporter` with its destination on the exit silently replaces the exit; `problems()` says nothing | critic approved | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-27 | LOW | music changes and sequences from map events are not sent to co-op guests | critic approved | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-28 | LOW | the host gets no note when a player with a different version is refused | critic approved | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-29 | LOW | the held-events queue (40) is shared by all guests: one guest's flood can push out another's | critic approved | gauntlet-multiplayer.spec.ts, net-safety.test.ts |
| MP-30 | MEDIUM | the host's own idea of a guest's place moves in a straight line and ignores walls, so a cheat could still slip through walls at run speed (MP builder) | fixed again (round 4), awaiting a fresh critic | needs a test |
| MP-31 | MEDIUM | caused by the MP-22 fix: an honest double-barrel shot within 1 s of a weapon switch loses ~64% of its damage (allowance follows the strongest single bullet) | critic approved (critic 3) | critic2-mp-heldout.spec.ts 5 |
| MP-32 | MEDIUM | honest hits on a target moving near cover are refused: 11% at 0 ms, 33% at 150 ms lag (line of sight checked against where the target is now) | critic approved (critic 3) | critic2-mp-heldout.spec.ts 7 |
| MP-33 | HIGH | an honest co-op guest gets stuck in a doorway on the host when a lever/key door closes just after it passes (host's lagged position treats a part-open door as a wall); its hits, takes and triggers stay refused; caused by the MP-30 fix | fixed, awaiting critic | critic3-mp-heldout 8 |
| MP-34 | HIGH | deathmatch with fewer than 6 starts adds made-up starts on open floor without checking they can be reached; players can start sealed behind a lever door | fixed, awaiting critic | critic3-mp-heldout 9 |
| MP-35 | LOW | backpack or max ammo makes the host allow 3x the most ammo of every kind (read from code) | fixed, awaiting critic | code reading |

### STY: story, dialogue, sound and music

| id | sev | bug | status | test |
|---|---|---|---|---|
| STY-1 | CRITICAL | crash: two flag events that set each other overflow the stack | critic approved | story-safety.test.ts |
| STY-2 | CRITICAL | softlock: a cutscene started by the map ending freezes forever | critic approved | gauntlet-story.spec.ts |
| STY-3 | HIGH | a dialogue started by another dialogue's first line is lost; a first-line "end the map" ends at once | critic approved | story-safety.test.ts |
| STY-4 | HIGH | actions waiting on a cutscene run too early (the map ends as the next cutscene starts) | critic approved | story-safety.test.ts |
| STY-5 | HIGH | dying during an over-the-action goodbye still completes the map | critic approved | gauntlet-story.spec.ts |
| STY-6 | MEDIUM | over-the-action dialogue keeps going (and runs its actions) while paused (shell hunter SH-4 too) | critic approved | gauntlet-story.spec.ts |
| STY-7 | MEDIUM | skipping a cutscene leaves walks unfinished; the enemy finishes it in a later cutscene (enemy hunter too) | critic approved (critic 4) | gauntlet-story.spec.ts |
| STY-8 | MEDIUM | after death and quick load the music stays on its fight layer and stays dipped | critic approved | gauntlet-story.spec.ts |
| STY-9 | MEDIUM | race: map music overrides a start event's music change; two musics play at once | critic approved | gauntlet-story.spec.ts |
| STY-10 | LOW | restart does not bring back the map's music after a "change the music" event | critic approved | gauntlet-story.spec.ts |
| STY-11 | LOW | leak: title-music WAV blob URLs (~4 MB each) are never freed | critic approved | gauntlet-story.spec.ts |
| STY-12 | LOW | leak: every playtest makes new sound blob URLs that are never freed (shell hunter SH-11 too) | critic approved | gauntlet-story.spec.ts |
| STY-13 | LOW | a campaign with no title music of its own plays silence (shell hunter SH-7 too) | critic approved | gauntlet-story.spec.ts |
| STY-14 | LOW | the manual says tunes are 20-60 s; the Music window allows 9 s to 3 minutes | critic approved | manual text |
| STY-15 | HIGH | speech that never ends holds a dialogue for ever (found real by the builder) | critic approved | gauntlet-story.spec.ts |
| STY-16 | MEDIUM | skipping a cutscene drops its dialogues' flags and actions (found real by the builder) | critic approved | story-safety.test.ts |
| STY-17 | MEDIUM | "every enemy is defeated" fires at the start of a map with no enemies (found real by the builder) | critic approved | story-safety.test.ts |
| STY-18 | LOW | the victory sting leaves the music dipped (found real by the builder) | critic approved | gauntlet-story.spec.ts |
| STY-19 | MEDIUM | long dialogues stop at 500 lines in total, not 500 skipped in a row (found real by the builder) | critic approved | story-safety.test.ts |
| STY-20 | CRITICAL | softlock: Esc on a skippable dialogue drops the flags and actions of its remaining lines (a line that opens the only door never runs); in the old version too (story critic) | critic approved | story-safety.test.ts, gauntlet-story.spec.ts |
| STY-21 | LOW | the map checker ignores door actions on dialogue lines and wrongly says no event opens the door (story critic) | critic approved | story-safety.test.ts, gauntlet-story.spec.ts |
| STY-22 | MEDIUM | caused by the STY-1 fix: a branching flag loop uses the whole per-step budget, so other flag events wait for ever (story critic) | critic approved | story-safety.test.ts, gauntlet-story.spec.ts |
| STY-23 | MEDIUM | caused by the STY-6 fix: in online co-op the pause menu freezes the host's over-the-action dialogue for every player (story critic, from the code) | critic approved | story-safety.test.ts, gauntlet-story.spec.ts |
| STY-24 | LOW | a cutscene caption sits under an over-the-action dialogue box in the same place (story critic) | critic approved (critic 4) | story-safety.test.ts, gauntlet-story.spec.ts |
| STY-25 | CRITICAL | softlock from the STY-16 fix: skipping a cutscene while its question shows runs the next dialogue at once, before the answer, so its "not answered yes" branch runs and the key is never given (story critic 2) | critic approved (critic 4) | story-safety.test.ts, gauntlet-story.spec.ts |

### API: automation API, tools and their docs

| id | sev | bug | status | test |
|---|---|---|---|---|
| API-5 | MEDIUM | `placeTeleporter` with pad and destination on one cell answers both ids but keeps one | critic approved | gauntlet-api.spec.ts |
| API-6 | MEDIUM | half-given triggers are stored as NaN (events that can never fire), silently | critic approved | gauntlet-api.spec.ts |
| API-7 | MEDIUM | out-of-range game settings and speakers are kept until a reload clamps them | critic approved | gauntlet-api.spec.ts |
| API-8 | LOW | six play calls answer false with no reason | critic approved (critic 3) | gauntlet-api.spec.ts |
| API-9 | MEDIUM | lift, secret, hazard, light-effect and water calls replace the owner's selection | critic approved | gauntlet-api.spec.ts |
| API-10 | LOW | repeating a setting that is already so answers false | critic approved | gauntlet-api.spec.ts |
| API-12 | HIGH | calls made while the owner holds the mouse answer true but do nothing | fixed round 5, awaiting critic | gauntlet-api.spec.ts |
| API-13 | MEDIUM | misspelled object settings and event fields are accepted silently | critic approved | gauntlet-api.spec.ts |
| API-D1 | LOW | three doc examples use textures that do not exist | critic approved | gauntlet-api.spec.ts (every HELP example) |
| API-D2 | LOW | AI_GUIDE's page-URL check never matches (spaces are %20) | critic approved | docs |
| API-T1 | LOW | `npm run sfm` prints "maps added: [object Object]" | critic approved | tool run |
| API-T2 | LOW | `npm run map:example` crashes when release/ does not exist | critic approved | tool run |
| API-T3 | LOW | the standalone manual breaks nested lists and links to docs | critic approved | tool run |
| API-L1 | LOW | the spoken-lines log grows for ever | critic approved | unit |
| API-M1 | MEDIUM | a huge area in `setWater`/`copyArea` hangs the tab | critic approved | gauntlet-api.spec.ts |
| API-M2 | LOW | a null in a list throws a raw TypeError instead of a clear message | critic approved | gauntlet-api.spec.ts |
| API-M3 | LOW | `buildLevel` silently changes widths; sky, fog and music ids are not checked | critic approved | gauntlet-api.spec.ts |
| API-M4 | LOW | `play.simulate` with a huge time freezes the tab | critic approved | gauntlet-api.spec.ts |
| API-14 | CRITICAL | a script's newProject (or openProject/importBackup) during the owner's held stroke loses the drawing; the stroke lands as an undo step in the new project, Ctrl+Z swaps back to the old project, then save reports a false conflict (API critic) | critic approved (critic 4) | critic-api-heldout.spec.ts H1 |
| API-15 | MEDIUM | addArt has no size limit: 2048² blocks 3–5 s, 10000² runs for minutes; sparse arrays accepted as blank art; uneven rows accepted | critic approved (critic 3) | critic-api-heldout.spec.ts H6 |
| API-16 | LOW | script-made dialogue lines, documents, sequences and buildLevel rooms are accepted then cut or changed on reopen (21 flags → 20, 81-letter names → 80, light 500 → 100, floorHeight 1e6 → 128…) | critic approved (critic 3) | critic-api-heldout.spec.ts H5 |
| API-17 | LOW | water stays in memory on cells covered by paint('wall') or setLift, dropped on reopen | critic approved (critic 3) | critic-api repro-reload |
| API-18 | LOW | 17 error codes are used but not documented (busy, not_ready, no_such_dialogue…); help('lastError') names nothing_changed, which nothing answers | critic approved (critic 3) | docs |
| API-19 | LOW | `sfm.help('constructor')` throws a raw TypeError (help.ts reads HELP[name] without an own-property check) | critic approved (critic 3) | needs a test |
| API-20 | LOW | misspelt buildLevel keys (prest, widht, dor, cuont) are accepted silently | critic approved (critic 3) | critic-api-heldout.spec.ts H4 |
| API-21 | LOW | events on a thing that doesn't exist are stored though the docs say they throw; the checker later says "deleted" | critic approved (critic 3) | critic-api-heldout.spec.ts H9 |
| API-22 | LOW | CLI: `npm run sfm -- --help` exits 1; `--out` into a missing folder crashes ENOENT; `sfm help <bad>` prints a stack trace | critic approved (critic 3) | needs a test |

(API hunter's A1, A2, A3, A4, A11 and A14 are SAV-1, SAV-5, SAV-11, SAV-3, SAV-10 and SAV-17.)

### ENM: enemies and AI

| id | sev | bug | status | test |
|---|---|---|---|---|
| ENM-1 | HIGH | tall enemies look from above the ceiling: the Warlord never sees or attacks in a normal room | critic approved | gauntlet-enemies.spec.ts |
| ENM-2 | HIGH | ranged enemies have a dead zone where they neither attack nor move | fixed round 4, awaiting critic | gauntlet-enemies.spec.ts |
| ENM-3 | HIGH | non-swimmers stick at deep water even when there is a dry way round | critic approved | gauntlet-enemies.spec.ts |
| ENM-4 | HIGH | the Warlord cannot pass any 1-cell doorway or corridor | critic approved | gauntlet-enemies.spec.ts |
| ENM-5 | MEDIUM | an enemy killed in mid-air floats down slowly; its ammo hangs in the air | critic approved | gauntlet-enemies.spec.ts |
| ENM-6 | CRITICAL | softlock: "every enemy is dead" never happens after an event hides a body | critic approved | gauntlet-enemies.spec.ts |
| ENM-7 | MEDIUM | an enemy placed in a doorway is stuck inside the closed door | critic approved | gauntlet-enemies.spec.ts |
| ENM-8 | HIGH | enemies cannot come down "next floor" stairs | critic approved | enemy-paths.test.ts |
| ENM-9 | MEDIUM | after a cutscene walk the enemy hunts the player without having noticed them | critic approved | gauntlet-enemies.spec.ts |
| ENM-10 | CRITICAL | softlock: on Easy, bosses and enemies that events wait for can be left out | critic approved | gauntlet-enemies.spec.ts |
| ENM-11 | MEDIUM | shots fired from a ledge enemies cannot walk to wake nobody | critic approved | gauntlet-enemies.spec.ts |
| ENM-12 | LOW | a creature with speed 0 can still leap (found real by the builder) | critic approved | enemy-paths.test.ts |
| ENM-13 | LOW | enemy ammo drops ignore the difficulty's ammo setting (found real by the builder) | critic approved | gauntlet-enemies.spec.ts |
| ENM-14 | MEDIUM | explosions wake enemies near the player instead of near the blast (found real by the builder) | critic approved | gauntlet-enemies.spec.ts |
| ENM-15 | MEDIUM | a chasing enemy standing on a lift never calls it; lifts worked only by a switch are still not handled | partly fixed | gauntlet-enemies.spec.ts |
| ENM-16 | MEDIUM | quick save forgets that an enemy was killed and then hidden | open | needs a test |
| ENM-17 | LOW | cutscene walkers move with the full body radius (the Warlord can stick in doorways in cutscenes) | open | needs a test |
| ENM-18 | CRITICAL | softlock: Easy leaves out enemies a dialogue line waits for (`when: { if: 'killed' }`) (enemies critic) | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-19 | CRITICAL | softlock: a map where Easy leaves out every enemy never runs "every enemy is dead" on Easy (enemies critic; ties to STY-17) | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-20 | MEDIUM | a crowd jams at the mouth of a 1-cell corridor: 3 of 6 never get through in 60 s (probably old) | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-21 | MEDIUM | an enemy stays stuck for good on a solid prop in its path (distance map ignores props); seen in the fantasy and survival templates (probably old) | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-22 | LOW | zombies queue in single file in open rooms and never go round the front one | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-23 | LOW | the Warlord's head is cut off by the ceiling in an 8-step room | fixed round 4, awaiting critic | n/a |
| ENM-24 | LOW | `play.navDistance` answers -1 until the first game step | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-25 | LOW | bots call `nav.next` without their position (bots.ts) and may stick at stair tops (untested) | critic approved | gauntlet-enemies.spec.ts, enemy-paths.test.ts |
| ENM-26 | LOW | in crowds, enemies end partly inside the player (8 Warlords: centre 0.52 from the player with a 0.62 body; T-rex 0.2 too close in a crowd of 40) | fixed round 4, awaiting critic | critic3-esw |
| ENM-27 | LOW | enemies queued at 1-cell gaps jitter (4 of 40 reverse 15-27 times in 10 s) | fixed round 4, awaiting critic | critic3-esw |
| ENM-28 | LOW | an enemy a door is put on is moved by distance, not connection: from a sealed pocket it can land two cells away through a wall in the player's room | critic approved (critic 4) | critic3-esw |
| ENM-29 | MEDIUM | a flier (giant bat, hive drone) with a door put on it stays shut in the doorway for good; map check wrongly says it starts beside the door (outOfDoorway skips fliers) | fixed round 4, awaiting critic | critic4-es probe |
| ENM-30 | MEDIUM | the hell crawler (2.4 steps) can't see or fight over a 3-step window sill; gauntlet-enemies "fights back through a large window" fails on it | fixed round 4, awaiting critic | gauntlet-enemies.spec.ts |

(Enemy hunter's E12 is MP-4; E13 is MP-17; the skip part of E9 is STY-7.)

### RND: renderer, textures and sprites

| id | sev | bug | status | test |
|---|---|---|---|---|
| RND-1 | CRITICAL | the game goes black for good after the graphics card resets | critic approved (critic 5 rcw) | gauntlet-renderer.spec.ts |
| RND-2 | LOW | a narrow, tall window draws a picture bigger than the screen | critic approved | gauntlet-renderer.spec.ts |
| RND-3 | HIGH | sprites vanish in cutscenes (drawn facing the player, not the camera) | critic approved | gauntlet-renderer.spec.ts |
| RND-5 | MEDIUM | a window wider than the card's texture limit shows a black game | critic approved | gauntlet-renderer.spec.ts |
| RND-6 | HIGH | creators' sprites bigger than 64 px lose pixels | critic approved | gauntlet-renderer.spec.ts |
| RND-7 | MEDIUM | sprite-sheet repair clamps bad frames instead of dropping them (docs say drop) | critic approved | sheet-repair.test.ts |
| RND-8 | MEDIUM | a missing view does not use the nearest view drawn; a body can vanish from the front | critic approved | sheet-repair.test.ts |
| RND-9 | HIGH | a picture that cannot be decoded is retried ~1000 times a second | critic approved | gauntlet-renderer.spec.ts |
| RND-10 | MEDIUM | lamp light goes through walls and floors | REJECTED by critic 5: lamp light still crosses the slab between storeys when they are joined anywhere in the room (lift shaft or hole ~8 cells away): lightReach keeps one height band per cell and measures distance flat; critic5-rcw HO1 | gauntlet-renderer.spec.ts |
| RND-11 | HIGH | maps needing more than 256 texture layers show checkerboards on some cards; worse with the new library | critic approved | gauntlet-renderer.spec.ts |
| RND-12 | LOW | `play.face` does not limit the pitch | critic approved | gauntlet-renderer.spec.ts |
| RND-13 | HIGH | a graphics-card restore that fails leaves a black, frozen game with no message (renderer stays lost, Session hides "restoring…") (critic2-cr) | critic approved (critic 5 rcw) | critic2-cr-heldout.spec.ts CR2-6 |
| RND-14 | MEDIUM | regression from the RND-10 fix: a size-2 Work light in a default room lights only the room upstairs, or nothing with no storey above (old build lit it) | critic approved (critic 5 rcw) | critic2-cr-heldout.spec.ts CR2-7 |
| RND-15 | LOW | if the browser never gives the graphics context back, "restoring…" stays on screen for ever (render builder) | critic approved (critic 5 rcw) | needs a test |
| RND-16 | MEDIUM | in a room two walls high (roomHeight 16) the plaster ceiling renders dark sky-blue at night; a one-wall room is fine (likely the roof span top sits at the ceiling height, lit as outdoors, drawn both sides) | critic approved (critic 5 rcw) | textures agent, ceiling-marks spec |
| RND-17 | MEDIUM | lamp light goes through a closed door (lightReach "doors count as open"): dark room behind 0.054 → 0.129 | open | critic5-rcw-heldout HO2 |
| RND-18 | LOW | the "graphics failed" panel text overlaps the pause menu text, no backdrop of its own | open | critic5-rcw shot render-R2-paused-lost-forever.png |

### SH: player shell and exported games

| id | sev | bug | status | test |
|---|---|---|---|---|
| SH-1 | HIGH | on a phone the player keeps walking with no finger on the screen | critic approved | gauntlet-shell.spec.ts |
| SH-2 | CRITICAL | Enter on a focused title button starts a new game and overwrites the save | critic approved | gauntlet-shell.spec.ts |
| SH-3 | HIGH | Enter on the last map's score screen replays the map | critic approved | gauntlet-shell.spec.ts |
| SH-5 | LOW | Esc stops closing the pause menu after touching a switch or slider in it | critic approved | gauntlet-shell.spec.ts |
| SH-6 | HIGH | a "One map" export never offers Continue | critic approved | gauntlet-shell.spec.ts |
| SH-8 | MEDIUM | Back or Esc in the on-screen layout editor un-pauses the game behind it | critic approved | gauntlet-shell.spec.ts |
| SH-10 | LOW | the home-screen app tags never reach exported games | critic approved | gauntlet-shell.spec.ts |
| SH-12 | HIGH | an apostrophe in the title breaks the Android Studio project build | critic approved | unit |
| SH-13 | HIGH | a controller-only player cannot close documents, get past story screens, dialogues or cutscenes, or restart after dying (found real by the builder) | critic approved | gauntlet-shell.spec.ts |
| SH-14 | MEDIUM | a controller still cannot use the title screen, pause menu, episode cards or the story screens between maps (the manual now says so) | open | none |
| SH-15 | MEDIUM | pause menu: Enter on a focused button (Restart…) resumes the game instead of pressing it (shell critic) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-16 | MEDIUM | score screen: Enter on a focused "Play this map again" / Quit does the main button instead (shell critic) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-17 | MEDIUM | Android Back on a document closes it and also opens the pause menu (old; same cause as SH-13) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-18 | MEDIUM | a non-ASCII title (emoji, é) makes a non-ASCII Android Studio folder name, which Gradle on Windows refuses (shell critic, from the code) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-19 | LOW | the title screen's on-screen-controls editor ignores Back/Esc; Done is below the fold at 900x500 | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-20 | LOW | story screens: Enter/Space on a focused Skip advances one slide; Enter on a document's page or audio button closes it (from the code) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| SH-21 | HIGH | regression from the SH-15/16 fix: a focused button swallows the game's own keys. After clicking the editor's Play, Space never jumps and Enter never restarts after death (Session.tsx `pressesFocused` runs before the game keys) | critic approved | gauntlet-shell.spec.ts, weapons.spec.ts |
| SH-22 | CRITICAL | softlock, controller only: a cutscene that can't be skipped opens a document, story screen or conversation; A and B never close it (shell critic 2) | critic approved | critic2-shell-heldout.spec.ts 1 |
| SH-23 | MEDIUM | one A on the score screen also skips the first slide of the next map's intro (each map's new Gamepads doesn't know A is held) | critic approved | critic2-shell-heldout.spec.ts 2 |
| SH-24 | MEDIUM | Back/Esc on a story screen that can't be skipped opens the pause menu hidden behind it; the game is paused when the story ends | critic approved | critic2-shell probe2 |
| SH-25 | LOW | in a skippable cutscene, one A skips the whole cutscene including its conversation; keyboard Enter goes one line | critic approved | needs a test |
| SH-26 | MEDIUM | Esc or Android Back on a conversation that can't be skipped opens the pause menu under the dialogue box; on a phone the menu's buttons are covered and answers can be tapped while paused (controller Start is ignored there) | critic approved (critic 5) | critic3-ss shots/b1-Back-at-window.png |
| SH-27 | LOW | key repeat runs through story screens that can't be skipped (SequencePlayer ignores e.repeat): holding Enter from the score screen skips the next map's intro | critic approved (critic 4) | critic3-ss B3 |
| SH-28 | LOW | while paused, an over-the-action conversation box (one that does not stop the game) shows above the pause menu (menu z-index 3, box 5) | critic approved (critic 4) | shell builder |
| SH-29 | LOW | the map stays open (dimmed) behind a conversation that holds the game; M/Tab can't close it until answered | critic approved (story critic 6) | critic5-ss probe S2 |

(Shell hunter's SH-4, SH-7, SH-9 and SH-11 are STY-6, STY-13, SAV-7 and STY-12.)

### EDT: the editor

| id | sev | bug | status | test |
|---|---|---|---|---|
| EDT-3 | CRITICAL | Esc or a click outside the pixel art maker throws the drawing away without asking | critic approved | gauntlet-editor.spec.ts |
| EDT-4 | CRITICAL | Esc closes a story window and loses the words being typed | critic approved | gauntlet-editor.spec.ts |
| EDT-5 | CRITICAL | closing the tab does not warn about an unsaved drawing or animation | critic approved | gauntlet-editor.spec.ts |
| EDT-6 | CRITICAL | Ctrl+S while typing in a box saves the old value | critic approved (editor critic 3) | gauntlet-editor.spec.ts |
| EDT-7 | CRITICAL | after undoing a map resize, Delete erases cells that were never selected | critic approved | gauntlet-editor.spec.ts |
| EDT-1 | HIGH | "Pick doors" silently swallows every map click once its switch is off screen | critic approved | gauntlet-editor.spec.ts |
| EDT-2 | HIGH | switching maps during "drag an area" kills every keyboard shortcut | critic approved | gauntlet-editor.spec.ts |
| EDT-8 | HIGH | + or - beside a mixed value flattens the whole selection to the minimum | critic approved | gauntlet-editor.spec.ts |
| EDT-9 | MEDIUM | Ctrl+Z and tool keys do nothing after clicking a switch, slider or list | critic approved | gauntlet-editor.spec.ts |
| EDT-10 | LOW | Esc in a name box keeps the typed text | critic approved | gauntlet-editor.spec.ts |
| EDT-11 | LOW | paste and Select-drag can put objects inside walls | critic approved | gauntlet-editor.spec.ts |
| EDT-12 | LOW | Esc that closes a menu also clears the map selection | critic approved | gauntlet-editor.spec.ts |
| EDT-13 | LOW | the + key does not zoom | critic approved | gauntlet-editor.spec.ts |
| EDT-14 | LOW | the floor menu's Rename shows cell settings when cells are selected | critic approved | gauntlet-editor.spec.ts |
| EDT-15 | MEDIUM | between 821 and ~1000 px wide the map gets almost no room; top-bar buttons fall off | critic approved | gauntlet-editor.spec.ts |
| EDT-16 | LOW | a tune started with Listen keeps playing after the project closes | critic approved | gauntlet-editor.spec.ts |
| EDT-17 | MEDIUM | in the compact layout (now up to 1099 px wide) the "?" help button covers the end of the Room tool's option bar | critic approved | needs a test |
| EDT-18 | LOW | the command palette has entries with the same name (hunter's unit test in SFM-REVIEW src/editor/review-editor.test.ts) | critic approved | review-editor.test.ts |
| EDT-19 | CRITICAL | the Animation studio throws away an unsaved animation: Esc (it asks), then Esc again or a second click outside closes without saving (old; editor critic) | critic approved | critic-editor-heldout.spec.ts |
| EDT-20 | CRITICAL | two tabs lose a pixel-art drawing: another tab saves; here Ctrl+S in the pixel art maker shows "Saved somewhere else meanwhile", which replaces the drawing window, and the drawing is gone (studio too) | critic approved | critic-editor-heldout.spec.ts |
| EDT-21 | MEDIUM | paste and Select-drag put an enemy in a doorway, which Place Object refuses (`pasteAt` calls `placeRefusal` without the object type) | critic approved | needs a test |
| EDT-22 | LOW | the library cuts off the third column of texture cards at 1100–1440 px ("Hospital Wal…") | critic approved | critic-editor-ab |
| EDT-23 | LOW | the zoom bar wraps to two rows at 1100–1200 px for the right-click-erase button alone | critic approved | critic-editor-ab |
| EDT-24 | LOW | compact: the "Created project" toast is cut off at the left edge (old; now up to 1099 px) | critic approved | needs a test |
| EDT-25 | LOW | a new note page starts with real text "Write the text here.", so typing is added after it (old) | critic approved | needs a test |
| EDT-26 | LOW | Ctrl+O and Ctrl+N still work while a drawing window is open; the project can close underneath it (the drawing stays, nothing lost) (editor builder) | open | needs a test |
| EDT-27 | CRITICAL | Animation studio "Open…" replaces an unsaved animation without asking; undo cleared, Esc then closes without asking (old code, StudioDialog.tsx st-open-file) | critic approved (editor critic 3) | critic2-editor-heldout.spec.ts 7 |
| EDT-28 | LOW | a focused, closed drop-down still changes on letters that aren't tool keys ("n" sets Weather to None) | critic approved (editor critic 3) | critic2-editor |
| EDT-29 | LOW | at 1100x760 the project name is cut with "…" where the old build showed it whole | critic approved (editor critic 3) | critic2-editor ab/1100 |
| EDT-30 | MEDIUM | creatures.spec: the editor Creatures tab sci-fi genre filter does not show the test turret card (seen by the enemies builder; cause not confirmed) | critic approved (editor critic 4) | creatures.spec.ts |
| EDT-31 | CRITICAL | the sprite sheet maker throws away its setup without asking: Esc, Cancel or a click outside closes it (closeDialog directly); closing the tab doesn't warn | critic approved (editor critic 4) | critic3-editor-heldout HO4 |
| EDT-32 | MEDIUM | "this room" is only the patch with the same floor texture and height (roomRegion): double-click, Select/Restyle/Reset this room miss rugs, pools, stairs and room-style centres (44 styles) | critic approved (editor critic 4) | critic3-editor-heldout HO3 |
| EDT-33 | MEDIUM | floor/ceiling filter buttons show other materials (ambiguous words: ground, diamond, resin, holes, straw, ribs, water); e.g. Liquids shows 6 non-liquids; builder's filter tests are circular | critic approved (editor critic 4) | critic3-editor-heldout HO2 |
| EDT-34 | LOW | 29 filter pills crowd the Floors and Ceilings tabs: no texture visible at 1100×760 without scrolling; labels easy to miss | critic approved (editor critic 4) | screenshot p1-floors-tab-1100.png |
| EDT-35 | LOW | texture hover "descriptions" are raw tag lists, not short descriptions (Part 10) | critic approved (editor critic 4) | screenshot p1-hover-card.png |
| EDT-36 | HIGH | owner: right-clicking a stair to remove it removes the floor there too (erase makes stair cells empty space, not plain floor); there is no "Remove stairs" | critic approved (editor critic 4) | — |
| EDT-37 | MEDIUM | owner (usability): building stairs, especially to the floor above, takes too many choices; make it Doom/Easy-FPS-Editor simple (drag from here to there, auto-fit, plain preview), docs/catalog/requests/stairs-simple-2026-12-07.md | fixed, awaiting critic (builder BUILD, 2026-12-07): rests on EDT-40, now fixed; stairs-acceptance.spec.ts walks hand-drawn stairs in 4 directions, widths 1–3, low and tall steps, a raised upper floor and a basement, after Save + reopen and in the exported game | — |
| EDT-38 | MEDIUM | owner: put a "Level Exit" tool right under Player Start in the tool strip; reaching it ends the mission and goes on to the next map/chapter if there is one (exit exists only buried in the Objects tab) | critic approved (editor critic 4) | — |
| EDT-39 | MEDIUM | a Level Exit placed on the player start hides the start marker, no map check, and Play ends the game at 0:00 ("YOU FINISHED THE GAME!") | critic approved (editor critic 5) | critic4-editor-probe-newbugs (NB1) |
| EDT-40 | MEDIUM | stairs dragged downhill (from the high room's doorway back over a free low corridor) say "Too short: start 1 cell further back"; following it builds stairs inside the high room | fixed, awaiting critic (BUILD): dragged downhill and too short with a wall past the end, the advice now says there is no floor past where you stopped (never "drag further" into the wall); HO2 passes | critic4-editor-probe-newbugs (NB2) |
| EDT-41 | MEDIUM | stairs dragged inside an existing opening to the floor above stop short (height 0→5 under the hole), preview gives no hint | critic approved (editor critic 5) | critic4-editor-probe-newbugs (NB10) |
| EDT-42 | LOW | stairs across a window keep the window mid-steps (blocked); stairs over a lift break the lift silently; stairs through a door delete the door silently (NB3/4/5) | critic approved (editor critic 5) | critic4-editor probes |
| EDT-43 | LOW | stairs removal edge cases: right-click eraser on the opening over stairs (Floor 2) voids it (NB6); side-by-side staircases removed together (NB7); crossing staircases leave a height-0 hole (NB8); low stairs below labelled "stairs up from Ground floor" and "Remove stairs (from …)" offered on solid floor (NB9) | fixed, awaiting critic (BUILD): staircases are now told apart by their number (GEO-1), so HO6, HO7b, HO7c and HO9 pass; a stair left where two crossed goes with the staircase over it | critic4-editor probes |
| EDT-44 | LOW | stairs preview label clipped at the map view's right edge (NB11); Floors filters mislabel (Damaged lists Opening, Glass Floor Panels under Metal, Gold Mosaic Ceiling under Plaster) (NB12) | critic approved (editor critic 5) | critic4-editor |
| EDT-45 | LOW | Game settings → Weapons: Esc in the damage box closes the dialog keeping the typed number; Ctrl+Z on a Start checkbox clears the search instead of undoing (NB13); Level Exit properties say "next map in the Maps list" (wrong for campaigns) and fixes.ts still says "Place a Level Exit from the Objects tab" (NB14) | critic approved (editor critic 5) | critic4-editor |
| EDT-46 | LOW | stairs/exit leftovers (editor critic 5): moving the Player Start onto an existing exit only warns and Play ends at 0:00 (XS2); Ctrl+Z in Game settings with nothing changed undoes the last map edit behind the dialog (G2); stairs dug into a shallow pool leave a dry pit when removed (X4); on Floor 2 a "down" drag builds stairs up to a dead end (M3) | fixed, awaiting critic (BUILD): XS2 the Player Start tool refuses a cell with an exit (2D and 3D); G2 Ctrl+Z in Game settings only undoes changes made there; X4 removed stairs go back to the floor beside them, not the pool bottom; M3 a drag on an upper floor with nothing above builds stairs DOWN to the floor below (GEO-2) | critic5-editor probes |
| EDT-47 | LOW | critic-editor-hand.spec.ts: 2 keyboard-focus checks fail ("Ctrl+S while typing…", "a drop-down still focused…") after the MapCanvas tool-input refactor for 3D parity; check whether it is a regression or a stale test | open | critic-editor-hand.spec.ts (3D builder, 2026-12-07) |
| API-23 | LOW | sfm.story.addDocument still fills a new page with "Write the text here." (the editor now starts empty with a hint) | critic approved (critic 3) | critic2-editor |
| API-24 | CRITICAL | `sfm.addArt` with a 100,000-letter name freezes the page for about 78 s right after the call returns | critic approved (critic 4) | critic3-api-heldout (probe) |
| API-25 | HIGH | no busy guard during Room, Corridor or Select drags: createRoom/applyRoomStyle/select/switchMap/newProject run mid-drag; the room lands on another map or project (same cause as API-12/14) | critic approved (critic 4) | critic3-api-heldout HO5 |
| API-26 | MEDIUM | applyRoomStyle furniture lands on lift cells and in water; problems() says nothing | critic approved (critic 4) | critic3-api-heldout HO2 |
| API-27 | MEDIUM | AI_GUIDE recipe picks wrong ceilings (suspended → bare grid; light panel → dark sci-fi); owner words like "illuminated" match nothing and `[0].id` throws a raw TypeError | critic approved (critic 4) | critic3-api-heldout |
| API-28 | MEDIUM | applyRoomStyle `{surfaces:['floor']}` also changes the light (80 → 40 + flicker), though documented as floor only | critic approved (critic 4) | critic3-api-heldout HO1 |
| API-29 | LOW | values accepted then cut on reopen: 101st objective, 201st episode, 101st campaign, setLift to:500 → 128, lift raised to its top vanishes, music name 81, HUD credits 6001 cut silently | fixed round 5, awaiting critic | critic3-api-heldout HO9 |
| API-30 | LOW | applyRoomStyle with 1444 cells in one room takes 1.1–1.2 s (each entry flood-filled again) | critic approved (critic 4) | critic3-api-heldout HO3 |
| API-31 | LOW | walls and ceilings of 'open' accepted by applyRoomStyle and paint; drawn as plain wall; problems() and repair miss them | fixed round 5, awaiting critic | critic3-api-heldout HO4 |
| API-32 | LOW | play.quickSave (dead) / play.quickLoad (none) / shell.skipStory fail with no lastError reason | critic approved (critic 4) | critic3-api-heldout HO8 |
| API-33 | LOW | a dialogue line's `when` may name a thing that doesn't exist; accepted and never shown; checker silent | fixed round 5, awaiting critic | critic3-api-heldout HO10 |
| API-34 | LOW | CLI `--out` at an existing folder runs the script then prints raw "EISDIR" | critic approved (critic 4) | probe |
| API-35 | LOW | after a script's project swap, the recovery dialog blames a closed or refreshed page | critic approved (critic 4) | probe |
| API-36 | LOW | help('play') says "There is no sfm.play" | critic approved (critic 4) | probe |
| API-37 | LOW | resetRoomTextures doesn't reset step faces | critic approved (critic 4) | probe |
| API-38 | CRITICAL | softlock: applyRoomStyle/Restyle with furniture puts the style's middle piece in the middle of the room's bounding box, which can be a 1-cell corridor (76 of 204 styles); exit unreachable, checker silent | fixed round 5, awaiting critic | critic4-api-heldout C4-5 |
| API-39 | HIGH | invisible lava: restyle, reset or replaceTexture on a lava floor changes the picture but keeps hazard:'lava'; checker silent | fixed round 5, awaiting critic | critic4-api-heldout C4-6 |
| API-40 | HIGH | the API hold sticks after a release the browser never reports (Alt+Tab): every script call answers busy for ever and hovering the map keeps painting | fixed round 5, awaiting critic | critic4-api-heldout C4-2 |
| API-41 | MEDIUM | right-click menu and Properties sliders act on the live selection: a script that changes the selection meanwhile redirects the owner's action (erase 80 cells of room B instead of 4; light goes to room B) | fixed round 5, awaiting critic | critic4-api-heldout C4-3, C4-4 |
| API-42 | MEDIUM | design: "a room" is every area joined without a door, so rooms linked by connect() corridors restyle and select as one (106 cells); AI_GUIDE doesn't warn | fixed round 5, awaiting critic | probe |
| API-43 | LOW | textures({search: 50,000 words, match:'any'}) freezes 2.6–2.9 s | fixed round 5, awaiting critic | critic4-api-heldout C4-8 |
| API-44 | LOW | boss name of 100k letters accepted; 80 emoji refused as "160 letters"; restyle/reset replace sky ceilings (undocumented); replaceTexture({surface:'step'}) counts every floor cell | fixed round 5, awaiting critic | probes |
| API-45 | LOW | createRoom off the map's edge returns nothing and lastError() is null | open | critic5-rcw |

### GEO: geometry, stairs and the build system (builder BUILD, 2026-12-07)

| id | sev | bug | status | test |
|---|---|---|---|---|
| GEO-1 | HIGH | staircases were read from their shape only: a staircase drawn one cell beside another, across another, or beside stairs from an old project was merged with it or split by it, so Remove stairs / the eraser took too much or too little (root of EDT-43) | fixed, awaiting critic: runOn (stairs.ts) only joins cells with the same stair number, goes on past a crossing stair (StairRun.over), and old unnumbered stairs never take in numbered cells | stairs.test.ts "side by side, the second one cell later", "crossing staircases drawn one after the other", "beside stairs from before they were numbered"; critic5-editor-heldout HO6/HO7b/HO7c/HO9 |
| GEO-2 | MEDIUM | Stairs tool on Auto, on an upper floor with nothing above to climb to: the drag built stairs UP into nothing (a dead end) when the owner meant to go down (EDT-46 M3) | fixed, awaiting critic: the stairs go on the floor below, climbing back up to where the drag started, and this floor gets the opening; preview says "N steps down to <floor>" | stairs-acceptance.spec.ts "N: … a basement reached by stairs dragged DOWN" |
| GEO-3 | HIGH | sfm.createStairs with direction 'next-floor' (and the toolbar's old "next floor" direction) built the stairs but never cut the opening in the floor above, unlike the editor's drag: the API and the editor made different geometry for the same stairs | fixed, awaiting critic: both go through stairs.ts buildStairs, which opens the floor above whenever the stairs climb exactly to it | regression-envs.spec.ts (the facility) |
| GEO-4 | MEDIUM | removing stairs left their drawn top stair standing when it was level with the room they meet (a one-cell ledge in the corridor), and stairs dug down into a pool went back to the pool bottom (a dry pit, EDT-46 X4) | fixed, awaiting critic: a drawn end stair at another height than the floor they go back to is part of the staircase; numbered stairs go back to the floor beside them when that is all one height | stairs.test.ts "stairs drawn down into a pool …" |
| GEO-5 | MEDIUM | sfm.buildLevel: a link with `door` and a corridor 2 or 3 wide put the door in the middle of a wall gap as wide as the corridor, so it was not set in a wall (the checker's door-frame warning on every such door; found by the industrial regression environment) | fixed, awaiting critic: the wall cells beside the door close up again (build.ts, GEO-5 block) | build.test.ts "doors on wide corridors"; regression-envs.spec.ts industrial |
| GEO-6 | HIGH | owner (build 3e19165): in the 3D view the tools did nothing until B or Build was pressed; a click with the Eraser (or Select + Del) only looked round, so "delete tool doesnt work in 3d mode" | fixed, awaiting critic: in the full 3D view any tool but Grab is Build mode (the Build button shows it; off picks Grab, on picks the tool there was); Map + 3D keeps its Build switch | view3d-owner-tools.spec.ts (5 tests, real mouse and keys) |
| GEO-7 | MEDIUM | owner: no right-click menu in the 3D view (the map has one) | fixed, awaiting critic: a right-click without dragging opens the map's own menu (contextItems, shared) on the object, wall, door or floor under the pointer; a right-drag still looks round | view3d-owner-tools.spec.ts "a right-click in 3D opens the map's menu" |
| GEO-8 | MEDIUM | the map's Eraser made any cell empty space at once (doors, objects, walls and all), unlike the 3D Eraser, which takes one layer a click | fixed, awaiting critic: both use map/peel.ts (objects, wall, door, window, lift, stairs, floor over stairs below, then bare floor last; the hover says which, the last in red); a drag takes one layer a cell, and erases bare floor only when begun on bare floor | eraser-layers.spec.ts, peel.test.ts |
| GEO-9 | HIGH | owner (build 2892f05, third report): in 3D a change was drawn again only 200 ms to 2 s later, so a second click on a wall just erased met the old picture and took the next layer: the wall's floor went to empty space, which shows in 3D as a wall ("replaces it with another wall") | fixed, awaiting critic: whatever the 3D view changes is drawn at once (view3d.refresh); while building on a quick map every change is; a click on a picture still behind the map only brings it up to date and says so | view3d-delete-owner.spec.ts "a click on a wall that was just opened …" |
| GEO-10 | HIGH | empty space (and the map's border, and an empty cell under something built on a floor above) is drawn in 3D as a wall in the wall's texture, but the 3D pointer went straight through it: it could not be hovered, selected or deleted, and the hover and click went to whatever lay behind it | fixed, awaiting critic: the pointer meets it where the game draws it (pick.ts edge); while building it has its own dark hatched look, never a wall's; hovering says "Edge of the level: nothing here to delete"; a click there does nothing and says so; Select clears the selection there | view3d-delete-owner.spec.ts (6 tests, both views), pick.test.ts "the edge of the level" |
| GEO-11 | HIGH | in 3D, Select + Delete and the right-click menu's Erase used the map's rule (a wall becomes empty space), so a deleted wall stayed a "wall" that could not be touched; Delete with the pointer off the 3D view did the same | fixed, awaiting critic: one 3D rule for the Eraser, Delete/Backspace (over the view or not, in full 3D) and the menu's Delete (build.ts deleteSelection, peel.ts view '3d'): objects go; a door, window or lift goes; stairs flatten; a wall between open floor opens up; an outer wall and bare floor become empty space (the edge of the level); nothing is ever built in its place; one undo step; the map's own rule is unchanged | view3d-delete-owner.spec.ts, peel.test.ts "the 3D view deletes" |
| GEO-12 | MEDIUM | Map + 3D: the tools did nothing in the 3D half until its own Build switch was found (a click only looked round); no persistent look for a selected object in 3D and the Select hover used the selection's colour; a click on nothing kept the selection; Delete with nothing selected did nothing silently (or deleted the object merely hovered) | fixed, awaiting critic: a tool picked works in the 3D half at once in both views; selected objects and walls show in solid cyan wherever the pointer is, the hover is dashed; a click on nothing or the edge clears the selection; Delete deletes only what is selected (or held), else says how | view3d-delete-owner.spec.ts "Select in 3D …" and the Map + 3D tests |
| GEO-13 | MEDIUM | a teleport destination was not drawn in the 3D view at all, so it could not be found, selected or deleted there (every other object can) | fixed, awaiting critic | src/editor/view3d/preview.ts (marker drawn in the editor only, never in the game); tests/e2e/view3d-delete-types.spec.ts |
| GEO-14 | LOW | stairs dragged in 3D: the preview did not say which part of the floor above they open, and its words ran off the right edge of the view when the drag ended near it | fixed, awaiting critic | src/editor/commands.ts handStairs (" · opens Floor 2 above them: 1 × 7"), src/editor/view3d/View3D.tsx (label kept inside the view); tests/e2e/view3d-stairs.spec.ts |
| GEO-15 | MEDIUM | owner's spec 7 §13A/F: built stairs could not be changed in 3D (turned 90°, moved, made wider or narrower, longer or shorter, sent to another height); the only way was to remove them and draw them again | fixed, awaiting critic | src/project/stairsEdit.ts (one change: the old staircase taken away, built again with buildStairs, same number; refused with a reason when it would not fit), src/editor/stairsEdit.ts, src/editor/components/StairsEdit.tsx (Properties), src/editor/view3d/build.ts (drag selected stairs with Select, green/red preview), View3D.tsx (right-click); tests/e2e/view3d-stairs.spec.ts, src/project/stairsEdit.test.ts |

### GEN: found while building the asset library

| id | sev | bug | status | test |
|---|---|---|---|---|
| GEN-1 | LOW | the game loop's first frame after a map is built gets a negative time step (HUD agent; clamped in the HUD only) | open | needs a test |
| GEN-2 | HIGH | (seen once, under load) a new project can start before browser storage is ready: "Browser storage is not available" | critic approved | needs a test |
| GEN-3 | LOW | the separately-served build re-downloads its 20 MB script to export and fails after the first export ("Failed to fetch"); the single-file app is NOT affected (world critic proved it offline). Blocks the browser suite (scenarios A, H) | critic approved | critic-world-cache.spec.ts |
| GEN-4 | HIGH | regression: build-level.spec.ts fails: "Laboratory sign goes on a wall, but there is no wall beside it" after today's room-style changes | fixed, awaiting critic | build-level.spec.ts |
| GEN-5 | LOW | possible regression: scenarios.spec.ts scenario C: `tools/sfm.mjs` reports success but writes no .sfm (engine agent) | fixed (test only): not a code bug. The release HTML was stale (old lab sign; rebuilt at checkpoint), and other Playwright runs emptied test-results mid-test; scenario files now go to their own temp folder | scenarios.spec.ts |
| GEN-6 | MEDIUM | the export dialog fetches the app twice at once; with a 16 MB+ bundle the second fetch fails on the served build (engine agent; likely the cause of GEN-3) | critic approved | gauntlet-shell.spec.ts, android.test.ts |
| GEN-7 | HIGH | every exported game carries every built-in pack picture (13.7 MB compressed and growing), not just the ones it uses | fixed, awaiting critic (horror web export ~48.7 -> 4.75 MB; big project 10.3 MB) | needs a test |
| GEN-8 | HIGH | `buildLevel` puts the player start (and keys, pickups, exit) in a room style's lava, acid or deep-water centre; the player dies at once and `problems()` says nothing (textures critic) | fixed, awaiting critic | room-styles.spec.ts, presets.test.ts |
| GEN-9 | MEDIUM | three "blocked" reasons in docs/catalog/claims/textures.json are false (storeys do stack; doors do close by themselves) | fixed, awaiting critic | claims |
| GEN-10 | MEDIUM | big solid trees in alpine, mountain and lake styles crowd the east wall middle, where a door goes | fixed, awaiting critic | presets.test.ts |
| GEN-11 | LOW | textures: two named "Bloodstained Tiles"; floor_desert looks like camouflage; trim_stairs_wood mostly grey; `roomPresets()` lacks group/centre; centre undocumented; size-4 middle props overlap the start | fixed, awaiting critic | presets.test.ts, help.test.ts |
| GEN-12 | LOW | the library ladybug is left out at every load (sheet.size 0.08 < 0.1); two insects have health 1 so Weak can't be lower (strength.test) | fixed, awaiting critic (ladybug size 0.12; lowest insect health 2; vitest 27/27) | strength.test.ts |
| GEN-13 | LOW | 390×844 window, touch controls off: the keyboard help text overlaps the weapon and ammo panel | open | critic-render ctx/new-phone.png |
| GEN-14 | HIGH | the standalone maker grew from 34.6 MB to 48.3 MB in one checkpoint (creature art 26 MB, weapon art 17 MB as PNG data URLs); over the 50 MB budget soon. WebP lossless is ~30% of PNG size for creatures, ~70% for weapons (same pixels) | fixed, awaiting critic (standalone 48.7 -> 18.6 MB, lossless WebP, pixel-exact) | needs a test |
| GEN-15 | LOW | a corner sign can lose both walls when two corridors enter at the same corner (clearDoorways in build.ts should drop wall props left with no wall) | open | props agent |
| GEN-16 | HIGH | standalone maker is 45.3 MB at df2d513 (creatures 41 MB of PNG, now WebP) and the weapon packs (26 MB of PNG) are not even loaded yet; it will pass the 50 MB budget once the weapon-pack loader lands | fixed, awaiting critic (44.2 MB with packs; weapon colours rounded 2 bits, builder ABX at chance; load 1.6 s) | checkpoint size |
| GEN-17 | LOW | tests/e2e/export.spec.ts fails: the Mac, APK and Android Studio zips (~1.8 MB) are under half the exported page (6.0 MB) because the page compresses well; the size check needs a sounder rule (compare unzipped content) or a real cause found | fixed, awaiting critic (QSV: the same as REL-1, whose fix checks the unzipped game page in each file; no real cause: the files were complete. export.spec.ts passes, 2026-12-07) | export.spec.ts (seen by the checkpoint builder 2026-12-07) |
| GEN-18 | LOW | src/runtime/critic-story.test.ts expects MANUAL.md to say "about N seconds to M minutes" but the music section says "6 seconds to just over 3 minutes"; align the manual wording or the check | fixed by TIDY (MANUAL now "about 6 seconds to 3 minutes"; longest is 192 s; story-safety.test.ts follows the new wording), awaiting critic | critic-story.test.ts |
| GEN-19 | LOW | A map only for Horde or Deathmatch/Team still showed "No exit: the player can't finish this map" with a Fix it that would put a level exit in an arena (seen on a generated Team map) | fixed by the coordinator (src/editor/problems.ts drops the note when the map is neither Campaign nor Co-op), awaiting critic | coordinator, from GENERATOR screenshots |

### Not yet implemented (not bugs; listed so nobody counts them as bugs)

- Field of view setting (the renderer is fixed at 90°).
- Crouch.
- A level select on the title screen.
- Confirmation questions on Restart and Exit (the owner decides).
- Trapdoors, secret doors, timed doors, spiral stairs, round rooms, walkways over other floors (the map is one floor per cell on a square grid).
- Spoken human dialogue made in code (only wordless voices, radio murmur and the device voice).

### Round 1 by severity

CRITICAL 29 · HIGH 34 · MEDIUM 38 · LOW 41 (142 rows, after duplicates).

### Story overhaul audit (2026-12-07)

Found by the story audit (docs/qa/STORY_AUDIT.md). Each test fails now, for the reason in its name.

| id | sev | bug | status | test |
|---|---|---|---|---|
| STY-30 | HIGH | the editor's Play button plays "every map in order": at the end of episode 1's last map, "Next" goes to the next map in the project list (even one in no episode), with no episode ending, intro or card | critic approved (story critic 6) | hunt-story-transitions.spec.ts STY-30, story-goto.spec.ts, story-goto.test.ts |
| STY-31 | HIGH | a dialogue choice cannot send the player to another episode or map: "goes to" offers only lines and the end, and no action loads an episode (so branching to episode 2 or 3 is impossible) | fixed, awaiting critic (after critic 6): a "go to" any episode or map in the project goes there. An episode the campaign leaves out, or a map in no episode (what a deleted episode leaves), is played as a side episode: its maps in its own order, then the game ends (campaign.ts gotoPlace; nextPos never runs from the campaign into a side episode or back). Saves keep the side episodes (`side`), so Continue comes back to them. A New episode made while there is one campaign joins it (toast; one Ctrl+Z). With two or more campaigns it joins none, and a toast says so. Checker: "goes to the map X, which is in no episode" (warning); "goes to the episode X, which is not in the campaign Y: played all the same, then the game ends" (note); "the episode X is in no campaign, and no go to leads there" (warning, on its first map). "Play this map only" still ends the game at a go to elsewhere (plan.only). Tested in Playtest and in the offline export, Continue included | hunt-story-transitions.spec.ts STY-31, story-goto.spec.ts, story-goto.test.ts, story-guards.test.ts (STY-31), story-anywhere.spec.ts (STY-31) |
| STY-32 | HIGH | a camera step added in the cutscene editor is placed at 0.5, 0.5, outside the map, so the cutscene shows empty sky ("cutscenes don't display") | critic approved (story critic 6) | hunt-story-editor.spec.ts STY-32 |
| STY-33 | HIGH | saving or exporting silently deletes a dialogue line's "play a cutscene" and a cutscene step that starts another cutscene; the API accepts both and the Playtest plays them, the export does not | critic approved (story critic 6) | hunt-story-export.spec.ts STY-33, hunt-story-audit.test.ts STY-33, story-goto.test.ts |
| STY-34 | CRITICAL | story flags from episode 1 are carried into episode 2 whatever the carry rules say; an episode 2 event that waits for a flag of the same name never runs (softlock when it opens the way on); it does run when the episode is picked from the episode select | fixed, awaiting critic (after critic 6): flags carried into a map that are already on as it starts fire its "A flag is turned on" events once, right after the start events (game.ts, after storyRunner.start). Checker note on that map: "waits for the flag met_iris, which only other maps turn on: when it is already on as this map starts (carried from an earlier map), the event runs then, once"; one nothing anywhere turns on "never runs". Tested: met_iris set on Gate, carried into Tower; "Iris waves" runs at Tower start in Playtest and in the export | hunt-story-transitions.spec.ts STY-34, story-guards.test.ts (flags carried), story-anywhere.spec.ts (STY-31/34) |
| STY-35 | HIGH | "Copy episode" keeps the same maps, so the copy and the original share every event, cutscene and objective: story added to the copy appears in the original | critic approved (story critic 6) | hunt-story-editor.spec.ts STY-35 (unchanged), story-maps.spec.ts, story-maps.test.ts |
| STY-36 | MEDIUM | the export plays "every map" by default even when the project has a campaign, with no warning: no episode select, cards, intros or endings in the exported game | critic approved (story critic 6) | hunt-story-editor.spec.ts STY-36, story-goto.test.ts |
| STY-37 | MEDIUM | Continue loses the journal: documents read before quitting are gone (the save keeps no journal) | critic approved (story critic 6) | hunt-story-export.spec.ts STY-37, story-goto.spec.ts (export Continue) |
| STY-38 | MEDIUM | nothing warns when one map is in two episodes of a campaign (the first new episode takes every map); the map is played twice and its story is shared | critic approved (story critic 6) | hunt-story-audit.test.ts STY-38, story-goto.test.ts |
| STY-39 | MEDIUM | nothing warns about a cutscene that no event, cutscene or dialogue starts; it is saved but never plays | critic approved (story critic 6) | hunt-story-audit.test.ts STY-39 |
| STY-40 | MEDIUM | the on-screen Skip button at a cutscene question relocks the mouse (relock() in Session.tsx ~1457), so clicking an answer does nothing; keys still work | critic approved (story critic 6) | critic4-es-heldout "STY-25, by mouse" |
| STY-41 | LOW | the map check ignores keys given by story "give" actions (dialogue gives a key → still warns locked-no-key and exit-unreachable) | REJECTED by story critic 7: the rule is right but problems.ts caches per map and its key ignores dialogue "give", so "A red-key door can never be opened" stays after writing the answer until another edit | story-keys.test.ts |
| STY-42 | LOW | at 640x360 with large text, the over-the-action question box covers the cutscene Skip button | critic approved (story critic 6) | c3copy-phone-caption-question.png |
| STY-43 | MEDIUM | owner: "assign each event to the specific map selected": Story tab must say which map it shows (map picker there), list only that map's events/cutscenes/objectives, Move/Copy event to map; dialogues/documents show "Used on" with This map/All filter | critic approved (story critic 6) | story-maps.spec.ts, story-end-to-end.spec.ts (same area on Docks), story-maps.test.ts |
| STY-44 | HIGH | owner: "character dialogue doesnt work" (+ "if im just doing it wrong make the process easier and simpler"): talking to a placed character in Playtest/export must work, and setting it up must be one obvious path (character Properties → Conversation, auto speaker, "E — Talk to <name>") | critic approved (story critic 6) | character-dialogue.spec.ts (Playtest + export), conversation.test.ts |
| STY-45 | MEDIUM | toolbar Play (the owner's "preview") on an episode's first map shows no episode card or intro (only the campaign's own Play does), so episodes look broken in preview; show them there, skip mid-episode, never on "Play this map only" | critic approved (story critic 6) | story-end-to-end.spec.ts (toolbar Play on Reception, Lab, Docks, Play this map only), story-goto.spec.ts |
| STY-46 | MEDIUM | an episode's own events (Episode.story, run on each of its maps) could only be made through the API: the editor had no place to see or change them | critic approved (story critic 7) | story-acc.spec.ts (episode event, Playtest) |
| STY-47 | MEDIUM | multiplayer co-op ignored "Plays in" and the episode's own events: a dialogue, document or story sequence of another episode played there, and episode events never ran | critic approved (story critic 7) | story-acc.spec.ts (episode event, co-op with a bot: its message shows, another episode's log stays shut); multiplayer.spec.ts |
| STY-48 | LOW | a zombie, soldier or other enemy-type creature can't be made a friendly, talking character per object | critic approved (story critic 7) | friendly.spec.ts (Playtest, bot co-op, offline export), friendly.test.ts, conversation.test.ts |
| STY-49 | MEDIUM | toolbar Play on the last map of an episode/campaign never shows the episode's ending or the campaign ending: at the exit it says "You finished the game!" and neither ending plays (owner: episode scripting not displaying in the preview) | fixed, awaiting critic: in a Playtest whose last map has an episode or campaign ending, the score screen's main button is "Continue to the ending". It plays the episode ending, then the campaign ending, then the end screen (GameShell passes `endings` to Session) | story-anywhere.spec.ts (STY-49) |
| STY-50 | MEDIUM | a dialogue answer that both gives items and goes to another map loses the items (red key + shotgun gone on arrival) | fixed, awaiting critic: at the end of a map the game takes whatever the story gave at the player's feet (game.ts takeGiven, before finished). Keys now carry to the next map like weapons (carry.keys). Tested: an answer gives a shotgun and the red key and goes to Yard; both are there on arrival | story-anywhere.spec.ts (STY-50) |
| STY-51 | MEDIUM | two people with the same name share one speaker: renaming one renames the name over the other's lines | fixed, awaiting critic: renaming someone who shares a speaker with another person gives them a speaker of their own (same look, new name), so the other keeps their name. Alone with a speaker, a rename still renames it | story-anywhere.spec.ts (STY-51) |
| STY-52 | MEDIUM | in "What they say", deleting the only line silently deletes every answer and reply (Ctrl+Z restores) | fixed, awaiting critic: the only line's delete button is greyed out while answers follow it ("The answers come after this line: delete them first, or change its words"). With two lines either can go, and the answers stay | story-anywhere.spec.ts (STY-52) |
| STY-53 | LOW | story polish: "Used on" says "Not used on a map yet" for the campaign intro sequence; Playtest episode card has only "Begin", Esc does nothing; an empty answer shows as "1 " with no warning; a "go to" loop runs forever with no warning; the shortcut list lacks F5/Shift+F5; F5 in a text box may reload the page (unverified); after a cutscene ends by itself mouse-look does not come back, no hint; SFM_API.md lacks `dialogue` on friendly creatures; on small phones (640x360, 568x320) the cutscene question starts scrolled past its first line | fixed, awaiting critic: a story sequence lists the campaigns and episodes it opens or ends ("Used as: the campaign X introduction"). The Playtest episode card has "Back to the editor" (Esc too). An answer with no words shows as "…", and the checker warns. Start-event "go to"s that loop warn on each map of the loop. The key list has F5 and Shift+F5. F5 in a text box keeps the text and plays (never reloads). A cutscene that ends by itself gives mouse-look back, or shows "Click to look around" (Session asks for mouse-look once at a time: two requests at once made the browser let go in between, which paused the game). A question in full is read from its first line (640x360, 568x320). SFM_API.md: `name` and `dialogue` on friendly creatures | story-guards.test.ts (STY-53), story-anywhere.spec.ts (STY-53) |
| STY-54 | LOW | test gaps from critic 6 mutants (no builder test catches): sty36-default, sty40-ending, sty35-warning-level ("plays only in another episode" demoted to a note), sty43-floor (event moved to the wrong floor), sty45-campaign-intro | fixed, awaiting critic: each mutant is now caught. sty36-default: the first campaign becomes what the export plays. sty40-ending: a "go to" answer in a dialogue over the action keeps the mouse free while the reply is said. sty45-campaign-intro: Play on the first map shows the campaign intro, then the card. sty35-warning-level and sty43-floor: unit tests. Checked against this build: sty36, sty40 and sty45 each fail their test | story-anywhere.spec.ts, story-guards.test.ts (guards) |
| STY-55 | MEDIUM | friendly → enemy → Save → reopen → Friendly again: "What they say" is empty (normalize.ts ~516 drops props.dialogue when the thing cannot talk) | open | critic7-story-heldout |
| STY-56 | MEDIUM | touch controls: auto-fire and aim help target friends the player only looks at (game.ts applyAssist targets any creature that sees the player) | open | critic7-story-heldout |
| STY-57 | MEDIUM | hidden softlocks with story keys: a guard standing behind the door his key opens is not flagged (storyGivenKeys counts the key as had from the start); a friend who gives a key can be shot dead with no warning | open | critic7-story probes |
| STY-58 | LOW | friendly polish: friends show the red enemy marker in the editor and a friendly Warlord's title reads "(BOSS)"; "Show a document" lists documents by name not title; "Get to an object" cannot point at a decoration; a cutscene's give counts even if it never plays; test gap U7 (cutscene give) | open | critic7-story |
| STY-59 | HIGH | owner (event window): picking in the "…do this" drop-down looked like the setting: no box to type a message in, "change the darkness doesn't save", "changed it to finish the map but it went back to the message"; an action's kind could not be changed | fixed: the chosen action's boxes show at once (filling them adds it); ones with nothing to fill in are added on pick (cutscene steps too); each action card's kind is a drop-down (the words kept); "Add what happens:" / "Add another:"; "On map: …" (or "Episode: …") at the top and "When … → … (saved)" under the actions | story-event-draft.spec.ts, story-every-option.spec.ts |
| STY-60 | HIGH | owner: words the player reads could only be typed in another tab ("Start a dialogue", "Show a document", "Play a story sequence", "Play a cutscene"; a document object's text) | fixed: typed where it is set up (event window, cutscene steps, the object's Properties): it makes the dialogue / document / sequence / cutscene and links it; one chosen shows its words, "Edit…" opens it and Done comes back to the event | story-every-option.spec.ts |
| STY-61 | MEDIUM | "When the player reaches the exit → Show a message" showed nothing: the score screen hides messages | fixed: the words said as the map ended are on the score screen | story-every-option.spec.ts |
| STY-62 | MEDIUM | an event that gives a weapon and says something: the "You got the …!" notice (the item is taken the next frame) replaced the event's words | fixed: the notice goes under the words | story-every-option.spec.ts |
| STY-63 | LOW | a message vanished after 2.6 s of real time even while the game was paused (or its clock held), so it could be missed | fixed: it also waits for 2.6 s of play | story-every-option.spec.ts |
| STY-64 | MEDIUM | "Change the music" listed only the project's own sounds: a new project could pick only "Silence" | fixed: the built-in tunes are listed; one picked joins My files (one undo step) | story-every-option.spec.ts |
| STY-65 | LOW | an event with no actions, or a message with no words, said nothing anywhere | fixed: amber "Does nothing yet" in the Story tab; map check warnings event-empty / event-blank (episode-event-… for an episode's) open the event | story-words.test.ts, story-every-option.spec.ts |
| STY-66 | LOW | polish seen in the sweep: "Play a sound" starts as the game sound "Changing weapon"; there is no action that changes objectives (an objective completes when an event runs: Game settings → HUD) | open | story-every-option.spec.ts |

### Acceptance test: THE SIGNAL BELOW (2026-12-07)

Phase A of the acceptance test in docs/catalog/requests/acceptance-signal-below-2026-12-07.md: the campaign and all of
MISSION 01 built through the visible editor (Playwright clicks and keys), then played with the real controls.
Entries with repro steps: docs/qa/acceptance/TEST_LOG.md. Specs: tests/acceptance/signal-below/ (run with
playwright.acceptance.config.ts). The brief's USABILITY counts as LOW here unless it blocks a beginner.

| id | sev | bug | status | test |
| --- | --- | --- | --- | --- |
| ACC-1 | MEDIUM | the first "New episode" silently takes every map in the project (here all three missions), so Mission 01's episode would also play Missions 02 and 03 unless each is taken out by hand | critic approved (story critic 7) | story-acc.spec.ts ACC-1, story.spec.ts |
| ACC-2 | MEDIUM | the Stairs tool builds its steps with the current floor brush even when that is "Opening (hole)" (left over from cutting the stairwell above), so every step is a hole; Problems only says "openings have nothing underneath" | critic approved (editor critic 4) | 02-m01-floors.spec.ts without its two brush lines before the Stairs tool |
| ACC-3 | LOW | a key has no "Hidden" switch, so an event cannot reveal a keycard (enemies, weapons and pickups can be hidden); nothing tells the maker why | critic approved (story critic 7) | story-acc.spec.ts ACC-3 (Playtest + offline export) |
| ACC-4 | LOW | Game settings → HUD → an objective's object list shows every thing on the map (220 here, 181 of them room-style furniture) and names documents only "Document · Floor 2 · 24,14", not by title | critic approved (story critic 7) | story-acc.spec.ts ACC-4, objective-targets.test.ts |
| ACC-5 | LOW | a new wall sign keeps the EXIT template's green board and running-man picture whatever words are typed, so "STORAGE" or "SECURITY OFFICE" looks like an emergency exit; long words shrink until unreadable a few cells away | critic approved (story critic 7) | 03-m01-things.spec.ts, shots acc5-*.png |
| ACC-6 | MEDIUM | F5 and F9 do nothing while playing: Session.tsx's key handler calls preventDefault for F5/F9 and then returns on `e.defaultPrevented`, so quick save/load is never reached; no "Game saved", no "Load your save" after a death (pause menu Quick save works) | critic approved (story critic 7) | 05-m01-playtest.spec.ts, shot acc6-no-load-after-f5.png |
| ACC-7 | MEDIUM | after dying the game keeps the mouse captured, so the death screen's "Load your save" cannot be clicked (no cursor; the click goes elsewhere); with F9 broken (ACC-6) the only way back to a save is Esc → pause menu → Load. Session.tsx frees the mouse for the end-of-map screen but not on death. LOW once ACC-6 is fixed | critic approved (story critic 7) | 05b-m01-death.spec.ts, shot acc7-death-screen.png |
| ACC-8 | LOW | keys can't be set to be used up (always kept); the brief asks the maker to choose kept or consumed | open | acceptance T-6 (not testable) |
| ACC-9 | MEDIUM | Problems' "Solid objects stand in the way … to any exit" names the wrong objects: validate.ts (~720–727) counts the cell of *another* solid object as "only reachable without solids", so any two solid decorations side by side (a tank beside a bench in a room corner) are listed, and the real blocker can be left out of the three shown. On M03 it named "the deco_specimen_tank at (23, 19), the organic growth at (31, 19) and the deco_specimen_tank at (31, 31) and more" (abandoned lab corners, in no one's way); the blocker was a solid chair in front of the security room door at (37,17), which the owner has to find alone. Fix: validate.ts exit-blocked: a cell holding another solid object no longer counts as the cut-off side; solid objects side by side make one block, and of a block only the ones standing between both sides themselves are named (else the two ends, for a row in a narrow way). Built-in decorations go by their names ("the specimen tank", not deco_specimen_tank). Tests: src/project/door-way.test.ts (corner pairs + chair in front of the way out → only the chair; a row of rocks → only the one in front; two barrels in a 1-wide way → both) | fixed, awaiting critic | 08-m03-story.spec.ts (phase B run 3; TEST_LOG T-17) |
| ACC-10 | LOW | a room style's solid furniture stays where it was placed when a door is cut in that wall afterwards: the Security style's chair ended up right in front of the new door (M03 37,17) and the Cave style's rocks in front of two corridor doors (M03 27,33 and others), blocking the way; nothing moves them or warns at the door (only the exit check above, if the way to the exit happens to depend on it). Fix: src/project/door-way.ts clearNewDoorways: the Door tool, the Properties panel's door and the Corridor tool move solid floor furniture standing right beside a new door or opening to the nearest free spot by a wall (not beside a door, not closing a narrow way, within 6 cells, same height), or take it away when there is none; one undo step with the door; a toast names what moved where ("Undo puts it back"). Scripts (sfm) are left as they are. Tests: src/project/door-way.test.ts; tests/e2e/acc-rows.spec.ts (Door tool click, toast, problems clear, Ctrl+Z puts the chair back) | fixed, awaiting critic | 08-m03-story.spec.ts (deletes them by hand; TEST_LOG T-17) |
| ACC-11 | MEDIUM | the event/cutscene action "Change the darkness" does not do what its slider says: the editor shows the level as "N% dark" (StoryDialogs.tsx ~581), but the game uses N as the *minimum* light, higher = brighter, and takes the brighter of it (N × 0.75 %) and the room's own light (game.ts ~6699–6700). So it can never darken a room lit by a room style (light 60–80 here) and only lightens dark corners. Mission 02's "Signal revelation" (0 / 60 / 0 % dark, meant as the lights failing) and the generator's "15% dark" changed nothing on screen: mean brightness of the view stayed 72.9 at darkness 0 and at 60 in the research office (room light 75), and 66.9 → 66.8 at the switch in the generator room (room light 60) while the game's own value went 0 → 15 (shots b09-04b-*, b09-14/15). The brief's "the lights flicker" cannot be made in a lit room this way. Fix: the event value now means what the slider says, N% dark: N% of the map's own light (cells, sky, ambient) is taken away by a new renderer factor (uDim), lit rooms too; the flashlight, lamps and gunfire are not dimmed; the weapon in hand dims with the room; goggles still light all. Old saves and projects keep their number (it is now read as % dark). state().story.darkness reports that % (0 = as built). The slider says "0% dark (the map as built)"; a new action starts at 50%. Measured (tests/e2e/acc-rows.spec.ts, room light 75): view brightness 51.0 → 21.5 at 60% dark → 51.0 back at 0%, the same in Playtest and in the exported HTML | fixed, awaiting critic | 09-m02-playtest.spec.ts (darkness value and screenshot brightness) |
| ACC-12 | MEDIUM | an objective on a flag typed with capitals ("SIGNAL_DISCOVERED", as Part 6 writes it) never completes in Play straight after typing it: HudTab.tsx (~319) stores the text as typed, events and dialogues store flags in lower case, and the check is an exact match (hudProbe.ts ~100); only saving and reopening (normObjective in story.ts ~1014) lower-cases it. Seen in play: typed in Game settings → HUD, Play, read the terminal: the flag signal_discovered is on, the objective "Find out where the signal comes from" stays open (shots b09b-01/02); the same objective opened from a backup (stored lower case) ticks off. Fix: one flag name everywhere (flagName: lower case, underscores): the HUD tab stores it so on leaving the box, sfm.story.addObjective too; the objective check, conditions (game world), set/clear (game.setFlag), flag triggers (storyRunner) and carried/saved flags (start and restore) all match by flagName, so objectives already stored in capitals and old saves work. Tests: src/runtime/flag-names.test.ts; tests/e2e/acc-rows.spec.ts (typed SIGNAL_DISCOVERED in Game settings → HUD, Play, the event turns signal_discovered on, the objective ticks) | fixed, awaiting critic | 09-m02-playtest.spec.ts, second test |
| ACC-13 | LOW | the death screen's **Restart** button sits in the middle of the screen, right under the crosshair (about 800,477 on a 1600 × 940 view; the crosshair is at 800,470), and since the ACC-7 fix the mouse is let go there at the moment of death. A click there (a shot fired a moment too late, or a click to get the mouse back) restarts the map from its start and throws away the run, even when a quick save exists ("Load your save" is the second button). Seen once in phase B: the playtest's own click to capture the mouse, made just after a death on Mission 03, restarted the map; a player's late shot was not seen. Fix: Session.tsx death screen: the buttons sit in a row well below the crosshair (styles.css .play-dead-actions), take clicks only 0.7 s after death (disabled until then), and with a save "Load your save" is first and the main button, and Enter / a controller's A load it ("Restart the map" second); without a save Restart is the main one as before. Test: tests/e2e/acc-rows.spec.ts (late click in the middle ignored, positions, order, Enter loads the save) | fixed, awaiting critic | 10-m03-playtest.spec.ts run 1 (TEST_LOG T-20); shot p14b-death-screen.png |
| ACC-14 | MEDIUM | an event that starts when the player uses a switch (Story → event → "The player uses an object (switch, button, computer…)") loses its own **Show a message** action: the player sees "The switch clicks. Nothing seems to happen." instead. tryUse (src/runtime/game.ts ~3888) fires the event first (its message shows at once), then useSwitch (~3948) says "Nothing seems to happen" because the switch itself opens no door or lift, so the event's message is replaced. In Mission 02 the generator lever's event opens the elevator-control door on B2, changes the darkness and says "POWER RESTORED. ELEVATOR CONTROL ONLINE ON LEVEL B2."; the player is told nothing happened. Both 09 runs that pressed the lever saw it (sounds "lever", door opened, message never shown). Expected: no "nothing happens" line when the use started an event. Fix: game.ts tryUse: a switch whose use started an event (storyRunner.count went up) no longer says "Nothing seems to happen" over the event's message; a switch with no event, door or lift still does. Also the map check no longer lists such a switch as "does not do anything yet". Tests: tests/e2e/acc-rows.spec.ts (POWER RESTORED shown; the plain switch still says it clicks), src/project/door-way.test.ts (the check) | fixed, awaiting critic | 09-m02-playtest.spec.ts runs 09#3 and 09#4 (TEST_LOG T-18); verified by reading source |
| MPX-1 | MEDIUM | a co-op guest who died and came back at the team's checkpoint was never accepted by the host: the host only took a guest back at a player start (startNear), so it kept the guest dead/frozen where it fell while the guest walked on, and its shots and pickups were ignored. Fix: src/runtime/game.ts startNear also accepts the team's checkpoint and a spot beside the host in co-op (after the same wait). Test: tests/e2e/mpx-online.spec.ts co-op test (guest back at the checkpoint, host shows it there) | fixed, awaiting critic | NET Stage 0 audit (reading game.ts moveTrust) |
| MPX-2 | MEDIUM | nobody could join a game once the host had started: HostLobby.addGuest refused every guest while playing, and other guests kept a frozen figure of a guest who left mid-game (only the host's game removed it). Fix: src/net/lobby.ts joins a map in progress (host picks the spawn, catch-up 'sync' of keys/doors/pickups/enemies/checkpoint), every guest's game follows the roster (followRoster). Tests: src/net/mpx.test.ts; tests/e2e/mpx-online.spec.ts (all three) | fixed, awaiting critic | NET Stage 0 audit |
| MPX-3 | LOW | player caps were 8 for every mode (co-op too) and bots could fill every slot, so a person could not join a bots game. Fix: caps from PLAYER_CAP (co-op 4, others 8); the newest bot makes room for a person; choosing co-op takes extra bots out. Tests: src/net/mpx.test.ts caps; tests/e2e/mpx-online.spec.ts deathmatch with 7 bots | fixed, awaiting critic | NET Stage 0 audit |
| MPX-4 | LOW | (not fixed, by design for now) an offline "Play with bots" game has no Invite a player: it has no connection to invite into. Workaround: Host a game with bots instead (bots fill the free slots, people can join). Also manual-only (not automatable on one computer): networks that block direct connections, a connection that drops mid-game, invites older than 30 minutes, ping display on a slow line. Manual check: two computers on different networks, Host → Invite from the Esc menu mid-map → Join a game → paste the reply; pull the guest's network cable: the guest is told "Your connection was interrupted…" and the host's list should show "not answering" (after 6 s), and the guest should go once the browser closes the connection (not verified by NET: needs two networks) | open | NET |
| MPX-5 | MEDIUM | a join could hang for good on "The host is choosing." (connected, empty player list): a message that came on the reliable channel before the quick channel had opened, or before the lobby took the connection, was dropped (peer.ts set its message handler only once both channels were open, and the pipe's default handler threw messages away), so the guest's hello was lost now and then. Seen once in 4 runs of the co-op test in tests/e2e/mpx-online.spec.ts. Fix: src/net/peer.ts keeps such messages and hands them over in order to whoever takes the pipe. Test: tests/e2e/mpx-online.spec.ts (all three, repeated runs) | fixed, awaiting critic | NET, mpx-online.spec.ts co-op run 3 |

### REL: releases, export choices and Import from Another Project (builder RELEASE, 2026-12-07)

| id | sev | bug | status | test |
|---|---|---|---|---|
| REL-1 | LOW | export.spec.ts went red: it expected the Mac .zip, .apk and Android Studio .zip to be over half the size of the game page, but the page now packs to about 30% (the files were complete). Fix: the test checks that each holds the whole game page instead. | fixed, awaiting critic | tests/e2e/export.spec.ts |
| MPX-6 | LOW | (owner request, not a bug) down, not out in horde and for bots: horde.revive setting (new games on, older off); bots are downed and revived like people; the nearest free bot goes to revive a team mate when no foe is within 6 cells; not revived in 15 s: horde out until the wave is beaten, co-op back at the checkpoint; everyone down ends a horde. Note: co-op with only bots now uses down, not out too (it needed another person before); tests/e2e/checkpoints.spec.ts co-op test turns revive off to keep testing the checkpoint return. Tests: tests/e2e/mpx-revive.spec.ts (bot revives player, player revives bot, timeout + everyone down, online guest revives host); src/net/mpx.test.ts settings | fixed, awaiting critic | NET |
| GMD-1 | MEDIUM | Team deathmatch: a fighter could start at one of the game's made-up shared spots instead of its own team's start. pickStart mixed the team starts with the spots added when a map has fewer than 6 starts, so a red player could appear on the blue side. Fix (runtime/game.ts pickStart): Team mode uses the team's own starts and falls back to shared spots only when the team has none or all are taken. | fixed, awaiting critic | src/runtime/game.ts; tests/e2e/modes-editor.spec.ts "team starts" |
| GMD-2 | LOW | New projects have multiplayer on (spec 1 §3.1), so every export carried the horde creatures and boss, even with no Horde map. Fix (export/builtins.ts): only the modes the title screen offers (on, and with a map) bring in their pictures. | fixed, awaiting critic | src/export/builtins.ts; src/export/builtins.test.ts |
| MPX-7 | LOW | (owner request, not a bug) match rules: deathmatch/team play to score and time limit with No limit (both No limit: the host ends it with Esc → End the match, also with bots), tie (sudden death or draw), back after dying, spawn protection 0–3 s (firing ends it), start with (starting weapons / pistol only / every weapon), power-ups on/off, team auto-balance; horde waves or Endless, refill between waves (none / ammo / ammo and health, guests get a 'refill' event), tougher each wave (% health), team lives (Unlimited or N). In Game settings → Multiplayer (src/player/MatchRules.tsx) and per match on the setup screen (Match rules; sent in StartInfo.rules). Older games normalize to how they played. New games get spawn protection 2 s in deathmatch/team: a test that shoots a bot in its first 2 s would now see no damage. Tests: tests/e2e/mpx-rules.spec.ts; src/project/rules.test.ts legacy values | fixed, awaiting critic | NET |
| TDY-9 | LOW | A saved project did not read back byte-for-byte: new projects wrote the team rule "friendlyFire" in another place than reading a file puts it, so save → open → save changed the file (map-size.test "opens unchanged"). Fix (project/multiplayer.ts DEFAULT_MULTIPLAYER.team): same order as normalizeMultiplayer. | fixed, awaiting critic | src/project/multiplayer.ts, map-size.test.ts |
| MGN-1 | MEDIUM | Map generator (unreleased): 4% of maps fell back to the simpler variation. Causes: stair heights dropped links in versus maps (dead ends), big caverns split in two, the frame budget judged by map width not the chosen size, too much health on big co-op maps. Fix: heights repaired instead of links dropped, caverns joined, budget by size, health per fight, furniture thinned; fuzz test now fails at 1% fallbacks (1,000 maps: 0). | fixed, awaiting critic | src/project/generator/geometry.ts, populate.ts, check.ts |
| MGN-2 | LOW | Map generator (unreleased): about 40% of complexity 3–5 maps came out on one floor level (town, mixed and wilderness settings: links too short for stairs). Fix: some links get room for a storey of stairs (rooms next to yards too). Now about 26%, mostly towns. | fixed, awaiting critic | src/project/generator/geometry.ts (stretchLink) |
| MGN-3 | LOW | Map generator (unreleased): deathmatch and team starts could be in sight of each other or of a power weapon, and the strong weapons all went in one spot. Fix: power weapons spread over the middle, high ground and far loops; starts kept out of their sight; Fairness score checks it. | fixed, awaiting critic | src/project/generator/populate.ts, score.ts |

### Q3D: QA of 3D select, delete and stairs (fresh eyes)

| id | sev | bug | status | test |
|---|---|---|---|---|
| Q3D-1 | HIGH | owner's complaint, Map + 3D: a wall selected with Select in the 3D half, then Delete pressed with the pointer resting on the map half (or anywhere off the 3D view), took the map's rule: the wall became empty space, which 3D draws as the edge of the level (a "wall" that cannot be deleted) | fixed, awaiting critic: what was selected in the 3D half is deleted the 3D view's way wherever the pointer is (build.ts selectedIn3d, shortcuts.ts); a selection made on the map keeps the map's rule | tests/e2e/qa-3d-owner.spec.ts "Map + 3D, select (pointer moved off the view before Delete)" |

### QPL: QA of game preview and gameplay, modes and multiplayer (checker QPL, 2026-12-07)

| id | sev | bug | status | test |
|---|---|---|---|---|
| QPL-1 | MEDIUM | Match rules number boxes (setup screen and Game settings → Multiplayer: Play to score, Time limit, Waves, Team lives, Back after dying, Spawn protection, Tougher each wave) could not be retyped with the keyboard: emptied with Backspace the box jumped to its lowest number (1), so typing 1 for a one-minute match gave 11, typing 5 gave 15. Fix (src/player/MatchRules.tsx NumberBox): the box keeps what is typed (empty stays empty), each number counts at once within its limits, leaving the box shows the number in use. | fixed, awaiting critic | tests/e2e/qa-play-rules.spec.ts (typed with Backspace) |
| QPL-2 | LOW | Results and the HUD said "Tester wins with 1 kills!" and "1 kills" (sudden death usually ends on 1 kill). Fix: killsText in src/runtime/match.ts ("1 kill", "3 kills"), used by the results and MatchHud.tsx. | fixed, awaiting critic | tests/e2e/qa-play-rules.spec.ts sudden death |
| QPL-3 | LOW | Horde "Team lives": the lives left were never shown on the HUD (only a passing kill-feed line when someone was out), so players could not see how many were left. Fix (src/player/MatchHud.tsx): "N team lives left" in the top strip when Team lives is set. | fixed, awaiting critic | tests/e2e/qa-play-rules.spec.ts horde |
| QPL-4 | LOW | Sudden death: when time ran out on a tie the clock just disappeared; only a passing message said the next kill wins. Fix (src/player/MatchHud.tsx): "Sudden death: the next kill wins" shows where the clock was until the match ends. | fixed, awaiting critic | tests/e2e/qa-play-rules.spec.ts deathmatch rules |
| QPL-5 | LOW | MPX-4 checked against spec 1: §7.1 asks for Invite a player in the host's pause menu of a hosted game (lobby and mid-game, both work: tests/e2e/mpx-online.spec.ts), and §6.4 keeps "Horde with bots" (offline, must work with no connection) apart from "Online Horde"; a game hosted online takes bots too. So an offline bots game with no invite is not against the spec, but its pause menu gave no clue how to play with friends. Fix (src/player/MatchMenu.tsx): the offline game's Esc menu says "This game is on this computer only. To play with friends, choose Host an online game: add bots there, and friends can join at any time." MPX-4 stays as designed. | fixed, awaiting critic | tests/e2e/qa-play-rules.spec.ts team test |

### QSV: QA of save, load, export, import and the asset library (checker QSV, 2026-12-07)

| id | sev | bug | status | test |
|---|---|---|---|---|
| QSV-1 | LOW | A saved project still did not read back byte-for-byte (after TDY-9): with title music (sfm.setTitleMusic or the Music window) or own pixel art (sfm.addArt, Draw a texture), save → close → reopen wrote a different file: settings.titleMusic was added at the end of the settings (reading puts it after the title) and an own picture's pixelArt came before its category (reading puts it after). Same content, different bytes. Fix (src/editor/store.ts setTitleMusic, saveArt): the keys go where reading a file puts them. | fixed, awaiting critic | tests/e2e/qa-save-roundtrip.spec.ts (backup text identical after reopen) |
| QSV-2 | LOW | Opening a damaged project file (Home → Import project, or Import from another project) said "The project file is damaged (it is not valid JSON).": "JSON" is jargon (spec 1 §13). Fix (src/project/normalize.ts, package.ts): "The project file is damaged: it is not a valid Simple FPS Maker project file." (the inside of a backup file: "…inside this file is damaged…"). | fixed, awaiting critic | tests/e2e/qa-save-damaged.spec.ts (ten damaged files, no jargon) |
| QSV-3 | LOW | (test only) release.spec.ts "11.7" went red: its exported game has two campaigns, so New game now opens Campaign Select (spec 1 §6.2) and the test waited for the map that never came (skipping the select went back to the title). The game was right. Fix: the test checks that Campaign Select opens on the campaign the export plays (the imported one) and presses Play there. | fixed, awaiting critic | tests/e2e/release.spec.ts 11.7 |
| MGN-4 | LOW | Map generator (unreleased): on open ground (wilderness, towns) the player could start facing the map's edge or a wall a step away (no doorway to face). Fix: the start faces the next area, and turns to the longest clear view if a wall is within 3 cells (260 sample maps: 14 before, 0 after). | fixed, awaiting critic | src/project/generator/populate.ts (startFacing) |
| MGN-5 | LOW | Endless mode (unreleased): in one browser run the run code on the second map's card differed from the first's (map 2 made from another run code). Not reproduced in 5 later runs; the test now checks the code stays. Cause unknown. | open | src/player/EndlessRun.tsx, tests/e2e/endless.spec.ts |
| QPL-6 | LOW | The match rules' number boxes and lists (Game settings → Multiplayer and the match setup screen: Waves, Refill, Tougher each wave, Play to score…) were the browser's own light boxes in the dark windows, unlike every other box (seen in screenshots). Fix (src/styles.css, under .mpx-rule): the same dark box, border and font as the app's other lists. The .toggle position: relative change looks right: every switch's hidden box sits in its own row and a click on each switch flips it. | fixed, awaiting critic | tests/e2e/qa-play-toggles.spec.ts (screenshots in .agents/qpl/pw-files) |
