# SIMPLE FPS MAKER — MASTER DEVELOPMENT PROMPT
## Browser-Based Retro 2.5D FPS Creation Studio — Alpha

> Saved verbatim from the owner on 2026-12-05. This is the master specification.
> Do not rewrite it; record progress in `PROGRESS.md`. The owner's working notes are in
> `docs/OWNER_NOTES.md`.

You are the lead software architect, senior game engine developer, UI/UX designer, and technical implementation agent responsible for building **Simple FPS Maker**.

Your task is to build a functional, polished, browser-based game creation tool that allows users with little or no programming experience to create, playtest, save, and export their own retro 2.5D first-person shooter games.

This is a real software product, not a mockup, demonstration interface, or collection of disconnected features.

You must implement working functionality, test it, identify problems, and fix them.

---

# 1. PRODUCT VISION

Simple FPS Maker is a browser-based retro FPS creation studio inspired by classic 1990s first-person shooters.

The visual direction should evoke classic Doom-era and early PC FPS games, with customizable environments, sprite-based enemies, weapons, textures, lighting, atmospheric effects, and combat.

The user should be able to:

1. Open Simple FPS Maker in a browser.
2. Create a new game project.
3. Build levels using a visual editor.
4. Paint walls, floors and ceilings.
5. Add stairs, doors and objects.
6. Import custom sprites and textures.
7. Place enemies and weapons.
8. Configure basic gameplay.
9. Press Play and immediately test the level.
10. Save and reopen projects.
11. Export the completed game into standalone HTML, Windows EXE, macOS DMG, and Linux formats.

**The application must be easy to use manually. AI assistance is optional, never required.**

A beginner should be able to create a playable level without writing code or understanding the underlying rendering technology.

# 2. STRICT ALPHA SCOPE

Build these features first:

- Browser-based application.
- Project creation and management.
- Visual grid-based map editor.
- 2.5D raycasting game engine.
- Built-in asset library.
- Custom asset importing.
- Wall, floor and ceiling textures.
- Different skies and fog effects.
- Rooms, corridors and stairs.
- Doors and basic interactive objects.
- Six functional weapons.
- Three or four functional enemy types.
- Basic health, ammunition and pickups.
- Playtesting directly inside the editor.
- Save/load project functionality.
- Standalone HTML export.
- Windows EXE export.
- macOS DMG export.
- Linux export.

Do not expand Alpha into a general-purpose 3D engine.

Do not implement multiplayer, campaign systems, deathmatch, team deathmatch, horde modes, complex storytelling systems, or an advanced cinematic editor during Alpha.

Keep the architecture extensible so these features can be added later without rewriting the entire application.

# 3. TECHNOLOGY AND ARCHITECTURE

Use a modern, maintainable architecture.

Preferred stack:

- TypeScript.
- React.
- Vite.
- HTML5 Canvas and WebGL where appropriate.
- A custom 2.5D raycasting renderer or a carefully selected lightweight rendering solution.
- IndexedDB for local project storage.
- JSON-based project and level data.
- Electron for desktop packaging.
- electron-builder for Windows, macOS and Linux distribution.
- Vitest for unit testing.
- Playwright for browser and end-to-end testing.

You may adjust the stack if a better technical solution is justified.

Do not introduce unnecessary dependencies.

## Architecture requirements

Separate the application into distinct modules:

**Editor**
- User interface.
- Map editing.
- Asset management.
- Object placement.
- Project management.
- Game configuration.

**Game Runtime**
- Rendering.
- Player movement.
- Collision detection.
- Weapons.
- Enemies.
- Combat.
- Interactions.
- Audio.
- Game state.

**Project System**
- Level data.
- Asset references.
- Game configuration.
- Serialization.
- Save/load.
- Project validation.

**Export System**
- Standalone HTML generation.
- Desktop application packaging.
- Asset embedding.
- Runtime packaging.

The exported game must not require the editor to be installed.

The game runtime must be capable of loading a project independently.

Use stable IDs for levels, objects and assets.

Avoid tightly coupling the editor interface to the game runtime.

# 4. USER INTERFACE AND USABILITY

This is one of the most important requirements.

The software must be approachable for someone who is not a programmer.

Do not build an overwhelming interface filled with technical settings.

Use a clean, visual, beginner-friendly layout.

## Main application layout

Create a professional desktop-oriented interface with:

**Top toolbar**
- New Project.
- Open Project.
- Save.
- Undo.
- Redo.
- Play.
- Stop.
- Export.
- Settings.

