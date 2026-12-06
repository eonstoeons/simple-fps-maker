# SIMPLE FPS MAKER
## MASTER DEVELOPMENT PROMPT — COMPLETE PRODUCT VISION AND ALPHA SPECIFICATION

> Version 3 of the master specification, saved verbatim from the owner on 2026-12-05.
> **This is the current master specification.** It arrived together with version 2
> (`docs/spec-history/MASTER_SPEC_v2.md`); where they differ, this version wins.
> Version 1 is in `docs/spec-history/MASTER_SPEC_v1.md`. Do not rewrite this file;
> record progress in `PROGRESS.md`. The owner's working notes are in `docs/OWNER_NOTES.md`.

# PROJECT MISSION

Build **Simple FPS Maker**, an extremely easy-to-use, browser-based FPS creation studio for creating original retro 2.5D / raycast-style first-person shooter games.

The inspiration is the classic early-1990s FPS era, with original artwork, detailed environments, atmospheric audio, and modern usability.

The ambition is to create the easiest FPS game creation tool possible.

A beginner should be able to open the application, build a level, place enemies, customize weapons, create story sequences, connect multiple episodes into a campaign, playtest, and export a finished game without needing to learn programming.

The application must work well on:

- Desktop computers.
- Laptops.
- Tablets.
- Mobile phones.

It must be designed for both mouse-and-keyboard and touchscreen interaction from the beginning.

It must also provide optional AI-assisted creation through an intuitive point-and-click interface.

**The central design philosophy is simplicity, speed, and accessibility.**

Every feature should be designed around the question:

"How can someone accomplish this with the fewest clicks, the least confusion, and the least technical knowledge?"

Do not build an impressive but complicated development environment. Build a genuinely useful creation tool that makes making FPS games feel easy.

---

# 1. NON-NEGOTIABLE DEVELOPMENT PRINCIPLES

1. Inspect the existing repository before making changes.
2. Preserve all existing working functionality.
3. Preserve all existing assets, including the abandoned hospital artwork and demonstration level.
4. Never overwrite or delete existing content simply to make room for new features.
5. Reuse existing systems and assets wherever practical.
6. Keep the application runnable throughout development.
7. Build and test incrementally.
8. Do not create fake buttons or nonfunctional controls.
9. Normal game creation must never require programming or editing JSON.
10. AI assistance should be integrated into the editor but must not be mandatory.
11. Avoid unnecessary dependencies and overengineering.
12. Keep the editor and exported game runtime separate.
13. Never claim a feature works until it has been tested.
14. Explain technical limitations honestly.
15. Prioritize simplicity over unnecessary complexity.
16. Support both desktop and mobile workflows.
17. Design touch interaction intentionally rather than simply shrinking the desktop interface.
18. Keep the early-90s retro FPS visual identity.
19. Include imported and generated assets in project packaging.
20. Preserve the 64-floor requirement.
21. Include episode and campaign creation in Alpha.
22. Include optional voice narration in Alpha.
23. Include Windows, macOS, Linux, HTML, and Android APK exports in the product scope.
24. Maintain a clear development progress tracker.
25. Do not implement deferred roadmap features during Alpha without approval.

If major architectural changes are necessary, explain why before making destructive modifications.

## Most important principle

**Make the simplest possible interface for the most powerful practical functionality.**

Do not expose complicated internal systems when a simple visual control can accomplish the same thing.

---

# 2. THE THREE WAYS TO CREATE GAMES

Simple FPS Maker should support three complementary creation methods.

## A. Visual point-and-click editing

This is the primary method.

Users should be able to:
- Click or tap to select objects.
- Drag and drop assets.
- Draw rooms and corridors.
- Paint textures.
- Place enemies.
- Place weapons.
- Create doors.
- Connect switches and events.
- Edit object properties.
- Preview changes immediately.

Most tasks should be possible through direct interaction with the game editor.

## B. AI-assisted creation

AI should make the editor dramatically faster and easier to use.

Users should be able to select something and tell the AI what to change.

Examples:

- "Make this hallway darker."
- "Put three zombies in this room."
- "Add a locked security door here."
- "Replace these walls with rusty metal."
- "Make this room look like an abandoned laboratory."
- "Add a journal on this desk."
- "Make this enemy more aggressive."
- "Create a staircase connecting these floors."
- "Add a scary introduction before the level starts."
- "Create a new level based on this room."
- "Make this campaign harder."
- "Add a transition between these two episodes."

The AI should understand the current project and the user's selection.

## C. Manual configuration

Users who want more control should be able to adjust detailed properties manually.

Examples:
- Enemy health.
- Weapon damage.
- Texture scaling.
- Lighting.
- Floor heights.
- Audio volume.
- Difficulty multipliers.
- Object placement.
- Trigger conditions.

Manual editing should remain optional for ordinary workflows.

---

# 3. AI POINT-AND-CLICK INTEGRATION

This is a major product feature.

The AI integration should be designed to be one of the easiest ways to create and modify FPS games.

Do not simply place a chatbot beside the editor and call it AI integration.

AI must be able to understand and interact with the actual project through structured, controlled editing operations.

## AI interface

Include an optional AI assistant accessible from the editor.

It should support:
- Text instructions.
- Selected-object context.
- Selected-room context.
- Selected-floor context.
- Selected-level context.
- Selected-episode context.
- Campaign context.
- Current asset context.
- Relevant project settings.

The user should be able to select an object and immediately request changes.

Examples:

Select a wall:
"Replace this wall with cracked concrete."

Select an enemy:
"Make this enemy faster and increase its damage."

Select a room:
"Turn this into a creepy underground storage room."

Select a door:
"Make this door require a security key."

Select a floor:
"Create a connected office layout on this floor."

Select a story document:
"Rewrite this document as a confidential research report."

Select a campaign:
"Make the later episodes progressively more difficult."

