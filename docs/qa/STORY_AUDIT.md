# Story audit (2026-12-07)

Part 1 of the owner's story overhaul brief (docs/catalog/requests/story-overhaul-2026-12-07.md): an audit and
a diagnosis before any building. Nothing in `src/` was changed.

How it was checked: the code was read from the editor, to the saved project, to the game, to the export. Then a
2-episode campaign was built and played in a real browser (headless Chrome) in the editor's Playtest, from the
campaign's title screen, from the episode select, and as a web export made with the app's own Export button and
opened from disk with no network. Scripts: `.agents/story-audit/explore1.mjs` … `explore5.mjs`. Screenshots:
`.agents/story-audit/shots/`. Failing tests: `tests/e2e/hunt-story-*.spec.ts` and
`src/project/hunt-story-audit.test.ts`. Bugs: STY-30 to STY-39 in tests/BUGS.md.

## The data model today (confirmed, with corrections)

- `Project.story` (src/project/story.ts:429) is one shared library: sequences (slide shows), documents, speakers
  and dialogues. The Story tab labels them "(all maps)" (StoryPanel.tsx:124, 240, 303, 342).
- `Level.story` (`LevelStory`, story.ts:387) is per map: intro and outro (sequence ids), events, cutscenes,
  objectives, chain. **Cutscenes and events exist only on maps.** An event can only pick cutscenes of its own map
  (StoryDialogs.tsx:440).
- `Project.episodes` (campaign.ts:18) are map ids plus an intro and an ending sequence, pictures and a start
  difficulty. **An episode has no story of its own.** A map can be in several episodes: the episode's map list offers every map (CampaignDialogs.tsx:342-343).
- `Project.campaigns` hold episode ids, carry rules, title screen, difficulty, screens and music.
- "Flags" are the only story state: names turned on or off by dialogues and events. They last the whole game and
  are always carried to the next map and the next episode (GameShell.tsx:233, game.ts:1317, 1902).
- Progression is strictly linear: `makePlan` + `nextPos` (campaign.ts:148, 207). The only way to leave a map is
  the exit or the "Finish the map" action (`end`), which goes to the next map in the plan.
- Runtime: `Game` (src/runtime/game.ts) owns a `StoryRunner` (events, cutscenes; storyRunner.ts) and a `Talk`
  (dialogues; talk.ts). `Session.tsx` shows cutscenes, dialogues, documents and slides; `GameShell.tsx` runs the
  title screen, episode cards, intros, endings and Continue. Objectives are worked out by the HUD
  (player/hudProbe.ts:77), not by the game.
- Export: the exported game is this same app with the project package inside (export/game.ts). The package is read
  back through `normalizeProject`, the same as opening a saved project. The Playtest uses the project in memory
  without that step: that difference is the root of STY-33.

## Feature table

| Brief item | Status | Evidence |
|---|---|---|
| Dialogue and choices | Works end-to-end for lines, speakers, voices, choices that jump to lines and set flags. **A choice cannot do anything else** (no action, no episode, no cutscene). | dialogue.spec.ts:77, 241; export run (explore5: choice shown and taken offline); dialogue.ts:71 (`goto`, `when`, `set` only); STY-31 |
| Cutscenes and cinematics | Works end-to-end when an event starts it and its camera place is picked (map start and walk-in areas shown in Playtest, campaign and offline export). Camera step defaults outside the map; a cutscene no event starts never runs; one played by a dialogue line works in Playtest but not export. Episode intro/ending can only be slides, not an in-map cutscene. | story.spec.ts:35; explore1/explore5 traces; STY-32, STY-39, STY-33 |
| Scripted triggers and story events | Works end-to-end, per map: 12 triggers, 14 actions, "only once" or "every time". **Missing:** conditions (AND/OR), N times, cooldown, enable/disable, episode/campaign triggers, objective, variable and episode actions. | story.ts:249, 297; gauntlet-story.spec.ts |
| Objectives and mission progression | Works as a HUD checklist (chain or all at once, goals finish them). Saved, shown, but **no event when one finishes, no fail, no timer, no action can change one**. | story-content.spec.ts:180; hudProbe.ts:77 |
| Episode progression, completion, unlocking | Linear progression works from the campaign's title screen and in the export. **The editor's Play button ignores episodes** (STY-30). Completion = last map's exit only. Unlocking, optional, secret, branching: **Missing**. | story.spec.ts:175; story-content.spec.ts:237; explore5; campaign.ts:207; STY-30 |
| Level transitions, campaign progression | Works end-to-end, linear, with carry rules (health, ammo, weapons). **"Load map X" / "go to episode Y": Missing.** Story flags leak from one episode into the next (STY-34). | critic-shell-export.spec.ts; STY-34 |
| Notes, journals, documents, audio logs | Works end-to-end (33 kinds, pages, recordings, device voice, journal and codex). **The journal is lost on Continue** (STY-37). Documents are project-wide, with no episode or level. | story-content.spec.ts:82; GameShell.tsx:156, 192; STY-37 |
| Terminals and interactive story objects | Works end-to-end: computers and wall terminals show a document; artifacts inspect, give keys, play a sequence; signs. A terminal can only show a document (anything else needs a separate "uses / reads" event). | story.spec.ts:130; game.ts:3700 |
| NPC conversations | Works end-to-end: one dialogue per person, said every time they are used. Several trees, one-time talks, turning hostile, walking off: **Missing** (only line conditions on flags). | dialogue.spec.ts:196; game.ts:3684 |
| Conditional branches | Works end-to-end with four conditions: flag on, flag off, has a key, enemy defeated. No variables, items, weapons, documents read, objectives, difficulty, AND/OR. | dialogue.ts:49 |
| Endings | Works: one ending sequence per episode, one per campaign, one outro per map. Multiple endings, ending-based routes: **Missing**. | GameShell.tsx:206 |

