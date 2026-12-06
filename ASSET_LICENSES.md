# Asset licences

Everything bundled into Simple FPS Maker, and where it comes from. No art, sound or code
from Doom, Wolfenstein, RAYOFDOOM or any other commercial game is used.

## Textures (src/assets/builtin/textures/)

All 20 textures are **original**. They were made for this project by the script
`tools/art/textures.py`, which draws them from code: noise, shapes and colour
palettes, with no source images. Running `npm run art` regenerates them exactly (the
script is seeded). They belong to the project owner and can be used, changed and
shipped in exported games without restriction.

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

The editor's logo and the custom tool icons (`src/editor/components/icons.tsx`) are
original SVG drawn for this project.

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
| Game sky (gradient, clouds, stars, overcast when raining) | drawn by a shader in `src/runtime/renderer.ts` |
| Rain drops and the rain sound (filtered noise) | `src/runtime/game.ts` |
| Test sprite: a standing lamp | drawn on a canvas in `src/runtime/textures.ts` |
| "Opening" swatch (a hole in the floor) | CSS in the editor |

All original to this project. Nothing was taken from RAYOFDOOM, Doom, Wolfenstein or any
other game. The RAYOFDOOM hospital file in Downloads was only looked at to find out what
it is; nothing from it is used.

## Imported assets (Phase 4)

Images and sounds that users import belong to them. The editor will remind users that
they need the right to use anything they import, especially in games they share.