**Left sidebar**
- Maps.
- Textures.
- Floors.
- Ceilings.
- Enemies.
- Weapons.
- Objects.
- Decorations.
- Asset Library.

**Center workspace**
- Visual map editor.
- Grid.
- Room and corridor editing.
- Object placement.
- Selection and manipulation.

**Right properties panel**
- Context-sensitive object settings.
- Texture settings.
- Enemy settings.
- Weapon settings.
- Lighting settings.
- Level settings.

**Bottom panel**
- Asset import status.
- Warnings.
- Project information.
- Optional debug information.

Allow panels to be collapsed where practical.

## Usability principles

1. Drag and drop wherever practical.
2. Click to select objects.
3. Double-click to edit objects.
4. Right-click context menus.
5. Keyboard shortcuts.
6. Undo and redo.
7. Autosave.
8. Clear error messages.
9. Tooltips.
10. Helpful starter templates.

Never require users to edit JSON manually for ordinary tasks.

Use simple terminology.

For example, display "Wall Texture" instead of "Wall Material Definition."

Provide simple defaults so users can create a playable game without configuring dozens of settings.

# 5. PROJECT MANAGEMENT

Users must be able to:

- Create projects.
- Name projects.
- Open projects.
- Save projects.
- Duplicate projects.
- Import projects.
- Export project backups.
- Reopen previously saved projects.

Use IndexedDB for local storage.

Support importing and exporting portable project packages.

The project format should contain:

- Project settings.
- Level data.
- Asset metadata.
- Imported image files.
- Audio files.
- Enemy definitions.
- Weapon definitions.
- Object definitions.
- Game settings.

Use a ZIP-based project package if appropriate.

Implement validation and recovery for corrupted or incomplete projects.

Never silently overwrite a project without appropriate safeguards.

# 6. VISUAL MAP EDITOR

This is the heart of the application.

Users must be able to construct playable FPS levels visually.

Use a grid-based map editor.

The editing experience should be similar to painting a level rather than programming one.

## Required map editing tools

- Pencil / draw.
- Eraser.
- Wall painting.
- Floor painting.
- Ceiling painting.
- Rectangle room tool.
- Corridor tool.
- Selection tool.
- Fill tool.
- Object placement.
- Enemy placement.
- Weapon placement.
- Door placement.
- Player spawn placement.
- Stairs placement.

Support:

- Rooms.
- Corridors.
- Connected spaces.
- Doors.
- Different wall textures.
- Different floor textures.
- Different ceiling textures.
- Different floor and ceiling heights where supported.
- Stairs ascending and descending.
- Ramps where practical.
- Multiple connected areas.

Allow users to zoom and pan around the map.

Show a visual grid.

Make connections between rooms easy to understand.

Prevent invalid geometry where possible.

Provide visual warnings when rooms are disconnected or the player spawn is inaccessible.

## Stairs

Stairs must be functional, not decorative sprites.

Implement a technically appropriate solution for the chosen 2.5D renderer.

Support ascending and descending stairs and transitions between different floor elevations.

Do not pretend to support arbitrary vertical geometry if the renderer cannot actually display or collide with it.

Choose a manageable implementation that works reliably.

# 7. 2.5D GAME ENGINE

Build a playable retro FPS runtime.

The visual direction should resemble classic 1990s shooters.

Prioritize atmosphere, readability, smooth gameplay, and consistent performance.

## Required engine features

- First-person camera.
- WASD movement.
- Mouse look.
- Optional keyboard-based turning.
- Mouse pointer locking.
- Collision detection.
- Wall rendering.
- Floor rendering.
- Ceiling rendering.
- Sprite billboarding.
- Animated sprites.
- Texture mapping.
- Distance shading.
- Fog.
- Lighting effects.
- Doors.
- Stairs.
- Basic object interactions.
- Enemy movement.
- Enemy collision.
- Weapon firing.
- Health and ammunition.
- Sound effects.
- Background music.

Provide configurable mouse sensitivity and movement speed.

Support fullscreen mode.

Provide an optional low-resolution rendering mode for authentic retro visuals.

Do not create a blocky voxel engine.

The goal is a sprite-based 2.5D retro FPS aesthetic.

# 8. BUILT-IN ASSET LIBRARY

The application must ship with a useful starter asset library.

Do not leave this as an empty asset browser.

Include original or appropriately licensed assets.

Do not copy proprietary artwork from Doom, Wolfenstein, RAYOFDOOM, or other commercial games.

