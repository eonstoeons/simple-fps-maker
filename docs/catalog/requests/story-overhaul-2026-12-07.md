# Story system overhaul (owner request, 2026-12-07)

The owner playtested and found that the Story section is not working as a whole. Their pasted brief is condensed below. Every requirement in it is kept; only repeated prose is cut. The paste ended partway through Part 11 ("Reload response"), so anything after Part 11 step 10 is missing.

## What the owner saw
- Dialogue options, scripted triggers, cutscenes, episode transitions and other story features don't run, or don't behave as intended.
- Choosing an option that should advance to another episode does not reliably load that episode.
- Cutscenes do not display.
- Story settings seem to be configured globally across episodes. They must be set up, saved, tested and run separately for each episode.

## Ground rules from the brief
- Don't just patch buttons. Audit the architecture and make the whole narrative system reliable, inside the existing engine. Don't redesign the engine or rewrite unrelated systems.
- A panel existing, a function being defined or an event being savable is not proof that it works. It works only if it runs in a playable game, including an **exported** game.
- Keep what already works and keep old projects opening.
- It must be easy for beginners by hand, and structured so AI agents can reliably create and change stories.

## Part 1: audit first, then give a short diagnosis before building
1. Inspect the whole Story section: UI, data structures, state, event handlers, runtime, save/load and export.
2. List every story feature and find the code for each of these:
   - dialogue and choices;
   - cutscenes and cinematics;
   - scripted triggers and story events;
   - objectives and mission progression;
   - episode progression, completion and unlocking;
   - level transitions and campaign progression;
   - notes, journals, documents and audio logs;
   - terminals and interactive story objects;
   - NPC conversations;
   - conditional branches;
   - endings.
3. Say which are really built and which are only UI, data or placeholders.
4. Find the broken links between the editor and the game. Check:
   - whether the runtime reads the same story data the editor saves;
   - whether episode data is overwritten by global settings or shared references;
   - whether story features survive export.

## Part 2: architecture of campaign, episodes and levels
**The hierarchy.** A campaign has its own settings and campaign-wide narrative. It contains Episodes 1..N, and each episode has its own:
- settings
- story
- dialogue
- cutscenes
- triggers
- objectives
- documents
- endings
- levels

**Episodes must be isolated:**
- No episode inherits another's dialogue.
- No episode runs another's triggers.
- Cutscenes, objectives, documents, dialogue trees and choices belong to their own episode.
- Endings are per episode.
- Conditions are scoped correctly.
- Completion updates the right campaign progress.
- Transitions go to the intended place.

**Shared and global data:**
- Global campaign settings may exist, but must be clearly told apart from episode settings.
- Shared characters, lore, factions, music and campaign variables are allowed, but must never make episodes overwrite each other.

**IDs and references:**
- Every story object has a stable unique ID. Display names are never used as identifiers.
- No shared mutable references.
- Duplicating an episode gives its story objects new IDs.
- Deleting an episode handles references to it safely.

**The editor** always shows which campaign, episode and level is being edited.

## Part 3: managing campaigns and episodes
**Campaigns** can be created, renamed, duplicated and deleted (with confirmation).

**Episodes** can be:
- created, renamed, reordered, duplicated and deleted;
- given a description, a thumbnail, an intro and an ending;
- given completion requirements and unlock requirements;
- pointed at a next episode, with a custom transition;
- given alternate paths and multiple endings;
- marked optional or secret;
- arranged into a branching structure.

**Progression modes:**
- linear
- branching
- conditional
- player choice
- ending-based
- manual

**An episode completes when:**
- the player reaches an exit;
- a boss is defeated;
- an objective is completed;
- an object is used;
- a dialogue choice is made;
- a scripted event happens;
- a combination of conditions is met.

**After completion,** the creator chooses one of:
- an ending cutscene;
- a completion screen;
- stats;
- a choice of next episodes;
- auto-load the next episode;
- back to episode select;
- the main menu;
- a custom event.

