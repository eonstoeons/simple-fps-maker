/** Help for the checkpoint calls (src/api/checkpointApi.ts), merged into HELP in help.ts. */
import type { HelpArg, HelpEntry } from './help';

const G = 'Maps and floors';
const MAP: HelpArg = { name: 'mapId', type: 'string', about: 'The map (from sfm.maps()).', default: 'the open map' };
const FINDING =
  "{ rule, severity: 'error' | 'warning', message, id?, n?, at?: { floor, x, y }, fix: 'move' | 'remove' | 'turn' | 'renumber' | null, suggestion? }";

export const CHECKPOINT_HELP: Record<string, HelpEntry> = {
  placeCheckpoints: {
    group: G,
    about:
      'Place checkpoints on a Campaign or Co-op map, between the start and the exit along the way through, by the same rules as the map generator (one undo step: "Place checkpoints for me").',
    args: [
      MAP,
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'The options.',
        fields: [
          {
            name: 'density',
            type: "'off' | 'few' | 'normal' | 'many'",
            about: 'How many: Normal is about 1 on a small map, 2-3 medium, 3-5 large, 5-7 huge.',
            default: "'normal'",
          },
        ],
      },
    ],
    returns:
      '{ mapId, placed: { id, n, floor, x, y, angle, reason }[], order: { id, n }[], target, skipped: string[], warnings: string[] } | null: the checkpoints added (reason: why there, such as "just past the red door"), every checkpoint\'s number after, how many were aimed for, places one was wanted but none could safely go, and warnings.',
    example: "const r = sfm.placeCheckpoints(undefined, { density: 'normal' }); console.log(r.placed.map((c) => `${c.n}: ${c.reason}`))",
    notes:
      'Checkpoints go after keys, locked doors, switches, one-way drops and lifts, before the boss, and every so often on long stretches; never in fights, ambush areas, doorways, hazards, water, lifts, side rooms, dead ends or secrets, a corridor less than two cells wide, the open space round the player start (what it sees within 16 cells with no door, wall or step down between), or next to the start or the exit. Each faces the way on. Checkpoints already on the map stay where they are and all are numbered in the order the player reaches them. Fails (null, not_here) on Deathmatch, Team and Horde maps.',
    fails: 'null',
  },
  checkCheckpoints: {
    group: G,
    about: "Check a map's checkpoints, in plain words (it changes nothing).",
    args: [MAP],
    returns: `{ mapId, ok, safe, checked, passed: string[], failed: ${FINDING}[], warnings: (same)[], suggestions: string[], numbering: { byPath, ok, why?, order: { id, n, was, place: 'main' | 'branch' | 'unreachable' | 'unused' }[], warnings: string[] } } | null: safe false when a checkpoint is unreachable or could leave a player unable to finish after dying; warnings are advice; numbering: the order by the player's path (n) against the numbers now (was), byPath false when the numbers were set by hand, ok false (why) when the map has no way through to number them by.`,
    example: 'const r = sfm.checkCheckpoints(); if (!r.ok) console.log([...r.failed, ...r.warnings].map((f) => f.message))',
    notes:
      'Rules: every checkpoint can be reached; the exit can still be reached after coming back to it (co-op: also later); numbers go up along the way to the exit; none can be reached before the progress it comes after (a key, a door, a switch, a story step); on the main way; not in a doorway, hazard, water, lift, fight, trap or crowded spot, a corridor less than two cells wide or the open space round the start, or next to the start or exit; facing the way on (not a wall, and not back the way the player came); not two in one room.',
    fails: 'null',
  },
  renumberCheckpoints: {
    group: G,
    about:
      'Number the checkpoints in the order the player reaches them (nothing moves; one undo step: "Renumber checkpoints by player progression"). A map whose numbers were set by hand goes back to path order.',
    args: [MAP],
    returns:
      '{ mapId, ok, changed, order: { id, n }[], notes: string[] } | null: how many numbers changed, the order after, and notes (side branches, unreachable checkpoints); ok false: the map has no way through to number them by (the note says why) and the numbers stay.',
    notes:
      "The editor does this by itself about half a second after any change that could alter the way through, on every Campaign and Co-op map (not on one whose numbers were set by hand). The rule: where the player first passes each checkpoint on the way from the start to the exit, keys, doors, switches, story steps, stairs and lifts included; one off the way is numbered where its branch leaves it; one that can't be reached goes last. Each map counts from 1.",
    example: 'sfm.renumberCheckpoints()',
    fails: 'null',
  },
  fixCheckpoints: {
    group: G,
    about: 'Fix checkpoint problems (one undo step: "Fix checkpoint problems"): turn, renumber, and when asked move or remove.',
    args: [
      MAP,
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'What it may do besides turning and renumbering.',
        fields: [
          { name: 'move', type: 'boolean', about: 'Move a checkpoint in a bad spot to the nearest safe one.', default: 'false' },
          { name: 'remove', type: 'boolean', about: 'Remove a checkpoint with no safe spot nearby (the rest are renumbered).', default: 'false' },
        ],
      },
    ],
    returns: '{ mapId, fixed: string[], left: string[], safe } | null: what was done, one sentence each, and what is left.',
    example: 'console.log(sfm.fixCheckpoints(undefined, { move: true }).fixed)',
    fails: 'null',
  },
};
