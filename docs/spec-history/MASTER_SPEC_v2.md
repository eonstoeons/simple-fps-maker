# SIMPLE FPS MAKER
## Complete Master Development Specification — Alpha

> Version 2 of the master specification, saved verbatim from the owner on 2026-12-05.
> It arrived in the same message as version 3 (`docs/MASTER_SPEC.md`), which is the
> current master. Where the two differ, version 3 wins. Kept for reference.

You are building **Simple FPS Maker**, a browser-based, beginner-friendly retro FPS creation tool.

Your job is to build a genuinely usable application that allows someone with no programming experience to create, edit, play, save, and export their own retro first-person shooter games.

This is a real software product, not a mockup, prototype UI, or collection of buttons that don't work.

Build it incrementally, test everything, document decisions, and prioritize a reliable, polished Alpha over an enormous collection of unfinished features.

---

# 1. PRODUCT VISION

Simple FPS Maker should make creating a classic-style first-person shooter accessible to ordinary people.

Users should be able to:

- Create rooms and corridors.
- Build entire maps and buildings.
- Stack multiple floors vertically.
- Choose wall, floor, and ceiling textures.
- Import their own textures and sprites.
- Place doors, stairs, enemies, weapons, pickups, and objects.
- Customize gameplay properties.
- Playtest directly inside the application.
- Save and reopen projects.
- Export playable standalone games.

The application should be visual-first and easy to use manually.

**AI assistance is optional. The application must be completely usable without AI.**

A person should not need to write code, edit JSON, or understand game-engine architecture to create a playable game.

The browser-based editor and exported games must be separate. Exported games must not require the editor to run.

---

# 2. STRICT ALPHA SCOPE

Build the following features for Alpha.

### Editor and project management
- Browser-based application.
- Create new projects.
- Save and load projects.
- Autosave.
- Undo and redo.
- Built-in asset library.
- Custom asset importing.
- Visual map editor.
- Object placement and editing.
- Property panels.
- Playtesting.

### Map and environment building
- Rooms.
- Corridors.
- Doors.
- Walls.
- Floors.
- Ceilings.
- Stairs.
- Vertical floor stacking.
- Different wall, floor, and ceiling textures.
- Windows and decorative objects.
- Multiple environment themes.

### Gameplay
- Six weapons.
- Four enemy types.
- Health and ammunition.
- Pickups.
- Enemy behavior.
- Player movement.
- Collision.
- Doors and keys.
- Basic interactions.
- Playable demonstration level.

### Export
- Standalone HTML export.
- Windows EXE export.
- macOS DMG export.
- Linux desktop build, such as AppImage or equivalent.

Do not defer desktop exports to a later version. They are part of the Alpha requirements.

---

# 3. TECHNICAL ARCHITECTURE

Use a practical, maintainable architecture.

Suggested technology:
- TypeScript.
- React.
- Vite.
- HTML5 Canvas and/or WebGL.
- Custom 2.5D rendering technology.
- IndexedDB for local project storage.
- JSON-based project and level data.
- Vitest.
- Playwright.
- Electron and electron-builder for desktop packaging.

You may propose a different technology if you can demonstrate that it is substantially better for this product.

Before committing to the rendering architecture, investigate the technical requirements carefully.

The project must support vertically stacked floors, stairs, collision, and vertical movement between floors. A basic grid raycaster may not support these requirements without significant modifications.

Do not build the entire application around a renderer that cannot support the intended map structure.

Create a small technical prototype early to validate:
- Wall rendering.
- Floor and ceiling rendering.
- Multiple vertical floors.
- Stairs and floor transitions.
- Collision.
- Sprites.
- Doors.
- Player movement.
- Basic enemy positioning.

Choose the simplest reliable architecture that can actually support the product.

Keep these systems separate:

1. Editor.
2. Game runtime.
3. Project and level data.
4. Asset management.
5. Rendering.
6. Gameplay systems.
7. Export and packaging.

The exported runtime should be lightweight and independent of the editor.

Use stable IDs for levels, objects, and assets.

Keep project files portable and structured. Support packaging projects into a ZIP archive where appropriate.

