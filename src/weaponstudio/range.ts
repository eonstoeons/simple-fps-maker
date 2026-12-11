/**
 * A test range for trying a weapon in the real game (the Weapon Studio's Feel tab, Game settings → Weapons → Feel…):
 * a long lit room with metal, wood and concrete at the far end, a few zombies to shoot, the weapon in hand. It is
 * played as a copy: the project and its maps are never changed.
 */
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import type { Level, WeaponId } from '../project/types';

export function testRange(w: WeaponId, name: string): Level {
  const base = createLevel(`Test range: ${name}`, 34, 14);
  let f = createRoom(
    { ...base.floors[0], things: [] },
    { x: 0, y: 0, w: 32, h: 12 },
    { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' },
  );
  f = placeThing(f, 'enemy_zombie', { x: 16, y: 3 }, 180, 'range_target_1');
  f = placeThing(f, 'enemy_zombie', { x: 22, y: 6 }, 180, 'range_target_2');
  f = placeThing(f, 'enemy_zombie', { x: 27, y: 8 }, 180, 'range_target_3');
  f = placeThing(f, 'exit', { x: 30, y: 1 }, 0, 'range_exit');
  const level = setMapPlayerStart({ ...base, floors: [f], startWeapons: [w] }, f.id, { x: 3, y: 6 }, 0);
  return level;
}
