# Audio: sounds, creature voices, loops, ambience and music

Nothing here is a recording. Every sound is synthesised while the game runs, from
oscillators, filtered noise and envelopes; no sample, recording, sound library or
AI-generated audio is used anywhere.

- Weapon sounds (firearms, energy and magic weapons, bows and crossbows, melee swings, thrown weapons, slingshot, sling, harpoon, blowgun; each with a second fire mode): `src/runtime/sound.ts` (`WEAPON_SOUNDS`, `playWeapon`); made for Simple FPS Maker by its own scripts (src/runtime/sound.ts). MIT.
- Weapon handling, reloads, hits and impacts (magazines, slides, bolts, pumps, shells, scopes, blade, blunt, arrow, rock, javelin, star and dart hits): `src/runtime/sound.ts` (`SOUND_PRESETS`); made for Simple FPS Maker by its own scripts (src/runtime/sound.ts). MIT.
- Footsteps on 17 surfaces: `src/runtime/sound.ts` (`playStep`, `step-<surface>` presets); made for Simple FPS Maker by its own scripts (src/runtime/sound.ts). MIT.
- Doors, objects, player, horror and environment sounds: `src/runtime/sound.ts` (`SOUND_PRESETS`); made for Simple FPS Maker by its own scripts (src/runtime/sound.ts). MIT.
- Endless loops (chainsaw engine and cutting, electric saw, energy blade hum, shock baton buzz, sling whirl): `src/runtime/sound.ts` (`LOOP_PRESETS`, `startLoop`); made for Simple FPS Maker by its own scripts (src/runtime/sound.ts). MIT.
- Creature voices (92 presets: undead, demons, insects, aliens, mutants, people, machines, fantasy creatures, mammals, reptiles, birds, dinosaurs), each with idle, alert, attack, pain, death and step sounds in several variations: `src/runtime/voices.ts` (`VOICE_PRESETS`, `playVoice`); made for Simple FPS Maker by its own scripts (src/runtime/voices.ts). MIT.
- Ambience beds with random events (weather, water, nature, places, machines, sci-fi, horror, fire): `src/runtime/ambience.ts` (`AMBIENCE_PRESETS`, `startAmbience`); made for Simple FPS Maker by its own scripts (src/runtime/ambience.ts). MIT.
- Music tracks "Wild Country" and "First Hunters": `src/music/library.ts`, composed and rendered by the game's own music engine; made for Simple FPS Maker by its own scripts (src/music/). MIT.
