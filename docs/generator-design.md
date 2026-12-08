# Map generator: design notes

Internal notes for `src/project/generator/`. They sum up what makes shooter levels feel hand-made, from well-known
single-player, multiplayer and arena levels of the last thirty years. Only the principles are used here. No layout,
name or look is copied. The generator makes original maps from these rules.

## 1. The strongest principles

1. **Plan the connections first.** Memorable levels are graphs before they are rooms. Areas loop back on each other,
   a shortcut opens onto a place already visited, and the player keeps meeting the same hub from new sides. "A
   sequence of boxes" is the commonest failure.
2. **Contrast.** Tight comes before open, dark before bright, low before high, quiet before loud. Every space is felt
   against the one before it.
3. **Every space has a job:** a fight, a reward, a view, a way through, or a landmark. Filler rooms are cut.
4. **Height changes how a space plays.** Ledges, balconies, sunken pits and stairs add sightlines, cover and danger.
   Height that is only looked at is wasted.
5. **See it before you reach it.** Windows, overlooks and lit doorways show the goal (the locked door, the exit, the
   key on a ledge) before the route to it is known.
6. **Landmarks and light lead the way.** Light falls where the player must go; each zone has one big piece to
   remember it by.
7. **Fights are built from space.** Where the enemies come from, where the player stands, cover, high ground and a way
   out decide the encounter more than enemy count does.
8. **Secrets reward attention.** A wall that looks slightly wrong, light behind a crack, an item seen but out of
   reach. They are never on the required route.

## 2. Campaign and co-op

- Pacing: quiet start, a small fight, exploring, a bigger fight, a breather, escalation, a climax near the exit
  (`RULES.pacing`).
- Keys split the map into zones. Each key sits in a dead end off its zone, and getting it sets something off.
- Weapons arrive just before the fights that need them. Ammunition comes from a budget worked out from the enemies'
  health, slightly short of generous. Small health pickups along the main route lead the way.
- Co-op: wider ways, no one-player bottlenecks, room to regroup, more of everything.

### Places (campaign and co-op)

Every campaign and co-op map is a map *of* somewhere (`places.ts`): a hospital, a mall, a monastery, a refinery, a
frontier mining town; about eight to twelve place kinds per theme. Without a mission brief the place comes from the
map code (or the **Place** choice). The place decides, before any room is built:

- **Its outline** (`plan.ts` `formPlots`): an L, T, U or H block, a comb of wings, a cross round a middle, rooms round a
  courtyard, one long run with side rooms, two blocks and a way between, stepped across the map, one solid block, or
  scattered buildings. A hospital is an H or a comb of wards, a ship one long run, a castle rooms round a courtyard.
- **Density**: rooms fill most of their plots (short passages, not long tubes), plots enclosed by the outline become
  a central courtyard or great hall (no hollow middle), the main route's ways are wider than side ways, and the theme's
  grammar (`GRAMMAR`) leans the design (vehicle-wide ways on military bases, more halls in industrial plants and hell).
  Outside towns and the wilds, about half the open ground is built on instead, and places get more loops than the
  plain generator, so fewer rooms are dead ends.
- **Its size**: the outline grows wings and fills corners until it uses as much of the grid as the size and complexity
  ask (a Large place is several times a Small one), and until the locked zones fit: places count plots, not areas, for
  keys, so Complex and Epic places have three keys. At least half a place's plots are buildings (two fifths in a town,
  a third in the wilds), so a village has houses and a research station has rooms.
- **The lie of the land**: open ground rolls twice as much as on a plain map and has more raised mounds, and the main
  route stretches between storeys more often, so a place is never one flat floor.
- **Room shapes**: few rooms stay plain rectangles: L and T cuts, chamfered corners on halls, stepped corners
  (the grid has no angled walls; chamfers stand in for them). Short passages run straight; only long ways bend.
- **What sits next to what**: the place's rooms by position (the front near the start, the core, small side rooms,
  the deep end where keys and the exit lie) and its own room jobs.
- **A name**: "Greywater: Overrun hospital" instead of a code, and the summary line names the place.

