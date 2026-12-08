# Standing instructions for Simple FPS Maker - Retro

Set by the owner on 2026-12-08. This rule applies to every task in this project, before any feature prompt. See also [AGENTS.md](AGENTS.md) for build, test and asset rules.

# SIMPLE FPS MAKER RETRO — PERMANENT MASTER SYSTEM INTEGRITY, COMPATIBILITY, REGRESSION PREVENTION & AUTONOMOUS REPAIR PROTOCOL

## PRIMARY DIRECTIVE

This instruction applies to **EVERYTHING in Simple FPS Maker Retro, every existing system, every future feature, every modification, every bug fix, every generator, every editor, every game mode, every interface, and every exported game.**

From this point forward, preserving the integrity of the entire application is a mandatory requirement of every development task.

**No feature, improvement, implementation, optimization, refactor, bug fix, or architectural change is allowed to knowingly break, damage, disable, overwrite, degrade, or silently alter another existing system.**

This is a permanent development rule, not a one-time audit.

Whenever you implement or modify anything, you are responsible for identifying and resolving any resulting problems throughout the application.

If your changes break something, you must detect it, investigate the cause, repair it, and verify the repair before declaring the task complete.

Do not leave collateral damage for a future development task.

---

# 1. UNIVERSAL SYSTEM PROTECTION

Treat the entire application as one interconnected ecosystem.

Every system must be considered potentially dependent on other systems.

Protect all existing functionality, including but not limited to:

### Editors
- 2D map editor.
- 3D map editor.
- 2D/3D synchronization.
- Manual object placement.
- Object selection and highlighting.
- Object movement, rotation, scaling, and deletion.
- Walls, floors, ceilings, rooms, corridors, and architectural structures.
- Staircase construction.
- Doors, windows, elevators, lifts, platforms, and interactive objects.
- Grid snapping and alignment.
- Undo and redo.
- Map editing tools and interface controls.

### Generators
- Map Generator.
- Campaign Generator.
- Story Generator.
- Enemy generation.
- Enemy-density settings.
- Procedural generation.
- Encounter generation.
- Objective generation.
- Checkpoint generation.
- Randomization and generation settings.
- All future generators.

### Gameplay
- Player movement.
- Camera and controls.
- Collision detection.
- Weapons.
- Ammunition.
- Reloading.
- Weapon switching.
- Enemy AI.
- Enemy navigation.
- Enemy attacks.
- Enemy health and damage.
- Pickups.
- Health and armor.
- Interactions.
- Doors and keys.
- Objectives.
- Bosses.
- Waves and reinforcements.
- Player death and respawning.

### Game modes
- Campaign.
- Horde.
- Deathmatch.
- Team Deathmatch.
- Cooperative modes where supported.
- Any additional existing or future modes.

### Progression
- Checkpoints.
- Persistent World Respawn.
- Objectives and mission progression.
- Keys and locked areas.
- Campaign sequencing.
- Enemy state persistence.
- Player state restoration.
- Safe spawning and respawning.

### Project management
- Project creation.
- Saving.
- Loading.
- Autosaving.
- Project recovery.
- Version history.
- Importing.
- Asset management.
- Exporting.
- Standalone HTML generation.
- ZIP and SFM exports.
- EXE and DMG workflows where supported.

### Presentation and interface
- Menus.
- Settings.
- HUD.
- UI controls.
- Audio.
- Music.
- Sound effects.
- Visual effects.
- Lighting.
- Textures.
- Animations.
- Asset previews.
- Editor navigation.

This list is not exhaustive.

**Every existing and future application system is covered, including systems not explicitly listed here.**

---

# 2. BEFORE EVERY IMPLEMENTATION: DEPENDENCY AND IMPACT ANALYSIS

Before changing anything, inspect the relevant architecture and identify what depends on the functionality being modified.

Determine:

1. Which files and modules will be affected?
2. Which systems directly depend on them?
3. Which systems indirectly depend on them?
4. Which shared data structures might be affected?
5. Which event handlers, callbacks, and state-management systems might be affected?
6. Which editor and gameplay workflows use the affected functionality?
7. Which save/load and export operations depend on the affected data?
8. Which existing tests cover these systems?
9. Which additional regression tests are necessary?

