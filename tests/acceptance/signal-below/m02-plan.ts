/**
 * The plan of MISSION 02 — CONTAINMENT (map "M02 CONTAINMENT", 48 × 48): three floors going down, joined by stairs.
 * Floors in the editor's strip, lowest first: index 0 = B2 "Lower maintenance" (height -20), 1 = B1 "Containment"
 * (-10), 2 = G "Research labs" (0). Rooms are dragged corner to corner with the Room tool (walls on the edge, so
 * neighbours share a wall and the Door tool puts doors in it).
 *
 * G  Research labs (arrive by the elevator, go down by the stairwell)
 *   y 0-12   Lab A (x0-12) | Lab B (12-24) | medical examination (24-34) | specimen storage (34-47)
 *   y 12-18  main research corridor (x0-40)                                    stairwell (x40-47, y12-47)
 *   y 18-34  research office (x0-12) | security station (12-22) | elevator arrival (22-32)
 *   y 34-40  maintenance corridor (x0-40)
 * B1 Containment
 *   y 0-18   control room (x0-12) | observation room (12-24) | specimen chambers (24-47)
 *   y 18-24  containment corridor (x0-47)
 *   y 24-36  medical storage (x0-12) | generator room (12-28, to y40) | security checkpoint (28-40)  decontamination
 *   y 36-47  restricted stairwell (x28-40)                                                           (x40-47, y24-47)
 * B2 Lower maintenance
 *   y 8-28   generator chamber (x0-20) | elevator control (20-32) | deepest elevator (34-46, y8-20)
 *   y 20-28  restricted access corridor (x32-47)
 *   y 28-34  underground service tunnel (x0-26)        electrical room (x26-40, y28-47)
 *   y 34-47  storage (x0-14)
 * Stairs: G ↔ B1 built on B1 in the decontamination room, x 43-44 from y 38 up to y 43 (G's stairwell floor);
 *         B1 ↔ B2 built on B2 in the electrical room, x 33-34 from y 40 up to y 45 (B1's restricted stairwell floor).
 */
import type { DoorSpec, Rect, Spot } from './build';

export const F = { B2: 0, B1: 1, G: 2 } as const;
export const FLOOR_NAMES: Record<number, string> = { 0: 'Lower maintenance', 1: 'Containment', 2: 'Research labs' };