The walls come from their own random stream, made only from the choices that shape the place, so the weather, the
light, the difficulty, the weapons and the music never move a wall.

### Designed fights (campaign and co-op places)

The main route gets a rhythm of beats (quiet, skirmish, set piece, rest, climax; one of several rhythms per map). The
enemies (about what the density gives, never fewer than four in ten of the size's cap on Medium) are concentrated in
the skirmishes and set pieces instead of sprinkled two to a room; quiet and rest rooms hold nobody; rooms off the route
are either a guarded reward or quiet. Set pieces take an encounter that suits their room (open battle in a hall, attack
from above with a balcony, corridor pressure down a long room, a holdout, two waves, crossfire), and one already used
on the map is less likely. Hidden squads are set off by different things: entering the middle of the room, taking a
weapon or supply there, reading a note there, opening the door, or the key; in horror the lights drop as well. Each
weapon lies in the last quiet room before the set piece it is for. The first fight comes in the first two fifths of the
route, the climax takes at most a fifth of the enemies, and only the first key sets off its room's squad (the other key
rooms' squads come on the other cues). Each zone of three or more areas has a loop, and each locked zone has up to two
ways back to the zones before it.

### Notes and secrets (campaign and co-op places)

Notes are written for the map (`notes.ts`): logs, letters and notices about this place and its rooms, each with an
author, a role and a date in the theme's manner; one points at a real secret ("one stretch of wall in the pump room
does not match"), one warns of the first set piece from the quiet room before it. A secret's odd panel has light
spilling round it, and no room gets two secret closets. Made-up map names and the people's names in notes pass the
originality check (`src/project/originality` `checkName`); one that does not is made again from the next seed stream
(`seedFor`), so the same code still gives the same name.

### Not repeating (runs, endless, campaigns)

`signature.ts` makes a layout's signature (its footprint on an 8 × 8 grid over its outline, how hollow and how full,
loops, chains, dead ends, rooms on the rim, room links and sizes) and a likeness from 0 to 1. A run passes its last
six maps' signatures in `GenContext.avoid`; a variation at least `RULES.alike` (0.8) like one of them is passed over
for the next. Endless keeps the signatures of the maps it has made (`endless.ts`), so each map avoids the two before
it without making them again. Mission briefs (`brief.ts`, from the campaign planner) set the place, its condition (decay, light), the
mood (pacing, fog), the enemies allowed, documents (essential ones on the main route, optional ones off it or in
secrets), friendly people with their lines, the boss's name, the objective and the ending.

### Supplies by difficulty

The owner asked for supplies that follow the difficulty (`RULES.supplies`, `hordeSupplies`): `amount` is the share of
Medium's weapons, ammunition and health on the same map, `gap` the least distance in cells between two supply pickups.

| Difficulty | Campaign, co-op                     | Horde        | Enemies (campaign)                          |
| ---------- | ----------------------------------- | ------------ | ------------------------------------------- |
| Easy       | ×2.2, gap 4, a weapon at the start  | ×1.5, gap 3  | 60% of Medium's, no big hitters, no boss unless asked; gentle first fights |
| Medium     | ×1, gap 6                           | ×1, gap 4    | as before                                   |
| Hard       | ×0.7, gap 9                         | ×0.7, gap 7  | as before                                   |
| Insane     | ×0.5, gap 12                        | ×0.5, gap 10 | as before                                   |

Ammunition never drops below `ammoFloor` (0.65) of the enemies' health, so every map can be finished; the supplies
check and the scorer scale their ranges by the difficulty's share. Supplies that find no room keeping the gap go to the
first areas with room. Deathmatch and team maps are not touched (`suppliesFor` returns null for them; a test pins them).
The game itself: Easy enemies deal 30% of Medium's damage at 50% aggression; horde plays Easy between Easy and Medium
(`settingsForMode`), deathmatch and team keep the old Easy for their monsters.

### Theme weapons