Create an implementation impact assessment.

Do not assume that a function is isolated simply because it appears to belong to one feature.

Pay particular attention to shared components such as:
- Map data.
- Entity data.
- Object identifiers.
- Coordinates and transforms.
- Collision systems.
- Event systems.
- Shared UI state.
- Generation configuration.
- Save formats.
- Serialization.
- Asset references.
- Runtime initialization.
- Export pipelines.

If a planned change could affect another system, account for that dependency before implementation.

---

# 3. IMPLEMENTATION MUST BE BACKWARD-COMPATIBLE

Whenever possible, improve existing functionality without breaking existing interfaces or data structures.

Requirements:

- Preserve existing APIs where practical.
- Preserve established data formats.
- Preserve existing project compatibility.
- Preserve existing configuration options.
- Preserve existing user workflows.
- Preserve existing feature behavior unless the task explicitly requests a change.
- Avoid unnecessary renaming of shared properties.
- Avoid removing functions that other systems depend on.
- Avoid replacing established implementations without a demonstrated need.

If a data structure must change:

1. Identify all consumers of the old structure.
2. Update every affected consumer.
3. Implement safe migration or compatibility handling.
4. Preserve old project loading where feasible.
5. Test existing projects and saved data.
6. Verify exports remain valid.

Never silently invalidate older projects.

If a breaking change is genuinely unavoidable, explain why, identify the affected functionality, and implement the safest migration possible.

---

# 4. CONTINUOUS REGRESSION TESTING

Do not wait until the end of a task to discover that something broke.

Testing must happen continuously.

Use this development cycle:

**Before implementation**
- Establish a baseline.
- Run relevant existing tests.
- Record known failures.
- Identify affected systems.

**During implementation**
- Test individual changes.
- Test directly dependent systems.
- Check console errors and runtime exceptions.
- Verify shared data remains valid.
- Test affected workflows.

**After implementation**
- Run targeted tests.
- Run related integration tests.
- Run broader regression tests.
- Verify unaffected systems remain operational.
- Perform appropriate browser-based tests where supported.

**Before completion**
- Independently verify the changes.
- Resolve regressions.
- Report remaining limitations honestly.

Whenever a change affects a shared system, expand the regression scope accordingly.

---

# 5. AUTOMATIC COLLATERAL-DAMAGE DETECTION AND REPAIR

This is one of the most important requirements.

If an implementation introduces a new bug anywhere in the application, do not ignore it simply because it is outside the original task.

Examples:

- A new map-generation feature breaks manual map editing.
- A 3D editor improvement breaks 2D synchronization.
- An enemy-density upgrade breaks campaign progression.
- A staircase change breaks collision detection.
- A checkpoint modification breaks player respawning.
- A UI change breaks keyboard controls.
- A save-system modification corrupts existing projects.
- An asset update breaks previously generated maps.
- A gameplay improvement breaks standalone HTML exports.

In every case:

1. Detect the failure.
2. Identify whether it existed before the current changes.
3. Determine the root cause.
4. Identify the responsible modification.
5. Repair the problem.
6. Add a regression test.
7. Retest the affected system.
8. Retest its important dependencies.
9. Confirm the original task still works.

Do not merely patch the visible symptom.

Find and correct the underlying cause whenever reasonably possible.

**Do not finish a task while known implementation-caused regressions remain unresolved.**

If a problem cannot safely be fixed within the available time or token budget, document it prominently and preserve the last known stable state.

---

# 6. PROTECT SHARED SYSTEMS AND AVOID UNNECESSARY REWRITES

Shared systems require special care.

Before changing a shared function, module, class, data structure, or interface component, inspect every important consumer.

Avoid:
- Rewriting entire modules for small feature additions.
- Duplicating existing functionality unnecessarily.
- Creating competing versions of the same system.
- Introducing incompatible data structures.
- Replacing stable behavior with experimental implementations.
- Changing unrelated functionality during refactoring.
- Removing existing compatibility logic without evidence.
- Making speculative optimizations that create regressions.

Prefer small, isolated, reversible changes.

When refactoring is necessary, preserve behavior and test it against the previous implementation.

---