export const G_ROOMS: Rect[] = [
  { name: 'Lab A', from: [0, 0], to: [12, 12], style: 'lab' },
  { name: 'Lab B', from: [12, 0], to: [24, 12], style: 'corrupted_lab' },
  { name: 'medical examination room', from: [24, 0], to: [34, 12], style: 'clinic' },
  { name: 'specimen storage', from: [34, 0], to: [47, 12], style: 'morgue' },
  { name: 'main research corridor', from: [0, 12], to: [40, 18], wall: 'wall_hospital', floor: 'floor_linoleum', ceiling: 'ceil_panels' },
  { name: 'research office', from: [0, 18], to: [12, 34], style: 'office' },
  { name: 'security station', from: [12, 18], to: [22, 34], style: 'security' },
  { name: 'elevator arrival', from: [22, 18], to: [32, 34], wall: 'wall_riveted', floor: 'floor_steel_deck', ceiling: 'ceil_metal' },
  { name: 'maintenance corridor', from: [0, 34], to: [40, 40], style: 'maintenance' },
  { name: 'stairwell', from: [40, 12], to: [47, 47], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
];
export const G_DOORS: DoorSpec[] = [
  { at: [27, 18], tex: 'door_elevator', what: 'elevator arrival ↔ main research corridor' },
  { at: [6, 12], tex: 'door_hospital', what: 'corridor ↔ Lab A' },
  { at: [18, 12], what: 'corridor ↔ Lab B' },
  { at: [12, 6], what: 'Lab A ↔ Lab B' },
  { at: [29, 12], what: 'corridor ↔ medical examination room' },
  { at: [37, 12], what: 'corridor ↔ specimen storage' },
  { at: [6, 18], tex: 'door_office', what: 'corridor ↔ research office' },
  { at: [17, 18], tex: 'door_security', what: 'corridor ↔ security station' },
  { at: [6, 34], tex: 'door_metal', what: 'research office ↔ maintenance corridor' },
  { at: [40, 37], what: 'maintenance corridor ↔ stairwell' },
];
/** Player start: in the elevator arrival, facing north (the door to the corridor). */
export const START = { at: [27, 30] as Spot, toward: [27, 24] as Spot };
/**
 * Walls round the stair opening on G (the Stairs tool cuts the opening itself; these keep people from walking into it).
 * The first stair cell under G is not cut open (its headroom is enough), so the walls start there: one row further out
 * left two cells of floor shut in (Problems: "an area of 2 floor cells cannot be reached", first 07a run).
 */
export const G_SHAFT: [Spot, Spot][] = [
  [
    [42, 39],
    [42, 42],
  ],
  [
    [45, 39],
    [45, 42],
  ],
  [
    [43, 39],
    [44, 39],
  ],
];

export const B1_ROOMS: Rect[] = [
  { name: 'control room', from: [0, 0], to: [12, 18], style: 'control' },
  { name: 'observation room', from: [12, 0], to: [24, 18], style: 'observation' },
  { name: 'specimen chambers', from: [24, 0], to: [47, 18], style: 'quarantine' },
  { name: 'containment corridor', from: [0, 18], to: [47, 24], wall: 'wall_hazard', floor: 'floor_hazard', ceiling: 'ceil_vent' },
  { name: 'medical storage', from: [0, 24], to: [12, 36], style: 'clinic' },
  { name: 'generator room', from: [12, 24], to: [28, 40], style: 'generator' },
  { name: 'security checkpoint', from: [28, 24], to: [40, 36], style: 'security' },
  { name: 'restricted stairwell', from: [28, 36], to: [40, 47], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
  { name: 'decontamination room', from: [40, 24], to: [47, 47], wall: 'wall_hospital', floor: 'floor_linoleum', ceiling: 'ceil_light_panel' },
];
export const B1_DOORS: DoorSpec[] = [
  { at: [44, 24], tex: 'door_security', what: 'decontamination ↔ containment corridor (the entrance the alarm shuts)' },
  { at: [35, 18], tex: 'door_hospital', what: 'corridor ↔ specimen chambers' },
  { at: [18, 18], what: 'corridor ↔ observation room' },
  { at: [6, 18], what: 'corridor ↔ control room' },
  { at: [12, 9], what: 'observation room ↔ control room' },
  { at: [6, 24], tex: 'door_hospital', what: 'corridor ↔ medical storage' },
  { at: [20, 24], tex: 'door_metal', what: 'corridor ↔ generator room' },
  { at: [34, 24], key: 'Red', tex: 'door_security', what: 'SECURITY CHECKPOINT (Level 1 = red key): corridor ↔ security checkpoint' },
  { at: [34, 36], key: 'Blue', tex: 'door_security', what: 'LEVEL 2 ACCESS REQUIRED (Level 2 = blue key): checkpoint ↔ restricted stairwell' },
];
/** Windows from the observation room into the specimen chambers. */
export const B1_WINDOWS: Spot[] = [
  [24, 5],
  [24, 12],
];
export const B1_SHAFT: [Spot, Spot][] = [
  [
    [32, 41],
    [32, 44],
  ],
  [
    [35, 41],
    [35, 44],
  ],
  [
    [33, 41],
    [34, 41],
  ],
];

export const B2_ROOMS: Rect[] = [
  { name: 'generator chamber', from: [0, 8], to: [20, 28], style: 'engine' },
  { name: 'elevator control', from: [20, 8], to: [32, 28], style: 'control' },
  { name: 'restricted access corridor', from: [32, 20], to: [47, 28], wall: 'wall_hazard', floor: 'floor_hazard', ceiling: 'ceil_vent' },
  { name: 'deepest elevator', from: [34, 8], to: [46, 20], wall: 'wall_riveted', floor: 'floor_steel_deck', ceiling: 'ceil_metal' },
  { name: 'underground service tunnel', from: [0, 28], to: [26, 34], style: 'maintenance' },
  { name: 'storage', from: [0, 34], to: [14, 47], style: 'storage' },
  { name: 'electrical room', from: [26, 28], to: [40, 47], wall: 'wall_metal', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
];
export const B2_DOORS: DoorSpec[] = [
  { at: [26, 31], tex: 'door_metal', what: 'electrical room ↔ service tunnel' },
  { at: [7, 34], what: 'service tunnel ↔ storage' },
  { at: [10, 28], what: 'service tunnel ↔ generator chamber' },
  { at: [20, 18], tex: 'door_security', remote: true, what: 'ELEVATOR CONTROL (opens when the generator restores power): generator chamber ↔ elevator control' },
  { at: [32, 24], what: 'elevator control ↔ restricted access corridor' },
  { at: [40, 20], tex: 'door_elevator', remote: true, what: 'DEEPEST ELEVATOR (opens when the specimen is defeated): corridor ↔ deepest elevator' },
];
export const EXIT: Spot = [40, 12];

/** Stairs: [from, to] dragged on the lower floor; the last cell is under the floor above. */
export const STAIRS_G_B1 = { floor: F.B1, from: [43, 38] as Spot, to: [43, 43] as Spot };
export const STAIRS_B1_B2 = { floor: F.B2, from: [33, 40] as Spot, to: [33, 45] as Spot };