Create an original visual identity.

## Built-in textures

Include examples of:

- Concrete walls.
- Brick walls.
- Industrial metal.
- Rusted metal.
- Hospital walls.
- Damaged walls.
- Laboratory walls.
- Stone walls.
- Underground bunker walls.
- Industrial flooring.
- Concrete flooring.
- Metal flooring.
- Tile flooring.
- Damaged flooring.
- Ceiling panels.
- Metal ceilings.
- Concrete ceilings.
- Ventilation ceilings.

Include several different texture variations.

## Skies

Provide multiple sky presets:

- Clear blue sky.
- Cloudy sky.
- Night sky.
- Stormy sky.
- Industrial exterior.
- Red atmospheric sky.
- Dark horror sky.

Allow users to import their own sky images.

## Environmental effects

Include configurable:

- Fog.
- Distance shading.
- Ambient darkness.
- Colored lighting.
- Flickering lights.
- Atmospheric color adjustments.

Provide simple presets.

# 9. CUSTOM ASSET IMPORTING

Users must be able to import their own assets.

Support:

- PNG.
- JPG.
- WebP.
- WAV.
- MP3.
- OGG.

Allow users to import:

- Wall textures.
- Floor textures.
- Ceiling textures.
- Sky images.
- Enemy sprites.
- Weapon sprites.
- Decoration sprites.
- Object sprites.
- Sound effects.
- Music.

Support transparent PNG images.

Allow sprite images to be assigned to objects and enemies.

Provide previews.

Provide basic image scaling and positioning controls.

Copy imported assets into the project package instead of relying on temporary external file paths.

Do not break projects when users move them between computers.

# 10. WEAPONS

Include six functional weapons.

These are required:

1. Knife.
2. Pistol.
3. Shotgun.
4. Assault rifle.
5. Minigun.
6. Rocket launcher.

Each weapon must have:

- Weapon artwork.
- Firing animation.
- Idle appearance.
- Firing sound.
- Reload sound where appropriate.
- Damage.
- Fire rate.
- Ammunition capacity.
- Reload time.
- Weapon switching.
- Pickup functionality.

The knife should support melee attacks.

The shotgun should support multiple pellets.

The assault rifle should support automatic fire.

The minigun should have a high fire rate.

The rocket launcher should fire visible projectiles with explosive damage and an appropriate explosion effect.

Provide default weapon configurations.

Allow basic weapon properties to be changed through the visual editor.

Users should be able to replace weapon sprites and sounds with their own assets.

# 11. ENEMIES

Include at least four original enemy types.

## Enemy 1: Armed Soldier

- Ranged attacks.
- Basic pursuit behavior.
- Health.
- Damage.
- Attack animation.
- Death animation.

## Enemy 2: Zombie

- Slow movement.
- Melee attacks.
- Pursues the player.
- Death animation.

## Enemy 3: Fire Demon

- Ranged fireball attacks.
- Visible fireball projectile.
- Appropriate attack animation.
- Death animation.

## Enemy 4: Original Monster

Create another distinctive enemy.

It can be a fast melee creature, an alien, or another suitable horror monster.

Each enemy should have:

- Idle animation.
- Movement animation.
- Attack animation.
- Pain reaction.
- Death animation.
- Health.
- Damage.
- Movement speed.
- Detection range.
- Attack range.
- Attack cooldown.

Use straightforward AI.

Enemies should navigate connected spaces and avoid getting stuck whenever possible.

Do not build unnecessarily complicated AI during Alpha.

# 12. GAMEPLAY OBJECTS

Include:

- Health pickups.
- Ammunition pickups.
- Armor pickups.
- Weapon pickups.
- Doors.
- Locked doors.
- Keys.
- Switches.
- Explosive barrels.
- Decorative objects.
- Player spawn points.
- Exit points.

Implement basic object properties.

Allow users to configure pickup amounts and basic object behavior.

Include simple interactions.

# 13. PLAYTESTING

The user must be able to press Play and test the level immediately.

The editor should provide:

- Play.
- Pause.
- Restart.
- Stop.
- Return to editor.

The test environment must use the same runtime as exported games.

Changes to a level should be reflected when the user starts a new playtest.

Support basic debugging information without overwhelming the user.

Display helpful warnings for:

- Missing textures.
- Missing sprites.
- Missing player spawn.
- Invalid geometry.
- Inaccessible areas.
- Missing required assets.

# 14. TEST LEVEL

Create a polished demonstration level called:

