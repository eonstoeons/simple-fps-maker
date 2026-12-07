# Audio wiring (for the engine and weapon agents)

Everything here is made in code by `src/runtime/sound.ts`, `src/runtime/voices.ts`
and `src/runtime/ambience.ts`. The audio agent does not wire anything into the
game; this is the list of calls to make.

## How to play things

- **Weapon fire** (`"sound": { "preset": "<id>", "pitch": 1 }` in a weapon pack):
  `sounds.weapon(preset, { pitch, alt, place })`. `alt: true` plays the second fire mode.
- **Any other sound preset**: `sounds.preset(id, { pitch, gain, place, delay })`.
- **Footsteps**: `sounds.step(surface, { run, land, place })`.
- **Loops** (chainsaw engine, energy hum...): `startLoop(sounds.context, sounds.placed(place), id, { pitch, gain })`
  returns `{ stop(fade?), setGain(g) }`.
- **Creature voices**: `playVoice(sounds.context, sounds.placed(place), preset, kind, pitch, gain)`.

`place` is a `SoundPlace` `{ vol, pan }`, worked out from the distance and direction as `playAt` does.
For loops and ambience pass `sounds.placed(place, 0)` (0 keeps the nodes connected; stop them with the handle).

## Thrown weapons (rocks, javelins, stars, darts, blowgun)

| What                                     | preset               | kind        |
| ---------------------------------------- | -------------------- | ----------- |
| Rock throw (light)                       | `throw-rock`         | weapon fire |
| Javelin throw (heavy)                    | `throw-javelin`      | weapon fire |
| Quick light flick (stars, knives, darts) | `throw-flick`        | weapon fire |
| Throwing star thrown (flick and whirr)   | `throw-star`         | weapon fire |
| Blowgun puff ("fft", quiet)              | `blowgun`            | weapon fire |
| Rock hits stone (bounces, varies)        | `rock-hit-stone`     | preset      |
| Rock lands on earth or grass             | `rock-hit-ground`    | preset      |
| Rock hits flesh                          | `rock-hit-flesh`     | preset      |
| Javelin thuds into wood                  | `javelin-hit-wood`   | preset      |
| Javelin sticks in earth                  | `javelin-hit-earth`  | preset      |
| Javelin hits flesh                       | `javelin-hit-flesh`  | preset      |
| Star spinning past (whirr)               | `star-whirr`         | preset      |
| Star hits metal (ting)                   | `star-hit-metal`     | preset      |
| Star hits wood (thunk)                   | `star-hit-wood`      | preset      |
| Star hits flesh                          | `star-hit-flesh`     | preset      |
| Dart hits wood                           | `dart-hit-wood`      | preset      |
| Dart hits flesh                          | `dart-hit-flesh`     | preset      |
| Blowgun dart hits flesh (tiny)           | `blowdart-hit-flesh` | preset      |
| Blowgun dart hits wood                   | `blowdart-hit-wood`  | preset      |
| Blowgun dart loaded (small click)        | `blowgun-load`       | preset      |
| Rock picked up                           | `pickup-rock`        | preset      |
| Javelin pulled free and picked up        | `pickup-javelin`     | preset      |

## Melee, chainsaws, powered melee, slingshot, sling, harpoon

