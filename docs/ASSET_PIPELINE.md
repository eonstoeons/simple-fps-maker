# The built-in asset pipeline (for everyone adding built-in assets)

Simple FPS Maker - Retro's built-in library is made by this project's own scripts. This
page is the contract between the people (and agents) adding assets side by side:
where files go, what the data looks like, and the rules everything keeps.

## Rules

1. **Original only.** Everything is made in code: models from Blender primitives
   (boxes, cylinders, spheres, cones, bevels, simple modifiers) posed on joint rigs
   and rendered with Blender; textures and effects painted by Python or TypeScript;
   sounds and music synthesised in code. Never use downloaded models, textures,
   photos, sounds, fonts, asset libraries (Poly Haven, Sketchfab, Poly Pizza, …),
   reference images traced into art, or AI-generated pictures, models or sounds.
   The engine is MIT open source: every asset must be ours to give away.
2. **No one else's designs or names.** Real animals, dinosaurs, people, tools and
   generic myth (zombie, orc, troll, dragon, wraith, lich, golem) are fine. Do not
   imitate a recognisable creature, character, weapon or logo from a game, film or
   book (no copies of famous movie aliens, game demons, comic heroes, real gun
   makers' logos or names). Avoid trademarked terms: say "Orbital marine", not
   "Space Marine"; "tree giant", not "Ent"; "eye tyrant" is also out (pick your own).
   Real-world weapon *types* are fine (pump shotgun, bolt-action rifle); real brand
   or model names are not (no "AK", "Glock", "M16", "Desert Eagle"…).
3. **One look.** Keep the current retro-3D look: shapes on rigs, rendered by Cycles,
   then turned into small pixel-art sprites by `tools/art/sprites.py` (quantised
   colours, hard alpha, a dark outline). Match the existing enemies and props
   (`tools/art/out/sprites_sheet.png`) in scale, palette, lighting and detail.
   No photo textures, no smooth high-poly detail that turns to mush at 64 px.
4. **Distinct, not filler.** Two catalog entries that would look the same share one
   asset (claim both, see below). A variation is worth making when its silhouette,
   colours or behaviour clearly differ (lion vs tiger vs leopard: yes; "zombie" vs
   "standard zombie": one asset).
5. **Finished or not at all.** An asset counts only when it has every frame it needs,
   is in its manifest, and you have looked at the rendered result (a review sheet).
   No placeholders.

## Rendering

- Run Blender through the queue, never directly:
  `node tools/art/blender-queue.mjs tools/art/<your-script>.py -- <outDir> [ids]`.
  It allows two Blender processes on this PC at once (16 GB of memory). Waiting is
  normal.
- While iterating, render with `SFM_SAMPLES=12` and only the ids you changed; do the
  final render at the default samples.
- Put renders under `tools/art/out/<pack>/` (git-ignored). Make a review sheet of
  every asset's frames (`tools/art/out/<pack>/review*.png`) and look at it with your
  own eyes (the Read tool shows pictures) before you claim anything.
- Reuse the helpers in `tools/art/models.py` (`mat`, `box`, `cyl`, `ball`, `prism`,
  `empty`, the scene and camera) and `tools/art/enemies.py` (`Rig`, `humanoid`,
  `walk`, `death_humanoid`, `legs_ik`, `limb`, poses). Import them; do not edit those
  files unless you own them (see Ownership).

## Creatures (enemies, animals, dinosaurs, people)

Files: `src/assets/builtin/creatures/<pack>.json` and its sheets in
`src/assets/builtin/creatures/<pack>/<id>.png`. Ids are lowercase `a-z0-9_`,
unique across all packs (prefix with your pack if in doubt). The game loads every
pack file it finds.

A sheet is laid out exactly like `src/assets/builtin/enemies/*.png` (use the
`figure_sheet` / `figure_entry` code in `tools/art/sprites.py`): a 64 px cell
(`tiles: 2` = 128 px cells for big creatures, `3` = 192 px for huge ones), `cols` 8,
frames in this order and naming:

- `idle_r0`…`idle_r4`: standing, seen from front, front-side, side, back-side, back
  (the game mirrors them for the other three directions);
- `walk0_r0`…`walk3_r4`: four walk (or run, slither, swim, flap) frames, five views;
- `attack0`, `attack1` (optional `attack2`): facing the player;
- `pain`;
- `death0`…`death4` (the last one lies still);
- optional, five views each like walk: `graze0_r0`… `graze1_r4` (eating, drinking or
  resting; used by calm animals and people when idle).

```jsonc
{
  "pack": "animals-cats",
  "creatures": {
    "lion": {
      "name": "Lion",
      "group": "animals",          // undead | demons | insects | aliens | mutants | humans | robots
                                   // | fantasy | bosses | animals | dinosaurs | people
      "family": "Big cats",        // a finer heading in the editor's list
      "tags": ["cat", "savanna", "predator"],   // search words
      "packs": ["survival"],       // genre packs: horror boomer military scifi fantasy survival
                                   // ancient prehistoric urban
      "sheet": { "file": "lion.png", "cols": 8, "tiles": 1, "size": 1.25, "height": 0.62,
                 "frames": ["idle_r0", "…"], "ground": [1.5, "…"] },
      "def": {                     // the same fields as EnemyDef in src/runtime/enemies.ts
        "radius": 0.42, "height": 5.0, "stride": 0.55, "painChance": 0.4, "keepAway": 0,
        "blood": "blood",          // blood | ichor | oil (robots) | none
        "attacks": [{ "kind": "melee", "steps": [{ "frame": "attack0", "time": 0.3 },
                      { "frame": "attack1", "time": 0.12, "act": true }], "minRange": 0,
                      "maxRange": 1.2, "cooldown": 0.8 }]
      },
      "stats": { "health": 90, "damage": 18, "speed": 2.4, "aggression": 60, "sight": 24 },
      "temper": "defensive",       // hostile (attacks on sight) | defensive (attacks when hurt or
                                   // crowded) | skittish (runs from the player) | passive (wanders,
                                   // runs when hurt) | friendly (people: never attacks)
      "moves": "walk",             // walk | fly | swim | static (turrets, plants)
      "fly": { "height": 4 },      // fliers: hover height in steps (8 steps = one wall)
      "voice": { "preset": "big-cat", "pitch": 1.0 },   // see Sounds
      "boss": false,
      "notes": "Mane, tail tuft; prowls, charges."
    }
  }
}
```

Attack kinds the game knows: `melee`, `burst` (gunfire), `fireball` (with `missile`
`fire` | `rocket` | `bolt`), `leap`, `volley`. `size` scales the sprite in the world
(1 = a person); `height` is the sprite's visible height as a fraction of the cell;
`def.height` is the hit height in steps (a person is 6.4).

## Props, decorations, vehicles, plants, signs and lights

Files: `src/assets/builtin/props/<pack>.json` and `src/assets/builtin/props/<pack>/<id>.png`.

```jsonc
{
  "pack": "props-medical",
  "props": {
    "hospital_bed": {
      "name": "Hospital bed",
      "group": "Medical and lab",      // the heading in the Decorations tab
      "tags": ["bed", "ward", "hospital"],
      "packs": ["horror", "urban"],
      "file": "hospital_bed.png",      // one picture, 64 x 64 (or 128 x 128 with "tiles": 2)
      "views": 1,                      // 1: the same from every side; 5: a strip of five views
                                       // (front, front-side, side, back-side, back) left to right,
                                       // each 64 (or 128) px wide, for things that look different
                                       // from the side (cars, beds, desks)
      "tiles": 1,
      "mount": "stand",                // stand (on the floor, facing you) | wall (flat on the wall it is
                                       // placed against: signs, posters, wall lamps, decals) | floor
                                       // (flat on the floor: rugs, blood, footprints, grates) | ceiling
                                       // (hangs from the ceiling: lamps, chains, vines) | ceiling_flat
                                       // (flat on the ceiling, face down: stains, cracks, scorch marks)
      "size": 1.0,                     // width in map cells
      "solid": true,                   // blocks the player
      "light": null,                   // or { "color": "#ffd9a0", "radius": 4, "flicker": false }
      "notes": ""
    }
  }
}
```

## Textures

`tools/art/textures.py` paints every 64 x 64 texture and writes
`src/assets/builtin/textures/textures.json` (id, name, category wall | door | floor |
ceiling | trim, packs, tags). Only the texture owner edits these.

## Weapons

Weapon pictures come from `tools/art/models.py` and `tools/art/bows.py` with the
realistic hands (skin pixels alpha-coded 250–254 so the hand colour can be changed;
keep that). A new weapon is a variant of a weapon the game already knows how to run
(`base`), with its own pictures, name, numbers and sound:
`src/assets/builtin/weapons/packs/<pack>.json`:

```jsonc
{
  "pack": "weapons-pistols",
  "weapons": {
    "compact_pistol": {
      "name": "Compact pistol",
      "base": "pistol",            // knife axe pistol magnum shotgun double rifle smg minigun rocket
                                   // grenade sniper plasma, or a bow / crossbow id
      "group": "Pistols",
      "packs": ["urban", "military"],
      "tags": ["handgun", "sidearm"],
      "stats": { "damage": 11, "shotsPerSecond": 4, "magazine": 10, "reload": 1.0, "range": 34 },
      "frames": { "…": "the same fields weapons.json has for a weapon" },
      "pickup": "compact_pistol",  // its world sprite (in the same pack folder)
      "sound": { "preset": "pistol", "pitch": 1.15 },
      "notes": ""
    }
  }
}
```

## Sounds

`src/runtime/sound.ts` synthesises every sound. Only the audio owner edits it and
`src/runtime/voices.ts`, which exports the creature voices:

```ts
export type VoiceKind = 'idle' | 'alert' | 'attack' | 'pain' | 'death' | 'step';
export const VOICE_PRESETS: readonly { id: string; name: string; about: string }[];
/** Play one creature sound into `dest` (pitch 1 = as designed); unknown presets fall back to a generic one. */
export function playVoice(ctx: BaseAudioContext, dest: AudioNode, preset: string, kind: VoiceKind, pitch?: number, gain?: number): void;
```

Footsteps by surface, ambience loops and object sounds are presets in `sound.ts`.

## Catalog claims (how an asset counts in the tracker)

`docs/catalog/catalog.json` is edited only by the coordinator. Say which catalog
entries your assets fulfil in `docs/catalog/claims/<pack>.json`:

```json
[
  { "name": "Lions", "covers": ["creature:lion"] },
  { "name": "Panthers", "covers": ["creature:panther"], "notes": "Black leopard." },
  { "name": "Domestic dogs", "blocked": "Why it cannot be made (be specific)." }
]
```

`name` is the entry's exact `name` in catalog.json (match `cat` and `sub` too when a
name repeats). References: `creature:<id>`, `prop:<id>`, `texture:<id>`,
`weapon:<id>`, `sound:<preset>`, `feature:<id>`.

## Licences

Write one line per asset family to `docs/licenses/<pack>.md`: what it is, "made for
Simple FPS Maker - Retro by its own scripts (<script>)", MIT. The coordinator merges these
into ASSET_LICENSES.md.

## Ownership (who edits what)

Edit only the files your task names. Everything else is read-only to you. Never run
git, `npm run ship`, or the whole browser test suite; the coordinator does.