The runtime must load the right episode and level in the **exported** game, not just change the editor's selection.

## Part 4: dialogue
**Conversations** can involve:
- the player and NPCs;
- NPCs with each other;
- a terminal;
- an AI;
- a radio;
- an unknown entity;
- an object;
- a narrator.

**The visual dialogue editor** has:
- nodes, speakers, text and optional portraits;
- choices, conditions, branches and actions;
- end nodes;
- an episode assignment;
- preview.

Beginners must not need code.

**Node types:**
- NPC, player and narrator lines;
- radio;
- terminal;
- internal thought;
- choice;
- conditional branch;
- action;
- end;
- start cutscene;
- start objective;
- set story variable;
- load episode or level.

**Each choice** has:
- a destination node;
- an optional condition, action, variable change and objective update;
- an optional event, cutscene and episode transition.

Choices must really work.

**Conditions:**
- has a keycard, a weapon or an item;
- has read a document;
- has completed an objective;
- has talked to an NPC;
- made a choice;
- a variable's value;
- defeated an enemy;
- activated an object;
- reached an episode;
- difficulty.

**Actions:**
- open or unlock doors;
- give or remove items, weapons and ammo;
- change objectives;
- alarms;
- spawn or despawn enemies;
- a cutscene;
- audio;
- an event;
- set a variable;
- change a character's state;
- unlock or complete an episode;
- load a level or episode.

**NPCs:**
- conversations can be one-time or repeatable;
- conversations can change after objectives, choices or story events;
- NPCs can turn hostile, vanish, move after talking, or give items or information;
- an NPC can have several trees.

All of this is wired to real NPC interaction.

## Part 5: cutscenes and cinematics
**Cutscenes don't display: find out why and repair the runtime.**

**Types:**
- opening
- episode intro
- level intro
- boss intro
- dialogue
- radio
- environmental
- scripted gameplay
- death
- ending
- episode transition
- campaign ending

**The editor** is a timeline or sequence. Actions can be added, removed, reordered, edited, previewed and duplicated.

**Actions:**
1. Text, subtitles, speaker names.
2. Dialogue and voice.
3. Music and sound effects.
4. Fade in and fade out.
5. Camera: position, direction, look at an object, focus on an NPC, enemy or feature, static shot.
6. Animation.
7. Moving NPCs and enemies; spawning and removing entities.
8. Opening and closing doors; activating objects.
9. Explosions, lighting changes, camera shake.
10. Images, title cards, location names, objectives.
11. Waiting for time or for input.
12. Starting another event, ending, and loading a level or episode.

**Timeline controls:**
- add, delete, duplicate and reorder;
- duration, delay and transition;
- preview from the start or from the selected action, and stop;
- skip and pause behaviour.

**Playback must:**
- start when it should;
- load the right episode's data;
- show correctly, in order, with the right timing;
- handle dialogue, subtitles, audio and input;
- handle skip;
- restore gameplay afterwards;
- never leave the player stuck or the camera wrong;
- never repeat unless set to.

**Creator options:**
- skippable or not; pausable or not;
- pause the game or let the player keep control;
- hide the HUD;
- play once or repeat;
- start automatically or by trigger;
- play on level enter, on episode enter, after a boss, or after a choice.

It must work in the **exported** game, not just in an editor preview.

## Part 6: one unified trigger and event system
**Player triggers:**
- enters, exits or reaches an area;
- interacts with something;
- collects or uses an item;
- equips or fires a weapon;
- takes damage, dies or respawns;
- completes an objective;
- makes a choice.

**World triggers:**
- a door opens or closes;
- a switch, button or lever is used;
- a generator, computer, terminal or elevator is used;
- a keycard is used;
- an alarm goes off;
- an object is destroyed or moved;
- an item is collected;
- a hidden object is found.

**Enemy triggers:**
- spawned;
- enters an area;
- sees, attacks or is damaged by the player;
- dies;
- all enemies in an area are dead;
- a boss fight starts, reaches a health threshold, or the boss is defeated.