**ABANDONED HOSPITAL**

This level must demonstrate the actual capabilities of the engine.

Include:

- Hospital corridors.
- Patient rooms.
- Reception area.
- Medical storage room.
- Basement.
- Stairwell.
- Locked sections.
- Different floor and ceiling textures.
- Atmospheric lighting.
- Fog where appropriate.
- Original environmental artwork.
- Player spawn.
- Pistol.
- Shotgun.
- Health pickups.
- Ammunition.
- Zombies.
- Armed soldier.
- Fire demon.
- Exit area.

Include an interesting level layout with multiple connected rooms.

The level should be atmospheric, dark and unsettling.

Make the player encounter different enemy types.

Demonstrate functional doors, stairs, weapons, pickups and enemy behavior.

The level should be immediately playable when the application launches or when the sample project is opened.

Do not make the test level procedurally generated.

Use deliberately designed layouts and assets.

# 15. SAVE AND LOAD

Implement reliable project persistence.

Users must be able to:

- Save projects.
- Load projects.
- Save level changes.
- Duplicate levels.
- Import project packages.
- Export project packages.
- Recover from unexpected browser refreshes.

Autosave should be implemented carefully.

Do not cause data loss.

# 16. EXPORT SYSTEM

This is a major product requirement.

Users must be able to export their finished games into four target formats.

## A. Standalone HTML

Generate a standalone HTML game.

The exported HTML must include:

- Game runtime.
- Level data.
- Textures.
- Sprites.
- Audio.
- Weapon definitions.
- Enemy definitions.
- Game settings.

The game should run independently of the editor.

Prefer a single self-contained HTML file with embedded assets.

If asset size becomes excessive, provide a documented fallback package option, but preserve single-file HTML as the primary target.

## B. Windows

Support Windows game packaging as an EXE or appropriate installer.

Use Electron and electron-builder where appropriate.

## C. macOS

Support DMG packaging.

Use the appropriate macOS build environment.

Document signing and notarization requirements for public distribution.

## D. Linux

Support AppImage or an equivalent practical distribution format.

## Export architecture

The export system must package the game runtime separately from the editor.

Do not bundle the full editor into exported games.

Exported games must be playable without Simple FPS Maker installed.

Provide a simple export screen with clear target choices.

Show build progress and errors.

Do not claim an export succeeded unless the artifact was actually generated and validated.

## Important cross-platform build requirement

A browser application cannot independently compile native desktop executables without appropriate build infrastructure.

Design the export system to support either:

- A local desktop packaging companion.
- A separate automated build pipeline.

Use a reliable approach that can eventually build Windows, macOS and Linux releases.

Document what infrastructure is required for each platform.

# 17. AI-FRIENDLY ARCHITECTURE

AI assistance is optional during Alpha, but the architecture should not make it difficult to add later.

Use structured project data and expose clean internal operations for:

- Creating rooms.
- Connecting rooms.
- Painting textures.
- Placing objects.
- Placing enemies.
- Placing weapons.
- Editing object properties.
- Configuring level settings.
- Running playtests.

Avoid requiring AI tools to manipulate the application through fragile pixel coordinates.

Design stable interfaces that could later support an MCP server or other AI integration.

Manual editing must remain fully functional without AI.

# 18. VISUAL QUALITY

The editor should look like a real software product.

Avoid generic unfinished developer interfaces.

Use:

- A coherent dark editor theme.
- Clear icons.
- Readable labels.
- Organized panels.
- Consistent spacing.
- Useful hover states.
- Clear selection states.
- Helpful empty states.
- Professional dialogs.
- Responsive panels.

The game runtime should prioritize attractive retro visuals.

The built-in assets should feel like a cohesive collection.

Use original artwork and appropriately licensed assets.

# 19. TESTING AND QUALITY REQUIREMENTS

Do not simply generate code and declare the project complete.

Test every major system.

Required testing:

- Project creation.
- Saving.
- Loading.
- Asset importing.
- Texture assignment.
- Room creation.
- Corridor connections.
- Stairs.
- Player spawning.
- Enemy placement.
- Enemy behavior.
- Weapon firing.
- Weapon switching.
- Pickups.
- Doors.
- Collision detection.
- Playtesting.
- HTML export.
- Exported HTML gameplay.

Test desktop packaging when the appropriate operating system and build environment are available.

Use automated tests where practical.

Fix errors rather than hiding them.

Keep the application usable throughout development.

Do not replace working functionality with mock interfaces.

