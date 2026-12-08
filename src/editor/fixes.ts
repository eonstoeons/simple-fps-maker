/**
 * One-click fixes for common problems (the Problems panel's "Fix it"). Each
 * fix is one undo step made with the same commands as the mouse, then shows
 * where it acted and says what it did.
 */
import { farthestSpot, startSpot, type Spot } from '../project/fixes';
import type { KeyColor, Level } from '../project/types';
import type { Problem } from '../project/validate';
import { commands } from './commands';
import { addStarterMarkers } from '../project/starters';
import { store } from './store';
import { REPAIRS } from '../project/playable/repair';
import { fixPlayProblem } from './playableFix';
import { fixSpawnProblem } from './spawnCheck';

/** The problem kinds that have a one-click fix, and what the fix does (the button's tooltip). */
const FIXES: Record<string, string> = {
  'no-start': 'Put a player start in the first room.',
  'no-exit': 'Put a level exit at the farthest spot the player can reach.',
  'locked-no-key': 'Put a key where the player gets to it before this door.',
  'door-frame': 'Remove this door. The floor stays.',
  // Map types and modes (spec 1 §9, modeChecks.ts).
  'horde-no-entries': 'Add 2 Horde entry markers, spread out far from the start.',
  'dm-no-starts': 'Add 4 Deathmatch starts, spread out around the map.',
  'dm-few-starts': 'Add Deathmatch starts up to 4, spread out around the map.',
  'team-starts-one-side': "Add 2 starts for the team that has none, on the other side of the map.",
  'campaign-no-exit': 'Put a level exit at the farthest spot the player can reach.',
  'episode-not-campaign': 'Make it a Campaign map (it stays in the episode).',
  // SPWN-ED: an unsafe spawn point (spawnCheck.ts): moved to the nearest safe spot its problem names.
  'spawn-unsafe': 'Move it to the nearest safe spot named here. One undo step: Ctrl+Z puts it back.',
  // STAIR: a step that breaks hand-built stairs, put back at the height its problem names (never by itself).
  'stairs-step': 'Put the step back at the height named here. One undo step: Ctrl+Z takes it back.',
};

/** What "Fix it" would do for this problem, or null when it has no fix. */
export function fixFor(p: Problem): string | null {
  // PROG: "can this map be finished" problems (id "play-<code>:…", src/project/playable).
  if (p.id.startsWith('play-')) return REPAIRS[p.id.slice(5).split(':')[0]] ?? null;
  return FIXES[p.id.split(':')[0]] ?? null;
}

/** " on Floor 2" when the map has more than one floor. */
function where(level: Level, spot: Spot): string {
  const floor = level.floors.find((f) => f.id === spot.floorId);
  return level.floors.length > 1 && floor ? ` on ${floor.name}` : '';
}

/** The key colour of the door a problem is about. */
function doorKey(level: Level, p: Problem): KeyColor | null {
  const floor = level.floors.find((f) => f.id === p.floorId);
  const c = floor && p.at ? floor.cells[p.at.y * floor.width + p.at.x] : null;
  return c && c.kind === 'floor' && c.door?.key ? c.door.key : null;
}

/**
 * Fix a problem of the open map: one undo step, a message saying what was
 * done, and the map shows the place. Returns that message, or null when it
 * could not be fixed (the message says why).
 */
