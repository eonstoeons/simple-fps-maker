/**
 * One-click fixes for common problems (the Problems panel's "Fix it"). Each
 * fix is one undo step made with the same commands as the mouse, then shows
 * where it acted and says what it did.
 */
import { farthestSpot, startSpot, type Spot } from '../project/fixes';
import type { KeyColor, Level } from '../project/types';
import type { Problem } from '../project/validate';
import { commands } from './commands';
import { store } from './store';

/** The problem kinds that have a one-click fix, and what the fix does (the button's tooltip). */
const FIXES: Record<string, string> = {
  'no-start': 'Put a player start in the first room.',
  'no-exit': 'Put a level exit at the farthest spot the player can reach.',
  'locked-no-key': 'Put a key where the player gets to it before this door.',
  'door-frame': 'Remove this door. The floor stays.',
};

/** What "Fix it" would do for this problem, or null when it has no fix. */
export function fixFor(p: Problem): string | null {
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