# 20. DEVELOPMENT PHASES

Build this in deliberate stages.

Do not attempt everything at once.

## PHASE 1 — APPLICATION FOUNDATION

- Set up the project.
- Establish the architecture.
- Create the editor layout.
- Implement project creation.
- Implement project saving and loading.
- Build the basic map editor.
- Implement undo and redo.

Deliverable: A working browser application where users can create and save basic maps.

## PHASE 2 — PLAYABLE GAME ENGINE

- Implement raycasting.
- Player movement.
- Camera.
- Collision.
- Walls.
- Floors.
- Ceilings.
- Doors.
- Basic sprite rendering.
- Basic playtesting.

Deliverable: A player can walk around a level created in the editor.

## PHASE 3 — ASSETS AND CONTENT

- Built-in asset library.
- Custom asset importing.
- Texture assignment.
- Weapon sprites.
- Enemy sprites.
- Animated sprites.
- Basic object placement.

Deliverable: A visually recognizable retro FPS with customizable assets.

## PHASE 4 — GAMEPLAY

- Six weapons.
- Four enemy types.
- Enemy behavior.
- Health.
- Ammunition.
- Pickups.
- Doors.
- Keys.
- Stairs.
- Basic interactions.

Deliverable: A complete playable FPS level.

## PHASE 5 — DEMONSTRATION LEVEL

Build the Abandoned Hospital test level.

Polish the gameplay and atmosphere.

Test all weapons and enemies.

Deliverable: A demonstration project that showcases the application.

## PHASE 6 — EXPORT SYSTEM

- Standalone HTML exporter.
- Windows packaging.
- macOS packaging.
- Linux packaging.
- Export validation.

Deliverable: Users can export and play their own games independently of the editor.

## PHASE 7 — FINAL POLISH

- Fix bugs.
- Improve usability.
- Improve performance.
- Improve documentation.
- Test saving and loading.
- Test exports.
- Prepare a usable Alpha release.

# 21. STRICT DEVELOPMENT RULES

These requirements are mandatory.

1. Do not build everything in one enormous implementation step.
2. Do not create mock buttons or fake functionality.
3. Do not leave major systems as placeholders.
4. Do not introduce features outside Alpha without approval.
5. Do not overengineer.
6. Do not add multiplayer.
7. Do not add campaign systems.
8. Do not add deathmatch or horde modes.
9. Do not add a general-purpose 3D editor.
10. Do not make programming knowledge necessary for ordinary use.
11. Preserve working functionality when making changes.
12. Write tests for important systems.
13. Keep code organized and documented.
14. Keep the project easy for another AI coding agent to understand.
15. Maintain a development README and progress tracker.

When a feature is too large, break it into smaller working milestones.

When technical decisions are required, choose the simplest reliable implementation that satisfies the product requirements.

If a requested feature cannot be implemented as described, explain the limitation and propose the closest reliable alternative.

# 22. REQUIRED PROJECT DOCUMENTATION

Maintain:

- README.md
- ARCHITECTURE.md
- DEVELOPMENT_PLAN.md
- PROGRESS.md
- TESTING.md
- EXPORT_GUIDE.md
- ASSET_LICENSES.md

Document:

- How the application works.
- How the renderer works.
- How projects are stored.
- How assets are imported.
- How the game runtime works.
- How exports are generated.
- How to run tests.
- What has been completed.
- What remains unfinished.

Update PROGRESS.md after each completed phase.

# 23. FIRST TASK

Do not immediately attempt to implement the entire application.

First:

1. Inspect the existing workspace and repository.
2. Identify existing code that can be reused.
3. Determine the simplest reliable architecture.
4. Create the project structure.
5. Write ARCHITECTURE.md.
6. Write DEVELOPMENT_PLAN.md.
7. Write PROGRESS.md.
8. Begin Phase 1.

Do not stop after writing documentation.

Start implementing the actual application immediately after establishing the foundation.

Work incrementally, run the application, test it, and fix problems.

At the end of each milestone, report:

- What works.
- What was implemented.
- What was tested.
- What remains.
- Any technical limitations.

**FINAL PRODUCT GOAL**

A beginner opens Simple FPS Maker in a browser, creates a level by hand, paints walls and floors, adds stairs, imports custom sprites, places a zombie, gives themselves a shotgun, presses Play, tests the game, saves the project and exports a standalone playable game.

The result should feel like a practical, approachable retro FPS creation tool — not an unfinished engine development kit.

Build that product first.