Do not create unnecessary abstractions, excessive dependencies, or a complicated framework just because they might be useful someday.

---

# 4. VISUAL IDENTITY AND GRAPHICAL QUALITY

This is extremely important.

Simple FPS Maker should have a clean, polished early-1990s retro FPS appearance inspired by the visual language of Doom and other classic PC shooters.

However, the goal is to make something that looks even better than the average original 1990s FPS presentation.

Think:

**A lost high-quality 1990s FPS with richer artwork, better texture variety, more atmosphere, and modern visual polish.**

This is NOT:
- Minecraft.
- Voxel graphics.
- Generic block-building.
- Cheap-looking pixel art.
- Modern photorealistic FPS graphics.
- Randomly mixed visual styles.

The intended look is classic 2.5D retro FPS with carefully designed artwork.

### Visual priorities

- Detailed original wall textures.
- Detailed floor and ceiling textures.
- Strong environmental atmosphere.
- Distinctive enemy artwork.
- High-quality weapon sprites.
- Cohesive color palettes.
- Strong silhouettes.
- Memorable environmental designs.
- Atmospheric lighting.
- Dark shadows.
- Distance shading.
- Fog and atmospheric effects.
- Smooth and readable animations.
- Consistent artwork quality.

Avoid obvious placeholders, mismatched textures, blurry assets, poorly aligned textures, and inconsistent sprite proportions.

### Rendering options

Support configurable visual presentation:

1. **Authentic DOS-era:** Low-resolution, crunchy pixels, classic retro appearance.
2. **Enhanced 90s:** Detailed textures, atmospheric lighting, improved effects.
3. **High-resolution retro:** Sharper artwork while preserving the classic FPS aesthetic.

Include options where technically practical for:
- Internal rendering resolution.
- Pixel scaling.
- Nearest-neighbor filtering.
- Texture filtering.
- Distance shading.
- Colored lighting.
- Fog.
- Darkness.
- Animated textures.
- Animated environmental objects.
- Sky backgrounds.
- Sprite animation.

The user should be able to create a game that feels authentically retro without being forced to use primitive-looking artwork.

### Art direction consistency

The built-in assets should look like they belong to a coherent visual universe.

Create curated asset collections rather than filling the library with unrelated low-quality images.

Original artwork is preferred. Do not copy Doom's copyrighted assets, artwork, characters, sounds, or branding.

---

# 5. THE BUILT-IN ASSET LIBRARY

The application needs a substantial built-in library of usable textures, sprites, and objects.

The existing abandoned-hospital artwork and content must be preserved.

However, the hospital must be only one available theme, not the entire identity of the application.

Expand the library with general-purpose assets that allow users to build many different kinds of FPS environments.

### Wall texture categories

**Concrete and stone**
- Clean concrete.
- Damaged concrete.
- Cracked concrete.
- Reinforced concrete.
- Concrete panels.
- Stone blocks.
- Marble.
- Rough rock.
- Cave walls.
- Underground rock.
- Ancient ruins.

**Brick and masonry**
- Red brick.
- Gray brick.
- Dark brick.
- Damaged brick.
- Painted brick.
- Industrial masonry.
- Old stone walls.
- Decorative masonry.

**Metal and industrial**
- Clean steel.
- Rusted steel.
- Dark metal.
- Corrugated metal.
- Riveted metal.
- Metal grates.
- Hazard-striped surfaces.
- Industrial wall panels.
- Machinery panels.
- Ventilation panels.
- Security doors.

**Sci-fi and futuristic**
- Spaceship interiors.
- Futuristic wall panels.
- Computer panels.
- Energy conduits.
- Glowing technology.
- Alien architecture.
- Mechanical walls.
- Futuristic doors.
- Electronic control surfaces.

**Wood and natural**
- Wooden planks.
- Old wood.
- Painted wood.
- Logs.
- Dirt.
- Mud.
- Sand.
- Grass.
- Snow.
- Ice.
- Natural rock.

**Decorative and miscellaneous**
- Posters.
- Warning signs.
- Numbers and labels.
- Computer screens.
- Control panels.
- Graffiti.
- Symbols.
- Windows.
- Display panels.
- Wall lights.
- Pipes.
- Cables.