| What                                        | preset               | kind        |
| ------------------------------------------- | -------------------- | ----------- |
| Swing: light knife                          | `swing-knife`        | weapon fire |
| Swing: sword                                | `swing-sword`        | weapon fire |
| Swing: heavy two-hander                     | `swing-heavy`        | weapon fire |
| Swing: polearm sweep                        | `swing-polearm`      | weapon fire |
| Blade hits flesh                            | `blade-hit-flesh`    | preset      |
| Blade hits metal                            | `blade-hit-metal`    | preset      |
| Blade hits wood                             | `blade-hit-wood`     | preset      |
| Blunt hits flesh                            | `blunt-hit-flesh`    | preset      |
| Blunt hits metal                            | `blunt-hit-metal`    | preset      |
| Blunt hits wood                             | `blunt-hit-wood`     | preset      |
| Sword block clang                           | `sword-block`        | preset      |
| Draw / unsheathe                            | `unsheathe`          | preset      |
| Inspect "shing"                             | `inspect-shing`      | preset      |
| Chainsaw pull-cord start, sputter and catch | `chainsaw-start`     | preset      |
| Chainsaw idle engine                        | `chainsaw-idle`      | loop        |
| Chainsaw running at speed (nothing cut)     | `chainsaw-run`       | loop        |
| Chainsaw rev                                | `chainsaw-rev`       | preset      |
| Chainsaw cutting metal                      | `chainsaw-cut-metal` | loop        |
| Chainsaw cutting flesh                      | `chainsaw-cut-flesh` | loop        |
| Chainsaw shutdown                           | `chainsaw-stop`      | preset      |
| Chainsaw attack (fire)                      | `chainsaw`           | weapon fire |
| Electric saw (fire: whine and bite)         | `electric-saw`       | weapon fire |
| Electric saw spinning                       | `electric-saw-loop`  | loop        |
| Electric saw spinning up and down           | `electric-saw-rev`   | preset      |
| Shock baton zap and crackle (fire)          | `shock-baton`        | weapon fire |
| Shock baton hit (zap on contact)            | `shock-hit`          | preset      |
| Shock baton buzzing (switched on)           | `shock-baton-hum`    | loop        |
| Energy blade hum                            | `energy-blade-hum`   | loop        |
| Energy blade swing (fire)                   | `energy-blade`       | weapon fire |
| Energy blade hit                            | `energy-blade-hit`   | preset      |
| Powered hammer swing and thump (fire)       | `power-hammer`       | weapon fire |
| Powered hammer impact                       | `power-hammer-hit`   | preset      |
| Slingshot: band stretch                     | `slingshot-stretch`  | preset      |
| Slingshot: snap (fire)                      | `slingshot`          | weapon fire |
| Stone whizzing past                         | `stone-whizz`        | preset      |
| Sling whirl and release (fire)              | `sling`              | weapon fire |
| Sling whirling (held)                       | `sling-whirl`        | loop        |
| Harpoon gun thunk (fire)                    | `harpoon`            | weapon fire |
| Harpoon fired underwater (muffled)          | `harpoon-underwater` | weapon fire |
| Harpoon line whizzing out                   | `harpoon-line`       | preset      |
| Harpoon barbed hit                          | `harpoon-hit`        | preset      |

## Already wired (nothing to do)

- **Library creatures' voices**: `src/runtime/enemies.ts` `playCreatureVoice` calls `playVoice` (the creature agent did this).
- **Effects and weather** (`effects.ts`, `weather.ts`) ask `presetAt([...ids])` for: `fire-crackle`, `steam-burst`,
  `fuse-spark`, `lava-bubble`, `heal-chime`, `portal-hum`, `whisper`, `ghost-moan`, `object-rattle`, `knock`, `heartbeat`,
  `flesh-squelch`, `breathing`, `flies-buzz`, `wind-gust`; and `game.ts` asks for `bullet-ricochet`. All of these exist now.
- The game's own named sounds (`GAME_SOUNDS` in `src/project/media.ts`: shots, reload, pickups, water, lifts, switches,
  classic enemy sounds) are unchanged and still play through `sounds.play(id)`. The creator's recordings still replace them.

## To wire (engine agent)

Line numbers are from `src/runtime/game.ts` today and will drift; the function names will not.

### Weapons

1. `fire()` (about line 3505) plays `this.play(def.id)`. When the weapon has a pack sound, play that instead:
   `def.sound?.preset ? this.sounds.weapon(def.sound.preset, { pitch: def.sound.pitch, alt }) : this.play(def.id)`.
   The 13 built-in guns and melee weapons (knife, axe, pistol, magnum, shotgun, double, rifle, smg, minigun, rocket,
   grenade, sniper, plasma) are also weapon presets, so `sounds.weapon(def.id)` gives the same sound as today. Bows and
   crossbows are not: keep `this.play(def.id)` for them (an unknown preset plays the pistol).
2. Reload (about line 3495): by kind, `reload-pistol`, `reload-rifle`, `reload-smg`, `reload-shotgun`, `reload-revolver`,
   `reload-bolt`, `reload-lmg`, `reload-energy`, `reload-rocket` (whole reloads, about 1 to 2.5 s). Keep `reload` and
   `crossbow_reload` as the fallback. For reloads timed to the hand frames, play the parts instead: `mag-out`, `mag-in`,
   `slide-release`, `bolt-open`, `bolt-close`, `pump`, `shell-insert`, `cylinder-open`, `cylinder-spin`, `cylinder-close`,
   `belt-feed`, `cell-out`, `cell-in`, `crossbow-cock`, `bolt-load`, `arrow-nock`, `blowgun-load`.
