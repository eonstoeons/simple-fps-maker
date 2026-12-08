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