### Floor textures

Include:
- Concrete floors.
- Tile.
- Dirty tile.
- Metal grating.
- Steel flooring.
- Industrial flooring.
- Wood.
- Stone.
- Marble.
- Dirt.
- Sand.
- Mud.
- Grass.
- Snow.
- Ice.
- Sci-fi flooring.
- Damaged and cracked surfaces.

### Ceiling textures

Include:
- Concrete ceilings.
- Industrial ceilings.
- Metal panels.
- Ceiling tiles.
- Ventilation systems.
- Pipes and conduits.
- Exposed structural beams.
- Sci-fi ceilings.
- Damaged ceilings.
- Dark and atmospheric ceiling surfaces.

### Asset library functionality

Users should be able to:
- Browse categories.
- Search assets.
- Preview textures.
- Favorite assets.
- Import custom assets.
- Organize their own collections.
- Reuse assets across projects.
- Separate built-in assets from personal imports.

Wall, floor, and ceiling textures must be independently selectable.

Allow creators to adjust texture scaling, alignment, and other useful mapping properties.

Do not overwrite or delete existing assets when expanding the library.

---

# 6. CUSTOM ASSET IMPORTING

Users must be able to import their own artwork.

Support common formats where practical:
- PNG.
- JPG/JPEG.
- WebP.
- Sprite sheets.
- Transparent sprites.

The system should support:
- Custom wall textures.
- Custom floor textures.
- Custom ceiling textures.
- Enemy sprites.
- Weapon sprites.
- Object sprites.
- Decorative artwork.

Sprite-sheet importing should allow users to specify frame dimensions and animation settings.

Preserve transparency and original image proportions.

Provide previews and basic validation so users understand why an asset might not work.

Do not require users to manually edit source code to import assets.

---

# 7. VERTICAL FLOOR SYSTEM — UP TO 64 FLOORS

A project must support up to **64 vertically stacked floors**.

This is a core architectural requirement, not an optional future feature.

These are floors within the same building or map, not separate campaign levels.

Users should be able to build structures with multiple connected floors.

### Floor editor functionality

- Create floors.
- Delete floors.
- Rename floors.
- Duplicate floors.
- Copy and paste floor layouts.
- Move between floors.
- Select the active floor.
- Preview adjacent floors.
- Show connections between floors.
- Set floor heights.
- Set ceiling heights.
- Set player spawn locations.
- Place objects and enemies independently on each floor.

The interface should make it easy to navigate a building with many floors without becoming confusing.

### Vertical connections

Support:
- Stairs.
- Elevators or lift-style connections where practical.
- Openings between floors.
- Vertical passages.
- Appropriate floor and ceiling openings.

Stairs must be functional gameplay geometry, not merely decorative sprites.

Players must be able to walk up and down stairs and transition between floors correctly.

### Technical requirements

The engine must correctly handle:
- Player elevation.
- Vertical collision.
- Floor transitions.
- Ceiling and floor heights.
- Sprite elevation.
- Enemy positioning.
- Line of sight where applicable.
- Doors and openings.
- Vertical connections.

Test the system with several stacked floors early in development.

Do not build a single-floor engine and attempt to bolt 64 floors onto it later.

If supporting 64 floors introduces performance or architectural constraints, identify them early and implement sensible safeguards.

---

# 8. MAP EDITOR AND MANUAL BUILDING EXPERIENCE

The editor must be approachable for someone who has never used a game engine.

Prioritize visual interaction.

### Core controls

- Click to select.
- Click and drag to draw rooms or walls.
- Drag and drop objects.
- Context menus.
- Keyboard shortcuts.
- Property panels.
- Zoom and pan.
- Grid snapping.
- Selection tools.
- Duplicate and delete.
- Undo and redo.

### Building tools

Include tools for:
- Rooms.
- Corridors.
- Walls.
- Doors.
- Stairs.
- Windows.
- Floor openings.
- Objects.
- Enemies.
- Weapons.
- Pickups.
- Player spawn points.

Allow users to select a wall, floor, or ceiling and change its texture.

Make it easy to connect rooms and corridors.

