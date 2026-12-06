/**
 * Two rooms joined by a corridor with a red key door, a zombie and an exit.
 *
 *   npm run sfm -- run tools/examples/two-rooms.js --out "Two Rooms.sfm" --check --play
 *
 * tools/sfm.mjs runs this inside one sfm.batch, so the whole map is one undo
 * step. sfm.help() lists every call; sfm.help('createRoom') shows one in full.
 */
export default async (sfm) => {
  // The first room (inside x 3…10, y 3…8) with the start and the red key.
  sfm.createRoom(2, 2, 10, 8, { wall: 'wall_brick', floor: 'floor_wood' });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(9, 7, 'key_red');

  // The second room (inside x 19…26, y 3…10), taller, with a zombie and the exit.
  sfm.createRoom(18, 2, 10, 10, { wall: 'wall_concrete', roomHeight: 16 });
  sfm.placeThing(24, 4, 'enemy_zombie', { angle: 180 });
  sfm.placeThing(25, 9, 'exit');

  // A corridor between them, and a door in it that needs the red key.
  sfm.connect({ x: 11, y: 5 }, { x: 18, y: 5 });
  sfm.placeDoor(14, 5, { key: 'red' });

  // A wrong call does not stop the script: it answers false and says why.
  if (!sfm.placeDoor(40, 40)) console.log(`(as expected) ${sfm.lastError().message}`);

  return sfm.problems().length;
};
