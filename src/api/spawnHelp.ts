/** Help for the spawn point calls (src/api/spawnApi.ts), merged into HELP in help.ts. */
import type { HelpArg, HelpEntry } from './help';

const G = 'Maps and floors';
const MAP: HelpArg = { name: 'mapId', type: 'string', about: 'The map (from sfm.maps()).', default: 'the open map' };
const SPAWN =
  "{ id, type, kind: 'start' | 'coop' | 'dm' | 'red' | 'blue' | 'checkpoint' | 'landing', label, floor, x, y, modes, ok, reasons: { code, text }[], why, safe: { floor, x, y, steps } | null }";

export const SPAWN_HELP: Record<string, HelpEntry> = {
  checkSpawns: {
    group: G,
    about:
      'Check every spawn point of a map with the game\'s own collision (the "Check spawn points" button): the player start, co-op, deathmatch and team starts, checkpoints and teleporter landing spots, in every mode the map is for. It changes nothing.',
    args: [MAP],
    returns: `{ mapId, ok, checked, unsafe, ms, spawns: ${SPAWN}[] } | null: every spawn point, each with ok, the reasons it is unsafe in plain words (code: wall, ceiling, no_floor, pit, door, doorway, window, prop, enemy, player, hazard, deep_water, lift, stuck, cut_off, outside), and for an unsafe one the nearest safe spot (null: none near).`,
    example: 'const r = sfm.checkSpawns(); for (const s of r.spawns.filter((s) => !s.ok)) console.log(s.why, s.safe)',
    notes:
      "A spawn point is safe when the player's whole body fits there (the game's player size, every wall, ceiling, closed door and solid object), there is solid floor under it that does not hurt, and a real step away from it is possible. Enemies count for the starts players are on as the map begins. The same check runs on every generated map, and the Problems panel lists unsafe ones (id 'spawn-unsafe:<thing id>').",
    fails: 'null',
  },
  fixSpawns: {
    group: G,
    about:
      'Move each unsafe spawn point of a map to its nearest safe spot (the "Fix spawn points" button), as one undo step ("Fix spawn points"). Every move is said in Activity and on screen.',
    args: [
      MAP,
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'The options.',
        fields: [{ name: 'only', type: 'string[]', about: 'Only these spawn points (thing ids from sfm.checkSpawns()).', optional: true }],
      },
    ],
    returns:
      '{ mapId, moved: { id, label, kind, from: { floor, x, y }, to: { floor, x, y }, steps, why }[], left: (as checkSpawns)[], said } | null: what moved where and why, and what is still unsafe (to be moved by hand). Null when nothing could be moved to a safe spot.',
    example: 'const r = sfm.fixSpawns(); console.log(r.moved.map((m) => `${m.label}: ${m.to.x}, ${m.to.y}`))',
    notes:
      'The nearest safe spot is found by walking over open floor from the spawn point: never through a wall, a door or a window, never into a secret area or onto a floor that hurts, and a team start stays nearer its own side. A move that would not make it safe is not made. sfm.undoSpawnFix() or sfm.undo() puts them back.',
    fails: 'null',
  },
  undoSpawnFix: {
    group: G,
    about: 'Take the last spawn fix back (the "Undo spawn fix" button), when it is the last change.',
    args: [],
    returns: 'string | null: what it said; null when the last change was not a spawn fix.',
    example: 'sfm.fixSpawns(); sfm.undoSpawnFix()',
    fails: 'null',
  },
};