No story feature is pure UI: everything the editor offers runs somewhere. The gaps are things the brief needs that
do not exist yet, and the bugs below.

## Root causes of the owner's four symptoms

### 1. "Dialogue options, triggers, cutscenes and episode transitions don't run, or not as intended"

- **The Play button is not the owner's game.** It plays "every map in order" (store.ts:2867, Toolbar.tsx:81,
  campaign.ts:197). In a Playtest, episode intros, endings and title cards never run, and "Next" goes to the next
  map in the project list, even one in no episode (STY-30). Only Campaigns → Play, or the Export dialog's
  "Play it as players will", run the campaign.
- **The export plays "every map" by default** (exporting.ts:94), with no warning when the project has a campaign
  (STY-36). Such an export has no episode select, no episode cards, intros or endings.
- **Things saved, but nothing starts them.** A cutscene plays only when an event (or another story step) starts it;
  the cutscene itself has no "when". One that nothing starts is never played and nothing warns (STY-39).
- **What the API accepts is not what the export keeps.** `sfm.addLine` accepts "play a cutscene" on a line and
  `sfm.story.addCutscene` accepts a step that starts another cutscene (automation.ts:254, 270); the Playtest plays
  both; saving and exporting delete them without a word (story.ts:984-993, 844-848; normalize.ts:492-494) (STY-33).

### 2. "Choosing an option that should advance to another episode does not reliably load it"

- **There is no such option.** A choice can only go to a line or the end and set flags (dialogue.ts:71,
  DialogueDialogs.tsx:266); lines cannot end the map or start a cutscene (DialogueDialogs.tsx:317); no action loads
  an episode or a map (story.ts:297) (STY-31).
- The only workaround (choice sets a flag → a flag event "Finish the map") goes to *the next map in the plan*. That
  is episode 2 only when the map is the last of its episode **and** the game is played as the campaign. Otherwise:
  - in the Playtest it goes to the next map in the project list (STY-30);
  - the first "New episode" takes every map (CampaignDialogs.tsx:206), so episode 2's map is usually in episode 1
    too, and "finish" goes to it *inside episode 1*, and the campaign plays it twice; nothing warns (STY-38);
  - a branch ("docks" or "lab") is impossible: both answers go to the same next map.
- This is why it works "sometimes".

### 3. "Cutscenes do not display"

- **Reproduced by clicking:** Story tab → New cutscene → Add ("Move the camera" is the default step). The step is
  placed at map position 0.5, 0.5, outside the map, although the code says it starts "from where the player
  begins" (StoryDialogs.tsx:933-938 sets only the floor; story.ts:689). The cutscene then shows the empty sky with
  the caption over it (`shots/STY-32-camera-default-in-game.png`) (STY-32).
- A new "Play a cutscene" action starts on "Choose…" even when the map has one cutscene (StoryDialogs.tsx:465;
  `shots/4-event-cutscene-choose.png`). The checker does warn about this one.
- A cutscene made on one map cannot be played on another (StoryDialogs.tsx:440); one no event starts never plays
  (STY-39); one started from a dialogue line is lost in the export (STY-33).
- **Not a cause:** with a picked camera place, map-start and walk-in cutscenes displayed correctly in the
  Playtest, from the campaign's title screen, from the episode select and in the offline export (explore1,
  explore5; `shots/5-export-a-start-cutscene.png`, `5-export-b-start-cutscene.png`).

### 4. "Story settings seem global across episodes"

They are global, by design of the data model:

- Dialogues, speakers, documents and sequences are one library for the whole project. Editing a dialogue in
  "episode 1" edits the only copy, which episode 2 uses too.