**Story triggers:**
- dialogue begins or ends;
- a choice is made;
- a cutscene begins or ends;
- an objective begins or completes;
- a document is collected or read;
- a terminal is viewed;
- a variable changes;
- an episode begins or completes;
- a campaign milestone.

**Each trigger has:**
- an ID, name and description;
- a campaign, episode and level;
- a type;
- conditions and actions;
- limits and a cooldown;
- enabled or disabled;
- debug info.

**Limits:**
- once;
- every time;
- N times;
- after a cooldown;
- while a condition holds;
- once per episode, per campaign or per playthrough.

**Conditions** use AND/OR logic. A trigger runs only when its event and conditions are met.

**Action library:**
- messages;
- start or end dialogue; start or stop cutscenes;
- play or stop audio and music;
- fades, lighting;
- spawn or remove enemies and NPCs; move NPCs or change their behaviour;
- open, close, unlock and lock doors;
- activate or deactivate objects;
- enable or disable triggers;
- give or remove items, weapons and ammo;
- heal or damage;
- update, complete or fail objectives;
- set, increase or decrease variables;
- unlock or complete episodes;
- load a level or episode;
- completion screen, ending, end of campaign.

Every action must really happen in the game.

## Part 7: story variables and choices
**Types:** boolean, number, text and choice/enum.

**Scopes:**
- campaign (persists across episodes);
- episode (resets as configured);
- level;
- runtime.

The creator picks the scope, and an episode variable never overwrites a campaign one.

**Operations:** set, increase, decrease, compare, check and reset. Variables can be used in dialogue, trigger and objective conditions, episode unlocks and endings.

**Important choices are recorded,** so later episodes can react to earlier ones.

## Part 8: objectives
**Kinds:**
- primary, secondary, optional, hidden and secret;
- timed;
- multi-stage;
- conditional;
- with fail states;
- optional ones that affect endings.

**Stages** update automatically when their conditions are met. Example: find the maintenance key → reach the generator room → activate the generator → survive the lockdown → return to the elevator.

**Display options:**
- shown at once, after a cutscene, after dialogue, after a trigger, or on entering an area;
- hidden until discovered;
- notices on completion and on failure.

Objectives connect to triggers, dialogue and cutscenes.

## Part 9: documents, journals, terminals and audio logs
**Kinds:**
- notes, letters, journals, diaries;
- research, medical, security and personnel records;
- emails;
- audio and video logs;
- photos, maps;
- terminal messages and computer conversations;
- newspaper clippings, inscriptions, classified documents.

**Each has:**
- an ID, name, title and body;
- an optional image, audio, author and date;
- an episode and a level;
- collected and read status;
- an optional trigger, variable changes and unlock conditions.

Collecting or reading one fires its event. The player has a journal or archive to review them, and it saves correctly.

## Part 10: story functions on level objects
Story functions can be assigned to:
- NPCs;
- computers, terminals, radios and phones;
- doors, keypads and security panels;
- elevators, generators;
- cameras, monitors and TVs;
- documents, audio players;
- other objects.

**Example:** a Security Terminal, "Press E to access", shows a terminal screen, plus optional audio, a message, dialogue, a door unlock, an objective update, a variable change or a cutscene. No code is needed.

## Part 11: episode transitions must actually work (critical)
**The creator configures:**
- the destination campaign, episode and level;
- a transition cutscene, message and music;
- whether health, inventory, weapons and ammo carry over;
- whether campaign variables carry over and episode variables reset;
- whether choices carry over.

**On completion, in this order:**
1. Confirm the completion condition.
2. Run the ending actions.
3. Play the ending cutscene.
4. Save campaign progress.
5. Apply the carryover rules.
6. Resolve the destination episode and level.
7. Check the destination exists and is unlocked or allowed.
8. Load it.
9. Start the destination episode's own story data.
10. Play its intro or opening cutscene.

(The paste ended here.)
