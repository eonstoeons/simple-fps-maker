/**
 * PROG: the playability check as the map checker's problems (validate.ts adds them to its own): what the other checks
 * can't see (a key behind its own door, a switch on the far side of its door, a pit with no way out, a story event
 * that shuts the way, solid objects in the way, a difficulty that leaves a key out), each said once: a place another
 * check already names is not named again.
 */
import type { Story } from '../story';
import type { Level } from '../types';
import { checkPlayable, type Finding } from './index';
import { modesOf } from './project';

/** The shape of validate.ts's Problem (kept here so this file does not import validate.ts). */
export interface PlayProblem {
  id: string;
  levelId: string;
  floorId?: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  hint?: string;
  at?: { x: number; y: number };
  cells?: number[];
}

/** Codes the map checker already says in its own words. */
const SAID = new Set(['no-start', 'start-blocked', 'no-exit', 'exit-unreachable', 'switch-does-nothing']);

const HINTS: Record<string, string> = {
  'key-behind-own-door': 'Move the key to somewhere the player gets to before this door ("Check and fix map" can do it).',
  'key-behind-locked-door': "Move the key to before the locked door, or give the player that door's key first.",
  'key-unreachable': 'Move the key to somewhere the player can walk to.',
  'key-hidden': 'Turn off Hidden on the key, or have a story event show it.',
  'key-in-wall': 'Move the key onto open floor.',
  'door-no-key': 'Place a key of that colour before the door, or take the lock off the door.',
  'door-locked': "Give the player a way to get this door's key before they need it.",
  'door-never-opens': 'Place a switch or button (Objects) and link it to this door, or untick "Opens only with a switch".',
  'switch-behind-door': 'Move the switch to the side of the door the player comes from.',
  'switch-unreachable': 'Move the switch to somewhere the player can walk to.',
  'switch-in-wall': 'Put the switch on a wall beside open floor.',
  'door-cannot-open': 'Check which side the player comes from, and how this door opens.',
  'blocked-by-object': 'Move the object aside or untick "Solid" on it.',
  'ledge-too-high': 'Add steps (2 height steps at most each) or a lift.',
  'gap-too-low': 'Raise the ceiling: the player needs 6 height steps of room.',
  'no-way': 'Join this part of the map to the rest (a corridor, a door, stairs or a teleporter).',
  trap: 'Give the player a way back out: stairs, a lift or a teleporter.',
  'start-cut-off': 'Move this start to where it joins the rest of the map.',
  'objective-impossible': 'Change the objective, or put back what it is about.',
  'too-complex': 'Play the map through to check it, or use fewer switches and story events that change the way.',
  'door-to-nowhere': 'Put something worth finding in the room, or take the door away.',
  'item-unreachable': 'Move it to where the player can get it, or move what is in the way.',
  'spawn-blocked': 'Move it onto open floor.',
  'entry-blocked': 'Move it onto open floor.',
  'entry-cut-off': 'Move it to where it leads into the play area.',
  'needs-secret': 'Make it an ordinary door (untick "Secret"), or give the player another way on ("Check and fix map" can do it).',
  'hazard-path': 'Give the player a way round it, or keep the stretch short (and put health or a suit before it).',
  'team-unfair': 'Make the two sides alike (Mirror map), or move the item to the middle.',
};

/** Findings as map-checker problems. `taken`: the problems already found (their places are not named again); `jump`: the game lets the player jump. */
export function playableProblems(
  level: Level,
  story: Story | undefined,
  taken: readonly { floorId?: string; at?: { x: number; y: number } }[],
  jump = false,
): PlayProblem[] {
  return playableCheck(level, story, taken, jump).problems;
}

/**
 * The map check's walk-only reach problems (validate.ts): they do not count jumps, keys people give or story events,
 * so they are not said when the deep check, with the same story and jump setting, proves the map can be finished
 * (DQA-13; the generator does the same with its strict gate, generator/index.ts).
 */