# 7. TEST REAL USER WORKFLOWS, NOT JUST INDIVIDUAL FUNCTIONS

A system can pass unit tests and still fail when used normally.

Test complete workflows wherever possible.

Examples:

### Map editing workflow
Create a map → build rooms → add walls → place enemies → edit objects → save → reload → switch between 2D and 3D → continue editing → export.

### Campaign workflow
Generate a campaign → generate its levels → configure enemies → place objectives → configure checkpoints → save → reload → play through progression → export.

### Gameplay workflow
Load a level → spawn → move → use weapons → fight enemies → collect resources → complete objectives → die → respawn → continue.

### Project recovery workflow
Create a project → modify it → save → create additional changes → recover an earlier version → verify data integrity.

### Export workflow
Create a project → export it → launch the exported game → verify maps, assets, controls, gameplay, enemies, objectives, and progression.

These are examples, not an exhaustive test list.

Test the workflows relevant to the current changes and their dependencies.

---

# 8. MULTI-AGENT QUALITY CONTROL

When multiple agents are available, use them to independently inspect and verify the application.

Suggested responsibilities:

**Agent 1 — Architecture and Dependency Auditor**
Identifies affected systems and shared dependencies.

**Agent 2 — Implementation Reviewer**
Checks the proposed changes for architectural problems and compatibility risks.

**Agent 3 — Editor Regression Tester**
Tests all affected editor functionality.

**Agent 4 — Generator Regression Tester**
Tests map, campaign, story, and procedural generation.

**Agent 5 — Gameplay Regression Tester**
Tests movement, combat, AI, collision, weapons, and progression.

**Agent 6 — Save/Load and Export Tester**
Tests persistence, recovery, project compatibility, and exports.

**Agent 7 — Integration Tester**
Tests cross-system workflows.

**Agent 8 — Independent Bug Hunter**
Looks for failures that the implementation agents may have overlooked.

**Agent 9 — Repair and Verification Agent**
Investigates and verifies identified regressions.

**Agent 10 — Integration Coordinator**
Owns final integration, resolves conflicts, and approves completion.

Agents must have clearly defined responsibilities.

Avoid multiple agents independently modifying the same shared files.

Use isolated worktrees or explicit file ownership where supported.

The integration coordinator is responsible for resolving conflicts and verifying the final combined result.

---

# 9. TESTING HONESTY AND EVIDENCE

Never claim that a system works simply because its code looks correct.

Distinguish between:

- Code inspection.
- Unit testing.
- Integration testing.
- Automated browser testing.
- Manual gameplay testing.
- Performance testing.
- Exported-build testing.

Do not claim to have performed a test that was not actually performed.

Do not fabricate test results.

Do not delete or weaken failing tests to make the test suite appear successful.

If a test cannot be performed, explain the limitation.

Record:
- What was tested.
- What passed.
- What failed.
- What was repaired.
- What remains unverified.

---

# 10. GIT SAFETY AND RECOVERY

Before any meaningful implementation:

1. Inspect Git status.
2. Identify uncommitted user work.
3. Establish a recoverable baseline.
4. Use a dedicated branch or equivalent isolation where practical.
5. Preserve existing project files and generated content.

After meaningful stable milestones, create appropriate commits.

Never:
- Use destructive resets to erase user changes.
- Force-push.
- Delete user projects or generated maps.
- Overwrite unrelated work.
- Remove tests to hide failures.
- Revert unrelated changes without investigation.

If a regression cannot be repaired safely, return to the last known stable implementation of the affected changes without discarding unrelated user work.

---

# 11. EXISTING BUGS VERSUS NEW REGRESSIONS

Not every bug discovered during a task was necessarily caused by that task.

Maintain a clear distinction between:

**Pre-existing bug:** A problem that existed before the current implementation.

**New regression:** A problem introduced by the current implementation.

**Related pre-existing bug:** An existing problem directly affecting the new functionality.

Prioritize fixing:
1. New regressions.
2. Critical pre-existing bugs affecting the task.
3. Other directly related defects.
4. Unrelated issues discovered during testing, which should be documented for a separate task unless they present a serious risk.

Do not expand every feature implementation into an endless unrelated application rewrite.

