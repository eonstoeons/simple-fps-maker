# Development plan

The master specification ([docs/MASTER_SPEC.md](docs/MASTER_SPEC.md)) defines seven phases.
This file says how each one will be built here. It is written once and changed only if
the plan itself changes. Day-to-day status goes in [PROGRESS.md](PROGRESS.md).

**Working rule from the owner:** one phase at a time. At the end of each phase the owner
reviews the working app, and the next phase starts only when they say so.
The owner's top priority is that **the map editor and the game runtime work together
beautifully**: what you draw is exactly what you play.

## Phase 1: Application foundation (built, awaiting review)

Project setup, architecture, editor layout, project creation, save and load, the map
editor, undo and redo.
Deliverable: a working browser app where users create and save basic maps.

## Phase 2: Playable game engine

- Grid raycaster with per-cell floor and ceiling heights (see ARCHITECTURE.md): walls,
  steps, ledges, lowered ceilings, textured floors and ceilings, sky, fog, light.
- Player movement, mouse look, collision, climbing stairs with the same rule as the
  editor's reachability check, raising doors that open with Use.
- Basic sprite drawing with a depth buffer (the player start marker, test sprites).
- **Play button**: plays the current map from the player start, or from the spot under
  the mouse. Esc returns to the editor at the same place. A playtest never changes the project.
- Atmosphere panel in the editor: sky, fog colour and density, ambient light.
- Runtime lives in `src/runtime/` and reads only a Project, never editor state.
- Tests: renderer unit tests on small maps (what a given ray hits), movement and collision
  tests, an end-to-end test that walks up the template stairs and through its door.

Deliverable: a player can walk around a level made in the editor.

## Phase 3: Assets and content

- Built-in library grows: more textures, skies, sprites for weapons, enemies, pickups and
  decorations, all original (generated or drawn for this project).
- Importing custom images (PNG, JPEG, GIF, WebP) with checks on size and format;
  sprite sheets for animations; stored in the `files` store and in `.sfm` packages.
- Object placement tools: things with properties, shown on the map and in the game.

Deliverable: a recognisable retro FPS look with the user's own assets.

## Phase 4: Gameplay

Six weapons, four enemy types with simple behaviour, health, ammunition, pickups,
keys and locked doors, stairs and interactions, a game HUD, level exit.
Deliverable: a complete playable level.

## Phase 5: Demonstration level

The Abandoned Hospital test level from the brief, built with the editor itself, with
gameplay and atmosphere polish.
Deliverable: a demonstration project that shows what the app can do.

## Phase 6: Export system

In this order, as the owner asked:

1. **Standalone HTML**: one file with the runtime (not the editor), the project, and its
   assets embedded. Built and tested first, including playing the exported file.
2. **Desktop packaging pipeline**: Electron + electron-builder wrapping the same runtime.
   Windows builds on this PC. macOS and Linux need their own build environments
   (see EXPORT_GUIDE.md).
3. Export screen with clear choices, progress and errors. An export is only reported as
   done after the file has been made and checked.

Deliverable: games that run without Simple FPS Maker.

## Phase 7: Final polish

Bug fixing, usability, performance, documentation, save/load and export testing,
an Alpha release.

## Out of scope for Alpha

Per the brief: no multiplayer, no campaign system, no deathmatch or horde modes, no
general-purpose 3D editor. Nothing outside the Alpha scope is added without the owner's approval.
