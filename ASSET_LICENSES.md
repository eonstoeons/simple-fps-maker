# Asset licences

Everything bundled into Simple FPS Maker, and where it comes from. No art, sound or code
from Doom, Wolfenstein, RAYOFDOOM or any other commercial game is used.

## Textures (src/assets/builtin/textures/)

All 120 textures are **original**. They were made for this project by the script
`tools/art/textures.py`, which draws them from code: noise, shapes and colour
palettes, with no source images. That includes the theme packs (industrial, military,
sci-fi and horror sets, textures 69 to 120), painted the same way. Running `npm run art` regenerates them exactly (the
script is seeded). Like everything in this repository, they are released under the MIT
License (see LICENSE): they can be used, changed and shipped in exported games. The
posters, signs and graffiti have no writing and copy no real logo or artwork.

| ID | Name |
| --- | --- |
| wall_concrete | Concrete Wall |
| wall_brick | Brick Wall |
| wall_hospital | Hospital Wall |
| wall_metal | Steel Panel |
| wall_rust | Rusted Metal |
| wall_stone | Stone Blocks |
| wall_lab | Laboratory Wall |
| wall_bunker | Bunker Wall |
| wall_damaged | Damaged Wall |
| door_metal | Metal Door |
| door_hospital | Hospital Door |
| floor_concrete | Concrete Floor |
| floor_tile | Hospital Tiles |
| floor_metal | Metal Floor |
| floor_damaged | Damaged Floor |
| ceil_panels | Ceiling Panels |
| ceil_concrete | Concrete Ceiling |
| ceil_metal | Metal Ceiling |
| ceil_vent | Ventilation Ceiling |
| trim_step | Stair Step |
| wall_brick_red | Red Brick |
| wall_brick_grey | Grey Brick |
| wall_brick_painted | Painted Brick |
| wall_stone_old | Old Stone Wall |
| wall_masonry | Decorative Masonry |
| wall_concrete_rebar | Reinforced Concrete |
| wall_concrete_panels | Concrete Panels |
| wall_marble | Marble Wall |
| wall_rock | Cave Rock |
| wall_corrugated | Corrugated Metal |
| wall_grate | Metal Grate |
| wall_hazard | Hazard Stripes |
| wall_machinery | Machinery Panel |
| wall_control | Control Panel |
| door_security | Security Door |
| wall_scifi | Sci-Fi Panel |
| wall_computer | Computer Panel |
| wall_conduit | Energy Conduit |
| wall_alien | Alien Wall |
| door_scifi | Sci-Fi Door |
| wall_wood | Wood Planks |
| wall_wood_old | Old Wood |
| wall_logs | Log Wall |
| door_wood | Wood Door |
| wall_poster | Poster Wall |
| wall_warning | Warning Sign |
| wall_window | Window |
| wall_light | Wall Light |
| wall_pipes | Pipes and Cables |
| wall_graffiti | Graffiti Wall |
| floor_tile_dirty | Dirty Tiles |
| floor_grate | Metal Grating |
| floor_wood | Wood Floor |
| floor_stone | Stone Floor |
| floor_marble | Marble Floor |
| floor_dirt | Dirt |
| floor_sand | Sand |
| floor_grass | Grass |
| floor_snow | Snow |
| floor_ice | Ice |
| floor_scifi | Sci-Fi Floor |
| floor_lava | Lava |
| floor_acid | Acid |
| floor_slime | Slime |
| ceil_tiles | Ceiling Tiles |
| ceil_beams | Wood Beams |
| ceil_pipes | Pipe Ceiling |
| ceil_scifi | Sci-Fi Ceiling |
| wall_steel_painted | Painted Steel |
| wall_riveted | Riveted Plates |
| wall_insulated | Insulated Panels |
| wall_pipes_vertical | Pipe Bank |
| wall_boiler | Boiler Furnace |
| wall_fusebox | Fuse Panel |
| door_loading | Loading Bay Door |
| floor_concrete_oily | Oily Concrete |
| floor_hazard | Hazard Stripe Floor |
| ceil_catwalk | Catwalk Ceiling |
| ceil_duct | Air Duct Ceiling |
| trim_hazard | Hazard Step |
| wall_blast | Blast Wall |
| wall_olive | Olive Painted Wall |
| wall_armory | Armory Wall |
| wall_camo | Camo Net |
| wall_sandbags | Sandbags |
| wall_command | Command Console |
| door_blast | Blast Door |
| door_hangar | Hangar Door |
| floor_rubber | Rubber Mat |
| floor_painted | Painted Concrete Floor |
| floor_marked | Floor Guide Line |
| floor_steel_deck | Steel Deck |
| ceil_bunker | Bunker Lamp Ceiling |
| trim_bunker | Bunker Step |
| wall_bulkhead | Bulkhead Panels |
| wall_white_panel | White Lab Panel |
| wall_light_strip | Light Strip Panel |
| wall_hex | Hex Panels |
| wall_reactor | Reactor Core |
| wall_cryo | Cryo Pod |
| door_airlock | Airlock Door |
| door_observation | Observation Door |
| floor_glow_grid | Glowing Floor Grid |
| floor_lab | White Lab Floor |
| floor_deck | Deck Plating |
| ceil_light_panel | Light Panel Ceiling |
| trim_scifi | Sci-Fi Step |
| wall_wallpaper | Peeling Wallpaper |
| wall_mold | Moldy Plaster |
| wall_tile_blood | Bloodstained Tiles |
| wall_lath | Exposed Lath |
| wall_padded | Padded Cell |
| wall_wood_rot | Rotting Wood Panels |
| wall_morgue | Morgue Drawers |
| door_hospital_old | Chipped Hospital Door |
| door_cell | Rusty Cell Door |
| floor_linoleum | Stained Linoleum |
| floor_checker_dirty | Dirty Checker Tiles |
| ceil_broken | Broken Ceiling |
| trim_horror | Worn Wood Step |