3. Out of ammo: `empty` (today), or `dry-fire-heavy` / `dry-fire-energy` for heavy and energy weapons.
4. Weapon switch: `holster` for the old one, then `draw` (blades: `unsheathe`). Inspect key: `inspect` (blades `inspect-shing`).
5. Aiming down the sights / scope: `scope-in` and `scope-out`.
6. Energy weapons: `charge-up` while charging, `overheat` when they overheat.
7. Shells: `shell-eject` after each shot of a gun that ejects (quietly, gain 0.5), `shotgun-shell-drop` after a pump.
8. Chainsaw, electric saw, energy blade, shock baton, sling (loops): start the loop when the weapon is drawn
   (`chainsaw-start` preset, then `chainsaw-idle` loop), swap the loop while fire is held (`chainsaw-run`;
   `chainsaw-cut-metal` or `chainsaw-cut-flesh` while it is touching something), `chainsaw-rev` on a tap,
   `chainsaw-stop` and `handle.stop(0.2)` when it is put away. Same pattern: `electric-saw-loop` + `electric-saw-rev`,
   `energy-blade-hum`, `shock-baton-hum`, `sling-whirl`. Change loops by starting the new one with `fade: 0.08` and
   stopping the old one with `stop(0.08)`.

### Hits

- Hitscan bullet hits a wall: `bullet-impact` (or by surface: `hit-metal`, `hit-wood`, `hit-stone`), now and then
  `bullet-ricochet` (already wired). Hits a creature: `hit-flesh`.
- Near misses past the player: `shell-whiz`. Arrows and bolts in flight past the player: `arrow-flight`.
- Arrows and bolts landing: `arrow-hit-wood`, `arrow-hit-stone`, `arrow-hit-metal`, `arrow-hit-flesh` (keep `arrow_hit` as fallback).
- Melee: blades `blade-hit-flesh` / `blade-hit-metal` / `blade-hit-wood` (stabs `knife-stab`), blunt weapons
  `blunt-hit-flesh` / `blunt-hit-metal` / `blunt-hit-wood`, blade on blade `blade-clash` or `sword-block`.
- Thrown weapons, slingshot, sling, harpoon, blowgun: the hit presets in the tables above.
- Pick the surface from the texture: see "Surfaces" below (metal and grate are metal, wood is wood, everything else stone or earth).

### Player

- **Footsteps**: none play today. Every stride of walking (about 0.5 s; running about 0.33 s) call
  `sounds.step(surface, { run })` with the floor under the player. Landing from a jump or a fall:
  `sounds.step(surface, { land: true })`. Jump: `jump`. A long fall: also `exertion`.
  In water keep `wade` and `swim` as today.
- **Surfaces** (floor texture name to surface; first match wins, otherwise `concrete`):
  `grate`, `catwalk` → grate · `metal`, `steel`, `deck`, `hangar`, `reactor`, `scifi`, `platform`, `lab`, `hazard` → metal ·
  `wood`, `boardwalk`, `dock`, `parquet`, `rope_bridge` → wood · `carpet`, `reed_mat`, `rushes`, `rubber` → carpet ·
  `tile`, `linoleum`, `marble`, `mosaic`, `checker` → tile · `temple`, `fossil`, `dungeon`, `sandstone` → ancient ·
  `stone`, `cobble`, `brick`, `paving`, `slate`, `basalt`, `rock`, `cave` → stone · `gravel`, `pebbles`, `scree` → gravel ·
  `grass`, `meadow`, `moss`, `ferns`, `farmland`, `savanna` → grass · `leaves`, `forest`, `jungle`, `roots` → leaves ·
  `sand`, `beach`, `desert`, `salt` → sand · `snow`, `frost`, `tundra`, `permafrost` → snow · `ice` → ice ·
  `mud`, `swamp`, `slime`, `flesh`, `tar`, `nest`, `hive` → mud · `dirt`, `soil`, `ash`, `badlands`, `wasteland`, `burnt` → dirt ·
  `riverbed`, `seabed`, `coral` → water.
- Low health (below 25): `heartbeat` every 1.2 s and `breath-heavy` now and then. Hurt and death: keep `hurt` and `death`.
- Flashlight: keep `flashlight`; when the battery is nearly flat, `flashlight-flicker` with the flicker.
- Pickups: keep `health`, `armor`, `ammo`, `key`, `pickup`, `powerup`. Add `collectible` for artifacts, documents and
  secrets items, `pickup-rock` / `pickup-javelin` for thrown weapons picked up again.
- Objectives and checkpoints (story): `objective-new`, `objective`, `objective-failed`, `checkpoint`.

### Doors, switches, lifts

