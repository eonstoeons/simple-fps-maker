/**
 * Cached map checks. Maps are immutable, so results are cached per map
 * object and only recomputed after an edit. The story checks also depend on
 * the project's story library (documents, dialogues…), so they are cached per
 * map and story; they are quick, as they never walk the map.
 */
import { textureExists } from '../assets/builtin';
import type { Story } from '../project/story';
import type { Level, Project } from '../project/types';
import { validateGame, validateLevel, validateStory, type Problem, type Severity } from '../project/validate';
import { modeProblems } from '../project/modeChecks';
import { mapTypesOf } from '../project/mapTypes';
import { keepBeside, playableCheck } from '../project/playable/problems';
// SPWN-ED: unsafe spawn points (spawnCheck.ts, on the shared spawn validator).
import { spawnProblems } from './spawnCheck';
// The store imports this file too; the store is only read inside functions, never while the files load.
import { store } from './store';

interface Entry {
  problems: Problem[];
  /** Cells to hatch, per floor id (warnings and errors only). */
  cells: Map<string, Uint8Array>;
}

/** The map check, and the doors the story's dialogues open that it counted (it runs again when they change). */
let cache = new WeakMap<Level, { doors: string; problems: Problem[] }>();
const dialogueDoorKeys = new WeakMap<Story, string>();

/** The doors the project's dialogue lines open, and the dialogues they start (which counts), as a key. */
function dialogueDoors(story: Story | undefined): string {
  if (!story) return '';
  let key = dialogueDoorKeys.get(story);
  if (key === undefined) {
    const doors: string[] = [];
    for (const d of story.dialogues)
      for (const l of d.lines)
        for (const a of [...l.actions, ...l.choices.flatMap((c) => c.actions ?? [])])
          if (a.do === 'door' && a.open) doors.push(`${d.id}>${a.floor}:${a.x}:${a.y}`);
          else if (a.do === 'dialogue') doors.push(`${d.id}>${a.id}`);
          // FXC-4 (STY-41): a key a line or answer gives opens its doors too, so the check runs again when one is written.
          else if (a.do === 'give') doors.push(`${d.id}>give:${a.item}`);
    dialogueDoorKeys.set(story, (key = doors.sort().join('|')));
  }
  return key;
}
/** Everything for one map, with the map-check result and the story, episodes, campaigns and map ids it was made from. */
const full = new WeakMap<Level, { base: Problem[]; story: Story | undefined; game: readonly unknown[]; entry: Entry }>();

/** The maps' ids, as a key (the whole-game checks only look at which maps there are). */
const mapIdKeys = new WeakMap<readonly Level[], string>();
function mapIds(levels: readonly Level[]): string {
  let key = mapIdKeys.get(levels);
  if (key === undefined) mapIdKeys.set(levels, (key = levels.map((l) => l.id).join('|')));
  return key;
}

/** PROG: can the map be finished (the deep check), per map, story and jump setting. */
const playCache = new WeakMap<Level, { story: Story | undefined; jump: boolean; taken: Problem[]; problems: Problem[]; finishable: boolean | null }>();
function playProblems(level: Level, story: Story | undefined, jump: boolean, taken: Problem[]): { problems: Problem[]; finishable: boolean | null } {
  const hit = playCache.get(level);
  if (hit && hit.story === story && hit.jump === jump && hit.taken === taken) return hit;
  const { problems, finishable } = playableCheck(level, story, taken, jump);
  playCache.set(level, { story, jump, taken, problems, finishable });
  return { problems, finishable };
}

/** Forget every cached result (the project's own textures changed). */
export function resetProblems(): void {
  cache = new WeakMap();
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/** The story library of the project this map belongs to (the open one), if any. */
function storyOf(level: Level): Story | undefined {
  const p = store.getState().project;
  return p && p.levels.includes(level) ? p.story : undefined;
}

function compute(level: Level): Entry {
  const story = storyOf(level);
  const doors = dialogueDoors(story);
  let checked = cache.get(level);
  if (!checked || checked.doors !== doors) cache.set(level, (checked = { doors, problems: validateLevel(level, textureExists, story) }));
  const base = checked.problems;
  const p = store.getState().project;
  const project = p && p.levels.includes(level) ? p : null;
  // The game's checks read every map's and the story's "go to" actions too (an episode no "go to" leads into).
  const game = project
    ? [
        project.episodes,
        project.campaigns,
        mapIds(project.levels),
        project.levels,
        project.story,
        project.settings.export.play,
        project.settings.export.presets,
        // Map types and modes (modeChecks.ts).
        project.settings.multiplayer,
        project.settings.startLevelId,
      ]
    : [];
  const hit = full.get(level);
  if (hit && hit.base === base && hit.story === story && hit.game.length === game.length && hit.game.every((x, i) => x === game[i])) return hit.entry;
  const modes = project ? modeProblems(level, project) : [];
  // A Campaign map's missing exit is said once (as the campaign's problem, when a map comes after it).
  // A map only for Horde or Deathmatch/Team has no exit to reach (rounds end on waves, time or score).
  const types = mapTypesOf(level);
  const noExitSaid = modes.some((m) => m.id === 'campaign-no-exit') || (!types.campaign && !types.coop);
  const said = noExitSaid ? base.filter((m) => m.id !== 'no-exit') : base;
  const deep = playProblems(level, story, !!project?.settings.allowJump, base);
  const play = deep.problems;
  // DQA-13/14: the walk-only "no way to the exit" is not said when the deep check proves the map can be finished (a
  // jump, a key a person gives, a story event); where it says the map cannot be finished, its error is said, not a lesser one.
  const shown = keepBeside(said, deep);
  // SPWN-ED: every spawn point checked with the game's own collision (a place already named above is not named again).
  const spawns = spawnProblems(level, [...shown, ...play]);
  const problems = [...shown, ...play, ...spawns, ...validateStory(level, story), ...(project ? validateGame(level, project) : []), ...modes].sort(
    (a, b) => ORDER[a.severity] - ORDER[b.severity],
  );
  const cells = new Map<string, Uint8Array>();
  for (const p of problems) {
    if (p.severity === 'info' || !p.cells || !p.floorId) continue;
    let set = cells.get(p.floorId);
    if (!set) cells.set(p.floorId, (set = new Uint8Array(level.width * level.height)));
    for (const i of p.cells) set[i] = 1;
  }
  const entry: Entry = { problems, cells };
  full.set(level, { base, story, game, entry });
  return entry;
}

export function levelProblems(level: Level): Problem[] {
  return compute(level).problems;
}

const NONE = new Uint8Array(0);

/** Cells of one floor to hatch on the map (warnings and errors only). */
export function problemCells(level: Level, floorId: string): Uint8Array {
  return compute(level).cells.get(floorId) ?? NONE;
}

export function projectProblems(project: Project): Problem[] {
  return project.levels.flatMap((l) => levelProblems(l));
}