## Weapons, hands and pickups (src/assets/builtin/weapons/, src/assets/builtin/sprites/)

All **original**, made for this project in two steps by our own scripts:

1. `tools/art/models.py` builds every model in code from simple shapes: boxes, cylinders,
   spheres and extruded outlines, with plain colour materials. It renders them with
   Blender 5 (`npm run art:models`). The script includes the six weapons, the hands and
   sleeves holding them, the muzzle flashes, the health pack and the armor vest. The gloved
   hands are modelled in code too: a smoothed palm, three-jointed fingers and a two-jointed
   thumb that the script closes round each weapon's grip until they touch it, seams, a
   cuff and a folded sleeve.
2. `tools/art/sprites.py` shrinks the renders into pixel art. It reduces the colours and
   adds a dark outline to pickups. It also draws the effects from seeded noise: bullet
   puffs, the explosion and the rocket.

No downloaded models, asset libraries (such as Poly Haven or Sketchfab), reference
images, photos or AI image or 3D generation were used. The weapons are generic designs,
not copies of real products or of weapons from other games. Blender's own licence (GPL)
covers the program, not the pictures it renders. Like the textures, these are released
under the MIT License and can be used in exported games.

| Files | What |
| --- | --- |
| `weapons/<weapon>_idle.png`, `_fire1`, `_fire2` (`_fire3` for the shotgun), `weapons.json` | first-person pictures: Knife, Pistol, Shotgun, Assault rifle, Minigun, Rocket launcher |
| `sprites/pickup_*.png` | the six weapons, the health pack and armor lying on the floor |
| `sprites/fx_puff0-3.png`, `fx_boom0-5.png`, `fx_rocket.png` | bullet puffs, explosion, rocket in flight |
| `sprites/ammo_*.png`, `key_*.png` | bullets, shells and rockets boxes; the red, blue and yellow keys |
| `sprites/wall_switch_on/off.png`, `wall_button_on/off.png` | the wall switch and the button |
| `sprites/floor_exit.png` | the level exit pad |
| `sprites/fx_fireball0-1.png`, `fx_blood0-2.png`, `fx_ichor0-2.png` | the demon's fireball, blood and the skitter's ichor (drawn from seeded noise) |
| `sprites/fx_bolt0-1.png` | the Stalker's cyan-green energy bolt (0.9, drawn from seeded noise) |
| `sprites/enemy_*.png` | the library pictures of the nine enemies |
| `sprites/power_*.png` | the twelve power-ups (0.7): invulnerability orb, berserk kit, damage crystal, speed boots, hazard suit helmet, shadow cloak orb, light goggles, computer map, mega health orb, backpack, health and armor bonuses |
| `sprites/barrel.png` | the exploding barrel (0.7) |
| `sprites/floor_teleport.png` | the teleporter pad (0.7, drawn as pixel art in code by `sprites.py`) |

