# HUD, menus and story content

Everything here is drawn by the app's own code at run time (CSS, SVG and canvas). There are no picture files, no fonts beyond the ones the app already uses (Barlow, Big Shoulders Display, JetBrains Mono, and the system's Georgia, Courier New and Segoe Print or Comic Sans), and nothing from asset sites or AI generators.

- HUD styles (standard, classic shooter, retro pixel, military, minimal, sci-fi, horror, fantasy) and their small pictures in Game settings → HUD: CSS in `src/styles.css` and `src/editor/components/HudTab.tsx`; the pixel numbers are a 3 × 5 font drawn as SVG in `src/player/HudParts.tsx`; made for Simple FPS Maker by its own code. MIT.
- Crosshairs, hit markers, damage direction marks, the compass strip, objective markers, warnings, boss bar looks and the health orb: CSS and SVG in `src/player/HudParts.tsx` and `src/styles.css`; made for Simple FPS Maker by its own code. MIT.
- The minimap: drawn on a canvas by `src/player/Minimap.tsx` from the map the player has seen; made for Simple FPS Maker by its own code. MIT.
- Document papers (military, security, incident, personnel, briefing, email, radio, video, camera, transcript, photograph, map, schematic, blueprint, lab, log book, field notebook, evidence, scroll, stone tablet, charter, hologram, codex, torn page): CSS gradients and shapes in `src/styles.css`; made for Simple FPS Maker by its own code. MIT.
- Sign templates (notice, poster, recruitment poster, wanted poster, biohazard, radiation, high voltage, quarantine, scrawled message, brass plaque, street sign, carved stone, sector marker): colours, letters and icons in `src/project/story.ts`, painted by the existing sign code (`src/runtime/signs.ts`); made for Simple FPS Maker by its own code. MIT.
- Spoken audio logs: the player's own device voice through the existing voice code (`src/player/voice.ts`); nothing recorded. MIT.
- Icons in menus and on the HUD: lucide-react, already a dependency of the app (ISC licence).
