/**
 * The plan of MISSION 01 — THE ARRIVAL: where each room, door, stair and object goes (map cells, 48 × 48).
 * Rooms are dragged corner to corner with the Room tool; their walls lie on the rectangle's edge, so two
 * rooms that share an edge share one wall, and the Door tool puts doors in those shared walls.
 *
 * Ground floor (elevation 0)                         Floor 2 (elevation 10)
 *   y 0-14  security office | admin offices |         y 9-19   comms room | break room | observation
 *           medical | storage | maintenance           y 19-27  records | upper security | landing
 *   y 14-19 employee corridor (x 9-47)                y 19-34  landing (x 40-47, over the stairwell)
 *   x 0-9   security checkpoint (y 14-30)             y 34-39  restricted hallway (x 30-47)
 *   y 19-38 main reception (x 9-30)                   y 39-46  research elevator (x 30-38): the exit
 *   x 30-40 elevator lobby (y 19-34)
 *   x 40-47 stairwell (y 19-34), stairs up south at x 43-44, y 24-28
 *   y 38-47 exterior entrance (x 10-29, open sky)
 */
export type Rect = { name: string; from: [number, number]; to: [number, number]; style?: string; wall?: string; floor?: string; ceiling?: string };

export const F1_ROOMS: Rect[] = [
  { name: 'security office', from: [0, 0], to: [9, 14], style: 'security' },
  { name: 'administration offices', from: [9, 0], to: [24, 14], style: 'office' },
  { name: 'medical room', from: [24, 0], to: [33, 14], style: 'clinic' },
  { name: 'storage room', from: [33, 0], to: [40, 14], style: 'storage' },
  { name: 'maintenance room', from: [40, 0], to: [47, 14], style: 'maintenance' },
  { name: 'employee corridor', from: [9, 14], to: [47, 19], wall: 'wall_hospital', floor: 'floor_linoleum', ceiling: 'ceil_panels' },
  { name: 'security checkpoint', from: [0, 14], to: [9, 30], wall: 'wall_concrete_panels', floor: 'floor_painted', ceiling: 'ceil_light_panel' },
  { name: 'main reception', from: [9, 19], to: [30, 38], style: 'office' },
  { name: 'elevator lobby', from: [30, 19], to: [40, 34], wall: 'wall_metal', floor: 'floor_marble', ceiling: 'ceil_light_strips' },
  { name: 'stairwell', from: [40, 19], to: [47, 34], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
  { name: 'exterior entrance', from: [10, 38], to: [29, 47], style: 'yard' },
];

/** Ground-floor doors: [x, y, key, door texture]. */
export const F1_DOORS: { at: [number, number]; key?: 'Red' | 'Yellow'; tex?: string; what: string }[] = [
  { at: [19, 38], tex: 'door_hospital_old', what: 'damaged main entrance (exterior ↔ reception)' },
  { at: [9, 28], what: 'reception ↔ security checkpoint' },
  { at: [4, 14], tex: 'door_security', what: 'checkpoint ↔ security office' },
  { at: [9, 16], tex: 'door_security', what: 'checkpoint ↔ employee corridor' },
  { at: [16, 14], tex: 'door_office', what: 'corridor ↔ administration offices' },
  { at: [28, 14], tex: 'door_hospital', what: 'corridor ↔ medical room' },
  { at: [36, 14], key: 'Yellow', what: 'corridor ↔ storage room (optional locked room, yellow key)' },
  { at: [43, 14], what: 'corridor ↔ maintenance room' },
  { at: [43, 19], what: 'corridor ↔ stairwell (EMERGENCY EXIT)' },
  { at: [30, 28], what: 'reception ↔ elevator lobby' },
];
/** A window from the reception into the elevator lobby ("something moving behind the glass"). */
export const F1_WINDOW: [number, number] = [30, 32];

/** The stairs: dragged from the first step to the last, climbing to the floor above (10 steps, tall steps, 2 wide). */
export const STAIRS = { from: [43, 24] as [number, number], to: [43, 28] as [number, number] };
/** Floor 2 cells over the stairs that must be an opening, and the walls round the shaft. */
export const F2_OPENING = { from: [43, 24] as [number, number], to: [44, 27] as [number, number] };
export const F2_SHAFT_WALLS: [[number, number], [number, number]][] = [
  [
    [42, 23],
    [42, 27],
  ],
  [
    [45, 23],
    [45, 27],
  ],
  [
    [43, 23],
    [44, 23],
  ],
];

export const F2_ROOMS: Rect[] = [
  { name: 'stairwell landing', from: [40, 19], to: [47, 34], wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
  { name: 'upper security office', from: [30, 19], to: [40, 27], style: 'security' },
  { name: 'records room', from: [18, 19], to: [30, 27], style: 'library' },
  { name: 'communications room', from: [18, 9], to: [30, 19], style: 'control' },
  { name: 'employee break room', from: [30, 9], to: [40, 19], style: 'cafeteria' },
  { name: 'observation room', from: [40, 9], to: [47, 19], style: 'observation' },
  { name: 'restricted hallway', from: [30, 34], to: [47, 39], wall: 'wall_hazard', floor: 'floor_hazard', ceiling: 'ceil_vent' },
  { name: 'research elevator', from: [30, 39], to: [38, 46], wall: 'wall_riveted', floor: 'floor_steel_deck', ceiling: 'ceil_metal' },
];

export const F2_DOORS: { at: [number, number]; key?: 'Red' | 'Yellow'; tex?: string; what: string }[] = [
  { at: [40, 23], tex: 'door_security', what: 'landing ↔ upper security office' },
  { at: [30, 23], what: 'upper security office ↔ records room' },
  { at: [24, 19], what: 'records room ↔ communications room' },
  { at: [43, 19], what: 'landing ↔ observation room' },
  { at: [40, 14], what: 'observation room ↔ break room' },
  { at: [43, 34], key: 'Red', tex: 'door_security', what: 'LOCKED RESEARCH ACCESS DOOR (Level 1 = red key): landing ↔ restricted hallway' },
  { at: [34, 39], tex: 'door_elevator', what: 'restricted hallway ↔ research elevator' },
];

/** Player start: outside, facing the entrance (north). */
export const START = { at: [19, 44] as [number, number], toward: [19, 40] as [number, number] };