## Enemies (src/assets/builtin/enemies/)

The soldier, the zombie, the fire demon, the skitter (the project's own monster: a
pale body on four long legs) and the Warlord (0.7: a big horned, armoured brute with a cannon arm and
glowing exhaust stacks, drawn at twice the size and cut into 2 × 2 tiles in the game) are
**original**. `tools/art/enemies.py` builds each one in
code from simple shapes (boxes, cylinders, spheres, tapered limbs), poses them with our
own walk, attack, pain and death keyframes, and renders them with Blender from five angles
(front, three-quarter, side, three-quarter back, back). The other three angles are
mirrored in the game. `tools/art/sprites.py` turns the renders into one sheet per enemy
(`<enemy>.png`) with a shared 48-colour palette and a dark outline, and writes
`enemies.json` (frame positions, size, where the feet are).

Four more were added the same way in 0.9, all **original** designs of this project:

- **Stalker** (`alien.png`): a tall, thin grey being with long arms, a long swept-back
  skull, big glowing eyes, a dark ridged mantle and a forked energy emitter in one hand.
- **Heavy gunner** (`gunner.png`): a bulky soldier in charcoal armour with red markings,
  a red visor slit, an ammunition pack and our own heavy machine gun.
- **Hellhound** (`hound.png`): a four-legged beast with charcoal hide split by glowing
  ember cracks, a ridge of bone spikes, swept horns and burning eyes. Its legs have three
  parts each and are placed on the ground by our own solver for every galloping frame.
- **Bloater** (`bloater.png`): a swollen, pale zombie with a belly glowing green through
  its skin; its death frames show it swelling and bursting in a green cloud, then the
  remains.

The same rules as the weapons apply: no downloaded models, libraries, reference images or
AI generation; the designs are generic (no character from another game). Their sounds are
made in code in `src/runtime/sound.ts`.

## Player characters (src/assets/builtin/players/)