export const WALK_ONLY_REACH: ReadonlySet<string> = new Set(['exit-unreachable']);

/** playableProblems, and whether the deep check proved the map can be finished (null: it did not run on this map). */
export function playableCheck(
  level: Level,
  story: Story | undefined,
  taken: readonly { floorId?: string; at?: { x: number; y: number }; severity?: string }[],
  jump = false,
): { problems: PlayProblem[]; finishable: boolean | null } {
  // Campaign and co-op maps (Deathmatch, Team and Horde maps have their own checks, modeChecks.ts).
  const mode = modesOf(level).find((m) => m === 'campaign' || m === 'coop');
  if (!mode) return { problems: [], finishable: null };
  let r;
  try {
    r = checkPlayable(level, { mode, story, jump });
  } catch {
    // Never silent: say the deep check did not run (the other checks still did).
    return {
      problems: [
        {
          id: 'play-error',
          levelId: level.id,
          severity: 'info',
          message: "The check for whether this map can be finished couldn't run on it. Play it through to be sure.",
        },
      ],
      finishable: null,
    };
  }
  const where = (p: { floorId?: string; at?: { x: number; y: number } }) => `${p.floorId ?? ''}:${p.at!.x}:${p.at!.y}`;
  const placed = new Set(taken.filter((p) => p.at).map(where));
  // DQA-13/14: a failure (the map cannot be finished) is left out only where an error is already said: a warning or a
  // note at the same place must not hide it (keepBeside leaves the lesser one out instead).
  const failed = new Set(taken.filter((p) => p.at && (p.severity === undefined || p.severity === 'error')).map(where));
  const out: PlayProblem[] = [];
  const add = (f: Finding, severity: PlayProblem['severity']) => {
    if (SAID.has(f.code)) return;
    const floor = f.at ? level.floors[f.at.floor] : undefined;
    if (f.at && (severity === 'error' ? failed : placed).has(`${floor?.id ?? ''}:${f.at.x}:${f.at.y}`)) return;
    const cells = floor
      ? [f.at!, ...(f.cells ?? [])]
          .filter((w) => w.floor === f.at!.floor && w.x >= 0 && w.y >= 0 && w.x < floor.width && w.y < floor.height)
          .map((w) => w.y * floor.width + w.x)
      : undefined;
    out.push({
      id: `play-${f.code}:${floor?.id ?? ''}:${f.at?.x ?? ''}:${f.at?.y ?? ''}`,
      levelId: level.id,
      ...(floor ? { floorId: floor.id, at: { x: f.at!.x, y: f.at!.y }, cells: [...new Set(cells)] } : {}),
      severity,
      message: f.message,
      ...(HINTS[f.code] ? { hint: HINTS[f.code] } : {}),
    });
  };
  for (const f of r.failures) add(f, 'error');
  // One thing said per place: advice where a failure already is (the same key, door or switch) is left out.
  for (const p of out) if (p.at) placed.add(`${p.floorId ?? ''}:${p.at.x}:${p.at.y}`);
  // "Too many switches and story steps to be sure" is a note on a hand-made map: the author plays it to check.
  for (const f of r.warnings) add(f, f.code === 'too-complex' ? 'info' : 'warning');
  return { problems: out, finishable: r.ok };
}

/**
 * The map check's problems the editor shows beside the deep check's (DQA-13): the walk-only "no way to the exit" goes
 * when the deep check proves the map can be finished. Everything else stays, also a warning at the place of a deep
 * error (DQA-14: the error says how serious it is; the warning keeps its one-click Fix, as "Place a red key").
 */
export function keepBeside<P extends { id: string; severity: string; floorId?: string; at?: { x: number; y: number } }>(
  said: readonly P[],
  deep: { problems: readonly PlayProblem[]; finishable: boolean | null },
): P[] {
  return said.filter((p) => !(deep.finishable === true && WALK_ONLY_REACH.has(p.id.split(':')[0])));
}