- Door starts opening (`d.target = 1`, about lines 2295, 2952, 3201, 3211, 3220, 6106): `door-open`; starts closing
  (`d.target = 0`): `door-close`. Metal and sci-fi doors (by the door texture: `metal`, `steel`, `scifi`, `bunker`,
  `hangar`, `lab`): `door-slide-open` / `door-slide-close`; big metal doors and gates: `door-metal-open` /
  `door-metal-close`, `gate-open` / `gate-close`. Old wooden doors: `door-creak`. Play at the door (`presetAt`).
- Key doors: `door-unlock` the first time a key opens it; `keycard` for keycards. Locked: keep `locked`, or `keycard-denied` for keycard doors.
- Switches and buttons: keep `lever` and `button`, or `switch-toggle`, `button-press`, `lever-heavy`, `valve` by look.
- Lifts: keep `lift`; or `elevator-start` when it sets off, `elevator-stop` when it arrives, `elevator-ding` at the top.
- Terminals and computers (story): `terminal-boot`, `terminal-type`, `terminal-beep`, `terminal-accept`, `terminal-error`.

### Enemies

- Classic enemies keep their own sounds (`<enemy>_idle`, `_sight`, `_attack`, `_pain`, `_death`). For more variety, use the
  voice with the same character instead: `playVoice(ctx, dest, <voice>, kind)` with soldier → `soldier`, zombie → `zombie`,
  demon → `demon`, skitter → `insect`, boss → `demon-lord`, alien → `alien`, gunner → `gunner`, hound → `hellhound`,
  bloater → `bloater`. Their classic sound is one of the variations, so nothing is lost.
- Creature footsteps: `playVoice(..., preset, 'step')` every stride while the creature walks, quieter than the player's
  (gain 0.5 to 0.8, by distance). Not wired today.
- Spawn (a creature appears by a trigger): `teleport`. Boss appears: the `boss` stinger and the boss's `alert`.

### Ambience (needs a level setting)

- One ambience per level (or per area): `const amb = startAmbience(sounds.context, sounds.placed(undefined, 0), id, { gain })`;
  call `amb.tick()` every frame (it schedules its random spots a few seconds ahead); `amb.stop(1)` when the level ends or
  the game pauses with sound off. Ids: `AMBIENCE_PRESETS` (43, each with a group and a line about it).
- Rain on: start `rain` (or `rain-heavy`, `rainstorm` for storms) beside the level ambience; stop it when the rain stops.
  Thunder flashes: `thunder` (near) or `thunder-distant`.
- Head under water: fade the level ambience down (`setGain(0.2, 0.3)`) and start `underwater`; swap back on surfacing.
- Editor: a "Sounds → Ambience" choice per level (and maybe per area), listing `AMBIENCE_PRESETS` by group.

### Mixing

- New sounds are levelled to a target per kind (`LOUDNESS` in sound.ts): guns loudest, footsteps and handling quiet.
  Each new sound also goes out through a small safety limiter (it leaves normal levels alone and rounds off rare peaks),
  so one sound alone never clips. The game's original sounds are not changed.
  A master `DynamicsCompressorNode` (threshold -10 dB, ratio 4, attack 0.003, release 0.25) before the output would
  keep many sounds at once from clipping. Not added yet: it changes how every existing sound plays, so someone should
  listen before and after first.

## For the coordinator

`tools/asset-catalog.mjs` finds presets by `id: '...'` in the three sound files and reads `VOICE_PRESETS` as a list;
every weapon, preset, loop, ambience and voice now has its id written out, so it finds them all
(`sound:<id>` in claims). Music claims use `music:<track id>` and `stinger:<id>`: the tool does not know those two kinds yet.

Two more tunes are written but not added, because `src/music/music.test.ts` allows at most 40 tracks and the
library is at 40. If the cap is raised, paste these into `MUSIC_LIBRARY` after `first-hunters` (and claim them for
"Ancient temple" and "Defeat"):

```ts
  t(
    'ancient-temple',
    'Ancient Temple',
    'Old stone and older gods: a low drone, a lute in an old desert scale, slow deep drums.',
    ['temple', 'ruins', 'ancient', 'explore'],
    'fantasy',
    'mysterious',
    0.4,
    3100,
    { key: 'D', scale: 'phrygian-dominant', instruments: { melody: 'lute' }, reverb: 0.7 },
  ),
  t('defeat', 'Defeat', 'A short, falling lament for losing: low strings and a lonely piano.', ['defeat', 'game over', 'sad'], 'menu', 'sad', 0.15, 404, {
    scale: 'minor',
    instruments: { melody: 'keys' },
  }),
```
