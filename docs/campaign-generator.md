# The campaign generator

`src/project/campaigngen/` makes a whole campaign of 1 to 100 maps, with its world, story and continuity, offline
and deterministic: the same settings and seed always make the same campaign, in the editor and in scripts. There is
no AI, no network and no `Math.random` in it; every choice comes from a seeded generator (`src/music/rng.ts`).

Four directors share the work:

| Part | Owner | Files |
| --- | --- | --- |
| World Director: world rules, eras, places, groups, ecology, threats, outbreak and horror models, compatibility | CAMP | `world.ts`, `worlddata.ts`, `compat.ts`, `outbreak.ts`, `horror.ts`, `calendar.ts`, `names.ts` |
| Campaign Director: outline in time and space, state, continuity audits, Phase B, regeneration, saving, the window | CAMP | `outline.ts`, `state.ts`, `continuity.ts`, `bible.ts`, `build.ts`, `save.ts`, `settings.ts`, `presets.ts`, `editor/components/CampaignGenDialog.tsx` |
| Storytelling Director: premise, cast and arcs, mysteries and clues, beats, writing of every mission | STORY | `story/` (entry: `story/index.ts`, `STORY_DIRECTOR`) |
| Level Director: the maps | LVL | `src/project/generator/` (contract: `generator/brief.ts`, place kinds: `generator/places.ts`) |

The shared data model is `campaigngen/types.ts`.

## The two phases

**Phase A, the bible** (`planCampaign(settings)` in `bible.ts`):

1. `makeWorld(settings)`: genre (or Random Everything) and an optional second genre joined by a *bridge* that explains
   the mix (an expedition, a rift, a plague, a buried temple…); the era and technology; regions and places (each one
   a map generator place kind, with its spaces, landmark, history and a role: opening, haven, deep, finale); groups
   with motives, internal conflicts and relations; ecology for the climate; the threat (an outbreak model for zombie
   worlds, a horror source for horror worlds, otherwise the genre's threats); history before day 1; the calendar;
   the world's rules. Every element goes through the compatibility engine (`compat.ts`): what a world's technology,
   genres and bridge provide decides what it may contain (no e-mails in a bronze-age world, no energy weapons in a
   frontier town); what is rejected is left out with a reason (`world.compat`).
2. `STORY.planStory(world, length, seed, options)`: the story plan (chapters, characters with status timelines, facts
   with dates and who knows them, mysteries with clues, objects, one beat per mission).
3. `makeOutline(...)` (`outline.ts`): each beat placed in time and space: the place (in the chapter's region, the
   opening and finale places where they belong, a place below the last one after a continuation), the start time
   (never sooner than the travel time from the last place), the threat stage, how the place looks by then (never
   better on a later visit), the mood, the enemy tiers the threat has reached, fighting and exploring amounts, and the
   map code (a place visited again keeps its code, so its layout is the same).
4. `STORY.retimeFacts(plan, outline)`: facts that happen during play are moved to their mission's time.
5. `auditAndFix`: the outline audit (below) and fixes for every confirmed contradiction, re-audited, at most four
   rounds.

**Phase B, the build** (`buildCampaign(project, bible)` in `build.ts`), mission by mission, in order:

1. `writeChecked`: `STORY.writeMission(bible, stateBefore, i)` is audited against the state the earlier missions left
   (`auditMission`); a mission whose writing contradicts canon is written again (up to three times, told what to
   avoid), and whatever still contradicts it is left out.
2. `missionBrief`: the written mission becomes a `MissionBrief` (place kind, spaces, condition, atmosphere, landmark,
   objective, creature ids of the tiers reached, fighting and exploring, documents with calendar dates, people with
   their lines, the ending and the transition). `generateMap(options + brief)` makes the map; `addGenerated` adds it
   with its notes, speakers, dialogues and ending.
3. `addStory`: what a brief cannot carry: the intro card (title, place and date), radio voices (a radio speaker and a
   dialogue started at the start, midway or late), people's choices (dialogue choices that set flags) and lines said
   only when an earlier choice's flag is on or off, scenes started by reading a document, the documents' kinds
   (journal, security log, letter…), extra objectives tied to the map, and other endings chosen by flags.
4. An episode per chapter (with an intro card), and one campaign (premise before, ending after).
5. The record (`Project.campaignPlans`): the bible, the maps built per mission, the episodes, the campaign and the
   findings. Building again with the same record replaces those maps instead of adding new ones.

Flags last for the whole game, so choices are remembered across maps and episodes; the campaign is otherwise linear.

## Continuity audits (`continuity.ts`)

Seven passes, returning findings classed as in the owner's spec: `contradiction`, `missing-explanation`,
`intentional-mystery`, `unreliable`, `minor`, `variation`.

- **timeline**: missions in order and not overlapping, travel possible in the gap, history before day 1, facts
  inside their missions, the outbreak never going back a stage;
- **character**: status changes in order, nobody back from the dead, nobody changed back without a cure, nobody
  appearing before being introduced or in a status where they cannot (dead people never speak, write or radio);
- **world**: places exist, never look better on a later visit (havens may be repaired), objects not used after they
  are destroyed;
- **narrative**: every mission has a purpose; facts not learned before they happen; mysteries answered after a clue;
  what the ending needs is revealed in time;
- **genre**: places, documents and enemies belong to the world; no names from other works (`names.ts`, and the
  originality check in the window);
- **contradiction** (knowledge gating): no document is dated after its mission, tells of a fact before it happened, or
  was written by someone who could not know it yet (unless the document is marked as a rumour, a lie or a mistake);
  no line mentions a future event's keywords;
- **campaign**: the whole campaign: three of a kind in a row, one mission type over a third of the campaign, titles
  or documents repeated word for word, chapters that reveal nothing and develop nobody, phrasing used too often.

## Regenerating

`regenerateMission(bible, i)` makes a new version of mission i (a new map code and new writing, optionally another
place: with `{ newPlace: true }`, as the window asks, it moves to another place of its region, or else to a
neighbour's place as a return visit; the first and last maps keep theirs) and leaves every other mission exactly as it was: mission i is made only from the seed, its index, its
version number and the missions before it, and keeps its time slot. Missions after it that come straight after it or
use its place are flagged for review (`outline[k].review`). `regenerateChapter` does the same for every mission of a
chapter that is not locked. Locked missions (`bible.locks`) never change. The owner's edits (`outline[i].edits`:
title, objective, intro, ending) win over the writer's text.

## Size and time

Measured in Node on this machine: planning and writing a 100-mission campaign takes well under a second
(`.agents/camp/samples/`); the bible of a 100-mission campaign is about 270 KB of JSON in the project. Building the
maps is the slow part (one generated map each); long campaigns can be built a chapter at a time from the window
(**Build chapter N only**), and the plan stays in the project to build the rest later.

## Tests

- `campaigngen/campaigngen.test.ts`: worlds for every genre and Random Everything (deterministic, valid place kinds,
  no forbidden names); a bridge for every genre pair; campaigns of 1, 3, 5, 10, 20, 50 and 100 missions across
  genres and hybrids with no confirmed contradiction, dead characters never returning and documents never dated
  after their mission, with both the stand-in writer and STORY's; regenerating mission 27 leaves 1 to 26
  byte-identical.
- `campaigngen/build.test.ts`: a 5-mission campaign built into a project (maps with intro, objectives and documents;
  an episode per chapter; one campaign), save and reopen keep the bible (STORY's `plan.craft` verbatim), old projects
  load unchanged, building a chapter again replaces its maps, broken records are dropped.