With Weapons = Theme every pickup and the start weapons fit the theme (`weapons` in `themes.ts`: `classic`, library
`kinds`, `extra`, `not`, `ammo`, `start`). Ancient, fantasy and prehistoric: melee, bows, crossbows and thrown weapons
only; sci-fi: energy weapons that use cells; western: revolvers, lever guns and shotguns. When the theme's start weapons
differ from the game's, the map gets its own `Level.startWeapons` (with two pickups' worth of their ammunition); the
game uses them whenever the map starts fresh. Gaps in the library: the sci-fi laser pistols and rifles and the fantasy
magic staffs shoot the ammunition of the gun they are built on (bullets, rockets), so they are left out.

### Finishable by construction, and never handed out broken (owner spec Parts 5-7)

- **Layout** (`route`, also accepted as `layout: 'straightforward' | 'exploring' | 'complex'`): Straightforward is the
  default for maps, runs, story campaigns, packs and Endless. It has a spine as the way on, side branches at most two
  rooms off it, at most one key on Small and Medium maps (two on Large) next to the room where its door is first seen,
  the main rooms lit a little brighter, and no maze. Some exploring allows 2 or 3 keys. Complex ("Complex layouts with
  backtracking and more exploration") allows every key the complexity has.
- **Protected while placing** (`populate.ts`): keys and the exit go only on cells walkable from their room's way in
  past the props already standing. The 8 cells round every key, exit, switch, weapon and the start take no solid
  decoration later. No solid decoration reaches into a doorway, a secret door, a main-route lane, stairs or a lift. A
  secret door is never carved behind a prop. A shortcut that gets no switch (on its far side) is walled up, so it
  never bypasses a locked door.
- **Guidance** (Straightforward, `populate.ts` `signTheWay`): where the main route has a side way, a sign hangs on
  the wall beside the way on, its arrow pointing at it (the last before the exit says so), styled for the theme:
  boards in bases and towns, a scrawl in horror, zombie and wasteland ruins, carved stone in fantasy and ancient
  places, none in the wild; at most 2/3/4 on Small/Medium/Large. On a leg of the way on (to a key, its door or the
  exit) longer than three rooms the cap is lifted (DQA-28, owner spec Block 3: a longer way gets clear cues): every
  junction on it, on every way about as short as the shortest, gets a sign near its way out unless the way on is
  clearly the brightest, and no two rooms in a row go without one (one a room for that rule; in the wild a carved
  TRAIL stone). A Straightforward map with no brief gets an objective naming the goal ("Find the exit", or the keys
  first), its marker on the exit. Straightforward zones are bands of depth from the start, each crossed by a direct
  way on from the door it is entered by to the door it is left by, so the legs are about even and the last (to the
  exit, at the far end of the last band) is not the longest. The **Breadcrumbs** option (`breadcrumbs: true`)
  adds small health vials just inside each room on the way on and halfway along long corridors to them, placed last
  with no dice, so the rest of the map is the same with it or without.
- **The gate**: every variation goes through the strict playability check (`../playable/gate.ts`, PROG) on the final
  map, with its story. First the failure is repaired where it is (Part 6.2: PROG's targeted repairs from
  `../playable/repair.ts`, at most 6, such as a key moved to before its door, a switch put in, a blocking prop taken
  away; the result lists them in `repaired`) and the map checked again. A failure that stays counts like any other
  check failure: the next variation is tried, then simpler ones,
  then a safe fallback (complexity 1, straightforward, a plain line of areas) that carries the note "Simplified this
  map to ensure it is playable." When the gate proves a map, the old walk-only reach check cannot veto it, except for
  thing-unreachable.
- **Locks hold for a jumping player** (DQA-25): the gate walks, but the game jumps (ledges up to 4 steps, pits up to
  3 cells). So no window between zones is open to the sky (it always has a lintel 3 steps above its sill), ledges of 3
  or 4 steps inside a yard or cavern are evened out to a walkable step, and as a backstop every lock is checked with
  PROG's `jumpBypasses` (`../playable/bypass.ts`): one that a jump gets round fails the variation.
- **Quiet patches for checkpoints** (DQA-29, DQA-30, campaign and co-op, `populate.ts` `hushes`): as many as Normal's
  least for the size (Small 1, Medium 2, Large 3, Huge 5), the first in the room before a boss arena (out of the boss's
  40-cell sight), the rest spread along the way, quiet rooms first, one per main room (never the start, exit or boss
  room), 14 or more steps apart and 14 or more steps from the start and the exit. Each sits on the line the player
  walks through its room (way in to way on; in a key's room way in to the key, then the key to the way on), not cramped, with no doorway, water, hazard, lift or teleporter by it; nothing is put on
  its 3 by 3, no enemy stands within 6 cells or in sight within 8.5, and no holdout or room-wide trigger area covers it.
  Always, not only with checkpoints on: a map code gives the same map whatever the checkpoint choice.
- **Fail-closed delivery**: a map that is still not ok is never shown (the Generate window says it was held back), kept,
  added to a run (`generateRun` tries more codes first), played in Endless or Random map (more codes first, then a
  plain message), or added by `sfm.randomMap`.

## 3. Competitive multiplayer

- No dead ends. Everything loops, and the middle is reached by more than one route.
- Spawns are spread out, out of the main sightlines and away from the power items. Team bases are mirrored, so neither
  side has an advantage.
- Power items are exposed and fought over (high ground, the middle, a dangerous crossing), and never all in one
  defensible spot. Basic weapons sit near the spawns.
- Long and short sightlines are mixed, and three lanes are only one option among several.

## 4. Horde arenas

- A loop-heavy space with entries round the edge, far from each other and from the start.
- Defensible pockets, but every one has two ways out. Risky supplies sit in the open. Some high ground is optional.
- Arena types: ring, courtyard, compound of buildings, warehouse hall, underground chamber, several linked rooms.

## 5. Patterns to avoid

Long same-width corridors; every room a rectangle of the same size; doors at random; dead ends with nothing in them;
props scattered evenly; uniform light; enemies facing the doorway the player enters by; all supplies in one corner;
height that cannot be reached; secrets that hide required items.

## 6. How this shapes the generator

| Step       | File                                          | What it does                                                                                                                                                                                                                                  |
| ---------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan       | `plan.ts`                                     | Plots, a layout pattern (hub, ring, horseshoe, branching, grid, lanes, line with shortcuts), zones split by key doors, loops, gates, shortcuts, the main route. The graph is validated before anything is built.                              |
| Archetypes | `archetypes.ts`                               | Room jobs and encounter types as data tables.                                                                                                                                                                                                 |
| Build      | `geometry.ts`                                 | Rooms, outdoor ground, caverns, corridors with stairs and sills, shapes (pillars, daises, pits, cut corners, balconies), cover outdoors, water, windows, secrets.                                                                             |
| Fill       | `populate.ts`                                 | Mode rules, encounters on the pacing curve, weapon ladder, supplies budget, light pools, landmarks, scenes with notes.                                                                                                                        |
| Check      | `check.ts`, `score.ts`                        | Hard fails (the editor's own map checks plus reachability in key order, the mode's markers, supplies range, spawn safety, budget). A 0–10 "hand-made feel" score with plain-language diagnostics. Below the bar, the next variation is tried. |
| Tune       | `rules.ts`, `themes.ts`                       | Every weight and rule as a readable table.                                                                                                                                                                                                    |
| Use        | `project.ts`, `randomize.ts`, `../endless.ts` | Adding a map or a run to a project, the randomizer (chaos and locks), Endless runs. Scripts: `sfm.generator.*`, `sfm.generateMap`, `generateRun`, `randomMap` (src/api/generatorApi.ts).                                                      |

Engine limits: maps are built on one floor with height variety (raised and sunken areas, balconies, stairs), not as
stacked floors. There are no angled walls, so "angled" variety comes from cut corners and offsets.

Workflow for people and scripts: pick choices and preview (the Generate screen, or `sfm.generator.preview`), compare
several codes (`candidates`), read the plan before rooms are built (`plan`), draw the major layout yourself
(`sketch`: rows of letters) and let the generator fill in the rest. Not done yet: regenerating one zone while keeping
the rest, and adjusting encounters or adding secrets to a map already made.
