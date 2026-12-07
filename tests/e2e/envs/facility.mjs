/**
 * Regression environment 2: a multi-floor facility (stairs, landings, openings, elevations and collision).
 * Deterministic: only window.sfm calls. Rebuild it on its own with
 *   npm run sfm -- run tests/e2e/envs/facility.mjs --check --play
 * tests/e2e/regression-envs.spec.ts builds it, checks it, saves and reopens it, and walks every staircase.
 *
 * Four storeys, 10 height steps apart: Basement, Ground floor, Floor 2, Floor 3. Each is one building
 * (x 2..41, y 2..31) split into rooms. Stairs, each built the way a script builds them ('next-floor'):
 *   Basement → Ground: east, 2 wide, low steps (x 6..15, y 26..27)
 *   Ground → Floor 2: north, 1 wide, low steps (x 36, y 22..13)
 *   Floor 2 → Floor 3: west, 3 wide, tall steps (x 30..26, y 3..5)
 * The Ground floor has a raised stage (2 steps up) and a sunken pit (2 down) with steps; Floor 2 has an
 * atrium: an opening (x 22..25, y 22..25) over the Ground floor lobby. Floor 3's yard is open to the sky.
 * `FACILITY` in regression-envs.spec.ts mirrors these numbers.
 */
export default async (sfm) => {
  const concrete = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' };
  const office = { wall: 'wall_drywall', floor: 'floor_office_carpet', ceiling: 'ceil_tiles' };
  const lab = { wall: 'wall_lab', floor: 'floor_lab', ceiling: 'ceil_lab' };

  // ---- Ground floor (built first: the project starts with it)
  sfm.createRoom(2, 2, 40, 30, { ...office, floor: 'floor_terrazzo' });
  // Offices along the north side, a lobby in the middle, a store room in the south-east.
  sfm.createRoom(2, 2, 12, 9, office);
  sfm.createRoom(13, 2, 12, 9, office);
  sfm.placeDoor(8, 10, { texture: 'door_office' });
  sfm.placeDoor(19, 10, { texture: 'door_office' });
  sfm.placeWindow(13, 6, 'small');
  // A raised stage in the lobby (2 up) with a step up to it, and a sunken pit (2 down) with a step down.
  const block = (x0, y0, x1, y1) => {
    const cells = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push({ x, y });
    return cells;
  };
  sfm.select(block(20, 14, 26, 17));
  sfm.setHeights({ floorHeight: 2 });
  sfm.select(block(20, 18, 26, 18));
  sfm.setHeights({ floorHeight: 1 });
  sfm.select(block(8, 15, 12, 19));
  sfm.setHeights({ floorHeight: -2 });
  sfm.select(block(8, 14, 12, 14));
  sfm.setHeights({ floorHeight: -1 });
  sfm.placePlayerStart(4, 20, 0);
  sfm.placeThing(23, 15, 'pickup_health');
  sfm.placeThing(10, 17, 'pickup_armor');
  sfm.placeThing(5, 5, 'decoration', { props: { art: 'desk_metal' } });
  sfm.placeThing(16, 5, 'decoration', { props: { art: 'reception_desk' } });

  // ---- Basement (below)
  sfm.addFloor('bottom');
  sfm.createRoom(2, 2, 40, 30, concrete);
  sfm.createRoom(26, 2, 16, 12, { ...concrete, wall: 'wall_cinderblock' });
  sfm.placeDoor(30, 13, { texture: 'door_metal' });
  sfm.createStairs({ x: 6, y: 26 }, { x: 15, y: 26 }, { direction: 'next-floor', width: 2, stepHeight: 1, step: 'trim_stairs_metal' });
  sfm.placeThing(34, 6, 'enemy_zombie');
  sfm.placeThing(30, 20, 'decoration', { props: { art: 'generator_portable' } });
  sfm.placeThing(10, 8, 'weapon_shotgun');

  // ---- Floor 2 (above the ground floor)
  sfm.addFloor('top');
  sfm.createRoom(2, 2, 40, 30, lab);
  sfm.createRoom(2, 20, 16, 12, lab);
  sfm.placeDoor(10, 20, { texture: 'door_glass' });
  // The atrium: an opening over the lobby.
  sfm.paint(block(22, 22, 25, 25), 'floor', 'open');
  sfm.placeThing(26, 26, 'enemy_soldier');
  sfm.placeThing(8, 26, 'decoration', { props: { art: 'exam_table' } });

  // ---- Floor 3 (the top)
  sfm.addFloor('top');
  sfm.createRoom(2, 2, 40, 30, { ...concrete, ceiling: 'ceil_steel_beams' });
  sfm.createRoom(26, 18, 16, 14, { ...concrete, floor: 'floor_metal', ceiling: 'sky' });
  sfm.placeDoor(30, 18, { texture: 'door_industrial' });
  sfm.placeThing(36, 28, 'exit');
  sfm.placeThing(10, 20, 'enemy_zombie');

  // ---- Stairs, each from the floor it starts on (the floor above gets its opening).
  sfm.switchFloor(1);
  sfm.createStairs({ x: 36, y: 22 }, { x: 36, y: 13 }, { direction: 'next-floor', width: 1, stepHeight: 1 });
  sfm.switchFloor(2);
  sfm.createStairs({ x: 30, y: 4 }, { x: 26, y: 4 }, { direction: 'next-floor', width: 3, stepHeight: 2 });
  sfm.switchFloor(1);
};