Provide a clear way to see which floor is currently being edited.

### Properties panel

When an object is selected, display relevant properties.

Examples:
- Position.
- Size.
- Rotation.
- Texture.
- Health.
- Damage.
- Movement speed.
- Animation.
- Interaction behavior.

Only display relevant properties for the selected object.

Avoid overwhelming beginners with technical settings.

Use simple controls by default, with advanced options available when needed.

---

# 9. GAMEPLAY SYSTEM

Alpha should include six usable weapons:

1. Knife.
2. Pistol.
3. Shotgun.
4. Assault rifle.
5. Minigun.
6. Rocket launcher.

Each weapon needs:
- Its own visual artwork.
- Firing behavior.
- Damage properties.
- Ammunition settings where applicable.
- Reloading where appropriate.
- Firing animation.
- Sound effects.
- Weapon switching.

### Enemy types

Include four enemy types:

1. Armed soldier.
2. Zombie.
3. Fireball-shooting demon.
4. One additional original monster designed to demonstrate the system's flexibility.

Each enemy should have:
- Idle behavior.
- Movement.
- Attack behavior.
- Damage.
- Health.
- Pain response.
- Death behavior.
- Appropriate animation.
- Sound effects.

Enemies should be customizable through the editor.

### Basic gameplay objects

Include:
- Health pickups.
- Ammunition pickups.
- Weapon pickups.
- Doors.
- Keys.
- Switches.
- Basic interactive objects.
- Player spawn locations.

The game runtime must support:
- Player movement.
- Collision.
- Weapon switching.
- Shooting.
- Reloading.
- Enemy damage.
- Enemy behavior.
- Health.
- Death and restart.
- Basic interactions.

---

# 10. PLAYTESTING

Users must be able to test their creations directly inside the editor.

Include:
- Play button.
- Pause.
- Restart.
- Return to editor.
- Basic debugging information.
- Error messages when a level cannot run.

Playtesting must use the actual game runtime, not a fake preview.

Changes made in the editor should be reflected in the next playtest.

Do not make the user export the game just to test it.

---

# 11. DEMONSTRATION LEVEL — ABANDONED HOSPITAL

Preserve the existing abandoned-hospital demo and its artwork.

Do not remove, replace, or overwrite anything already created for this level.

The hospital should demonstrate what the engine can do.

It can include:
- Hospital corridors.
- Patient rooms.
- Reception.
- Storage areas.
- Basement.
- Stairs.
- Locked areas.
- Doors.
- Enemy encounters.
- Weapon and health pickups.
- Atmospheric lighting.
- Environmental storytelling through visual details.

Use the hospital as one demonstration environment.

The general-purpose asset library must also make it possible to create completely different environments without relying on hospital assets.

Do not let the demo level become a limitation on the editor's design.

---

# 12. PROJECT MANAGEMENT AND SAVE SYSTEM

Users must be able to:
- Create projects.
- Name projects.
- Save projects.
- Reopen projects.
- Duplicate projects.
- Organize assets.
- Export projects.
- Back up projects.

Use IndexedDB or another appropriate local storage system.

Implement autosave carefully.

Do not silently lose project data.

Use a structured project format with stable object and asset identifiers.

Projects should be portable and should not depend on temporary browser state.

---

# 13. EXPORT SYSTEM

Export functionality is part of Alpha.

### Standalone HTML

Users should be able to export a complete playable game as a standalone HTML file.

The exported file should include the required runtime and assets.

It should not require the editor or an internet connection to run.

### Windows

Provide a Windows desktop executable build.

### macOS

Provide a macOS DMG build.

Document the requirements for signing and notarization. Do not claim that unsigned builds are automatically trusted by macOS.

### Linux

Provide an appropriate Linux build, such as AppImage.

### Export requirements

- Exported games must run independently of the editor.
- Include required assets.
- Preserve game settings.
- Preserve maps and floor structures.
- Preserve gameplay objects and enemies.
- Validate the project before export.
- Provide useful export errors.
- Include a clear export progress indicator.

Use Electron and electron-builder if appropriate.

Be honest about native platform build requirements. macOS packaging may require a macOS build environment, and platform signing may require additional credentials.