## AI editing workflow

The preferred workflow is:

1. Select an object or area.
2. Describe the change.
3. AI interprets the request.
4. Show a preview or proposed changes when practical.
5. User accepts or rejects.
6. Apply changes.
7. Allow immediate undo.

For simple, low-risk actions, support fast direct execution with undo.

For large or destructive changes, require confirmation.

## AI actions

AI should be able to perform supported operations such as:
- Place objects.
- Move objects.
- Remove selected objects.
- Duplicate objects.
- Change textures.
- Modify lighting.
- Build rooms.
- Build corridors.
- Create doors.
- Connect stairs.
- Place enemies.
- Place weapons.
- Configure enemy behavior.
- Configure weapons.
- Create documents.
- Create signs.
- Create artifacts.
- Create story sequences.
- Configure cutscenes.
- Create event connections.
- Create levels.
- Create episodes.
- Create campaigns.
- Modify difficulty settings.
- Organize assets.
- Help validate projects.

## AI safety and reliability

AI should not directly rewrite project files without validation.

Use structured editing operations with:
- Stable object IDs.
- Validated properties.
- Undo support.
- Change previews.
- Clear error reporting.
- Transactional application where practical.

Never silently destroy existing content.

Before large changes, explain what will change.

AI-generated work must remain manually editable.

If AI services require an API key, subscription, or internet connection, explain that clearly.

Do not make the entire application dependent on an external AI service.

The core editor must work without AI.

## AI speed

Optimize for quick results.

Examples:
- "Add a door here" should be quick.
- "Change this wall texture" should be immediate.
- "Place five enemies in this room" should not require a lengthy planning process.
- "Make this room darker" should apply a practical change quickly.

Avoid unnecessary back-and-forth questions when the editor already has enough context to perform a reasonable action.

---

# 4. DESKTOP AND MOBILE-FIRST RESPONSIVE DESIGN

The editor must be comfortable to use on computers and phones.

Mobile support is not a secondary compatibility feature. It is a fundamental part of the product.

## Desktop experience

On computers, provide:
- Mouse selection.
- Drag and drop.
- Keyboard shortcuts.
- Scroll-wheel zoom.
- Keyboard navigation.
- Context menus.
- Multi-selection.
- Resizable panels.
- Efficient asset browsing.
- Fast map editing.

Suggested desktop layout:

**Top toolbar**
- Project name.
- Save.
- Undo.
- Redo.
- Playtest.
- AI assistant.
- Export.
- Settings.

**Left panel**
- Building tools.
- Asset library.
- Textures.
- Objects.
- Enemies.
- Weapons.
- Floors.
- Story & Interactions.
- Episodes.
- Campaigns.

**Center**
- Map editor.
- Selection.
- Placement.
- Zoom and pan.
- Grid.
- Preview.

**Right panel**
- Contextual properties.
- Object settings.
- Texture adjustments.
- Gameplay settings.
- AI suggestions.

**Bottom**
- Status.
- Validation.
- Errors.
- Playtest information.

Allow panels to collapse and resize.

## Mobile experience

Create a dedicated responsive mobile layout.

Do not simply compress the desktop interface onto a small screen.

On phones:
- Use a full-screen editor canvas.
- Use compact top and bottom toolbars.
- Use expandable tool drawers.
- Use contextual editing panels.
- Use large touch targets.
- Use clear icons with labels where needed.
- Avoid tiny controls.
- Avoid requiring hover interactions.
- Avoid excessive nested menus.
- Make important actions reachable with one or two taps.

The mobile interface should make sense on both portrait and landscape screens.

### Mobile editing tools

Support:
- Tap to select.
- Tap to place.
- Drag to move objects.
- Pinch to zoom.
- Two-finger pan where practical.
- Long press for contextual options.
- Touch-friendly selection handles.
- Easy object duplication.
- Easy undo and redo.
- Touch-friendly texture painting.
- Touch-friendly asset importing.
- Easy floor navigation.
- Easy room and corridor construction.

Prevent common touch problems:
- Accidental object movement.
- Unintended browser scrolling.
- Misinterpreted multi-touch gestures.
- Tiny selection targets.
- Tool panels covering the editing area.

Provide a clear way to switch between selection, placement, drawing, and navigation modes.

## Mobile editing priorities

A phone user must be able to:
- Create a project.
- Build rooms.
- Build corridors.
- Place doors.
- Change textures.
- Import artwork.
- Place enemies.
- Place weapons.
- Edit objects.
- Create story content.
- Use AI editing.
- Playtest.
- Save.
- Export.

Some complex operations may be more comfortable on desktop, but no core Alpha workflow should require a computer.

---

# 5. MOBILE PROJECT MANAGEMENT AND FILE HANDLING

Mobile browsers have different file access and storage limitations.

Design around them rather than assuming desktop behavior.

Support:
- Uploading files from device storage.
- Importing images.
- Importing audio.
- Importing sprite sheets.
- Selecting multiple files where supported.
- Saving projects locally.
- Downloading project backups.
- Importing existing project packages.
- Exporting finished games.
- Sharing exported files using the device's share interface where supported.

Provide clear project storage information.

Use reliable local persistence such as IndexedDB.

Do not rely on temporary browser storage without providing backup and export options.

Warn users before potentially destructive storage operations.

## Project backup

Allow users to:
- Export a complete project package.
- Import a project package.
- Duplicate a project.
- Rename a project.
- Restore a backup where supported.

A portable ZIP-based project package is preferred.

Make it easy to move projects between:
- Windows.
- macOS.
- Linux.
- Android.
- Other supported browsers.

Use a consistent project format across platforms.

---

# 6. VISUAL DIRECTION

Create a polished early-90s retro FPS aesthetic with original artwork.

