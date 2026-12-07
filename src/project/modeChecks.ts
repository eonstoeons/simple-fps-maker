/**
 * The checker's rules for map types and game modes (spec 1 §9). Per map: a Horde map with no entries, a Deathmatch
 * or Team map with missing or too few starts (or starts for one team only), a Campaign map with no exit that is not
 * the last, a map marked for nothing, a map in an episode that is not a Campaign map. Game-wide (shown on the start
 * map): a mode that is on with no map for it (once the game has a Horde or Arena map), a campaign with no episodes,
 * an episode with no maps.
 * Multiplayer types only count while multiplayer and that mode are on (turned off, they are kept, not checked).
 */
import { makePlan, parseTarget } from './campaign';
import { MAP_TYPE_NAMES, mapTypesOf, modeOffered, typesChosen } from './mapTypes';
import { MATCH_MODES, MODE_NAMES } from './multiplayer';
import { isSwitch } from './things';
import type { Level, Project, ThingType } from './types';
import type { Problem } from './validate';

/** Deathmatch starts a map should have (the game makes up the rest, bunched together). */
export const DM_STARTS_WANTED = 4;
export const HORDE_ENTRIES_WANTED = 2;

const count = (level: Level, type: ThingType) => level.floors.reduce((n, f) => n + f.things.filter((t) => t.type === type).length, 0);

const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The map the game-wide problems are shown on: the start map (else the first). */
export function gameProblemMap(project: Pick<Project, 'levels' | 'settings'>): string | null {
  return project.levels.find((l) => l.id === project.settings.startLevelId)?.id ?? project.levels[0]?.id ?? null;
}

export function modeProblems(level: Level, project: Project): Problem[] {
  const out: Problem[] = [];
  const add = (p: Omit<Problem, 'levelId'>) => out.push({ ...p, levelId: level.id });
  const types = mapTypesOf(level);
  const on = (m: (typeof MATCH_MODES)[number]) => types[m] && modeOffered(project, m);

  if (on('horde') && count(level, 'horde_spawn') === 0)
    add({
      id: 'horde-no-entries',
      severity: 'warning',
      message: 'This is a Horde map, but it has no Horde entry markers: the waves come in wherever enemies were placed, or anywhere.',
      hint: 'Place Horde entry markers (Multiplayer tab) where the waves should come in, or let Fix it add two far from the start.',
    });

  const versus = on('deathmatch') || on('team');
  if (versus) {
    const dm = count(level, 'start_dm');
    const red = count(level, 'start_red');
    const blue = count(level, 'start_blue');
    const teamOnly = on('team') && !on('deathmatch');
    if (dm === 0 && (!teamOnly || red + blue === 0))
      add({
        id: 'dm-no-starts',
        severity: 'warning',
        message: `This is ${teamOnly ? 'a Team' : 'a Deathmatch'} map, but it has no Deathmatch starts: players start bunched up around the player start.`,
        hint: `Place Deathmatch start markers (Multiplayer tab) around the map, or let Fix it add ${DM_STARTS_WANTED} spread out.`,
      });
    else if (dm > 0 && dm < DM_STARTS_WANTED && on('deathmatch'))
      add({
        id: 'dm-few-starts',
        severity: 'info',
        message: `This Deathmatch map has ${dm} Deathmatch start${dm === 1 ? '' : 's'}: with fewer than ${DM_STARTS_WANTED}, players often start next to each other.`,
        hint: `Place more Deathmatch start markers, or let Fix it add them up to ${DM_STARTS_WANTED}.`,
      });
    if (on('team') && (red > 0) !== (blue > 0))
      add({
        id: 'team-starts-one-side',
        severity: 'warning',
        message: `This Team map has ${red ? 'Red' : 'Blue'} team starts but no ${red ? 'Blue' : 'Red'} team starts: the ${red ? 'Blue' : 'Red'} team starts at the ${red ? 'Red' : 'Blue'} team's.`,
        hint: `Place ${red ? 'Blue' : 'Red'} team start markers (Multiplayer tab) on the other side of the map, or let Fix it add two.`,
      });
  }

  // A Campaign map with no exit, before the last map of the campaign: players cannot go on.
  if (types.campaign) {
    // In the order the game plays them (what the game plays: Game settings → Export).
    const order = makePlan(project, parseTarget(project.settings.export.play)).episodes.flatMap((e) => e.levels);
    const i = order.lastIndexOf(level.id);
    const exits = level.floors.some((f) => f.things.some((t) => t.type === 'exit' || (isSwitch(t.type) && t.props.exit === true)));
    const storyEnds = (level.story?.events ?? []).some((e) => e.actions.some((a) => a.do === 'end' || a.do === 'goto'));
    const next = project.levels.find((l) => l.id === order[i + 1]);
    if (i >= 0 && next && !exits && !storyEnds)
      add({
        id: 'campaign-no-exit',
        severity: 'warning',
        message: `"${level.name}" is a Campaign map with no exit, and it is not the last map: players cannot go on to "${next.name}".`,
        hint: 'Put a Level Exit with its tool (under Player Start), or make a switch or a story event end the map.',
      });
  }

  // Marked for nothing: no title screen entry plays it.
  if (typesChosen(level) && !Object.values(types).some(Boolean))
    add({
      id: 'map-no-types',
      severity: 'warning',
      message: `"${level.name}" is not marked for any mode, so players never get to it.`,
      hint: 'Tick what it is for under "This map is for" (Map properties).',
    });

  // In an episode but not a Campaign map (an older project, or a map whose Campaign tick was taken off).
  if (!types.campaign)
    for (const e of project.episodes)
      if (e.levels.includes(level.id))
        add({
          id: `episode-not-campaign:${e.id}`,
          severity: 'warning',
          message: `"${level.name}" is in the episode "${e.name}" but is not a Campaign map, so the campaign skips it.`,
          hint: 'Let Fix it make it a Campaign map, or take it out of the episode (Maps panel).',
        });

  if (level.id === gameProblemMap(project)) out.push(...gameProblems(project, level.id));
  return out;
}