The multiplayer player character, the **Operative** (an armoured soldier with a helmet,
an amber visor and the project's own rifle), is **original**, made the same way as the
enemies by `tools/art/enemies.py` (`npm run art:models -- players`) and `tools/art/sprites.py`:
`operative.png` holds its standing, walking, aiming and firing frames from five angles,
plus pain and death, and `players.json` describes the sheet like `enemies.json`. Its
armour panels are pure green so the game can recolour them for each player; `key` in
`players.json` gives the colour range. The same rules and the MIT License apply.

The editor's logo and the custom tool icons (`src/editor/components/icons.tsx`) are
original SVG drawn for this project.

## Decorations (src/assets/builtin/sprites/deco_*.png)

All 19 props are **original**. Each was built from simple shapes by our script
`tools/art/models.py` (cylinders, boxes and bent tubes, with our own materials), rendered
in Blender, then turned into 64 × 64 pixel art by `tools/art/sprites.py`. No downloaded
models, asset libraries, reference images or AI generation. MIT, like the rest.

| ID | Name | Solid when placed |
| --- | --- | --- |
| deco_barrel | Barrel | yes |
| deco_barrel_toxic | Toxic barrel | yes |
| deco_crate | Wooden crate | yes |
| deco_crates | Stacked crates | yes |
| deco_lamp | Floor lamp | yes |
| deco_street_light | Street light | yes |
| deco_plant | Potted plant | yes |
| deco_tree | Dead tree | yes |
| deco_rock | Boulder | yes |
| deco_chair | Office chair | yes |
| deco_table | Table | yes |
| deco_cabinet | Filing cabinet | yes |
| deco_desk | Computer desk | yes |
| deco_trash | Trash can | yes |
| deco_cone | Traffic cone | yes |
| deco_sandbags | Sandbags | yes |
| deco_gurney | Gurney | yes |
| deco_pillar | Pillar | yes |
| deco_bones | Pile of bones | no |

## Documents, artifacts and terminals (src/assets/builtin/sprites/doc_*.png, artifact_*.png, terminal_console.png, wall_terminal.png)

All 19 are **original**, made like the decorations: built from simple shapes by our script
`tools/art/models.py` (boxes, cylinders, spheres and flat outlines, with our own materials),
rendered in Blender, then turned into 64 × 64 pixel art by `tools/art/sprites.py`. The
handwriting, print, stamps, screen text and glyphs are made-up marks that cannot be read;
nothing copies a real document, newspaper, agency, logo or writing system. No downloaded
models, textures, asset libraries, reference images or AI generation. MIT, like the rest.

| ID | Name | Kind |
| --- | --- | --- |
| doc_paper | Handwritten note | document |
| doc_notebook | Leather journal | document |
| doc_folder | Folder | document |
| doc_classified | Classified file | document |
| doc_clipboard | Medical record | document |
| doc_envelope | Sealed letter | document |
| doc_newspaper | Newspaper | document |
| doc_recorder | Tape recorder | document |
| doc_tablet | Data pad | document |
| artifact_idol | Golden idol | artifact |
| artifact_orb | Glowing orb | artifact |
| artifact_crystal | Violet crystal | artifact |
| artifact_tablet | Stone tablet | artifact |
| artifact_skull | Horned skull | artifact |
| artifact_amulet | Amulet | artifact |
| artifact_chip | Data chip | artifact |
| artifact_device | Alien device | artifact |
| terminal_console | Computer console (stands on the floor, solid) | terminal |
| wall_terminal | Wall terminal | wall |

## Fonts (bundled in the editor, via the @fontsource packages)

| Font | Licence |
| --- | --- |
| Barlow | SIL Open Font License 1.1 |
| Big Shoulders Display | SIL Open Font License 1.1 |
| JetBrains Mono | SIL Open Font License 1.1 |

The OFL allows bundling the fonts with software, including commercial software, as long
as the fonts themselves are not sold on their own.

## Code libraries (bundled)

| Library | Licence | Used for |
| --- | --- | --- |
| React, React DOM | MIT | editor interface |
| lucide-react | ISC | interface icons |

Development-only tools (not shipped): TypeScript (Apache-2.0), Vite (MIT), Vitest (MIT),
Playwright (Apache-2.0), fake-indexeddb (Apache-2.0), @vitejs/plugin-react (MIT).

## Made in code (no image files)

| What | Where |
| --- | --- |
| Game skies: sunny, cloudy, dusk and night (gradient, sun or moon, clouds, stars, overcast when raining) | drawn by a shader in `src/runtime/renderer.ts`, colours in `src/project/skies.ts` |
| Rain drops and the rain sound (filtered noise) | `src/runtime/game.ts` |
| Every game sound: each weapon, the explosion, pickups, reload, switching, getting hurt | made from tones and filtered noise in `src/runtime/sound.ts`; no sound files |
| Test sprite: a standing lamp | drawn on a canvas in `src/runtime/textures.ts` |
| "Opening" swatch (a hole in the floor) | CSS in the editor |
| Signs in the game: their boards, letters and symbols (exit, warning, danger, arrows, floor numbers) | drawn on a canvas in `src/runtime/signs.ts` |
| Paper styles for documents (aged, typed, medical, classified with its stamp, newspaper, computer screen) | CSS in `src/styles.css` |
| The standard icon of exported games (Windows, Mac, Linux, Android) | drawn in code in `src/export/desktop/icon.ts`; `tools/launchers/windows/AppIcon.ico` is made from the same drawing by `tools/launchers/build.mjs` |
| Story narration "read aloud" | the player's own device voices (the browser's speech feature); no voice files are bundled |

All original to this project. Nothing was taken from RAYOFDOOM, Doom, Wolfenstein or any
other game.

## Pictures made by users (pixel art maker)

Textures and sprites that users draw in the pixel art maker, or import and turn into pixel
art, are stored inside their project and its `.sfm` backup file. They belong to the user.
A picture imported from elsewhere needs the user's right to use it, especially in games
they share. Nothing a user makes is added to the built-in library.

## Exported games

An exported game contains the app's own code (MIT), the built-in assets it uses (MIT,
listed above), the fonts (OFL), and the creator's project with their own pictures and
sounds. The creator's work stays theirs.

## Imported assets: pictures, sprite sheets, sounds, recordings

Pictures, sprite sheets, sounds and microphone recordings that users import or make are
stored inside their project and its `.sfm` backup file, byte for byte. They belong to the
user. Anything imported from elsewhere needs the user's right to use it, especially in
games they share. An adjusted texture is a new picture made from a built-in or own one;
the built-in ones are MIT, so adjusted copies can be shared freely.