The style should be:
- Dark.
- Atmospheric.
- Detailed.
- Cohesive.
- Readable.
- Retro but visually refined.

Avoid:
- Minecraft aesthetics.
- Voxel graphics.
- Generic low-quality pixel art.
- Photorealism that conflicts with the intended style.
- Copyrighted artwork, sounds, characters, or branding.

Provide three visual presets:

1. Authentic DOS Era.
2. Enhanced 90s.
3. High-Resolution Retro.

Support where practical:
- Internal rendering resolution.
- Nearest-neighbor scaling.
- Optional filtering.
- Distance shading.
- Colored lighting.
- Fog.
- Darkness.
- Animated textures.
- Animated sprites.
- Sky backgrounds.
- Adjustable brightness and contrast.

The creator should be able to change the visual style without understanding rendering technology.

---

# 7. CORE MAP AND BUILDING EDITOR

Support visual construction of:
- Rooms.
- Corridors.
- Hallways.
- Intersections.
- Open areas.
- Buildings.
- Doors.
- Windows.
- Wall openings.
- Decorative structures.
- Stairs.
- Elevators or lifts.
- Vertical passages.

Provide intuitive tools for:
- Drawing walls.
- Erasing walls.
- Selecting areas.
- Duplicating areas.
- Copying and pasting.
- Resizing rooms.
- Connecting corridors.
- Placing doors.
- Placing objects.
- Adjusting dimensions.
- Changing textures.
- Undoing and redoing.

Room and corridor creation must be simple enough for beginners.

Include optional starter layouts and templates.

---

# 8. MULTI-FLOOR SYSTEM — UP TO 64 FLOORS

A building or map must support up to 64 vertically stacked floors.

These are floors within one building or map, not episodes or campaign levels.

Users must be able to:
- Create floors.
- Delete floors.
- Rename floors.
- Duplicate floors.
- Reorder floors.
- Copy and paste floor layouts.
- Navigate between floors.
- Preview adjacent floors.
- Set floor heights.
- Set ceiling heights.
- Place objects independently.
- Place player spawns.
- Create floor openings.
- Connect floors with functional stairs.
- Create elevators or lifts where practical.

Stairs must be functional geometry, not decorative sprites.

The engine must handle:
- Player elevation.
- Vertical collision.
- Stairs.
- Floor transitions.
- Enemy positioning.
- Sprite elevation.
- Doors.
- Openings.
- Floor and ceiling rendering.
- Line of sight.
- Vertical passages.

**Critical architecture requirement:** Do not build a single-floor raycaster and attempt to add 64 floors afterward.

Prototype vertical rendering and movement early.

Determine an appropriate renderer and spatial representation before committing to the rest of the engine.

Do not silently reduce the 64-floor requirement.

---

# 9. WALLS, FLOORS, CEILINGS, AND TEXTURES

Allow independent customization of:
- Walls.
- Floors.
- Ceilings.
- Doors.
- Decorative surfaces.

Support:
- Texture scaling.
- Alignment.
- Rotation where appropriate.
- Repeating and tiling.
- Offset adjustments.
- Texture previews.
- Per-surface customization.

Allow combinations such as concrete walls, metal floors, and industrial ceilings within the same room.

---

# 10. BUILT-IN ASSET LIBRARY

Preserve all existing assets, including the abandoned hospital artwork.

Expand the library with broad-purpose environments.

### Concrete and stone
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
- Ruins.

### Brick and masonry
- Red brick.
- Gray brick.
- Dark brick.
- Damaged brick.
- Painted brick.
- Industrial masonry.
- Old stone walls.
- Decorative masonry.

### Metal and industrial
- Clean steel.
- Rusted steel.
- Dark metal.
- Corrugated metal.
- Riveted metal.
- Grates.
- Hazard stripes.
- Industrial panels.
- Machinery panels.
- Ventilation.
- Security doors.
- Control panels.

### Sci-fi and futuristic
- Spaceship interiors.
- Futuristic wall panels.
- Computer panels.
- Energy conduits.
- Glowing technology.
- Alien architecture.
- Mechanical walls.
- Futuristic doors.
- Electronic controls.

### Wood and natural environments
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

### Decorative assets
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
- Electrical boxes.

### Floor textures
- Concrete.
- Tile.
- Dirty tile.
- Metal grating.
- Steel.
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
- Cracked and damaged flooring.

### Ceiling textures
- Concrete.
- Industrial.
- Metal panels.
- Ceiling tiles.
- Ventilation.
- Pipes and conduits.
- Beams.
- Sci-fi ceilings.
- Damaged ceilings.
- Dark atmospheric ceilings.

## Library usability

Include:
- Categories.
- Search.
- Previews.
- Favorites.
- User collections.
- Custom importing.
- Separation of built-in and imported assets.
- Reuse across projects.

The library must be comfortable to browse on a phone.

Use visual thumbnails and simple filtering.

---

# 11. CUSTOM ASSET IMPORTING

Support:
- PNG.
- JPG/JPEG.
- WebP.
- Transparent sprites.
- Sprite sheets.
- Texture images.
- Audio files.

Include sprite sheet importing with:
- Frame dimensions.
- Frame selection.
- Animation settings.
- Playback previews.
- Frame ordering.
- Validation.

Allow custom:
- Walls.
- Floors.
- Ceilings.
- Doors.
- Decorations.
- Enemy sprites.
- Weapon sprites.
- Object sprites.
- Character artwork.
- Music.
- Sound effects.
- Voice recordings.

Imported assets must be stored inside the project and included in exports.

Make importing easy on desktop and mobile.

---

# 12. WEAPONS

Include six functional weapons:

1. Knife.
2. Pistol.
3. Shotgun.
4. Assault rifle.
5. Minigun.
6. Rocket launcher.