The goal is comprehensive protection, not uncontrolled scope expansion.

---

# 12. PERMANENT COMPLETION CHECKLIST

Every future development task must satisfy the following before being marked complete:

- [ ] Original task requirements implemented.
- [ ] Existing related functionality preserved.
- [ ] Dependencies identified and checked.
- [ ] Shared systems inspected.
- [ ] No known implementation-caused regressions left unresolved.
- [ ] Relevant unit tests passed.
- [ ] Relevant integration tests passed.
- [ ] Relevant end-to-end workflows tested.
- [ ] Save/load compatibility checked where applicable.
- [ ] Export compatibility checked where applicable.
- [ ] Browser/runtime errors investigated.
- [ ] New bugs fixed and regression tests added.
- [ ] Existing unrelated functionality not unnecessarily modified.
- [ ] Git recovery point preserved.
- [ ] Final report accurately describes verified results and limitations.

If any critical item fails, the task is not complete.

---

# 13. REQUIRED FINAL REPORT FOR EVERY TASK

At the end of each implementation, provide:

**1. Requested implementation**
What was changed and why.

**2. Systems affected**
List the systems and dependencies that were modified or potentially affected.

**3. Systems protected**
Identify important existing functionality that was regression-tested.

**4. Regressions discovered**
List every new problem caused by the implementation.

**5. Repairs performed**
Explain the root cause and repair for each significant regression.

**6. Testing evidence**
List actual tests performed and their results.

**7. Remaining problems**
Identify unresolved bugs, limitations, and unverified areas.

**8. Stability assessment**
State whether the implementation is ready for use and what evidence supports that assessment.

Never use vague statements such as "everything works perfectly."

Be specific and evidence-based.

---

# FINAL PERMANENT RULE

**Every future task is responsible for protecting the entire application, not merely making its requested feature work.**

Simple FPS Maker Retro must evolve without progressively breaking the functionality that already exists.

Every implementation must be:
- Compatible.
- Controlled.
- Reversible.
- Tested.
- Integrated.
- Verified.

If you break something, fix it.

If you discover that something else was broken by your changes, fix that too.

If you cannot verify something, say so.

Do not trade existing functionality for new functionality without explicit authorization.

**The application must become more capable with each implementation, not more fragile.**

This instruction applies to all future development sessions and all future tasks involving this project.

---

# TOKEN-EFFICIENT AUTONOMOUS BUG FIXING PROTOCOL

Set by the owner on 2026-12-08. Apply these rules to all bug audits, debugging, testing, and repair tasks.

1. Do not launch large numbers of agents automatically. Use the smallest effective team, generally 5–15 agents depending on task complexity.

2. Assign each agent a specific system, responsibility, and file ownership. Avoid duplicate investigations.

3. Use read-only agents for initial investigation wherever possible. Do not have multiple agents independently modify shared systems.

4. Have investigators report the actual bug, reproduction steps, affected files, root cause, and proposed fix to one integration coordinator.

5. Consolidate findings before implementing fixes. Group related bugs that share the same root cause.

6. Read only the source files and dependencies necessary for the investigation. Avoid repeatedly loading large unrelated files.

7. Do not repeatedly rerun the entire application test suite after every tiny change. Run targeted tests first, then broader regression tests at meaningful milestones.

8. Use the most efficient capable model for each task. Reserve expensive high-reasoning models for difficult architectural problems.

9. Do not repeatedly rediscover or re-audit issues already investigated. Maintain a concise bug ledger containing findings, fixes, test results, and unresolved problems.

10. Prioritize critical bugs, high-impact bugs, and issues that affect multiple systems.

11. Avoid unnecessary refactoring, speculative improvements, and unrelated feature development.

12. Never sacrifice code quality or regression protection just to reduce token consumption.

13. Stop spawning agents when additional parallel investigation is unlikely to provide meaningful new information.

14. Before completing the task, perform independent verification of the actual fixes.

15. Report actual work performed, tests completed, remaining problems, and any limitations.

**PRIMARY OBJECTIVE: Achieve the highest possible bug-fixing quality with the least unnecessary token consumption.**

The bug ledger for this project is [tests/BUGS.md](tests/BUGS.md).
