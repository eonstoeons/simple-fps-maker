/**
 * A whole map from a short plan, with sfm.buildLevel: three furnished rooms (room
 * styles from sfm.roomPresets()), a red-key door, enemies, supplies, a start and
 * an exit. It is added as a new map and opened.
 *
 *   npm run sfm -- run tools/examples/build-level.js --out "Research Wing.sfm" --check --play
 *
 * buildLevel never throws for a plan it cannot follow exactly: it builds what it
 * can and says what it left out, in plain words, in `notes`.
 */
export default async (sfm) => {
  const { mapId, notes, problems } = sfm.buildLevel(
    {
      name: 'Research wing',
      environment: { sky: 'night', ambientLight: 10, fogDensity: 35 },
      rooms: [
        { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
        { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
        { id: 'store', x: 16, y: 16, w: 10, h: 8, preset: 'storage' },
      ],
      links: [
        { from: 'lobby', to: 'lab', door: true, key: 'red' },
        { from: 'lab', to: 'store', door: 'door_scifi' },
      ],
      things: [
        { type: 'weapon_shotgun', room: 'lobby' },
        { type: 'ammo_shells', room: 'lobby' },
        { type: 'enemy_zombie', room: 'lab', count: 2 },
        { type: 'enemy_skitter', room: 'store' },
        { type: 'pickup_health', room: 'store', count: 2 },
      ],
      start: 'lobby',
      exit: 'store',
    },
    { replace: true },
  );
  for (const n of notes) console.log(`note: ${n}`);
  console.log(`built map ${mapId}: ${problems.length} problem(s)`);
  return problems.length;
};