Each needs:
- Original artwork.
- Weapon sprite.
- Firing animation.
- Sound effects.
- Reload behavior where applicable.
- Ammunition.
- Damage.
- Fire rate.
- Range.
- Projectile behavior where appropriate.
- Pickup object.
- HUD representation.

Allow creators to configure weapon properties without programming.

Make weapons feel distinct.

---

# 13. ENEMIES

Include four functional enemy types:

1. Armed soldier.
2. Zombie.
3. Fireball-shooting demon.
4. One additional original monster.

Each needs:
- Original artwork.
- Idle behavior.
- Movement.
- Attack behavior.
- Damage.
- Health.
- Death behavior.
- Sound effects.
- Appropriate animations.
- Placement tools.
- Configurable properties.

Basic AI:
- Detect player.
- Chase player.
- Attack player.
- Take damage.
- Die.

Allow configuration of:
- Health.
- Damage.
- Speed.
- Aggression.
- Detection range.
- Enemy quantities.
- Other practical behavior settings.

---

# 14. DIFFICULTY SETTINGS

Include four functional difficulty levels:

1. Easy.
2. Medium.
3. Hard.
4. Insane.

### Easy
- Reduced enemy damage.
- More forgiving aggression.
- More generous health and ammunition.
- Lower enemy health where appropriate.

### Medium
- Balanced default experience.
- Standard health and damage.
- Normal resource availability.

### Hard
- Increased enemy damage.
- More aggressive enemies.
- Reduced resource availability.
- Increased enemy health where appropriate.

### Insane
- Significantly more dangerous enemies.
- High enemy damage.
- Limited resources.
- More demanding combat.

## Customization

Allow creators to adjust:
- Enemy health multipliers.
- Enemy damage multipliers.
- Enemy movement speed.
- Enemy aggression.
- Enemy detection.
- Enemy quantities.
- Player damage received.
- Starting health.
- Starting ammunition.
- Health pickup quantities.
- Ammunition pickup quantities.
- Resource availability.

Difficulty presets should provide sensible defaults.

## Player settings

Allow:
- Difficulty selection at game start.
- Default difficulty.
- Disabled difficulty selection.
- Creator-locked difficulty.
- Custom difficulty descriptions.

Settings must save and export correctly.

Difficulty should remain consistent throughout episodes and campaigns unless the creator configures otherwise.

---

# 15. GAMEPLAY OBJECTS AND INTERACTIONS

Include:
- Health pickups.
- Ammunition pickups.
- Weapon pickups.
- Keys.
- Locked doors.
- Switches.
- Buttons.
- Interactive objects.

Allow configurable properties and simple visual interaction connections.

---

# 16. STORY & INTERACTIONS EDITOR

Create a dedicated Story & Interactions category.

## A. Image-based story sequences

Support full-screen image-based presentations with multiple slides.

Each slide may include:
- Background image.
- Title.
- Main text.
- Secondary text.
- Character portrait.
- Music.
- Sound effects.
- Optional narration.
- Fade-in and fade-out.
- Manual or timed advancement.

Include:
- Slide reordering.
- Previewing.
- Skipping.
- Manual advancement.
- Automatic advancement.
- Start-of-level triggers.
- End-of-level triggers.
- Event triggers.

Use for:
- Introductions.
- Briefings.
- Chapter intros.
- Story reveals.
- Endings.
- Between-episode transitions.

Keep this lightweight. It is not a video editor.

## B. Optional voice narration

Support:
- Imported recordings.
- One recording per sequence.
- Individual recordings per slide.
- Optional text-to-speech where supported.
- Voice selection where supported.
- Speech speed where supported.
- Replacing generated narration.
- Project-contained audio.

Player settings:
- Narration on/off.
- Independent narration volume.
- Music volume.
- Sound-effects volume.

Turning narration off must not disable music or sound effects.

Additional options:
- Keep text visible.
- Automatically advance after narration.
- Require manual advancement.
- Skip narration.
- Prevent overlapping narration.
- Handle interrupted or restarted sequences correctly.

TTS may require an external service or local dependency. Document this honestly.

Imported recordings and basic sequences must work without TTS.

Exported games must include narration and work offline.

## C. Basic in-engine cutscenes

Support lightweight timeline actions:
- Camera movement.
- Camera rotation.
- Wait.
- Screen fades.
- Music.
- Sound effects.
- Open doors.
- Close doors.
- Elevators.
- Spawn enemies.
- Move enemies along simple paths.
- Show objects.
- Hide objects.
- Lighting changes.
- Text messages.
- Lock player controls.
- Restore player controls.

Include:
- Timeline editing.
- Preview.
- Skipping.
- Event triggers.

Do not build a professional 3D cinematic editor.

## D. Customizable signs

Support:
- Wall signs.
- Door signs.
- Freestanding signs.
- Directional signs.
- Warning signs.
- Decorative signs.
- Numbered signs.

Customize:
- Text.
- Font.
- Size.
- Color.
- Background color.
- Background image or texture.
- Borders.
- Dimensions.
- Rotation.
- Placement.
- Icons.

Include templates:
- EXIT.
- WARNING.
- DANGER.
- RESTRICTED AREA.
- STORAGE.
- SECURITY.
- Floor numbers.
- Custom labels.

Allow imported sign artwork.

## E. Journals, notes, and documents

Support:
- Journals.
- Diaries.
- Letters.
- Medical records.
- Research reports.
- Classified documents.
- Audio log transcripts.
- Newspaper clippings.
- Computer messages.
- Personal notes.

Each supports:
- Title.
- Formatted contents.
- Multiple pages.
- Images.
- Dates.
- Author information.
- Document backgrounds.
- Page numbering.
- Collection status.

Player interface:
- Readable presentation.
- Page navigation.
- Close button.
- Text and images.
- Optional audio.

## F. Artifacts and collectibles