export function fixProblem(p: Problem): string | null {
  const level = store.level;
  if (!level || p.levelId !== level.id) return null;
  if (p.id.startsWith('play-')) return fixPlayProblem(p);
  // SPWN-ED: one unsafe spawn point, moved to the safe spot its problem names (the click is the ask; one undo step, said in Activity).
  if (p.id.startsWith('spawn-unsafe:')) return fixSpawnProblem(p.id.slice('spawn-unsafe:'.length));
  const kind = p.id.split(':')[0];
  const fail = (why: string) => {
    store.log('info', why, true);
    return null;
  };
  let spot: Spot | null = null;
  let done: string;
  switch (kind) {
    case 'no-start': {
      spot = startSpot(level, store.floor?.id);
      if (!spot) return fail('There is no open floor with room to stand on. Draw a room first.');
      store.switchFloor(spot.floorId);
      if (!commands.playerStart({ x: spot.x, y: spot.y })) return fail('The player start could not be placed. Place it with the Player Start tool (P).');
      done = `Placed the player start in the first room, at ${spot.x}, ${spot.y}${where(level, spot)}.`;
      break;
    }
    case 'campaign-no-exit':
    case 'no-exit': {
      spot = farthestSpot(level);
      if (!spot) return fail('Place a player start first: the exit goes where the player can walk to.');
      store.switchFloor(spot.floorId);
      if (!commands.placeThing({ x: spot.x, y: spot.y }, 'exit')) return fail('The exit could not be placed. Place one with the Level Exit tool (under Player Start).');
      done = `Placed a level exit at ${spot.x}, ${spot.y}${where(level, spot)}, the farthest spot the player can reach.`;
      break;
    }
    case 'locked-no-key': {
      const key = doorKey(level, p);
      if (!key) return fail('That door does not need a key any more.');
      spot = farthestSpot(level);
      if (!spot) return fail('There is no free floor the player can reach before this door.');
      store.switchFloor(spot.floorId);
      if (!commands.placeThing({ x: spot.x, y: spot.y }, `key_${key}`)) return fail('The key could not be placed. Place one from the Objects tab.');
      done = `Placed a ${key} key at ${spot.x}, ${spot.y}${where(level, spot)}, where the player gets to it before the door.`;
      break;
    }
    case 'door-frame': {
      if (!p.floorId || !p.at) return null;
      spot = { floorId: p.floorId, ...p.at };
      store.switchFloor(spot.floorId);
      if (!commands.removeDoor(p.at)) return fail('That door is already gone.');
      done = `Removed the door at ${spot.x}, ${spot.y}${where(level, spot)}: it was not set in a wall.`;
      break;
    }
    case 'horde-no-entries':
    case 'dm-no-starts':
    case 'dm-few-starts':
    case 'team-starts-one-side': {
      const horde = kind === 'horde-no-entries';
      const team = kind === 'team-starts-one-side';
      const { level: next, added } = addStarterMarkers(level, horde ? 'horde' : 'arena', horde ? ['horde_spawn'] : team ? ['start_red', 'start_blue'] : ['start_dm']);
      const n = (horde ? added.horde_spawn : team ? (added.start_red ?? 0) + (added.start_blue ?? 0) : added.start_dm) ?? 0;
      if (!n) return fail('There is no free open floor for them. Draw a room first, or place them from the Multiplayer tab.');
      store.editLevel(horde ? 'Add Horde entries' : team ? 'Add team starts' : 'Add Deathmatch starts', () => next);
      done = horde
        ? `Added ${n} Horde entr${n === 1 ? 'y' : 'ies'}, spread out far from the start.`
        : team
          ? `Added ${n} ${added.start_red ? 'red' : 'blue'} team start${n === 1 ? '' : 's'} on the other side of the map.`
          : `Added ${n} Deathmatch start${n === 1 ? '' : 's'}, spread out around the map.`;
      store.log('success', `${done} Ctrl+Z undoes it.`, true);
      return done;
    }
    case 'stairs-step': {
      if (p.floorId) store.switchFloor(p.floorId);
      const said = commands.putStepBack(p.id);
      if (!said) return fail('That step is not out of place any more.');
      store.log('success', said, true);
      return said;
    }
    case 'episode-not-campaign': {
      if (!store.setMapTypes(level.id, { campaign: true })) return fail('It is a Campaign map already.');
      done = `"${level.name}" is a Campaign map now.`;
      store.log('success', `${done} Ctrl+Z undoes it.`, true);
      return done;
    }
    default:
      return null;
  }
  store.log('success', `${done} Ctrl+Z undoes it.`, true);
  const map = store.level ?? level;
  store.showProblem({
    id: 'fixed',
    levelId: map.id,
    floorId: spot.floorId,
    severity: 'info',
    message: done,
    at: { x: spot.x, y: spot.y },
    cells: [spot.y * map.width + spot.x],
  });
  return done;
}