Do not pretend every platform can always be packaged from any operating system without additional setup.

---

# 14. FUTURE AI ASSISTANCE FOUNDATION

AI assistance is not required for Alpha gameplay creation.

However, design the project architecture so AI-assisted editing can be added later.

AI should eventually be able to perform structured operations such as:
- Create a room.
- Connect rooms.
- Paint textures.
- Place enemies.
- Place objects.
- Adjust properties.
- Create stairs.
- Duplicate floors.
- Build a basic encounter.
- Modify gameplay settings.

Do not make AI depend on fragile screen-coordinate clicking.

Create structured, validated editing operations that can be used by either AI or other tools.

Manual editing must always remain possible.

---

# 15. FEATURES EXPLICITLY DEFERRED UNTIL AFTER ALPHA

Do not implement these features during Alpha.

Preserve them in the roadmap and design the architecture so they can be added later.

### Multiplayer
- Multiplayer.
- Peer-to-peer room codes.
- Co-op.
- Deathmatch.
- Team deathmatch.
- Multiplayer campaigns.

### Advanced gameplay modes
- Horde defense.
- Horde campaigns.
- Wave-based progression.
- Respawning weapon systems.
- Advanced enemy spawning.

### Campaign systems
- Multiple connected campaign levels.
- Campaign progression.
- Episode chaining.
- Campaign menus.
- Persistent player progression.

### Storytelling systems
- Notes.
- Journals.
- Computers.
- Audio logs.
- Dialogue systems.
- Story triggers.
- Advanced cutscenes.
- Event editors.

### Advanced creation tools
- Full sprite drawing studio.
- Advanced animation editor.
- General-purpose true 3D modeling editor.
- Advanced cinematic tools.

These are future possibilities, not Alpha requirements.

Do not allow future features to delay the completion of the core product.

---

# 16. USER INTERFACE AND POLISH

The application itself must look professional, clean, and easy to navigate.

Do not create an ugly developer tool and call it finished.

Use a clear editor layout.

Suggested layout:

**Top toolbar**
- Project name.
- Save.
- Undo.
- Redo.
- Playtest.
- Export.
- Settings.

**Left sidebar**
- Building tools.
- Asset library.
- Objects.
- Enemies.
- Weapons.
- Floor navigation.

**Center**
- Main visual map editor.
- Zoom and pan.
- Selection and placement.

**Right sidebar**
- Context-sensitive properties.
- Texture selection.
- Object configuration.

**Bottom area**
- Status information.
- Errors.
- Playtest information where useful.

The interface should be responsive within reasonable desktop browser sizes.

Prioritize desktop use because this is a game creation application.

Include:
- Tooltips.
- Keyboard shortcuts.
- Clear labels.
- Helpful onboarding.
- Starter projects.
- Beginner-friendly defaults.
- Useful error messages.
- Consistent spacing and typography.

Avoid unnecessary menus and complicated workflows.

---

# 17. QUALITY ASSURANCE

Do not declare a feature complete simply because its interface exists.

Every feature must work.

Write tests for:
- Project creation.
- Saving and loading.
- Asset importing.
- Texture selection.
- Map construction.
- Floor management.
- Stairs.
- Collision.
- Rendering.
- Enemy behavior.
- Weapon behavior.
- Playtesting.
- HTML exporting.
- Desktop packaging.

Use automated tests where practical.

Test actual gameplay, not just individual functions.

Use Playwright for important end-to-end workflows.

Keep a record of known bugs.

Do not silently work around major architectural problems.

If something is technically difficult, explain the problem and propose the simplest reliable solution.

---

# 18. DEVELOPMENT PHASES

Build in phases. Do not attempt to build everything simultaneously.

### Phase 1 — Foundation
- Project structure.
- Application shell.
- Editor layout.
- Project creation.
- Save and load.
- Asset management foundation.
- Map data structure.
- Undo and redo.
- Floor data structure designed for 64 floors.

### Phase 2 — Rendering and map engine
- Renderer prototype.
- Walls.
- Floors.
- Ceilings.
- Texture mapping.
- Player movement.
- Collision.
- Doors.
- Sprites.
- Basic lighting.
- Multiple stacked floors.
- Stairs and vertical transitions.