Each artifact supports:
- Name.
- Description.
- Sprite or image.
- Larger inspection image.
- Detailed text.
- Interaction prompt.
- Collection status.
- Optional inventory tracking.
- Sound.
- Event trigger.

Artifacts can:
- Be inspected.
- Be collected.
- Be recorded.
- Unlock doors.
- Trigger events.
- Display story sequences.
- Change gameplay conditions.

## G. Computer terminals

Allow interactive computer objects with:
- Custom text.
- Multiple pages.
- Images.
- Reports.
- Messages.
- Optional audio.
- Event triggers.

## H. Shared event system

Triggers:
- Level starts.
- Player enters an area.
- Player interacts.
- Door opens.
- Enemy defeated.
- Item collected.
- Switch activated.
- Computer used.
- Journal read.
- Artifact collected.
- Player reaches a location.
- Gameplay condition met.

Actions:
- Play story sequence.
- Play cutscene.
- Display text.
- Play audio.
- Open or close doors.
- Activate elevators.
- Spawn or move enemies.
- Change lighting.
- Unlock areas.
- Give items.
- Show or hide objects.
- Restore player control.

Examples:
- Journal reveals a door code.
- Artifact unlocks a room.
- Computer displays a research report.
- Opening a door spawns an enemy.
- Boss death triggers an ending.

Use reusable visual actions. No scripting should be necessary for ordinary users.

---

# 17. EPISODE CREATION AND MANAGEMENT

Episodes are individual game installments containing their own levels.

Users can:
- Create episodes.
- Name episodes.
- Rename episodes.
- Duplicate episodes.
- Delete episodes.
- Reorder episodes.
- Add existing levels.
- Remove levels.
- Rename individual levels.
- Reorder levels.
- Set episode descriptions.
- Set cover images.
- Set title screens.
- Set introductions.
- Set endings.
- Configure episode-specific settings.
- Configure difficulty.

Every episode should have a clear, visual management interface.

Creators can name:
- Projects.
- Campaigns.
- Episodes.
- Levels.
- Story sequences.
- Cutscenes.
- Documents.
- Artifacts.
- Other custom content.

Automatic numbering may be available, but custom names must be supported.

---

# 18. CAMPAIGN CREATION AND MANAGEMENT

Campaigns combine multiple episodes into one continuous game.

Support:
- Create campaign.
- Name campaign.
- Rename campaign.
- Add episodes.
- Remove episodes.
- Reorder episodes.
- Duplicate campaign.
- Delete campaign.
- Set campaign description.
- Set campaign cover artwork.
- Set title screen.
- Set introduction.
- Set ending.
- Preview campaign structure.

Users should be able to combine existing episodes without rebuilding their content.

## Campaign progression

When players complete an episode, transition to the next episode.

Support:
- Episode completion screens.
- Between-episode story sequences.
- Optional narration.
- Episode title cards.
- Transition music.
- Next-episode previews.
- Campaign completion screens.

## Campaign settings

Support:
- Selected difficulty.
- Difficulty selection at campaign start.
- Default difficulty.
- Consistent difficulty across episodes.
- Optional difficulty changes between episodes.

Allow optional player-state carryover:
- Health.
- Ammunition.
- Weapon availability.

Creators can choose whether these carry over or reset.

## Campaign export

A campaign must export as a complete standalone game containing:
- Campaign title screen.
- Campaign progression.
- All included episodes.
- All included levels.
- Story content.
- Audio.
- Assets.
- Gameplay settings.
- Difficulty.
- Episode transitions.
- Campaign ending.

The exported campaign must work offline.

---

# 19. PLAYER CONTROLS AND TOUCHSCREEN GAMEPLAY

This section concerns the controls used by people PLAYING exported games, not the touch controls used to EDIT games.

Exported games must support both traditional computer controls and optional touchscreen controls.

## Desktop controls

Provide configurable keyboard and mouse controls.

Suggested defaults:
- WASD movement.
- Mouse look.
- Left click to shoot.
- R to reload.
- T to cycle weapons.
- Number keys to select weapons.
- V to jump where enabled.
- Enter to pause.

Allow creators to configure controls where practical.

## Touchscreen controls

Include an optional touchscreen control system for exported games.

Creators must be able to enable or disable touchscreen controls.

Players should also be able to toggle touchscreen controls in the game settings when the creator permits it.

Suggested touch layout:
- Left virtual joystick for movement.
- Right-side look area for camera control.
- Fire button.
- Reload button.
- Weapon switch.
- Weapon selection.
- Jump button where enabled.
- Interaction button.
- Pause button.

Support:
- Adjustable button sizes.
- Adjustable opacity.
- Adjustable positioning.
- Left-handed layout.
- Right-handed layout.
- Sensitivity adjustments.
- Separate movement and look sensitivity.
- Optional auto-fire where appropriate.
- Optional aim assistance.
- Adjustable joystick dead zones.
- Haptic feedback where supported.

Avoid cluttering the screen with unnecessary buttons.

The player should be able to customize controls comfortably.

## Device-aware behavior

The runtime should detect whether touchscreen input is available.

Provide sensible defaults without permanently forcing touchscreen controls on desktop users.

Support combinations of touch, mouse, and keyboard where practical.

The control system must work with the actual exported game, not just the editor preview.

---

# 20. ABANDONED HOSPITAL DEMONSTRATION LEVEL

Preserve the existing abandoned hospital demonstration and all associated artwork.

Do not replace it.

Use it as one example of what the engine can produce.

It may include:
- Corridors.
- Patient rooms.
- Reception.
- Storage.
- Basement.
- Stairs.
- Locked areas.
- Doors.
- Enemies.
- Pickups.
- Environmental storytelling.
- Journals.
- Signs.
- Artifacts.
- Computers.
- Story sequences.
- Scripted events.
- Multiple floors.

Do not make the entire asset library hospital-themed.

---

# 21. PLAYTESTING

