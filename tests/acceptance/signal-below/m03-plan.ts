/**
 * The plan of MISSION 03 — THE SOURCE (map "M03 THE SOURCE", 48 × 48): three floors going down, joined by stairs.
 * Floors in the editor's strip, lowest first: index 0 = F3 "The source" (height -20), 1 = F2 "Deep facility" (-10),
 * 2 = F1 "Lower access" (0).
 *
 * The source chamber (the boss arena, F3 x 2-22, y 20-46) is 24 steps high, because the Living reactor is 20 steps tall
 * (the editor's own check says so). F2 and F1 keep that part of the map empty, so its ceiling reaches into nothing.
 *
 * F1 Lower access: arrive by the elevator (x34-46, y38-47); security corridor (x22-46, y32-38); storage, maintenance,
 *    medical preparation along its north side (y20-32); the stairwell (x22-34, y38-47) behind the RESTRICTED ACCESS
 *    door (blue key, LEVEL 2).
 * F2 Deep facility: stairwell (x22-34, y38-47) → underground corridor (x22-47, y32-38) → abandoned lab, research archive,
 *    signal monitoring room (y18-32) → generator chamber, security room (y4-18; the FINAL ACCESS card, yellow) → lower
 *    stairwell (x4-22, y4-18) down to F3.
 * F3 The source: final access corridor (x2-14, y4-20; the stairs land here) → FINAL ACCESS door (yellow) → preparation
 *    room (x14-24, y4-20) → the source chamber / boss arena (x2-22, y20-46, 24 high) → [opens when THE SOURCE dies]
 *    reactor chamber (x22-34, y24-38) → control platform (x34-46, y24-34; the final decision) → [opens on "leave it
 *    alone"] exit route (x34-47, y34-40) → final elevator (x36-46, y40-47, the Level Exit).
 * Stairs: F1 ↔ F2 built on F2, x 27-28 from y 40 up to y 45 (F1's stairwell floor); F2 ↔ F3 built on F3, x 12-13 from
 *         y 8 up to y 13 (F2's lower stairwell floor).
 */
import type { DoorSpec, Rect, Spot } from './build';

export const F = { F3: 0, F2: 1, F1: 2 } as const;
export const FLOOR_NAMES: Record<number, string> = { 0: 'The source', 1: 'Deep facility', 2: 'Lower access' };

export const F1_ROOMS: Rect[] = [
  { name: 'elevator arrival', from: [34, 38], to: [46, 47], wall: 'wall_riveted', floor: 'floor_steel_deck', ceiling: 'ceil_metal' },
  { name: 'security corridor', from: [22, 32], to: [46, 38], style: 'corridor' },
  { name: 'storage', from: [22, 20], to: [32, 32], style: 'storage' },
  { name: 'maintenance room', from: [32, 20], to: [40, 32], style: 'maintenance' },
  { name: 'medical preparation room', from: [40, 20], to: [47, 32], style: 'operating' },
  { name: 'stairwell', from: [22, 38], to: [34, 47], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
];
export const F1_DOORS: DoorSpec[] = [
  { at: [40, 38], tex: 'door_elevator', what: 'elevator arrival ↔ security corridor' },
  { at: [27, 32], tex: 'door_metal', what: 'corridor ↔ storage' },
  { at: [36, 32], what: 'corridor ↔ maintenance room' },
  { at: [43, 32], tex: 'door_hospital', what: 'corridor ↔ medical preparation room' },
  { at: [28, 38], key: 'Blue', tex: 'door_security', what: 'RESTRICTED ACCESS DOOR (Level 2 = blue key): corridor ↔ stairwell' },
];
export const START = { at: [40, 44] as Spot, toward: [40, 40] as Spot };
export const F1_SHAFT: [Spot, Spot][] = [
  [
    [26, 41],
    [26, 44],
  ],
  [
    [29, 41],
    [29, 44],
  ],
  [
    [27, 41],
    [28, 41],
  ],
];

export const F2_ROOMS: Rect[] = [
  { name: 'stairwell', from: [22, 38], to: [34, 47], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
  { name: 'underground corridor', from: [22, 32], to: [47, 38], style: 'cave' },
  { name: 'abandoned lab', from: [22, 18], to: [32, 32], style: 'corrupted_lab' },
  { name: 'research archive', from: [32, 18], to: [40, 32], style: 'library' },
  { name: 'signal monitoring room', from: [40, 18], to: [47, 32], style: 'server' },
  { name: 'generator chamber', from: [22, 4], to: [34, 18], style: 'generator' },
  { name: 'security room', from: [34, 4], to: [47, 18], style: 'security' },
  { name: 'lower stairwell', from: [4, 4], to: [22, 18], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
];
export const F2_DOORS: DoorSpec[] = [
  { at: [31, 38], tex: 'door_metal', what: 'stairwell ↔ underground corridor' },
  { at: [27, 32], tex: 'door_hospital_old', what: 'corridor ↔ abandoned lab' },
  { at: [36, 32], tex: 'door_office', what: 'corridor ↔ research archive' },
  { at: [43, 32], tex: 'door_security', what: 'corridor ↔ signal monitoring room' },
  { at: [27, 18], tex: 'door_metal', what: 'abandoned lab ↔ generator chamber' },
  { at: [37, 18], tex: 'door_security', what: 'research archive ↔ security room' },
  { at: [22, 11], tex: 'door_metal', what: 'generator chamber ↔ lower stairwell' },
];
export const F2_SHAFT: [Spot, Spot][] = [
  [
    [11, 9],
    [11, 12],
  ],
  [
    [14, 9],
    [14, 12],
  ],
  [
    [12, 9],
    [13, 9],
  ],
];

export const F3_ROOMS: Rect[] = [
  { name: 'final access corridor', from: [2, 4], to: [14, 20], wall: 'wall_hazard', floor: 'floor_hazard', ceiling: 'ceil_vent' },
  { name: 'preparation room', from: [14, 4], to: [24, 20], style: 'bunker' },
  { name: 'the source chamber (boss arena)', from: [2, 20], to: [22, 46], style: 'chamber', height: 24 },
  { name: 'reactor chamber', from: [22, 24], to: [34, 38], style: 'reactor' },
  { name: 'control platform', from: [34, 24], to: [46, 34], style: 'control' },
  { name: 'exit route', from: [34, 34], to: [47, 40], style: 'maintenance' },
  { name: 'final elevator', from: [36, 40], to: [46, 47], wall: 'wall_riveted', floor: 'floor_steel_deck', ceiling: 'ceil_metal' },
];
export const F3_DOORS: DoorSpec[] = [
  { at: [14, 17], key: 'Yellow', tex: 'door_security', what: 'FINAL ACCESS (yellow key): final access corridor ↔ preparation room' },
  { at: [18, 20], tex: 'door_metal', what: 'preparation room ↔ the source chamber' },
  { at: [22, 31], tex: 'door_security', remote: true, what: 'REACTOR CHAMBER (opens when THE SOURCE dies): arena ↔ reactor chamber' },
  { at: [34, 29], what: 'reactor chamber ↔ control platform' },
  { at: [40, 34], tex: 'door_metal', remote: true, what: 'EXIT ROUTE (opens on "LEAVE IT ALONE"): control platform ↔ exit route' },
  { at: [41, 40], tex: 'door_elevator', what: 'exit route ↔ final elevator' },
];
export const EXIT: Spot = [41, 45];

export const STAIRS_F1_F2 = { floor: F.F2, from: [27, 40] as Spot, to: [27, 45] as Spot };
export const STAIRS_F2_F3 = { floor: F.F3, from: [12, 8] as Spot, to: [12, 13] as Spot };