Prove the difficult technical requirements before expanding the application.

### Phase 3 — Editor and asset library
- Visual map editing.
- Room and corridor tools.
- Texture selection.
- Asset categories.
- Built-in assets.
- Custom asset importing.
- Sprite-sheet importing.
- Floor navigation.
- Object placement.
- Property panels.

Preserve and expand the existing abandoned-hospital assets.

### Phase 4 — Gameplay
- Six weapons.
- Four enemies.
- Health.
- Ammunition.
- Pickups.
- Enemy behavior.
- Doors and keys.
- Basic interactions.
- Gameplay settings.

### Phase 5 — Demonstration level
- Preserve the abandoned-hospital demo.
- Complete its gameplay.
- Demonstrate multiple floors.
- Demonstrate stairs.
- Demonstrate textures.
- Demonstrate enemy and weapon systems.
- Demonstrate the asset library.

### Phase 6 — Export
- Standalone HTML.
- Windows EXE.
- macOS DMG.
- Linux build.
- Export validation.
- Packaging documentation.

### Phase 7 — Final polish
- Usability improvements.
- Performance.
- Visual consistency.
- Bug fixing.
- Documentation.
- Automated testing.
- Final Alpha verification.

---

# 19. DOCUMENTATION

Maintain the following documentation throughout development:

- README.
- Architecture overview.
- Development setup instructions.
- User guide.
- Map editor guide.
- Asset importing guide.
- Project format documentation.
- Export guide.
- Testing guide.
- Known issues.
- Feature roadmap.
- Asset license inventory.
- Progress tracker.

Document dependencies and their licenses.

Do not include assets with unclear licensing.

---

# 20. STRICT DEVELOPMENT RULES

1. Do not remove existing working functionality without a clear reason and explicit approval.
2. Preserve the existing abandoned-hospital demo and its assets.
3. Add general-purpose assets alongside existing assets.
4. Do not replace existing content merely to make room for new content.
5. Do not implement deferred features during Alpha.
6. Do not create fake buttons or placeholder functionality.
7. Do not create a UI that only looks functional.
8. Do not require programming knowledge for ordinary editing.
9. Do not make AI assistance mandatory.
10. Do not overengineer.
11. Do not introduce unnecessary dependencies.
12. Do not sacrifice usability for technical cleverness.
13. Test each development phase.
14. Keep documentation current.
15. Keep the project runnable throughout development.
16. Prioritize the simplest reliable implementation.
17. Do not claim a feature works until it has been tested.
18. Do not compromise the 64-floor architectural requirement.
19. Keep the game runtime separate from the editor.
20. Preserve the visual identity of a polished early-90s retro FPS creator.

---

# 21. FIRST TASK — INSPECT, PLAN, AND BEGIN BUILDING

Before making major changes:

1. Inspect the existing repository and all current files.
2. Identify what already works.
3. Identify existing assets and the abandoned-hospital demo.
4. Identify existing architecture and dependencies.
5. Identify technical risks, especially the 64-floor rendering and movement requirements.
6. Do not overwrite existing work.
7. Create or update the development roadmap.
8. Create or update the progress tracker.
9. Identify the smallest technical prototype that proves the renderer and vertical floor system.

Then begin implementation.

Do not spend the entire project planning.

Make concrete progress, test it, and continue.

If the existing codebase contains useful working components, build on them rather than replacing them unnecessarily.

If a major architectural decision needs to change, explain why before making destructive changes.

---

# FINAL PRODUCT STANDARD

The finished Alpha should allow a beginner to open Simple FPS Maker, create a project, build a multi-room environment, stack floors, choose textures, import artwork, place enemies and weapons, configure basic gameplay, playtest, save, and export a standalone game.

It should look and feel like a polished early-90s FPS creation tool, with the visual atmosphere and character of classic Doom-era shooters, but with richer artwork and a more refined presentation.

**The priority is a genuinely usable game creation tool, not an impressive-looking technical demo.**

Build the foundation correctly. Keep it simple to use. Make the games look great. Finish the Alpha before chasing the enormous future roadmap.
