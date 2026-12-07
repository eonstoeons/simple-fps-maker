/**
 * Regression environment 1: a small house (rooms, walls, doors, windows and furniture).
 * Deterministic: built only with window.sfm calls, no randomness. Rebuild it on its own with
 *   npm run sfm -- run tests/e2e/envs/small-house.mjs --check --play
 * tests/e2e/regression-envs.spec.ts builds it, checks it, saves and reopens it, and walks it.
 *
 * Layout (cells, walls included): a front yard open to the sky (y 2..8); the living room, kitchen and
 * study under it (y 8..17), with windows onto the yard; a hall (y 17..21); two bedrooms and a bathroom
 * (y 21..29). Every room opens onto the hall through a door. The living room ceiling is high, the
 * bathroom's low, and the study floor is raised two steps, with a step up from the hall.
 */
export default async (sfm) => {
  const brick = { wall: 'wall_brick', ceiling: 'ceil_plaster' };
  sfm.createRoom(2, 2, 30, 7, { wall: 'wall_fence_wood', floor: 'floor_grass', ceiling: 'sky' });
  sfm.createRoom(2, 8, 12, 10, { ...brick, floor: 'floor_wood', roomHeight: 11 });
  sfm.createRoom(13, 8, 10, 10, { ...brick, floor: 'floor_tile' });
  sfm.createRoom(22, 8, 10, 10, { ...brick, floor: 'floor_carpet', floorHeight: 2 });
  sfm.createRoom(2, 17, 30, 5, { ...brick, floor: 'floor_laminate' });
  sfm.createRoom(2, 21, 12, 9, { ...brick, floor: 'floor_carpet_blue' });
  sfm.createRoom(13, 21, 10, 9, { ...brick, floor: 'floor_wood_light' });
  sfm.createRoom(22, 21, 10, 9, { wall: 'wall_ceramic', floor: 'floor_tile_grey', ceiling: 'ceil_tiles', roomHeight: 7 });

  // The front door, and the doors onto the hall.
  sfm.placeDoor(8, 8, { texture: 'door_wood' });
  for (const x of [7, 17, 26]) sfm.placeDoor(x, 17, { texture: 'door_apartment' });
  for (const x of [7, 17]) sfm.placeDoor(x, 21, { texture: 'door_apartment' });
  sfm.placeDoor(26, 21, { texture: 'door_bathroom' });
  // The study's door is two steps up: the hall cell in front of it is a step.
  sfm.select([{ x: 26, y: 18 }]);
  sfm.setHeights({ floorHeight: 1 });
  // Windows onto the yard, and one between the kitchen and the living room.
  for (const x of [4, 11, 15, 20, 25, 29]) sfm.placeWindow(x, 8, 'large');
  sfm.placeWindow(13, 12, 'small');

  // Furniture: floor things stand on the floor, wall things hang on a wall.
  const deco = (x, y, art, angle) => sfm.placeThing(x, y, 'decoration', { props: { art }, ...(angle === undefined ? {} : { angle }) });
  deco(4, 14, 'sofa');
  deco(5, 12, 'coffee_table');
  deco(3, 10, 'painting', 180);
  deco(16, 10, 'sink_kitchen');
  deco(19, 13, 'dining_table');
  deco(19, 14, 'chair_wood');
  deco(24, 10, 'desk_wood');
  deco(28, 12, 'clock_wall', 0);
  deco(4, 25, 'bed_double');
  deco(16, 26, 'bed_single');
  deco(28, 27, 'toilet');
  deco(24, 23, 'sink_kitchen');

  sfm.placePlayerStart(8, 5, 90);
  sfm.placeThing(10, 19, 'pickup_health');
  sfm.placeThing(20, 15, 'weapon_shotgun');
  sfm.placeThing(18, 25, 'enemy_zombie');
  sfm.placeThing(10, 27, 'exit');
};
