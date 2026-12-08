# Open bugs: one-page summary (2026-12-08, ~14:40)

The full ledger is [BUGS.md](BUGS.md), with 626 rows. A row counts as open here unless its status says fixed or approved.
Open now: **0 CRITICAL, 0 HIGH, 17 MEDIUM, 21 LOW.** DQA-22 was verified fixed at 06:08 and DQA-10 at 03:31; both statuses now say so.
Not counted as open: 194 rows that say "fixed, awaiting critic" (3 CRITICAL, 34 HIGH, 79 MEDIUM, 78 LOW). They are fixed in code with tests, and many were re-checked by QA, but no critic has signed them off.

## CRITICAL: none open

## HIGH: none open

## MEDIUM (17)
- WPN-18: 12 library weapons hide the target when you aim (an opaque lens, a scope with no scope view, or a hand over the crosshair).
- ENM-15: an enemy standing on a lift never calls it, and lifts worked only by a switch are not used by enemies (partly fixed).
- ENM-16: a quick save forgets an enemy that was killed and then hidden, so it can come back after loading.
- RND-17: lamp light shines through a closed door into a dark room behind it.
- SH-14: a game controller cannot work the title screen, pause menu, episode cards or story screens (the manual says so).
- STY-57: story keys: a guard standing behind the door his own key opens is not flagged, and a friend who gives a key can be shot with no warning.
- MPH-8: Horde: creatures keep walking into the same alcove after the stuck rescue on one map, so waves take 50-123 s instead of about 30.
- QA2-4: a generated checkpoint can sit in the player's start room.
- QA2-5: a generated checkpoint can be far off the main way, so a player following the way never takes it.
- QA2-6: generated checkpoints are unevenly spaced and can skip the moments after keys and key doors.
- QA2-7: the checkpoint before a boss can be inside the boss fight's reach (the boss health bar shows while standing on it).
- DQA-13: the map checker wrongly rejected some finishable hand-made maps. The checker part is verified fixed; the generator part has been read in the code but not re-tested.
- DQA-28: Straightforward maps: on 1 map in 60 the next goal is 4 rooms away with one junction unmarked (59/60 pass, DEVQA 12:41).
- DQA-30: generated maps at Checkpoints: Normal often get fewer checkpoints than the spec asks. 61/78 are in range, and 5/78 get none, each with a note saying why (DEVQA 12:43).
- DQA-31: map generation slowed during the round. The generator test passes again (3.4 s against its 5 s limit), but it is slower than the 1.7 s reference; a tag-vs-now timing is queued.
- STAIR-8: deleting stairs drawn by an Auto drag across a room leaves numbered flat cells behind (an old bug).
- STAIR-9: moving those stairs sideways drops their first and top cells, so they end one step short of the upper floor (an old bug).

## LOW (21)
- WPN-19: fast single-shot weapons fire about 9% slower than their label says.
- WPN-20: frying pan and spear hits land one frame early.
- WPN-21: slingshot stones never leave a pick-up, while thrown rocks do.
- WPN-22: some library weapons are much weaker than the weapon they are based on (blowgun, flare pistol, gravity gun, soul staff, relic).
- WPN-23: the held weapon picture covers the crosshair when not aiming (two crossbows, energy pistol).
- SAV-36: saving the same project twice can reorder text in the file. Nothing is lost, but the files are not byte-identical.
- SAV-38: gaps in the save tests: three save and undo cases are not tested.
- ENM-17: in cutscenes, the Warlord can stick in doorways.
- RND-18: the "graphics failed" panel overlaps the pause menu text.
- EDT-26: Ctrl+O and Ctrl+N still work while a drawing window is open. The drawing stays and nothing is lost.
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
