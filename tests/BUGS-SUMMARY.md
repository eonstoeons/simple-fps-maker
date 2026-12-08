# Open bugs: one-page summary (2026-12-08, ~15:30)
The full ledger is [BUGS.md](BUGS.md). A row counts as open here unless its status says fixed or approved.
Open now: **0 CRITICAL, 0 HIGH, 20 MEDIUM, 30 LOW.** STAIR-8 and STAIR-9 were fixed (S6). New since 14:40: DQA-32, DNS-QA-1, SPW-18, SPWED-1..3, VQA-1, VQA-2.
**Fixed but not yet signed off by a critic** (not counted as open): 0 CRITICAL; 29 HIGH, 79 MEDIUM, 78 LOW. At 15:00 DEVQA re-ran the tests listed for the 4 CRITICAL and 34 HIGH rows that said "awaiting critic":
- Verified by DEVQA: API-38, STY-34, DQA-5, SAV-3 (5 of its 6 tests; the 6th is blocked by DQA-32), MPH-2, MPH-3, MPH-5, CKP-31. SPWNQA verified SPW-17.
- Unit part verified, e2e part not re-run: GEO-1, GEO-10, GEO-11, GEN-8, STY-31, GD-1, MPH-1, CKP-1.
- Not verified (their tests are browser tests that don't fit the time, or there is no test): MP-33, MP-34, API-12, API-39, API-40, ENM-2, GEO-3, GEO-6, GEO-9, GEN-4, GEN-7, GEN-14, GEN-16, Q3D-1, Q3D-3, QGN-2, QGN-3, GF-1, PROG-1, ARENA-1, ARENA-3.
## CRITICAL: none open
## HIGH: none open
## MEDIUM (20)
- WPN-18: 12 library weapons hide the target when you aim (an opaque lens, a scope with no scope view, or a hand over the crosshair).
- ENM-15: an enemy standing on a lift never calls it, and lifts worked only by a switch are not used by enemies (partly fixed).
- ENM-16: a quick save forgets an enemy that was killed and then hidden, so it can come back after loading.
- RND-17: lamp light shines through a closed door into a dark room behind it.
- SH-14: a game controller cannot work the title screen, pause menu, episode cards or story screens (the manual says so).
- STY-57: story keys: a guard standing behind the door his own key opens is not flagged, and a friend who gives a key can be shot with no warning.
- MPH-8: Horde: creatures keep walking into the same alcove after the stuck rescue on one map, so waves take 50-123 s instead of about 30.
- QA2-4: a generated checkpoint can sit in the player's start room. CKGEN's patch12 (QA2-4 to 8) is in the tree, not yet re-verified.
- QA2-5: a generated checkpoint can be far off the main way, so a player following the way never takes it.
- QA2-6: generated checkpoints are unevenly spaced and can skip the moments after keys and key doors.
- QA2-7: the checkpoint before a boss can be inside the boss fight's reach.
- DQA-13: the map checker wrongly rejected some finishable hand-made maps. The checker part is verified fixed; the generator part was read in the code but not re-tested.
- DQA-16: generated maps are not yet safe "by construction" for solid furniture; the safety gate catches what is left (partly verified).
- DQA-28: Straightforward maps: on 1 map in 60 the next goal is 4 rooms away with one junction unmarked (59/60 pass).
- DQA-30: at Checkpoints: Normal, generated maps often get fewer checkpoints than the spec asks. 61/78 are in range, and 5/78 get none, each with a note saying why.
- DQA-31: map generation slowed during the round. The generator test passes (3.4 s against its 5 s limit), but it is slower than the 1.7 s reference.
- DQA-32: unsaved work from a tab that was just closed is not offered back if the project is reopened straight away. The copy is kept, not lost (an old bug).
- SPW-18: Persistent World: a checkpoint buried by rocks on all sides restarts the whole map and loses the world's progress.
- SPWED-2: after lowering the ceiling over a co-op start by script, the Problems panel still says "No problems".
- DNS-QA-1: enemies with no walking way to the player pile up inside each other in one spot (present before this round).
## LOW (30)
- WPN-19: fast single-shot weapons fire about 9% slower than their label says.
- WPN-20: frying pan and spear hits land one frame early.
- WPN-21: slingshot stones never leave a pick-up, while thrown rocks do.
- WPN-22: some library weapons are much weaker than the weapon they are based on (blowgun, flare pistol, gravity gun, soul staff, relic).
- WPN-23: the held weapon picture covers the crosshair when not aiming (two crossbows, energy pistol).
- SAV-36: saving the same project twice can reorder text in the file. Nothing is lost.
- SAV-38: gaps in the save tests: three save and undo cases are not tested.
- ENM-17: in cutscenes, the Warlord can stick in doorways.
- RND-18: the "graphics failed" panel overlaps the pause menu text.
- EDT-26: Ctrl+O and Ctrl+N still work while a drawing window is open. Nothing is lost.
- API-45: sfm.createRoom off the map's edge returns nothing and gives no error message.
- GEN-1: the first frame after a map is built gets a negative time step (hidden in the HUD).
- GEN-13: in a 390x844 window with touch controls off, the key help overlaps the weapon and ammo panel.
- GEN-15: a corner sign can be left floating when two corridors meet at the same corner.
- STY-58: friendly-character polish: friends show the red enemy marker in the editor, and a friendly Warlord says "(BOSS)".
- STY-66: "Play a sound" starts on the weapon-change sound, and no action changes objectives directly.
- ACC-8: keys can't be set to be used up; a key is always kept.
- MPX-4: an offline "Play with bots" game cannot invite a person (by design for now: host a game with bots instead).
- MGN-5: Endless mode (unreleased): once, map 2 came from a different run code. Not seen again in 5 runs.
- QA2-8: after a checkpoint respawn the player can face away from the next goal.
- DQA-14: some map checker messages give no place or are vague (partly fixed).
- SPWED-1: Pure Boomer Shooter: one random map (PB109-Q8LZ) gets too few enemies, so its unit test is red.
- SPWED-3: the amber "moved" ring after Fix spawn points is not found by the test's pixel check (maybe the test).
- VQA-1: a solid decoration can stand at the foot of a generated stair flight to Floor 2 (new with floors).
- VQA-2: a generated staircase can end in a one-cell pocket walled in on 3 sides (an old bug).
- DQA-33: two old held-out editor tests (critic5-ss #1, critic3-ss #5) still expect drawing during an AI request to work; the owner chose to pause it (SAV-3), so they fail. Tests only; not to be edited (coordinator).
- DQA-34: the enemy safety pass cost one generated map (of 52) an ammo pickup (14 -> 13).
- DQA-35: one one-floor generated map's checkpoint spot depends on the storey switch (claim was: unchanged).
- DQA-36, DQA-38: test-only faults: the campaign test expects home after a reload (the app reopens the project); DENS's density test fills the map code without opening More options.