Include a real playable runtime inside the editor.

Support:
- Play.
- Pause.
- Restart.
- Return to editor.
- Debug information.
- Error reporting.
- Validation.

Changes made in the editor must appear in the next playtest.

Support playtesting on:
- Desktop.
- Touchscreen devices.
- Different screen sizes.

Test:
- Floors.
- Stairs.
- Elevators.
- Doors.
- Collision.
- Textures.
- Enemies.
- Weapons.
- Story sequences.
- Narration.
- Cutscenes.
- Events.
- Difficulty.
- Episode transitions.
- Campaign progression.
- Touch controls.

Do not create a fake preview that does not use the actual runtime.

---

# 22. PROJECT MANAGEMENT AND PORTABILITY

Support:
- Create project.
- Name project.
- Rename project.
- Save project.
- Load project.
- Autosave.
- Duplicate project.
- Project settings.
- Undo.
- Redo.
- Backup.
- Restore where supported.

Use a portable structured project format.

Include:
- Stable IDs.
- Asset references.
- Level data.
- Floor data.
- Gameplay data.
- Story data.
- Event data.
- Episode data.
- Campaign data.
- Audio data.
- Export configuration.

Support ZIP-based project packages.

Projects should be portable between supported platforms.

Keep storage and backup workflows understandable for nontechnical users.

---

# 23. EXPORTING FINISHED GAMES

Exporting is a core Alpha feature.

Every export must include the runtime and necessary assets.

## A. Single-file HTML

Export a standalone HTML game containing:
- Runtime.
- Scripts.
- Assets.
- Audio.
- Maps.
- Floors.
- Weapons.
- Enemies.
- Story sequences.
- Narration.
- Cutscenes.
- Events.
- Difficulty settings.
- Episodes.
- Campaigns.
- Touchscreen controls.

Requirements:
- Runs independently of the editor.
- Works offline.
- Does not require a development server.
- Does not require external image or audio URLs.
- Is distributable.

The preferred web export is one self-contained HTML file.

## B. Windows EXE

Provide Windows desktop packaging.

## C. macOS DMG

Provide macOS desktop packaging.

Document signing and notarization requirements.

Do not represent unsigned builds as automatically trusted by macOS.

## D. Linux

Provide AppImage or an equivalent practical package.

## E. Android APK

Provide Android APK exporting.

This is a core product requirement, not a future roadmap feature.

The Android export should:
- Package the actual game runtime.
- Include all necessary assets and audio.
- Include the game's levels and campaign content.
- Support touchscreen controls.
- Work offline.
- Be installable on compatible Android devices.
- Preserve the selected visual and gameplay settings.

Allow creators to configure:
- Application name.
- Package identifier.
- App icon.
- Splash screen.
- Version name.
- Version code.
- Screen orientation.
- Supported screen sizes.
- Touchscreen control defaults.
- Fullscreen behavior.

Provide a straightforward APK export workflow.

Where technically practical, support signed release APKs.

Explain signing-key requirements and protect user signing credentials.

If Android SDK or build tooling is required, configure or guide the user through the simplest possible setup.

Do not pretend a browser alone can always produce a native APK without a packaging toolchain.

## F. Mobile installation and testing

Allow creators to:
- Export APK.
- Download APK.
- Test the game on a device.
- Re-export after changes.

Where practical, support an easy development preview workflow on a phone.

## G. Export validation

Before exporting, check:
- Missing assets.
- Broken references.
- Missing audio.
- Invalid maps.
- Broken floor connections.
- Invalid stairs.
- Missing player spawns.
- Unsupported features.
- Broken campaign references.
- Invalid episode ordering.
- Missing app icon where required.
- Android packaging configuration.

Show understandable errors and warnings.

Do not silently generate broken games.

---

# 24. MOBILE APPLICATION AND PWA ARCHITECTURE

The editor should be usable through modern mobile browsers.

Consider a Progressive Web App (PWA) approach where practical.

Support:
- Installable editor experience where supported.
- Responsive interface.
- Local project persistence.
- Offline access to previously loaded editor functionality where feasible.
- Device file importing.
- Device file exporting.
- Touchscreen editing.
- Touchscreen game previewing.

Do not confuse the editor's offline capabilities with external AI services. AI may require internet access, but basic editing and local project management should not.

## Architecture requirements

Keep:
- Editor.
- Runtime.
- Project data.
- Asset management.
- AI integration.
- Export pipeline.

Modular and separate.

Use a consistent project format across desktop and mobile.

Avoid platform-specific duplication of the entire editor.

---

# 25. TECHNICAL ARCHITECTURE

Suggested technology:

- TypeScript.
- React.
- Vite.
- HTML5 Canvas or WebGL.
- Custom 2.5D renderer.
- IndexedDB.
- Structured project data.
- Vitest.
- Playwright.
- Electron and electron-builder for desktop.
- Capacitor or another appropriate Android packaging approach.

You may choose alternatives when technically justified.

Keep separate systems for:
- Editor.
- Runtime.
- Project management.
- Asset management.
- Map data.
- Renderer.
- Gameplay.
- Weapons.
- Enemies.
- Storytelling.
- Narration.
- Cutscenes.
- Events.
- Episodes.
- Campaigns.
- Touch controls.
- AI editing.
- Exporting.

Use stable IDs and validated structured editing operations.

Do not create unnecessary dependencies just to support trendy technologies.

Prioritize:
- Performance.
- Stability.
- Cross-platform compatibility.
- Simplicity.
- Maintainability.
- Fast editing.
- Fast exporting.

---

# 26. PERFORMANCE AND SPEED

The application should feel fast and responsive.

Prioritize:
- Quick project loading.
- Fast map editing.
- Smooth zoom and pan.
- Responsive object placement.
- Fast asset previews.
- Efficient rendering.
- Efficient saving.
- Reliable autosave.
- Quick AI editing operations.
- Fast playtesting.
- Fast exports.