/** The game-wide problems (shown on the start map). */
function gameProblems(project: Project, levelId: string): Problem[] {
  const out: Problem[] = [];
  // Only once the game has a Horde or Arena map (a new project's modes are all on with just its first map: no note then).
  const building = project.levels.some((l) => mapTypesOf(l).horde || mapTypesOf(l).deathmatch || mapTypesOf(l).team);
  if (project.settings.multiplayer.enabled && building) {
    const empty = MATCH_MODES.filter((m) => modeOffered(project, m) && !project.levels.some((l) => mapTypesOf(l)[m]));
    if (empty.length)
      out.push({
        id: 'mode-no-maps',
        levelId,
        severity: 'info',
        message: `${andList(empty.map((m) => MODE_NAMES[m]))} ${empty.length === 1 ? 'is' : 'are'} on, but no map is marked for ${empty.length === 1 ? 'it' : 'them'}, so the title screen leaves ${empty.length === 1 ? 'it' : 'them'} out.`,
        hint: `Make a map for ${empty.length === 1 ? 'it' : 'them'} (Maps panel: New map in a section), tick it under "This map is for", or turn ${empty.length === 1 ? 'it' : 'them'} off (Game settings → Multiplayer).`,
      });
  }
  if (!project.levels.some((l) => mapTypesOf(l).campaign) && !MATCH_MODES.some((m) => modeOffered(project, m) && project.levels.some((l) => mapTypesOf(l)[m])))
    out.push({
      id: 'nothing-to-play',
      levelId,
      severity: 'warning',
      message: `No map is marked for anything the title screen offers: there is nothing to play. Tick ${MAP_TYPE_NAMES.campaign} on a map, or turn multiplayer on.`,
    });
  for (const c of project.campaigns)
    if (!c.episodes.some((id) => project.episodes.some((e) => e.id === id)))
      out.push({
        id: `campaign-no-episodes:${c.id}`,
        levelId,
        severity: 'warning',
        message: `The campaign "${c.name}" has no episodes, so it has nothing to play.`,
        hint: 'Add an episode to it (Maps panel, Campaign section: New episode), or delete the campaign.',
      });
  for (const e of project.episodes)
    if (!e.levels.some((id) => project.levels.some((l) => l.id === id)))
      out.push({
        id: `episode-no-maps:${e.id}`,
        levelId,
        severity: 'warning',
        message: `The episode "${e.name}" has no maps.`,
        hint: 'Add Campaign maps to it (Maps panel: "Add a map" under the episode), or delete it.',
      });
  return out;
}