- Map story (events, cutscenes, objectives, intro, outro) belongs to the map, and a map can be in several
  episodes. **Copy episode keeps the same maps** (CampaignDialogs.tsx:180-191), so the copy and the original share
  every event and cutscene: adding a cutscene to "the copy" adds it to the original (STY-35).
- **Flags leak between episodes.** Episode 1's flags are carried into episode 2 whatever the carry rules say. An
  episode 2 event waiting for a flag of the same name (for example, a copied conversation) never runs, because
  the flag is already on and events only run when a flag turns on (game.ts:2541-2547). The same episode behaves
  differently when it is started from the episode select (flags empty) (STY-34). Objectives with a "flag" goal
  are already done at the start of episode 2 for the same reason.
- Campaign settings (carry rules, title cards, stats) have no per-episode version.
- **The UI gives no context:** the Story tab shows "Events on this map" and the shared lists, never the campaign or
  episode. The Campaigns tab shows no story. Nothing says which episodes use a map, a dialogue or a document.

## Proposed architecture (inside the existing data model)

Keep `Project.story` as the shared library and `Level.story` as per-map story. Add an owner (scope) to story
items, give episodes their own story, and make the runtime resolve everything from where the player is.

### New and changed fields

- `Episode` gains:
  - `story: { events: GameEvent[]; objectives: Objective[]; chain: boolean }`: episode-wide triggers
    (episode starts, ends, a variable changes) and objectives that span its maps;
  - `next: Transition[]`, where `Transition = { id; to: { episode?: id; level?: id } | 'select' | 'menu' | 'end';
    when?: Condition; cutscene?: id; sequence?: id; message?: string; music?: id }`; the first whose `when` holds
    is used, and an empty list means "the next one in the campaign" (today's behaviour);
  - `complete: Condition | null` (null = the last map's exit, as today), `unlock: Condition | null`,
    `optional`, `secret`, `endings: { id; name; sequence; when? }[]`.
- Story library items (`Dialogue`, `StoryDocument`, `StorySequence`, `Speaker`) gain
  `scope?: { campaign?: id; episode?: id }`. Absent means shared (today's meaning).
- `Project.variables: VarDef[]`, with `VarDef = { id; name; type: 'bool' | 'number' | 'text' | 'choice';
  options?; initial; scope: 'campaign' | 'episode' | 'level' | 'runtime'; owner?: episodeId }`.
- New actions in the `EventAction` union (story.ts:297), usable in events, cutscene steps, dialogue lines and
  choices: `goto { episode?, level?, transition? }`, `var { id, op: set|add|sub|toggle|reset, value }`,
  `objective { id, state: start|complete|fail|show|hide }`, `episode { id, op: unlock|complete }`,
  `event { id, enabled }`, `take { item }`, `hurt`/`heal { amount }`. `flag` and `end` stay.
- `DialogueChoice` gains `actions: EventAction[]` (so a choice can `goto`), and lines may start cutscenes.
- `Condition` becomes a tree: `{ all: Condition[] } | { any: Condition[] } | { not: Condition }`, plus new
  leaves: `var`, `item`, `weapon`, `read`, `objective`, `talked`, `chose`, `episode_reached`, `difficulty`.
- `GameEvent` gains `when?: Condition`, `limit: { times: number | null; cooldown: number; per: 'map' | 'episode' |
  'campaign' | 'game' }` (replaces `once`), `enabled`, `description`.
- `Cutscene` gains `start: 'event' | 'map_start' | 'episode_start'`, `once`, `hideHud`, `pauseGame`.
- `Objective` gains `kind` (primary/secondary/hidden/secret), `seconds` (timed), `fail: Condition | null`,
  `stages`, and fires `objective` triggers when it starts, completes or fails.
- Ids stay `makeId` ids, unique in the project: no reference ever uses a name.

### How the runtime resolves it

- `GameShell` keeps a `RunState { vars, choices, journal, episodesDone, unlocked }` and writes it into the
  Continue save (a version number; old saves load with an empty one).
- On a map, `Game` gets the map's story plus the current episode's `story` and the run's variables. The story
  library it sees is the shared items plus those of the current campaign and episode. Ids never collide, so
  references keep working.
- Variable keys are scoped: `campaign:<var>`, `episode:<episodeId>:<var>`, `level:<levelId>:<var>`. Episode
  variables are reset when an episode starts; level ones on each map; campaign ones are carried by the run.
- A `goto` (from a choice, an event or a cutscene) asks the shell to leave the map. The shell then runs the
  brief's order: the episode's ending actions → its ending (cutscene or sequence) → save progress → carry rules
  → resolve the destination (`Transition` or the `goto`) → check it exists and is unlocked → load it → start that
  episode's story → its intro. Old projects have no transitions, so `nextPos` decides, as today.
- The Playtest plays the campaign (or the episode) the current map belongs to, starting on that map, with its
  transitions; "Play this map only" keeps today's behaviour.

### What the editor shows

- A context bar at the top of the Story tab: **Campaign X › Episode Y › Map Z**, each a drop-down. The context is
  editor state, not project data. When a map is in two episodes, the bar says so and lets the owner pick.
- The Story tab lists three groups: "This map", "This episode", "Shared by every episode". Each item shows its
  scope and has "Move to this episode" and "Share with every episode".
- Copy episode asks "Copy its maps too? (recommended)" and copies the maps (`duplicateMap`) and the episode's
  story with new ids, remapping every reference. Delete episode lists what points at it (campaigns, `goto`s,
  the export target) and clears or redirects those after a confirmation.

### Migration (in normalize.ts, so old projects open and play the same)

- No `scope` → shared. No `Episode.story` → empty. No `next` → linear. No `complete` → last exit.
- Each flag name found in the project becomes a `bool` variable with scope `campaign` and the same name. That
  keeps today's "flags last the whole game". The checker then warns when two episodes set the same flag (the
  STY-34 trap); new projects make dialogue flags episode-scoped by default.
- `once: true` → `limit { times: 1, per: 'map' }`; `once: false` → `times: null`.
- Lines' `cutscene` actions and cutscene steps that start cutscenes are kept, not dropped (STY-33).
- The Continue save gets a version; a save without one loads with empty variables and journal, as today.

## Build plan (smallest safe phase first)

Each phase ends with typecheck, unit tests, build and its own browser tests passing, including in an export.

1. **Transitions and cutscene display (critical).**
   - 1a, no data change: a camera step starts at the player start and looks their way (STY-32); normalize keeps
     line and step cutscenes (STY-33); the checker warns about a cutscene nothing starts and about a map in two
     episodes of one campaign (STY-39, STY-38); the export defaults to the campaign, or warns (STY-36);
     Continue saves the journal (STY-37); the Playtest follows the map's campaign (STY-30).
     *Acceptance:* hunt-story-editor, hunt-story-export, hunt-story-transitions STY-30 and
     hunt-story-audit.test.ts pass.
   - 1b: the `goto` action, choice actions, and the shell's transition order. *Acceptance:* STY-31 passes, plus a
     new test: "Go to the docks" in episode 1 loads episode 3's first map with episode 1's ending and episode 3's
     intro, in the Playtest, from the title screen and in an offline export; "Go to the lab" loads episode 2.
2. **Episode scoping.** `scope` on library items, `Episode.story`, the context bar, copy and delete safety,
   flags per episode for new projects. *Acceptance:* STY-34 and STY-35 pass; a dialogue moved to episode 2 is not
   startable in episode 1; deleting an episode leaves no dangling `goto`.
3. **Dialogue node types, actions and conditions.** Narrator, radio, terminal, thought and action nodes; the
   condition tree; choice actions. *Acceptance:* each node and condition in a dialogue played in an export.
4. **Unified triggers.** `when`, limits, cooldown, enable/disable, the new trigger kinds (enemy, story, world).
   *Acceptance:* one test per trigger kind and limit, the old `once` events unchanged.
5. **Variables.** Scopes, operations, use in conditions, Continue save. *Acceptance:* an episode variable resets
   in episode 2 while a campaign one carries; both survive Continue.
6. **Objectives in the runtime.** Kinds, stages, timers, fail, objective triggers and actions.
7. **Documents and terminals.** Episode and level on documents, collected and read status, terminal actions,
   journal per run.
8. **Editor UX.** Visual dialogue graph, cutscene timeline with preview from a step, the breadcrumbs everywhere.

## Risks

- **Old projects:** every migration must be idempotent and keep behaviour (flags stay campaign-wide, `once`
  stays per map, linear stays linear). `projectFingerprint` changes could mark old projects as changed on open.
  Test with every template and the old .sfm backups (BAR 4).
- **The STY-33 fix** stops the loss from now on; actions an earlier save already dropped are gone for good.
- **Multiplayer:** the story runs only on the host, in co-op (game.ts:1299). A `goto` must move every guest to
  the same map, and must do nothing in deathmatch modes. Episode-scoped variables must be the host's. Mixed
  versions cannot meet: the lobby already refuses a guest whose game package differs (net/lobby.ts:66).
- **Saves:** quick saves (F5, Session.tsx:351) and Continue saves need the new run state; old saves must still load.
- **API and docs:** `window.sfm.story` calls keep their signatures; new calls are added and documented in
  docs/SFM_API.md, or AI agents and the HELP examples break.
- **Exports already made** keep working: they contain their own copy of the app.
- **Performance:** condition trees on many "every time" events each step; keep events indexed by trigger kind.