Avoid loading enormous libraries of assets into memory unnecessarily.

Use thumbnails and lazy loading where appropriate.

Avoid blocking the interface during long operations.

Show progress for imports, saves, and exports.

Mobile devices may have significantly less memory and processing power than desktop computers. Design accordingly.

The editor should remain usable on reasonably capable phones, not only flagship devices.

---

# 27. FUTURE ROADMAP — DO NOT IMPLEMENT IN ALPHA

Keep these ideas documented for later:

- Multiplayer.
- Peer-to-peer room codes.
- Cooperative play.
- Deathmatch.
- Team deathmatch.
- Multiplayer campaigns.
- Persistent online servers.
- Horde defense.
- Wave-based progression.
- Respawning weapon systems.
- Advanced persistent progression.
- Complex branching dialogue trees.
- Advanced narrative conditions.
- Professional cinematic tools.
- Advanced character animation.
- Full sprite drawing and animation studio.
- General-purpose true 3D modeling editor.
- Full 3D game engine functionality.

Campaign creation, episode chaining, Android APK exporting, mobile editing, touchscreen controls, and basic AI-assisted editing are Alpha requirements.

Do not begin multiplayer or advanced 3D functionality before Alpha is complete.

---

# 28. DEVELOPMENT PHASES

Work in stages. Do not spend the entire project planning.

## Phase 1 — Repository inspection and foundation

- Inspect repository.
- Identify existing features.
- Identify existing assets.
- Identify hospital demo.
- Identify architecture and dependencies.
- Identify reusable systems.
- Identify technical risks.
- Update roadmap.
- Update progress tracker.
- Establish project creation and saving.
- Establish project data architecture.
- Establish undo/redo.
- Establish asset management.
- Establish 64-floor architecture.
- Establish responsive application shell.

## Phase 2 — Rendering and vertical engine

Prototype and implement:
- Walls.
- Floors.
- Ceilings.
- Textures.
- Player movement.
- Collision.
- Doors.
- Sprites.
- Lighting.
- Multiple floors.
- Stairs.
- Vertical transitions.

Prove the 64-floor architecture early.

## Phase 3 — Desktop and mobile editor foundation

Implement:
- Desktop editor layout.
- Mobile editor layout.
- Touch interaction.
- Map tools.
- Room creation.
- Corridor creation.
- Floor navigation.
- Texture selection.
- Contextual properties.
- Responsive asset library.

Test on actual touchscreen devices.

## Phase 4 — Assets and importing

Implement:
- Built-in asset library.
- Custom image importing.
- Audio importing.
- Sprite sheet importing.
- Texture customization.
- Asset management.
- Project-contained assets.

## Phase 5 — Gameplay

Implement:
- Six weapons.
- Four enemy types.
- Health.
- Ammunition.
- Pickups.
- Enemy AI.
- Keys.
- Doors.
- Switches.
- Interactions.
- Difficulty settings.

Test all difficulty levels.

## Phase 6 — Storytelling and events

Implement:
- Signs.
- Journals.
- Documents.
- Artifacts.
- Computer terminals.
- Image-based story sequences.
- Optional narration.
- Basic cutscenes.
- Event system.

## Phase 7 — AI point-and-click editing

Implement:
- Context-aware AI assistant.
- Object selection context.
- Natural language editing.
- Structured operations.
- Change previews.
- Undo.
- Confirmation for destructive operations.
- Fast common actions.

The core editor must continue working without AI.

## Phase 8 — Episodes and campaigns

Implement:
- Episode creation.
- Episode naming.
- Level naming.
- Level ordering.
- Campaign creation.
- Campaign naming.
- Episode selection and reordering.
- Transitions.
- Difficulty configuration.
- Player-state carryover options.

Test complete multi-episode campaigns.

## Phase 9 — Touchscreen game runtime

Implement:
- Virtual joystick.
- Look controls.
- Fire.
- Reload.
- Weapon switching.
- Interactions.
- Pause.
- Layout customization.
- Left-handed mode.
- Sensitivity.
- Toggleable touchscreen controls.

Test actual exported games on phones.

## Phase 10 — Exports

Implement:
- Single-file HTML.
- Windows EXE.
- macOS DMG.
- Linux package.
- Android APK.
- Campaign exports.
- Export validation.

Test the generated packages on their intended platforms wherever build environments permit.

## Phase 11 — Demonstration level

Preserve and improve the abandoned hospital demo.

Use it to demonstrate:
- Multiple floors.
- Stairs.
- Textures.
- Weapons.
- Enemies.
- Story systems.
- Narration.
- Events.
- Difficulty.
- Episode and campaign functionality.

## Phase 12 — Final Alpha verification

- Improve usability.
- Fix bugs.
- Optimize performance.
- Test desktop editing.
- Test phone editing.
- Test touchscreen gameplay.
- Test AI editing.
- Test project portability.
- Test exports.
- Complete documentation.
- Maintain known-bugs list.
- Verify all Alpha requirements.

---

# 29. QUALITY ASSURANCE

A feature is not complete because its interface exists.

Test actual functionality.

### Project management
- Create project.
- Name project.
- Save.
- Load.
- Autosave.
- Duplicate.
- Undo.
- Redo.
- Export backup.
- Import backup.

### Asset management
- Import images.
- Import textures.
- Import sprites.
- Import sprite sheets.
- Import audio.
- Apply textures.
- Save imported assets.
- Reopen projects.
- Verify assets remain available.

### Map and floors
- Create rooms.
- Create corridors.
- Place doors.
- Create multiple floors.
- Navigate floors.
- Create stairs.
- Move between floors.
- Test vertical collision.
- Test rendering at different elevations.

