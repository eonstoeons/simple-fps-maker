/**
 * Regression environment 3: a large industrial complex (performance, textures, multiple floors and
 * complicated geometry). Deterministic: only window.sfm calls. Rebuild it on its own with
 *   npm run sfm -- run tests/e2e/envs/industrial.mjs --check --play
 * tests/e2e/regression-envs.spec.ts builds it, times it, checks it, saves and reopens it, and walks it.
 *
 * A 160 × 160 map. The ground floor is a 5 × 4 grid of halls (26 × 30 cells with their walls), each in an
 * industrial room style with its furniture, joined to its neighbours by 3-wide corridors. Above it, a
 * catwalk floor over the first row of halls (a long gallery with stairs up from halls 1 and 5) and a
 * roof yard open to the sky; below, a service tunnel under the first column with stairs down from hall 1.
 * Hundreds of objects: the room styles' furniture, enemies, barrels, crates and pickups.
 */
export default async (sfm) => {
  const STYLES = ['warehouse', 'factory', 'loading_bay', 'generator', 'storage', 'engine', 'control', 'maintenance', 'depot', 'hangar'];
  const rooms = [];
  const links = [];
  const things = [];
  const id = (c, r) => `h${r}${c}`;
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 5; c++) {
      rooms.push({ id: id(c, r), x: 4 + c * 31, y: 4 + r * 38, w: 26, h: 30, preset: STYLES[(r * 5 + c) % STYLES.length] });
      if (c > 0) links.push({ from: id(c - 1, r), to: id(c, r), width: 3, door: (r + c) % 3 === 0 });
      if (r > 0) links.push({ from: id(c, r - 1), to: id(c, r), width: 3 });
      things.push({ type: (r + c) % 2 ? 'enemy_soldier' : 'enemy_zombie', room: id(c, r), count: 2 });
      things.push({ type: 'barrel', room: id(c, r), count: 3 });
      things.push({ type: c % 2 ? 'ammo_bullets' : 'pickup_health', room: id(c, r), count: 2 });
    }
  sfm.buildLevel({ name: 'Industrial complex', width: 160, height: 160, rooms, links, things, start: 'h00', exit: 'h34' }, { replace: true });

  // ---- The catwalk floor: a gallery over the first row of halls, reached by stairs in halls 1 and 5.
  sfm.addFloor('top');
  const metal = { wall: 'wall_riveted', floor: 'floor_grate', ceiling: 'ceil_steel_beams' };
  sfm.createRoom(6, 6, 150, 9, metal);
  sfm.createRoom(66, 14, 27, 16, { wall: 'wall_corrugated', floor: 'floor_metal', ceiling: 'sky' });
  sfm.placeDoor(79, 14, { texture: 'door_industrial' });
  for (let x = 20; x < 150; x += 16) sfm.placeThing(x, 10, 'decoration', { props: { art: 'pipe_junction' } });
  sfm.placeThing(80, 22, 'enemy_soldier');
  sfm.placeThing(40, 8, 'pickup_armor');
  sfm.switchFloor(0);
  sfm.createStairs({ x: 18, y: 10 }, { x: 8, y: 10 }, { direction: 'next-floor', width: 2, stepHeight: 1, step: 'trim_stairs_metal' });
  sfm.createStairs({ x: 136, y: 10 }, { x: 146, y: 10 }, { direction: 'next-floor', width: 1, stepHeight: 2, step: 'trim_stairs_metal' });

  // ---- The service tunnel below the first column of halls, down from hall 1.
  sfm.addFloor('bottom');
  sfm.createRoom(6, 20, 9, 130, { wall: 'wall_sewer', floor: 'floor_concrete_damp', ceiling: 'ceil_pipes' });
  sfm.createRoom(14, 60, 20, 12, { wall: 'wall_sewer', floor: 'floor_drain_channel', ceiling: 'ceil_pipes' });
  sfm.placeDoor(14, 65, { texture: 'door_industrial' });
  sfm.placeThing(10, 100, 'enemy_zombie');
  sfm.placeThing(24, 65, 'weapon_shotgun');
  sfm.createStairs({ x: 10, y: 21 }, { x: 10, y: 31 }, { direction: 'next-floor', width: 3, stepHeight: 1 });
  sfm.switchFloor(1);
};
