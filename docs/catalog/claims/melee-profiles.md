# Melee animation profiles

Written by tools/art/melee.py (`python tools/art/melee.py docs`) from its own tables, for whoever makes the game play the melee packs (src/assets/builtin/weapons/packs/melee-*.json). src/assets/weaponPacks.ts loads them; src/runtime/weapons.ts plays `anim` and `anims.heavy` with `hits` (block, inspect and the chainsaw's start, idle, rev and stop are here for when the game plays them).

## The pack files

Each `melee-<group>.json` is `{"pack": id, "weapons": {id: entry}}`. An entry has:

- `name`, `group` (the subcategory title), `packs` and `tags` (for search and the map maker's pack filters).
- `base`: `knife` or `axe`, the game's built-in weapon whose code it can borrow until profiles are played.
- `profile`: one of the profiles below.
- `stats`: `damage` (light hit), `heavyDamage`, `speed` (light attacks per second), `reach` (map units), and the same numbers as `shotsPerSecond` / `range` with `magazine: 0`, `reload: 0` for code that reads weapons.json-style fields. Chainsaw-profile weapons have `dps` (damage per second while cutting) and `reach`, plus `damage` = dps/10 at `speed`/`shotsPerSecond` 10 (ten ticks a second).
- `frames`: `{frame: {file, x, y, w, h, muzzle}}` - each frame a palette PNG in the pack folder, cropped, placed at x, y on a 640 x 400 view (the same canvas as weapons.json's frames). `muzzle` is the tip or striking point on that canvas (for hit sparks, trails and blood). Dual weapons also have `muzzleL` (the left weapon's tip). The player's hands keep alpha codes 250-254 (as all view sprites).
- `anims`: `{name: [[frame, seconds], ...]}`, already scaled to the weapon's speed. `anim` repeats `anims.light` (chainsaws: `anims.cut`) for code that only plays one.
- `hits`: which frame of each attack lands the blow (`{"light": "light2", "heavy": "heavy3"}`; chainsaw: `{"light": "cut0", "cut": "cut0"}`, ten times a second while cutting): deal damage when that frame starts. Dual weapons strike twice in one light attack: `hits.light` is the right hand's blow `light2` and the left hand's `light4` as a list, `["light2", "light4"]`, each dealing `damage`.
- `pickup` (the floor sprite, `<id>.png` in the pack folder) and `sound`: `{"preset", "pitch"}` (presets of src/runtime/sound.ts; chainsaw profiles add `start` and `cut`).

## Frames of every profile but the chainsaw's

- `idle`: held ready. Sway, walk and run bob are the engine's (move the idle frame), as for guns.
- Light attack: `light1` wind-up, `light2` the strike (the hit), `light3` follow-through, then `recover`.
- Heavy attack (hold the attack button, or the second attack button): `heavy1` the long wind-up, `heavy2` its peak (hold here while charging, if charging is wanted), `heavy3` the strike (the hit), `heavy4` follow-through, then `recover`.
- `block` (not for the fist profile): hold while the block button is down; a sensible rule is to take 60-80% less damage from the front.
- `inspect1`, `inspect2`: turning the weapon to look at it (the inspect key); play `inspect1` 0.6 s, `inspect2` 0.6 s, back to idle.
- Switching: lower the idle frame off the bottom of the screen and raise the new one, as for guns.

## The profiles

### knife

Quick stabs and slashes close in; short reach. Light: a stab straight forward. Heavy: drawn back high on the right, then a big slash across and down to the left.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 2.6 light attacks a second; a weapon of speed s plays every time below multiplied by 2.6/s.

- light: light1 0.05 s, light2 0.06 s, light3 0.08 s, recover 0.07 s (total 0.26 s)
- heavy: heavy1 0.14 s, heavy2 0.10 s, heavy3 0.06 s, heavy4 0.10 s, recover 0.10 s (total 0.50 s)

### sword

One-handed swords: light is a diagonal cut right to left, heavy a high overhead cut down. Block: the blade held across.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 1.7 light attacks a second; a weapon of speed s plays every time below multiplied by 1.7/s.

- light: light1 0.08 s, light2 0.06 s, light3 0.10 s, recover 0.10 s (total 0.34 s)
- heavy: heavy1 0.18 s, heavy2 0.14 s, heavy3 0.07 s, heavy4 0.12 s, recover 0.16 s (total 0.67 s)

### energy

As sword, with the blade's glow brighter in the strike frames (it is drawn into the frames; nothing extra to do).

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 1.7 light attacks a second; a weapon of speed s plays every time below multiplied by 1.7/s.

- light: light1 0.08 s, light2 0.06 s, light3 0.10 s, recover 0.10 s (total 0.34 s)
- heavy: heavy1 0.18 s, heavy2 0.14 s, heavy3 0.07 s, heavy4 0.12 s, recover 0.16 s (total 0.67 s)

### heavy

Two-handed weapons (the left hand on the haft or grip): slow, wide. Light: a sideways sweep; heavy: lifted over the shoulder and brought straight down. Block: the haft held across.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 0.9 light attacks a second; a weapon of speed s plays every time below multiplied by 0.9/s.

- light: light1 0.16 s, light2 0.08 s, light3 0.14 s, recover 0.18 s (total 0.56 s)
- heavy: heavy1 0.30 s, heavy2 0.24 s, heavy3 0.08 s, heavy4 0.18 s, recover 0.28 s (total 1.08 s)

### blunt

One-handed clubs, axes and bats: light is a chop down from the right; heavy is raised high and smashed down.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 1.7 light attacks a second; a weapon of speed s plays every time below multiplied by 1.7/s.

- light: light1 0.10 s, light2 0.07 s, light3 0.10 s, recover 0.12 s (total 0.39 s)
- heavy: heavy1 0.20 s, heavy2 0.16 s, heavy3 0.07 s, heavy4 0.14 s, recover 0.18 s (total 0.75 s)

### polearm

Spears and polearms, two hands: light is a thrust straight forward (the longest reach); heavy is a sweeping cut right to left.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 1.2 light attacks a second; a weapon of speed s plays every time below multiplied by 1.2/s.

- light: light1 0.12 s, light2 0.07 s, light3 0.12 s, recover 0.12 s (total 0.43 s)
- heavy: heavy1 0.22 s, heavy2 0.09 s, heavy3 0.07 s, heavy4 0.14 s, recover 0.20 s (total 0.72 s)

### fist

Worn on the fist (knuckles, gauntlets): light is a quick jab, heavy a big hook from the right. No block frame.

Frames: idle, light1, light2, light3, heavy1, heavy2, heavy3, heavy4, recover, inspect1, inspect2. Base speed 2.8 light attacks a second; a weapon of speed s plays every time below multiplied by 2.8/s.

- light: light1 0.04 s, light2 0.05 s, light3 0.07 s, recover 0.06 s (total 0.22 s)
- heavy: heavy1 0.14 s, heavy2 0.10 s, heavy3 0.06 s, heavy4 0.10 s, recover 0.12 s (total 0.52 s)

### dual

One weapon in each hand: light attacks alternate, `light1`-`light2` the right hand, `light3`-`light4` the left (so each press is one hand; the `light` animation plays both, or play the halves in turn). Heavy: both weapons together. Block: both crossed.

Frames: idle, light1, light2, light3, light4, heavy1, heavy2, heavy3, heavy4, recover, block, inspect1, inspect2. Base speed 2.6 light attacks a second; a weapon of speed s plays every time below multiplied by 2.6/s.

- light: light1 0.06 s, light2 0.06 s, light3 0.06 s, light4 0.06 s, recover 0.08 s (total 0.32 s)
- heavy: heavy1 0.16 s, heavy2 0.12 s, heavy3 0.07 s, heavy4 0.12 s, recover 0.14 s (total 0.61 s)

### chainsaw

Chainsaws and other powered saws and cutters (the plasma cutter too). Frames: start1, start2, start3, idle0, idle1, rev, cut0, cut1, stop.

- Starting, when the weapon is drawn or first fired: `start1`, `start2`, `start3`. Pull-cord weapons (`"start": "pull"`): the left hand on the cord handle (start1), the cord pulled out (start2), the motor catching with a puff of smoke (start3): 0.22, 0.16, 0.30 s. Switch weapons (`"start": "switch"`): the same frames with the thumb on the switch: 0.12, 0.10, 0.16 s.
- Running, the attack button up: loop `idle0`, `idle1` (0.06 s each): the motor shakes the saw a little.
- `rev`: the attack button just pressed (0.2 s), or play it for a moment when the player revs without touching anything.
- Cutting, the attack button held: loop `cut0`, `cut1` (0.05 s each): the saw pushed forward, the chain blurred, sparks. Deal `dps` damage per second to whatever is within `reach` in front (or `damage` every 0.1 s).
- `stop`: the motor off (0.3 s) when the weapon is put away or after a long while unused. The entry's `idle` frame is the same picture (the saw held with its motor off, for code that wants an idle).
- Sounds: `sound.preset` (a WEAPON_SOUNDS id: chainsaw or electric-saw) for the weapon; `sound.start` (chainsaw-start, or switch-toggle for switch weapons), then the chainsaw-idle/run loop, chainsaw-rev, `sound.cut` (chainsaw-cut, or electric-saw-loop) while cutting, chainsaw-stop. Every `sound.preset` in these packs is a WEAPON_SOUNDS id.

## Hit reactions and impact effects

Not drawn per weapon: on a hit, use the game's blood or spark puffs at `muzzle` (the blade's tip), the sound preset's hit variant (blade-hit-flesh, blunt-hit-flesh, ...), and a short camera kick; heavy hits a bigger kick.