### Gameplay
- Use every weapon.
- Fight every enemy.
- Collect pickups.
- Open locked doors.
- Activate switches.
- Test AI.

### Difficulty
- Test Easy.
- Test Medium.
- Test Hard.
- Test Insane.
- Verify real gameplay differences.
- Verify saving and exporting.

### Story systems
- Read journals.
- Read documents.
- Inspect artifacts.
- Use computers.
- Play story sequences.
- Play narration.
- Disable narration independently.
- Play cutscenes.
- Trigger events.

### Episodes and campaigns
- Create episodes.
- Name episodes.
- Name levels.
- Reorder levels.
- Create campaigns.
- Name campaigns.
- Add episodes.
- Reorder episodes.
- Complete episodes.
- Load next episodes.
- Complete campaigns.
- Test difficulty.
- Test player-state carryover.

### Desktop and mobile editor
- Test mouse selection.
- Test keyboard shortcuts.
- Test drag and drop.
- Test zoom and pan.
- Test touch selection.
- Test pinch zoom.
- Test mobile object placement.
- Test mobile importing.
- Test mobile saving.
- Test mobile AI editing.
- Test mobile playtesting.

### Touchscreen runtime
- Test virtual joystick.
- Test camera look.
- Test firing.
- Test weapon selection.
- Test interaction.
- Test pause.
- Test left-handed layout.
- Test adjustable controls.
- Test toggle on/off.

### Exports
- Export HTML.
- Run offline.
- Verify assets.
- Verify audio.
- Verify narration.
- Verify difficulty.
- Verify campaign progression.
- Build Windows package.
- Build macOS package where supported.
- Build Linux package where supported.
- Build Android APK.
- Install and test APK.
- Verify touchscreen gameplay.
- Verify offline operation.

Use Vitest and Playwright where appropriate, plus actual device testing.

Maintain a known-bugs list.

---

# 30. DOCUMENTATION

Create and maintain:

- README.
- Architecture documentation.
- Setup instructions.
- User guide.
- Desktop editing guide.
- Mobile editing guide.
- Map editor guide.
- Asset importing guide.
- Texture guide.
- Story and interactions guide.
- Cutscene guide.
- Narration guide.
- AI editing guide.
- Episode and campaign guide.
- Touchscreen controls guide.
- Project format documentation.
- Export guide.
- Android APK guide.
- Testing guide.
- Known issues.
- Roadmap.
- Asset license inventory.
- Development progress tracker.

Documentation must be understandable to beginners.

---

# 31. DEFINITION OF A SUCCESSFUL ALPHA

A beginner should be able to:

1. Open Simple FPS Maker on a computer or phone.
2. Create and name a project.
3. Build rooms and corridors.
4. Construct buildings with up to 64 floors.
5. Create functional stairs and vertical connections.
6. Customize walls, floors, and ceilings.
7. Import custom artwork, sprites, sprite sheets, and audio.
8. Place weapons, enemies, objects, doors, and pickups.
9. Create signs, journals, documents, artifacts, and computer terminals.
10. Create image-based story sequences.
11. Add optional voice narration.
12. Create basic scripted cutscenes.
13. Connect interactions through visual events.
14. Configure Easy, Medium, Hard, and Insane difficulty.
15. Create and name episodes.
16. Create and name levels.
17. Combine episodes into named campaigns.
18. Configure campaign progression.
19. Use point-and-click AI editing to make changes quickly.
20. Manually edit everything AI creates.
21. Playtest on desktop and mobile.
22. Toggle and customize touchscreen controls.
23. Save and reopen projects.
24. Export standalone HTML.
25. Export Windows EXE.
26. Export macOS DMG.
27. Export Linux packages.
28. Export Android APK.
29. Distribute complete standalone multi-episode campaigns.

The editor should be usable without programming.

The exported games should work independently of the editor.

---

# 32. FIRST TASK — BEGIN DEVELOPMENT

Start by inspecting the existing repository and all existing work.

Do not rewrite the project immediately.

Determine:
- What already exists.
- What works.
- Which assets are available.
- How the abandoned hospital demo is implemented.
- What can be reused.
- What needs to be built.
- What architecture risks exist.
- Whether the renderer can support 64 stacked floors.
- How campaigns and episodes should be represented.
- How desktop and mobile editing should share the same project format.
- How Android APK packaging should work.
- How AI editing operations can safely modify projects.

Update the roadmap and progress tracker.

Then build the smallest practical prototype to prove:
- Rendering.
- Vertical floors.
- Stairs.
- Player movement.
- Responsive editing interface.
- Touchscreen interaction.

Do not spend the entire project planning.

Build the actual software incrementally.

Keep the application runnable.

Test each stage.

If a feature proves technically difficult, explain the issue and propose the simplest practical alternative before changing scope.

---

# FINAL PRODUCT VISION

Simple FPS Maker should become an exceptionally easy way to create original retro FPS games.

Someone should be able to sit at a desktop computer or open the editor on their phone, start a project, build a level, drag in assets, place enemies, create story interactions, use AI to make quick changes, playtest, and export a finished game.

The editor should combine:

- The simplicity of a visual building tool.
- The flexibility of a proper FPS creation engine.
- The convenience of point-and-click AI editing.
- The portability of standalone game exports.
- The accessibility of mobile development.
- The creative freedom of a reusable asset library.
- The structure of episode-based campaigns.

**The product should be powerful underneath but incredibly simple on the surface.**

Do not confuse simplicity with limited functionality.

The goal is to make complex game creation feel straightforward.

Every major workflow should be optimized for fewer steps, faster feedback, less technical knowledge, and fewer opportunities for users to get confused.

The editor must feel responsive, intuitive, and enjoyable to use.

**The ultimate objective: build the easiest, fastest, smoothest, and most approachable retro FPS creation studio possible — one that lets people make complete games on computers or phones without needing to become programmers.**
