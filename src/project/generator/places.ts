/**
 * Place kinds: what a generated map is a map *of* (a hospital, a shopping mall, a frontier mining town), per theme.
 * A place kind gives the map its identity before any room is built: the settings and layouts that suit it, the spaces
 * it holds (room archetypes, most important first), and its architectural logic as room presets by where they sit:
 * the front near the start (public, open), the core, the halls, small side rooms, the deep end (secure, private,
 * service or sacred spaces, where keys and the exit lie), outdoor ground, underground and the finale. Big pieces and
 * staged-scene props that belong to the place can be added to the theme's.
 *
 * The campaign planner reads PLACE_KINDS to pick a place for each mission (MissionBrief.placeKind); the generator picks
 * one from the map code when there is no brief. Plain data: tune or add entries here (a test checks every id).
 */
import type { FormId } from './plan';
import type { LayoutId } from './archetypes';
import type { SettingId } from './themes';

export interface PlaceRooms {
  /** Near the start: the way in (a lobby, a gate, a checkpoint). */
  entry?: string[];
  /** Ordinary rooms of the place. */
  core: string[];
  /** Big rooms: the hub and the halls. */
  halls?: string[];
  /** Side rooms and closets. */
  small?: string[];
  /** The far end, keys and the last zone: secure, private, service or sacred spaces. */
  deep?: string[];
  /** Outdoor ground. */
  outdoor?: string[];
  /** Underground: caverns and tunnels. */
  caves?: string[];
  /** The finale (the boss room). */
  boss?: string[];
}

export interface PlaceKind {
  /** Unique across every theme. */
  id: string;
  name: string;
  theme: string;
  /** What sits next to what, in plain words. */
  logic: string;
  /** Settings that suit it, the usual one first. */
  settings: SettingId[];
  /** Layouts that suit it. */
  layouts: Exclude<LayoutId, 'auto'>[];
  /** Room archetypes (ROOM_ARCHETYPES keys) it holds, most important first. */
  spaces: string[];
  rooms: PlaceRooms;
  /** Big standing pieces to remember places by (library prop ids), added to the theme's. */
  landmarks?: string[];
  /** Props for staged scenes, added to the theme's. */
  scene?: string[];
}

type R = PlaceRooms;
const P = (
  theme: string,
  id: string,
  name: string,
  settings: SettingId[],
  layouts: Exclude<LayoutId, 'auto'>[],
  spaces: string[],
  rooms: R,
  logic: string,
  extra: { landmarks?: string[]; scene?: string[] } = {},
): PlaceKind => ({ id, name, theme, logic, settings, layouts, spaces, rooms, ...extra });

// prettier-ignore
const LIST: PlaceKind[] = [
  // ---------------------------------------------------------------- zombie / survival
  P('zombie', 'hospital', 'Overrun hospital', ['indoor', 'mixed'], ['hub', 'branching', 'line'], ['checkpoint', 'story', 'storage', 'atrium', 'ambush', 'control'],
    { entry: ['clinic', 'security'], core: ['ward', 'clinic', 'abandoned_hospital', 'bathroom'], halls: ['abandoned_hospital', 'cafeteria', 'atrium'], small: ['storage', 'bathroom', 'morgue'], deep: ['operating', 'morgue', 'quarantine'], outdoor: ['courtyard', 'street'], caves: ['sewer'], boss: ['parking', 'abandoned_hospital'] },
    'Reception and waiting rooms at the front, wards along the middle, theatres, the morgue and the quarantine ward at the back.',
    { landmarks: ['ambulance', 'medical_cart', 'stretcher_field'], scene: ['quarantine_barrier', 'medical_waste_bin', 'corpse_covered'] }),
  P('zombie', 'mall', 'Abandoned shopping mall', ['indoor', 'mixed'], ['hub', 'ring', 'grid'], ['atrium', 'storage', 'arena', 'junction', 'defence'],
    { entry: ['shop', 'security'], core: ['shop', 'restaurant', 'cafeteria', 'bathroom'], halls: ['atrium', 'cafeteria', 'parking'], small: ['storage', 'bathroom', 'office'], deep: ['warehouse', 'loading_bay', 'security'], outdoor: ['street', 'rooftop'], caves: ['sewer'], boss: ['parking', 'atrium'] },
    'Shops round a central atrium; the food court beside it; stock rooms, loading bays and security behind the shops.',
    { landmarks: ['kiosk', 'shopping_cart', 'vending_machine', 'mannequin'], scene: ['shopping_cart', 'display_shelves', 'cash_register'] }),
  P('zombie', 'prison', 'Overrun prison', ['indoor', 'fortress'], ['grid', 'hub', 'line'], ['checkpoint', 'defence', 'hall', 'storage', 'control'],
    { entry: ['security', 'police'], core: ['cellblock', 'locker_room', 'cafeteria', 'bathroom'], halls: ['cellblock', 'cafeteria', 'warehouse'], small: ['storage', 'bathroom', 'security'], deep: ['armory', 'control', 'cellblock'], outdoor: ['yard', 'checkpoint'], caves: ['sewer'], boss: ['warehouse', 'cellblock'] },
    'A gatehouse and visiting rooms at the front, cell blocks round the yard, the armoury and control room deep inside.',
    { landmarks: ['boom_barrier', 'jersey_barrier', 'lockers'], scene: ['roadblock', 'quarantine_barrier', 'table_overturned'] }),
  P('zombie', 'suburb', 'Destroyed suburb', ['town', 'mixed'], ['grid', 'branching', 'ring'], ['courtyard', 'story', 'storage', 'ambush', 'defence'],
    { entry: ['abandoned_house', 'garage'], core: ['abandoned_house', 'apartment', 'garage', 'bathroom'], halls: ['abandoned_house', 'garage', 'shop'], small: ['bathroom', 'storage', 'garage'], deep: ['abandoned_house', 'fire_station', 'police'], outdoor: ['street', 'garden', 'yard'], caves: ['sewer'], boss: ['street', 'parking'] },
    'Houses along streets with gardens behind them; the fire and police stations on the main road; the last safe house deep in.',
    { landmarks: ['sedan', 'mailbox', 'utility_pole', 'picnic_table'], scene: ['toys_abandoned', 'suitcase', 'belongings'] }),
  P('zombie', 'quarantine_zone', 'Abandoned quarantine zone', ['town', 'mixed', 'indoor'], ['grid', 'hub', 'branching'], ['checkpoint', 'defence', 'courtyard', 'storage', 'control'],
    { entry: ['checkpoint', 'security'], core: ['quarantine', 'field_tent', 'clinic', 'apartment'], halls: ['quarantine', 'warehouse', 'parking'], small: ['field_tent', 'storage', 'bathroom'], deep: ['quarantine', 'lab', 'command'], outdoor: ['checkpoint', 'street', 'motor_pool'], caves: ['sewer'], boss: ['parking', 'warehouse'] },
    'Fenced checkpoints at the edge, triage tents and screening inside, the sealed lab and command post at the heart.',
    { landmarks: ['tent_military', 'jersey_barrier', 'generator_portable'], scene: ['quarantine_barrier', 'medical_waste_bin', 'stretcher_field'] }),
  P('zombie', 'transit_hub', 'Quarantined transit hub', ['indoor', 'mixed'], ['line', 'hub', 'grid'], ['junction', 'atrium', 'tunnel', 'checkpoint', 'ambush'],
    { entry: ['subway', 'security'], core: ['subway', 'shop', 'restaurant', 'bathroom'], halls: ['subway', 'atrium', 'parking'], small: ['storage', 'bathroom', 'maintenance'], deep: ['maintenance', 'control', 'generator'], outdoor: ['street', 'walkway'], caves: ['subway', 'sewer'], boss: ['subway', 'parking'] },
    'Ticket halls at street level, platforms and shops below, service tunnels and the signal room beyond the tracks.',
    { landmarks: ['subway_car', 'bus_shelter', 'vending_machine'], scene: ['luggage_pile', 'suitcase', 'newspaper_stand'] }),
  P('zombie', 'airport', 'Overrun airport', ['indoor', 'mixed'], ['hub', 'line', 'grid'], ['atrium', 'checkpoint', 'storage', 'hall', 'longrange'],
    { entry: ['security', 'shop'], core: ['restaurant', 'shop', 'office', 'bathroom'], halls: ['atrium', 'hangar', 'cafeteria'], small: ['storage', 'bathroom', 'security'], deep: ['hangar', 'loading_bay', 'control'], outdoor: ['extraction', 'motor_pool', 'street'], caves: ['maintenance'], boss: ['hangar', 'atrium'] },
    'Check-in and security at the front, the shops and gates past them, baggage halls and hangars out by the runway.',
    { landmarks: ['transport_plane', 'luggage_pile', 'helicopter'], scene: ['luggage_pile', 'suitcase', 'shopping_basket'] }),
  P('zombie', 'bunker', 'Sealed survival bunker', ['indoor', 'caves'], ['line', 'branching', 'hub'], ['checkpoint', 'storage', 'maintenance', 'defence', 'control'],
    { entry: ['bunker', 'security'], core: ['bunker', 'barracks', 'storage', 'bathroom'], halls: ['bunker', 'cafeteria', 'depot'], small: ['storage', 'maintenance', 'armory'], deep: ['generator', 'command', 'armory'], outdoor: ['yard', 'checkpoint'], caves: ['maintenance', 'sewer'], boss: ['depot', 'bunker'] },
    'A blast door and decontamination at the top, living quarters and stores below, the generator and command room at the bottom.',
    { landmarks: ['generator_portable', 'supply_crates', 'oxygen_tanks'], scene: ['ration_boxes', 'supply_crates', 'bunk_bed'] }),
  P('zombie', 'lab', 'Underground outbreak lab', ['indoor', 'caves'], ['line', 'hub', 'branching'], ['checkpoint', 'control', 'story', 'ambush', 'hall'],
    { entry: ['security', 'office'], core: ['lab', 'corrupted_lab', 'clinic', 'office'], halls: ['lab', 'warehouse', 'cafeteria'], small: ['storage', 'server', 'bathroom'], deep: ['quarantine', 'morgue', 'reactor'], outdoor: ['courtyard', 'checkpoint'], caves: ['sewer', 'maintenance'], boss: ['corrupted_lab', 'warehouse'] },
    'Offices and security above, laboratories through the middle, containment, specimen stores and the morgue in the sealed deep end.',
    { landmarks: ['containment_chamber', 'lab_bench', 'microscope'], scene: ['specimen_jars', 'test_tube_rack', 'medical_waste_bin'] }),
  P('zombie', 'farmstead', 'Rural farmstead', ['wilderness', 'mixed', 'town'], ['branching', 'ring', 'horseshoe'], ['courtyard', 'storage', 'story', 'defence', 'ambush'],
    { entry: ['abandoned_house', 'garage'], core: ['abandoned_house', 'stable', 'garage', 'storage'], halls: ['stable', 'warehouse', 'abandoned_house'], small: ['storage', 'bathroom', 'cabin'], deep: ['stable', 'cabin', 'storage'], outdoor: ['farm_village', 'grassland', 'yard'], caves: ['cave'], boss: ['grassland', 'stable'] },
    'The farmhouse by the road, barns and sheds round the yard, fields beyond and a lone outbuilding at the far edge.',
    { landmarks: ['hay_bales', 'water_trough', 'pickup_truck', 'well'], scene: ['hay_bales', 'wheelbarrow', 'grain_barrel'] }),
  P('zombie', 'settlement', 'Survivor settlement', ['town', 'mixed'], ['hub', 'ring', 'grid'], ['defence', 'courtyard', 'storage', 'checkpoint', 'story'],
    { entry: ['checkpoint', 'garage'], core: ['apartment', 'shop', 'cafeteria', 'garage'], halls: ['warehouse', 'cafeteria', 'parking'], small: ['storage', 'apartment', 'bathroom'], deep: ['police', 'armory', 'warehouse'], outdoor: ['street', 'yard', 'rooftop'], caves: ['sewer'], boss: ['street', 'warehouse'] },
    'A barricaded gate, homes and a mess hall round a square, the armoury and stores in the most guarded corner.',
    { landmarks: ['bonfire', 'cargo_container', 'generator_portable'], scene: ['supply_crates', 'jersey_barrier', 'ration_boxes'] }),

  // ---------------------------------------------------------------- horror
  P('horror', 'haunted_house', 'Haunted house', ['indoor', 'mixed'], ['branching', 'horseshoe', 'line'], ['story', 'storage', 'ambush', 'chamber', 'overlook'],
    { entry: ['abandoned_house', 'hotel_room'], core: ['abandoned_house', 'hotel_room', 'bathroom', 'old_library'], halls: ['abandoned_house', 'chapel'], small: ['bathroom', 'storage', 'hotel_room'], deep: ['ritual', 'crypt', 'catacomb'], outdoor: ['garden', 'yard'], caves: ['catacomb', 'sewer'], boss: ['ritual', 'chapel'] },
    'The hall and parlours at the front, bedrooms and the study upstairs, the cellar, the hidden shrine and the family crypt below.',
    { landmarks: ['clock_broken', 'armchair_rotting', 'coffin'], scene: ['candles_floor', 'toys_abandoned', 'chair_broken'] }),
  P('horror', 'asylum', 'Derelict asylum', ['indoor', 'mixed'], ['grid', 'line', 'hub'], ['checkpoint', 'story', 'storage', 'ambush', 'control'],
    { entry: ['clinic', 'office'], core: ['asylum', 'ward', 'bathroom', 'classroom_abandoned'], halls: ['asylum', 'cafeteria', 'chapel'], small: ['bathroom', 'storage', 'morgue'], deep: ['operating', 'morgue', 'cellblock'], outdoor: ['courtyard', 'garden'], caves: ['sewer', 'catacomb'], boss: ['chapel', 'flesh_pit'] },
    'Admissions and offices at the front, day rooms and wards along long halls, treatment rooms and isolation cells in the locked wing.',
    { landmarks: ['exam_table', 'surgical_lamp', 'privacy_screen'], scene: ['mattress_dirty', 'scattered_papers', 'chair_broken'] }),
  P('horror', 'monastery', 'Silent monastery', ['fortress', 'indoor', 'ruins'], ['ring', 'hub', 'horseshoe'], ['courtyard', 'chamber', 'story', 'overlook', 'atrium'],
    { entry: ['chapel', 'hall'], core: ['chapel', 'old_library', 'hall', 'dungeon_cell'], halls: ['chapel', 'castle_hall', 'hall'], small: ['dungeon_cell', 'storage', 'crypt'], deep: ['crypt', 'catacomb', 'ritual'], outdoor: ['courtyard', 'garden', 'ruin'], caves: ['catacomb', 'crypt'], boss: ['ritual', 'chapel'] },
    'The gatehouse and chapel face the road, cells and the library round the cloister, the crypt and the forbidden chamber beneath.',
    { landmarks: ['stone_altar', 'grave_cross', 'reliquary'], scene: ['candles_floor', 'books_stack', 'tombstone'] }),
  P('horror', 'research_station', 'Isolated research station', ['indoor', 'mixed'], ['line', 'hub', 'branching'], ['control', 'story', 'storage', 'maintenance', 'checkpoint'],
    { entry: ['office', 'locker_room'], core: ['lab', 'office', 'server', 'cafeteria'], halls: ['lab', 'cafeteria', 'warehouse'], small: ['storage', 'server', 'bathroom'], deep: ['corrupted_lab', 'quarantine', 'generator'], outdoor: ['snowfield', 'tundra', 'yard'], caves: ['ice_cave', 'maintenance'], boss: ['corrupted_lab', 'warehouse'] },
    'The airlock and locker room by the door, living quarters and labs in the middle, the generator and the sealed specimen lab furthest out.',
    { landmarks: ['antenna_mast', 'radar_dish', 'generator_portable'], scene: ['microscope', 'scattered_papers', 'oxygen_tanks'] }),
  P('horror', 'excavation', 'Cursed excavation', ['caves', 'ruins', 'mixed'], ['line', 'branching', 'horseshoe'], ['tunnel', 'cavern', 'chamber', 'story', 'storage'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'tomb', 'crypt', 'storage'], halls: ['tomb', 'temple', 'sunken_hall'], small: ['storage', 'field_tent', 'crypt'], deep: ['tomb', 'ritual', 'catacomb'], outdoor: ['quarry', 'desert', 'rocky_desert'], caves: ['cave', 'catacomb', 'copper_mine'], boss: ['ritual', 'sunken_hall'] },
    'The dig camp on the surface, the cut and the first chambers below it, the sealed inner tomb at the bottom of the shaft.',
    { landmarks: ['excavator', 'mine_cart', 'stele'], scene: ['bronze_tools', 'clay_tablets', 'lantern'] }),
  P('horror', 'ship', 'Derelict ship', ['indoor'], ['line', 'ring', 'branching'], ['junction', 'maintenance', 'storage', 'story', 'ambush'],
    { entry: ['ship_corridor', 'storage'], core: ['ship_corridor', 'hotel_room', 'cafeteria', 'bathroom'], halls: ['warehouse', 'cafeteria', 'engine'], small: ['storage', 'bathroom', 'maintenance'], deep: ['engine', 'generator', 'ship_bridge'], outdoor: ['ship_deck'], caves: ['maintenance'], boss: ['engine', 'warehouse'] },
    'The gangway and the deck above, cabins and the mess along narrow passages, cargo holds and the engine room in the bottom of the hull.',
    { landmarks: ['anchor', 'chain_hoist', 'shipping_crate'], scene: ['luggage_pile', 'fishing_net', 'suitcase'] }),
  P('horror', 'dark_hospital', 'Dark hospital', ['indoor', 'mixed'], ['hub', 'branching', 'line'], ['story', 'storage', 'ambush', 'checkpoint', 'atrium'],
    { entry: ['clinic', 'abandoned_hospital'], core: ['ward', 'abandoned_hospital', 'clinic', 'bathroom'], halls: ['abandoned_hospital', 'chapel', 'ward'], small: ['bathroom', 'storage', 'morgue'], deep: ['operating', 'morgue', 'quarantine'], outdoor: ['courtyard', 'garden'], caves: ['sewer'], boss: ['flesh_pit', 'chapel'] },
    'The lobby and clinics at the front, wards along dim corridors, surgery and the morgue in the basement.',
    { landmarks: ['surgical_lamp', 'vitals_monitor', 'stretcher_field'], scene: ['medical_waste_bin', 'surgical_tray', 'corpse_covered'] }),

  // ---------------------------------------------------------------- military
  P('military', 'forward_base', 'Forward operating base', ['mixed', 'wilderness'], ['hub', 'grid', 'ring'], ['checkpoint', 'defence', 'courtyard', 'storage', 'control'],
    { entry: ['field_tent', 'security'], core: ['barracks', 'field_tent', 'depot', 'storage'], halls: ['hangar', 'depot', 'military_facility'], small: ['storage', 'armory', 'field_tent'], deep: ['command', 'armory', 'security'], outdoor: ['checkpoint', 'motor_pool', 'trench'], caves: ['bunker'], boss: ['hangar', 'motor_pool'] },
    'A gate and sandbagged posts at the wire, tents and the motor pool inside, the command post and armoury at the centre.',
    { landmarks: ['tent_military', 'radar_truck', 'antenna_mast', 'jeep_military'], scene: ['supply_crates', 'camo_net', 'ration_boxes'] }),
  P('military', 'command_bunker', 'Command bunker', ['indoor', 'caves'], ['line', 'hub', 'branching'], ['checkpoint', 'control', 'storage', 'defence', 'maintenance'],
    { entry: ['security', 'bunker'], core: ['bunker', 'barracks', 'server', 'storage'], halls: ['bunker', 'military_facility', 'depot'], small: ['armory', 'storage', 'server'], deep: ['command', 'generator', 'armory'], outdoor: ['checkpoint', 'trench'], caves: ['bunker', 'maintenance'], boss: ['military_facility', 'bunker'] },
    'Guard posts and a blast door at the top, quarters and stores along the tunnels, the war room and generator deepest down.',
    { landmarks: ['command_console', 'map_board', 'comms_station'], scene: ['tactical_table', 'supply_crates', 'bunk_bed'] }),
  P('military', 'hangar_base', 'Air base', ['mixed', 'indoor'], ['hub', 'grid', 'lanes'], ['hall', 'checkpoint', 'longrange', 'storage', 'control'],
    { entry: ['security', 'office'], core: ['barracks', 'depot', 'storage', 'office'], halls: ['hangar', 'depot', 'military_facility'], small: ['storage', 'armory', 'security'], deep: ['command', 'control', 'hangar'], outdoor: ['motor_pool', 'extraction', 'checkpoint'], caves: ['maintenance'], boss: ['hangar', 'extraction'] },
    'The gate and offices by the road, crew quarters behind them, hangars and the control tower out on the apron.',
    { landmarks: ['fighter_jet', 'helicopter', 'radar_dish', 'fuel_tank'], scene: ['oxygen_tanks', 'weapon_case', 'supply_crates'] }),
  P('military', 'naval_yard', 'Naval yard', ['mixed', 'indoor'], ['line', 'grid', 'hub'], ['hall', 'storage', 'checkpoint', 'longrange', 'control'],
    { entry: ['security', 'office'], core: ['warehouse', 'storage', 'barracks', 'depot'], halls: ['warehouse', 'loading_bay', 'hangar'], small: ['storage', 'armory', 'security'], deep: ['command', 'armory', 'engine'], outdoor: ['harbour', 'shipyard', 'checkpoint'], caves: ['maintenance', 'sewer'], boss: ['shipyard', 'warehouse'] },
    'Guarded gates on the land side, sheds and stores along the quays, the dry dock and command building at the water.',
    { landmarks: ['patrol_boat', 'submarine', 'mobile_crane', 'cargo_container'], scene: ['shipping_crate', 'supply_crates', 'fuel_tank'] }),
  P('military', 'military_prison', 'Military prison', ['indoor', 'fortress'], ['grid', 'hub', 'line'], ['checkpoint', 'defence', 'hall', 'control', 'storage'],
    { entry: ['security', 'checkpoint'], core: ['cellblock', 'barracks', 'locker_room', 'cafeteria'], halls: ['cellblock', 'military_facility', 'cafeteria'], small: ['storage', 'security', 'armory'], deep: ['command', 'cellblock', 'armory'], outdoor: ['checkpoint', 'yard'], caves: ['bunker'], boss: ['cellblock', 'military_facility'] },
    'The sally port and guard room first, cell blocks round an exercise yard, the warden and the high-security block last.',
    { landmarks: ['boom_barrier', 'spotlight', 'jersey_barrier'], scene: ['bunk_bed', 'lockers', 'table_overturned'] }),
  P('military', 'research_site', 'Military research site', ['indoor', 'mixed'], ['line', 'hub', 'branching'], ['checkpoint', 'control', 'story', 'storage', 'hall'],
    { entry: ['security', 'office'], core: ['lab', 'military_facility', 'server', 'office'], halls: ['military_facility', 'hangar', 'lab'], small: ['server', 'storage', 'security'], deep: ['reactor', 'corrupted_lab', 'command'], outdoor: ['checkpoint', 'motor_pool'], caves: ['bunker', 'maintenance'], boss: ['hangar', 'reactor'] },
    'Fences and security at the edge, offices and labs inside, the test chamber and the reactor behind the last checkpoint.',
    { landmarks: ['containment_chamber', 'tesla_device', 'radar_dish'], scene: ['weapon_case', 'lab_bench', 'scattered_papers'] }),
  P('military', 'arctic_station', 'Arctic base', ['mixed', 'wilderness'], ['hub', 'line', 'branching'], ['checkpoint', 'storage', 'control', 'courtyard', 'defence'],
    { entry: ['security', 'bunker'], core: ['barracks', 'bunker', 'storage', 'cafeteria'], halls: ['hangar', 'depot', 'military_facility'], small: ['storage', 'armory', 'server'], deep: ['command', 'generator', 'armory'], outdoor: ['snowfield', 'tundra', 'glacier'], caves: ['ice_cave', 'bunker'], boss: ['hangar', 'snowfield'] },
    'Huts joined by covered ways round a frozen yard, the vehicle shed by the gate, the radar room and generator on the far side.',
    { landmarks: ['radar_dish', 'antenna_mast', 'generator_trailer'], scene: ['oxygen_tanks', 'supply_crates', 'snowdrift'] }),
  P('military', 'training_camp', 'Training camp', ['mixed', 'wilderness'], ['grid', 'ring', 'lanes'], ['courtyard', 'arena', 'storage', 'checkpoint', 'defence'],
    { entry: ['security', 'field_tent'], core: ['barracks', 'locker_room', 'cafeteria', 'storage'], halls: ['depot', 'military_facility', 'cafeteria'], small: ['storage', 'armory', 'bathroom'], deep: ['armory', 'command', 'depot'], outdoor: ['trench', 'checkpoint', 'motor_pool'], caves: ['bunker'], boss: ['military_facility', 'trench'] },
    'Barracks and the mess round a parade ground, firing ranges and trenches beyond, the armoury in its own guarded block.',
    { landmarks: ['target_dummy', 'tent_military', 'artillery_gun'], scene: ['target_dummy', 'ammo_cache', 'shell_casings'] }),
  P('military', 'weapons_depot', 'Abandoned weapons depot', ['indoor', 'caves', 'mixed'], ['grid', 'line', 'hub'], ['storage', 'hall', 'maintenance', 'ambush', 'checkpoint'],
    { entry: ['security', 'depot'], core: ['depot', 'storage', 'armory', 'maintenance'], halls: ['depot', 'warehouse', 'hangar'], small: ['armory', 'storage', 'maintenance'], deep: ['armory', 'bunker', 'generator'], outdoor: ['motor_pool', 'checkpoint'], caves: ['bunker', 'mine'], boss: ['warehouse', 'hangar'] },
    'A loading yard at the gate, long store halls behind it, the sealed magazines dug deepest into the hill.',
    { landmarks: ['tank', 'apc', 'cargo_container'], scene: ['ammo_cache', 'weapon_case', 'supply_crates'] }),
  P('military', 'border_post', 'Border post', ['mixed', 'wilderness', 'fortress'], ['line', 'horseshoe', 'branching'], ['checkpoint', 'defence', 'courtyard', 'overlook', 'storage'],
    { entry: ['security', 'field_tent'], core: ['barracks', 'security', 'storage', 'office'], halls: ['depot', 'military_facility'], small: ['storage', 'armory', 'security'], deep: ['command', 'armory', 'bunker'], outdoor: ['checkpoint', 'trench', 'mountain'], caves: ['bunker', 'cave'], boss: ['checkpoint', 'military_facility'] },
    'The barrier and customs hut on the road, the barracks behind them, a watchtower and command bunker on the high ground.',
    { landmarks: ['boom_barrier', 'spotting_scope', 'roadblock'], scene: ['roadblock', 'jersey_barrier', 'map_board'] }),

  // ---------------------------------------------------------------- science fiction
  P('scifi', 'space_station', 'Orbital station', ['indoor'], ['ring', 'hub', 'line'], ['junction', 'control', 'atrium', 'maintenance', 'story'],
    { entry: ['ship_corridor', 'cryo_bay'], core: ['space_station', 'lab', 'observation_deck', 'holo_suite'], halls: ['space_station', 'observation_deck', 'reactor'], small: ['cryo_bay', 'server', 'ship_corridor'], deep: ['reactor', 'ship_bridge', 'server'], outdoor: ['terraform'], caves: ['alien_facility'], boss: ['reactor', 'space_station'] },
    'Docking bays on the rim, labs and living rings round the hub, the reactor and command deck at the core.',
    { landmarks: ['holo_table', 'quantum_core', 'transport_pod'], scene: ['scifi_crate', 'energy_cells', 'research_hologram'] }),
  P('scifi', 'starship', 'Starship', ['indoor'], ['line', 'ring', 'branching'], ['junction', 'maintenance', 'control', 'storage', 'checkpoint'],
    { entry: ['ship_corridor', 'cryo_bay'], core: ['ship_corridor', 'cryo_bay', 'holo_suite', 'lab'], halls: ['space_station', 'observation_deck', 'reactor'], small: ['ship_corridor', 'server', 'cryo_bay'], deep: ['ship_bridge', 'reactor', 'teleporter'], outdoor: ['terraform'], caves: ['alien_facility'], boss: ['reactor', 'ship_bridge'] },
    'The airlock and cargo deck at the stern, crew decks along the spine, the bridge forward and the engines aft.',
    { landmarks: ['shuttle_craft', 'escape_pod', 'nav_console'], scene: ['scifi_crate', 'repair_station', 'power_cell'] }),
  P('scifi', 'research_colony', 'Research colony', ['mixed', 'indoor'], ['hub', 'branching', 'grid'], ['control', 'story', 'courtyard', 'storage', 'checkpoint'],
    { entry: ['cryo_bay', 'ship_corridor'], core: ['lab', 'holo_suite', 'space_station', 'server'], halls: ['space_station', 'lab', 'observation_deck'], small: ['server', 'cryo_bay', 'ship_corridor'], deep: ['corrupted_lab', 'reactor', 'teleporter'], outdoor: ['alien_world', 'terraform'], caves: ['alien_facility', 'hive'], boss: ['corrupted_lab', 'alien_facility'] },
    'Landing pads outside, domes joined by tubes round a central hall, the sealed research wing out on the far side.',
    { landmarks: ['comm_array', 'transport_pod', 'scifi_generator'], scene: ['research_hologram', 'specimen_jars', 'scifi_crate'] }),
  P('scifi', 'terraform_plant', 'Terraforming plant', ['mixed', 'indoor'], ['grid', 'hub', 'line'], ['hall', 'control', 'maintenance', 'longrange', 'storage'],
    { entry: ['ship_corridor', 'server'], core: ['terraform', 'reactor', 'server', 'lab'], halls: ['reactor', 'space_station', 'terraform'], small: ['server', 'ship_corridor', 'cryo_bay'], deep: ['reactor', 'teleporter', 'ship_bridge'], outdoor: ['terraform', 'alien_world'], caves: ['alien_facility'], boss: ['reactor', 'terraform'] },
    'Intakes and pumps out on the surface, processors in great halls, the control core shielded at the centre.',
    { landmarks: ['scifi_generator', 'life_support', 'comm_array'], scene: ['power_cell', 'repair_station', 'energy_cells'] }),
  P('scifi', 'alien_world', 'Alien world', ['wilderness', 'caves', 'mixed'], ['branching', 'horseshoe', 'ring'], ['cavern', 'longrange', 'courtyard', 'tunnel', 'chamber'],
    { entry: ['ship_corridor', 'cryo_bay'], core: ['alien_facility', 'hive', 'lab'], halls: ['alien_facility', 'hive'], small: ['cryo_bay', 'ship_corridor'], deep: ['hive', 'alien_facility'], outdoor: ['alien_world', 'terraform'], caves: ['hive', 'alien_facility'], boss: ['hive', 'alien_facility'] },
    'A crashed lander on the plain, alien growth thickening towards the ruins, the hive at the heart of the valley.',
    { landmarks: ['alien_craft', 'alien_artifact', 'biomech_pillar'], scene: ['organic_growth', 'alien_machine', 'escape_pod'] }),
  P('scifi', 'mining_outpost', 'Asteroid mining outpost', ['caves', 'indoor', 'mixed'], ['line', 'branching', 'grid'], ['tunnel', 'hall', 'maintenance', 'storage', 'cavern'],
    { entry: ['ship_corridor', 'cryo_bay'], core: ['space_station', 'server', 'storage', 'lab'], halls: ['reactor', 'space_station', 'warehouse'], small: ['storage', 'server', 'ship_corridor'], deep: ['reactor', 'alien_facility', 'teleporter'], outdoor: ['terraform', 'alien_world'], caves: ['mine', 'alien_facility'], boss: ['reactor', 'alien_facility'] },
    'The dock and crew quarters at the top, ore processing below, the deepest shafts where something was dug up.',
    { landmarks: ['mining_drill', 'mining_vehicle', 'ore_vein'], scene: ['scifi_crate', 'mine_cart', 'power_cell'] }),
  P('scifi', 'ai_core', 'Machine intelligence core', ['indoor'], ['ring', 'grid', 'hub'], ['control', 'junction', 'hall', 'checkpoint', 'maintenance'],
    { entry: ['server', 'ship_corridor'], core: ['server', 'holo_suite', 'lab', 'space_station'], halls: ['server', 'reactor', 'space_station'], small: ['server', 'ship_corridor', 'cryo_bay'], deep: ['reactor', 'teleporter', 'corrupted_lab'], outdoor: ['terraform'], caves: ['alien_facility'], boss: ['reactor', 'server'] },
    'Maintenance halls on the outside, server rings inside them, the core chamber behind layered security.',
    { landmarks: ['ai_terminal', 'quantum_core', 'robot_arm'], scene: ['android_charger', 'drone_dock', 'repair_station'] }),
  P('scifi', 'megacity', 'Dystopian megacity block', ['town', 'indoor', 'mixed'], ['grid', 'lanes', 'hub'], ['junction', 'courtyard', 'storage', 'control', 'ambush'],
    { entry: ['cyberpunk', 'security'], core: ['cyberpunk', 'server', 'office', 'apartment'], halls: ['cyberpunk', 'atrium', 'parking'], small: ['server', 'storage', 'bathroom'], deep: ['server', 'security', 'lab'], outdoor: ['street', 'rooftop', 'walkway'], caves: ['subway', 'sewer'], boss: ['parking', 'cyberpunk'] },
    'Neon streets at the bottom of the towers, flats and back-alley shops above them, the corporate floors locked at the top.',
    { landmarks: ['hover_car', 'holo_projector', 'vending_machine'], scene: ['neon_sign', 'drone_dock', 'scifi_crate'] }),

  // ---------------------------------------------------------------- fantasy and medieval
  P('fantasy', 'castle', 'Castle', ['fortress', 'indoor'], ['ring', 'hub', 'horseshoe'], ['courtyard', 'hall', 'defence', 'overlook', 'storage'],
    { entry: ['hall', 'stable'], core: ['castle_hall', 'hall', 'tower', 'tavern'], halls: ['castle_hall', 'throne_room', 'castle_keep'], small: ['tower', 'dungeon_cell', 'storage'], deep: ['throne_room', 'castle_keep', 'dungeon_cell'], outdoor: ['courtyard', 'ruin'], caves: ['crypt', 'cave'], boss: ['throne_room', 'castle_keep'] },
    'The gatehouse and outer ward first, stables and the great hall round the courtyard, the keep and throne room last, the dungeon below.',
    { landmarks: ['statue_knight', 'banner_pole', 'well', 'catapult'], scene: ['weapon_rack_medieval', 'barrels_stack', 'armor_stand'] }),
  P('fantasy', 'dungeon', 'Dungeon', ['caves', 'indoor'], ['line', 'branching', 'grid'], ['tunnel', 'chamber', 'ambush', 'storage', 'keyroom'],
    { entry: ['dungeon_cell', 'crypt'], core: ['dungeon_cell', 'crypt', 'trap_room', 'treasure'], halls: ['sunken_hall', 'hall', 'crypt'], small: ['dungeon_cell', 'crypt', 'vault'], deep: ['treasure', 'vault', 'magic'], outdoor: ['ruin'], caves: ['cave', 'crystal_cave', 'crypt'], boss: ['boss_arena', 'magic'] },
    'Guard rooms by the stair down, cells and torture rooms along the passages, the treasury and the lair at the bottom.',
    { landmarks: ['treasure_chest', 'stone_altar', 'gargoyle'], scene: ['chest_wood', 'barrel_wood', 'hanging_chains'] }),
  P('fantasy', 'village', 'Village under a spell', ['town', 'wilderness'], ['grid', 'ring', 'branching'], ['courtyard', 'story', 'storage', 'defence', 'chamber'],
    { entry: ['village_house', 'stable'], core: ['village_house', 'tavern', 'stable', 'longhouse'], halls: ['tavern', 'longhouse', 'temple'], small: ['village_house', 'storage', 'stable'], deep: ['temple', 'magic', 'crypt'], outdoor: ['village_street', 'forest', 'farm_village'], caves: ['cave', 'crypt'], boss: ['temple', 'magic'] },
    'Cottages along the lane, the inn and the well on the green, the shrine and the old barrow at the edge of the woods.',
    { landmarks: ['well', 'market_stall', 'hay_bales', 'runestone'], scene: ['basket_apples', 'grain_barrel', 'hand_cart'] }),
  P('fantasy', 'wizard_tower', 'Wizard’s tower', ['indoor', 'fortress'], ['line', 'hub', 'horseshoe'], ['overlook', 'chamber', 'story', 'storage', 'keyroom'],
    { entry: ['hall', 'old_library'], core: ['magic', 'old_library', 'tower', 'hall'], halls: ['magic', 'castle_hall', 'old_library'], small: ['tower', 'storage', 'vault'], deep: ['magic', 'puzzle_room', 'vault'], outdoor: ['courtyard', 'ruin', 'forest'], caves: ['crystal_cave', 'crypt'], boss: ['magic', 'boss_arena'] },
    'The door ward and the library below, workrooms and stores up the stair, the summoning chamber at the very top.',
    { landmarks: ['spellbook_lectern', 'crystal_cluster', 'alchemy_table'], scene: ['potions', 'scroll_rack', 'cauldron'] }),
  P('fantasy', 'cathedral', 'Fallen cathedral', ['indoor', 'ruins', 'fortress'], ['hub', 'line', 'horseshoe'], ['atrium', 'chamber', 'story', 'overlook', 'courtyard'],
    { entry: ['temple', 'hall'], core: ['temple', 'old_library', 'crypt', 'hall'], halls: ['temple', 'castle_hall', 'sunken_hall'], small: ['crypt', 'storage', 'tower'], deep: ['crypt', 'magic', 'treasure'], outdoor: ['courtyard', 'ruin'], caves: ['crypt', 'cave'], boss: ['temple', 'boss_arena'] },
    'The great door and nave first, chapels and the cloister to the sides, the reliquary and the crypt beneath the altar.',
    { landmarks: ['stone_altar', 'reliquary', 'statue_knight'], scene: ['candles_floor', 'ritual_objects', 'tombstone'] }),
  P('fantasy', 'mountain_hold', 'Underground kingdom', ['caves', 'indoor', 'fortress'], ['branching', 'hub', 'line'], ['hall', 'tunnel', 'cavern', 'defence', 'storage'],
    { entry: ['hall', 'dungeon_cell'], core: ['hall', 'castle_hall', 'longhouse', 'storage'], halls: ['castle_hall', 'sunken_hall', 'throne_room'], small: ['storage', 'vault', 'dungeon_cell'], deep: ['throne_room', 'treasure', 'vault'], outdoor: ['mountain', 'ruin'], caves: ['crystal_cave', 'cave', 'mine'], boss: ['throne_room', 'boss_arena'] },
    'A carved gate in the cliff, halls and forges along the main road, the deep mines and the king’s hall at the root of the mountain.',
    { landmarks: ['forge', 'anvil', 'mine_cart', 'crystal_cluster'], scene: ['ore_vein', 'barrels_stack', 'weapon_rack_medieval'] }),
  P('fantasy', 'walled_town', 'Walled town under siege', ['town', 'fortress'], ['grid', 'ring', 'hub'], ['courtyard', 'defence', 'storage', 'junction', 'story'],
    { entry: ['stable', 'hall'], core: ['village_house', 'tavern', 'hall', 'stable'], halls: ['castle_hall', 'tavern', 'temple'], small: ['village_house', 'storage', 'tower'], deep: ['castle_keep', 'temple', 'tower'], outdoor: ['village_street', 'courtyard', 'ruin'], caves: ['crypt', 'cave'], boss: ['castle_keep', 'courtyard'] },
    'The breached gate and burning outer streets, the market square in the middle, the citadel on the hill at the back.',
    { landmarks: ['catapult', 'market_stall', 'banner_pole'], scene: ['barrels_stack', 'hand_cart', 'weapon_rack_medieval'] }),

  // ---------------------------------------------------------------- ancient
  P('ancient', 'temple_complex', 'Temple complex', ['ruins', 'town', 'fortress'], ['hub', 'line', 'horseshoe'], ['courtyard', 'atrium', 'chamber', 'story', 'keyroom'],
    { entry: ['bronze_house', 'temple'], core: ['temple', 'bronze_house', 'harbour_store', 'tomb'], halls: ['temple', 'palace', 'minoan'], small: ['tomb', 'bronze_house'], deep: ['temple', 'tomb'], outdoor: ['temple_court', 'market', 'meso_street'], caves: ['tomb', 'copper_mine'], boss: ['temple', 'ziggurat'] },
    'A processional way from the gate, courts and priests’ houses either side, the sanctuary raised at the far end.',
    { landmarks: ['obelisk', 'stele', 'offering_table', 'incense_burner'], scene: ['ceremonial_vessel', 'urn_ancient', 'ritual_objects'] }),
  P('ancient', 'tomb', 'Royal tomb', ['ruins', 'caves', 'indoor'], ['line', 'branching', 'horseshoe'], ['tunnel', 'chamber', 'keyroom', 'story', 'storage'],
    { entry: ['temple', 'tomb'], core: ['tomb', 'bronze_house', 'crypt'], halls: ['tomb', 'temple', 'sunken_hall'], small: ['tomb', 'crypt'], deep: ['tomb', 'treasure', 'vault'], outdoor: ['necropolis', 'pyramid', 'desert'], caves: ['tomb', 'cave'], boss: ['tomb', 'temple'] },
    'A mortuary temple at the entrance, a long descending passage, false chambers, and the burial chamber sealed at the end.',
    { landmarks: ['sarcophagus', 'mummy_case', 'golden_idol'], scene: ['urn_ancient', 'storage_jars', 'treasure_pile'] }),
  P('ancient', 'buried_city', 'Buried city', ['ruins', 'town', 'caves'], ['grid', 'branching', 'hub'], ['courtyard', 'chamber', 'junction', 'story', 'storage'],
    { entry: ['bronze_house', 'harbour_store'], core: ['bronze_house', 'bronze_workshop', 'harbour_store', 'tomb'], halls: ['palace', 'temple', 'minoan'], small: ['bronze_house', 'tomb'], deep: ['palace', 'temple', 'tomb'], outdoor: ['indus_street', 'market', 'egypt_street'], caves: ['tomb', 'copper_mine'], boss: ['palace', 'temple'] },
    'Streets of houses and workshops round a market, the granary and wells near the gate, the palace and temple on the mound.',
    { landmarks: ['well', 'grinding_stone', 'pottery_wheel', 'stele'], scene: ['pottery_group', 'storage_jars', 'grain_basket'] }),
  P('ancient', 'palace', 'Palace of the old kings', ['fortress', 'town', 'indoor'], ['hub', 'ring', 'horseshoe'], ['atrium', 'courtyard', 'hall', 'story', 'keyroom'],
    { entry: ['bronze_house', 'palace'], core: ['palace', 'minoan', 'bronze_house', 'harbour_store'], halls: ['palace', 'minoan', 'temple'], small: ['bronze_house', 'harbour_store', 'tomb'], deep: ['palace', 'temple', 'treasure'], outdoor: ['palace_court', 'citadel', 'garden'], caves: ['tomb'], boss: ['palace', 'temple'] },
    'Stores and workshops round the outer court, reception halls past the gate, the throne room and royal rooms at the heart.',
    { landmarks: ['throne', 'chariot', 'obelisk'], scene: ['trade_goods', 'cylinder_seals', 'ceremonial_vessel'] }),
  P('ancient', 'harbour_town', 'Ancient harbour town', ['town', 'mixed'], ['line', 'grid', 'branching'], ['courtyard', 'storage', 'junction', 'story', 'defence'],
    { entry: ['harbour_store', 'bronze_house'], core: ['harbour_store', 'bronze_house', 'bronze_workshop'], halls: ['harbour_store', 'palace', 'temple'], small: ['bronze_house', 'harbour_store'], deep: ['temple', 'palace'], outdoor: ['harbour', 'market', 'canal'], caves: ['tomb', 'copper_mine'], boss: ['harbour', 'temple'] },
    'Quays and warehouses on the water, the market and houses up the slope, the harbour temple on the headland.',
    { landmarks: ['anchor', 'sailing_ship', 'trade_goods'], scene: ['amphorae', 'fishing_net', 'storage_jars'] }),
  P('ancient', 'citadel', 'Hill citadel', ['fortress', 'ruins'], ['ring', 'horseshoe', 'line'], ['defence', 'courtyard', 'overlook', 'storage', 'hall'],
    { entry: ['bronze_house', 'harbour_store'], core: ['bronze_house', 'palace', 'bronze_workshop'], halls: ['palace', 'temple'], small: ['bronze_house', 'tomb'], deep: ['palace', 'temple'], outdoor: ['citadel', 'bronze_fort', 'palace_court'], caves: ['tomb', 'copper_mine'], boss: ['palace', 'citadel'] },
    'A ramp up to the gate, barracks and stores inside the walls, the hall of the ruler at the summit.',
    { landmarks: ['chariot', 'boundary_stone', 'stele'], scene: ['bronze_weapons', 'storage_jars', 'bronze_tools'] }),
  P('ancient', 'necropolis', 'City of the dead', ['ruins', 'caves'], ['grid', 'branching', 'line'], ['chamber', 'courtyard', 'tunnel', 'story', 'keyroom'],
    { entry: ['temple', 'tomb'], core: ['tomb', 'temple', 'crypt'], halls: ['temple', 'tomb'], small: ['tomb', 'crypt'], deep: ['tomb', 'treasure'], outdoor: ['necropolis', 'pyramid', 'desert'], caves: ['tomb', 'cave'], boss: ['pyramid', 'temple'] },
    'Embalmers’ houses at the edge, streets of tombs inward, the great pyramid and its burial shafts at the centre.',
    { landmarks: ['obelisk', 'sarcophagus', 'mummy_case'], scene: ['urn_ancient', 'offering_table', 'storage_jars'] }),

  // ---------------------------------------------------------------- prehistoric
  P('prehistoric', 'jungle_valley', 'Lost jungle valley', ['wilderness', 'mixed'], ['branching', 'horseshoe', 'ring'], ['longrange', 'courtyard', 'cavern', 'tunnel', 'chamber'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'cabin', 'storage'], halls: ['hangar', 'lab'], small: ['field_tent', 'storage'], deep: ['lab', 'bunker'], outdoor: ['jungle', 'fern_forest', 'watering_hole', 'floodplain'], caves: ['dino_cave', 'cave'], boss: ['nesting', 'volcanic_island'] },
    'The expedition camp at the river, game trails through thick jungle, the predator’s ground at the head of the valley.',
    { landmarks: ['tree_jungle', 'tree_prehistoric', 'tree_fern', 'rock_arch'], scene: ['dino_fossil', 'ferns', 'log_fallen'] }),
  P('prehistoric', 'research_park', 'Overrun research park', ['mixed', 'wilderness', 'indoor'], ['hub', 'branching', 'grid'], ['checkpoint', 'control', 'courtyard', 'storage', 'hall'],
    { entry: ['security', 'office'], core: ['lab', 'storage', 'office', 'cafeteria'], halls: ['hangar', 'lab', 'warehouse'], small: ['storage', 'server', 'field_tent'], deep: ['lab', 'control', 'generator'], outdoor: ['jungle', 'fern_prairie', 'cretaceous'], caves: ['dino_cave', 'cave'], boss: ['nesting', 'fern_prairie'] },
    'The visitor gate and centre first, paddocks behind high fences, the control room and hatchery on the far side.',
    { landmarks: ['fence_chainlink', 'jeep_military', 'generator_portable'], scene: ['lab_bench', 'specimen_jars', 'supply_crates'] }),
  P('prehistoric', 'volcanic_valley', 'Volcanic valley', ['wilderness', 'caves'], ['line', 'horseshoe', 'branching'], ['longrange', 'cavern', 'tunnel', 'overlook', 'chamber'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'storage', 'cabin'], halls: ['hangar', 'lab'], small: ['field_tent', 'storage'], deep: ['bunker', 'lab'], outdoor: ['volcanic', 'lava_field', 'cretaceous', 'fossil_bed'], caves: ['volcanic_cave', 'dino_cave'], boss: ['volcanic_island', 'volcanic'] },
    'Ash plains at the valley mouth, steaming streams in the middle, the lava fields and the crater ridge at the end.',
    { landmarks: ['rock_arch', 'tree_prehistoric', 'lava_rocks'], scene: ['dino_fossil', 'rocks_small', 'log_fallen'] }),
  P('prehistoric', 'nesting_grounds', 'Nesting grounds', ['wilderness', 'mixed'], ['ring', 'hub', 'branching'], ['longrange', 'courtyard', 'chamber', 'cavern', 'ambush'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'storage'], halls: ['hangar'], small: ['field_tent', 'storage'], deep: ['field_tent', 'lab'], outdoor: ['nesting', 'fern_prairie', 'migration', 'watering_hole'], caves: ['dino_cave', 'cave'], boss: ['nesting', 'migration'] },
    'Open grazing land at the edge, the water hole in the middle, the nests guarded in the sheltered hollow.',
    { landmarks: ['bird_nest', 'tree_prehistoric', 'termite_mound'], scene: ['dino_fossil', 'tall_grass', 'branches_pile'] }),
  P('prehistoric', 'dig_site', 'Fossil dig site', ['wilderness', 'caves', 'mixed'], ['line', 'branching', 'horseshoe'], ['storage', 'tunnel', 'chamber', 'story', 'courtyard'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'storage', 'lab'], halls: ['hangar', 'lab'], small: ['field_tent', 'storage'], deep: ['lab', 'bunker'], outdoor: ['fossil_bed', 'quarry', 'badlands'], caves: ['dino_cave', 'cave'], boss: ['fossil_bed', 'quarry'] },
    'The camp and finds tent by the track, trenches and the quarry face beyond, a deep cave where the dig broke through.',
    { landmarks: ['excavator', 'dino_fossil', 'scaffolding'], scene: ['dino_fossil', 'field_kit', 'wheelbarrow'] }),
  P('prehistoric', 'cave_tribe', 'Cave dwellers’ valley', ['caves', 'wilderness'], ['branching', 'hub', 'ring'], ['cavern', 'tunnel', 'chamber', 'courtyard', 'story'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'longhouse'], halls: ['longhouse'], small: ['field_tent'], deep: ['field_tent', 'longhouse'], outdoor: ['steppe', 'mammoth_plain', 'river'], caves: ['cave', 'dino_cave', 'ice_cave'], boss: ['mammoth_plain', 'glacial_valley'] },
    'Hunting grounds on the plain, the camp at the cave mouth, painted chambers and the sacred hall deep inside.',
    { landmarks: ['fire_pit', 'rock_arch', 'stalagmites'], scene: ['campfire', 'branches_pile', 'animal_den'] }),
  P('prehistoric', 'river_delta', 'River delta', ['wilderness', 'mixed'], ['line', 'branching', 'ring'], ['longrange', 'courtyard', 'chamber', 'tunnel', 'overlook'],
    { entry: ['field_tent', 'cabin'], core: ['field_tent', 'cabin', 'storage'], halls: ['hangar'], small: ['field_tent', 'storage'], deep: ['bunker', 'lab'], outdoor: ['floodplain', 'ancient_river', 'tar_pit', 'prehistoric_coast'], caves: ['dino_cave', 'cave'], boss: ['floodplain', 'tar_pit'] },
    'Sandbanks at the river mouth, channels and reed beds inland, the tar pits and predator ground upstream.',
    { landmarks: ['river_boat', 'tree_mangrove', 'driftwood'], scene: ['reeds', 'log_fallen', 'dino_fossil'] }),

  // ---------------------------------------------------------------- industrial
  P('industrial', 'factory', 'Factory', ['indoor', 'mixed'], ['grid', 'line', 'hub'], ['hall', 'maintenance', 'control', 'storage', 'overlook'],
    { entry: ['office', 'locker_room'], core: ['factory', 'storage', 'maintenance', 'engine'], halls: ['factory', 'warehouse', 'loading_bay'], small: ['maintenance', 'storage', 'generator'], deep: ['control', 'generator', 'engine'], outdoor: ['scaffold_yard', 'motor_pool'], caves: ['maintenance', 'mine'], boss: ['factory', 'engine'] },
    'Offices and lockers at the gate, raw stock in, the production line through the great hall, finished goods out to the loading bays; the control room overlooks the line.',
    { landmarks: ['conveyor', 'hydraulic_press', 'jib_crane', 'forklift'], scene: ['pallet_rack', 'maintenance_cart', 'welding_cart'] }),
  P('industrial', 'refinery', 'Desert refinery', ['mixed', 'indoor'], ['grid', 'line', 'lanes'], ['hall', 'longrange', 'control', 'maintenance', 'storage'],
    { entry: ['office', 'security'], core: ['engine', 'generator', 'control', 'storage'], halls: ['factory', 'warehouse', 'loading_bay'], small: ['maintenance', 'generator', 'storage'], deep: ['control', 'engine', 'generator'], outdoor: ['scaffold_yard', 'walkway', 'desert'], caves: ['maintenance'], boss: ['factory', 'scaffold_yard'] },
    'The tanker gate and offices, storage tanks in rows, the cracking towers on walkways, the control room in the middle of it all.',
    { landmarks: ['storage_tank', 'pressure_tank', 'fuel_tank'], scene: ['pipe_junction', 'pump', 'oil_stain'] }),
  P('industrial', 'power_plant', 'Power station', ['indoor', 'mixed'], ['hub', 'line', 'grid'], ['hall', 'control', 'maintenance', 'checkpoint', 'storage'],
    { entry: ['security', 'office'], core: ['generator', 'engine', 'control', 'maintenance'], halls: ['factory', 'engine', 'generator'], small: ['maintenance', 'storage', 'server'], deep: ['control', 'generator', 'reactor'], outdoor: ['scaffold_yard', 'walkway'], caves: ['maintenance'], boss: ['engine', 'generator'] },
    'The gatehouse and coal or fuel yard first, the turbine hall in the middle, the control room and the switchyard beyond.',
    { landmarks: ['transformer', 'industrial_fan', 'pressure_tank'], scene: ['cable_spool', 'breaker_panel', 'maintenance_cart'] }),
  P('industrial', 'mine', 'Deep mine', ['caves', 'mixed'], ['line', 'branching', 'horseshoe'], ['tunnel', 'cavern', 'maintenance', 'storage', 'hall'],
    { entry: ['locker_room', 'office'], core: ['mine', 'maintenance', 'storage', 'generator'], halls: ['warehouse', 'loading_bay', 'factory'], small: ['storage', 'maintenance', 'generator'], deep: ['mine', 'generator', 'engine'], outdoor: ['quarry', 'scaffold_yard'], caves: ['mine', 'copper_mine'], boss: ['mine', 'factory'] },
    'The pithead and changing rooms at the top, the cage and main roadways below, the deepest working face at the end.',
    { landmarks: ['mine_cart', 'mining_drill', 'jib_crane'], scene: ['ore_vein', 'mine_cart', 'cable_spool'] }),
  P('industrial', 'foundry', 'Foundry', ['indoor', 'mixed'], ['line', 'grid', 'hub'], ['hall', 'maintenance', 'control', 'storage', 'overlook'],
    { entry: ['office', 'locker_room'], core: ['factory', 'engine', 'storage', 'maintenance'], halls: ['factory', 'engine', 'warehouse'], small: ['storage', 'maintenance', 'generator'], deep: ['engine', 'control', 'generator'], outdoor: ['scaffold_yard', 'motor_pool'], caves: ['mine'], boss: ['factory', 'engine'] },
    'Ore and scrap in at the yard, furnaces in the casting hall, moulds and cooling beyond, the crane control high above.',
    { landmarks: ['jib_crane', 'forge', 'machine_lathe'], scene: ['welding_cart', 'scorch_mark', 'pallet_rack'] }),
  P('industrial', 'warehouse_district', 'Warehouse district', ['town', 'mixed', 'indoor'], ['grid', 'lanes', 'ring'], ['storage', 'hall', 'courtyard', 'junction', 'ambush'],
    { entry: ['office', 'security'], core: ['warehouse', 'racked_store', 'storage', 'office'], halls: ['warehouse', 'loading_bay', 'racked_store'], small: ['storage', 'office', 'maintenance'], deep: ['warehouse', 'control', 'generator'], outdoor: ['street', 'motor_pool', 'scaffold_yard'], caves: ['sewer'], boss: ['warehouse', 'loading_bay'] },
    'Yards and roads between the sheds, offices at each front, the biggest store with its own guarded gate at the back.',
    { landmarks: ['forklift', 'cargo_container', 'cargo_truck'], scene: ['pallet_rack', 'shipping_crate', 'pallet_rack'] }),
  P('industrial', 'rail_yard', 'Rail yard', ['mixed', 'town'], ['lanes', 'line', 'grid'], ['longrange', 'storage', 'hall', 'courtyard', 'maintenance'],
    { entry: ['office', 'security'], core: ['warehouse', 'maintenance', 'storage', 'engine'], halls: ['warehouse', 'loading_bay', 'factory'], small: ['storage', 'maintenance', 'office'], deep: ['engine', 'control', 'warehouse'], outdoor: ['walkway', 'scaffold_yard', 'motor_pool'], caves: ['subway', 'sewer'], boss: ['loading_bay', 'engine'] },
    'The goods office by the road, sidings and sheds across the yard, the engine shed and signal box at the far end.',
    { landmarks: ['locomotive', 'boxcar', 'armored_train'], scene: ['shipping_crate', 'cable_spool', 'oil_stain'] }),
  P('industrial', 'chemical_plant', 'Chemical plant', ['indoor', 'mixed'], ['grid', 'hub', 'line'], ['hall', 'control', 'checkpoint', 'maintenance', 'storage'],
    { entry: ['security', 'locker_room'], core: ['lab', 'engine', 'storage', 'control'], halls: ['factory', 'warehouse', 'engine'], small: ['storage', 'maintenance', 'generator'], deep: ['quarantine', 'control', 'lab'], outdoor: ['scaffold_yard', 'walkway'], caves: ['sewer', 'maintenance'], boss: ['factory', 'quarantine'] },
    'Decontamination at the gate, mixing halls and tanks through the middle, the hazardous store sealed behind the control room.',
    { landmarks: ['storage_tank', 'pressure_tank', 'containment_chamber'], scene: ['biohazard_floor', 'pump', 'medical_waste_bin'] }),
  P('industrial', 'water_treatment', 'Water treatment works', ['indoor', 'caves', 'mixed'], ['line', 'ring', 'branching'], ['hall', 'tunnel', 'maintenance', 'control', 'storage'],
    { entry: ['office', 'locker_room'], core: ['engine', 'maintenance', 'generator', 'storage'], halls: ['engine', 'factory', 'warehouse'], small: ['maintenance', 'storage', 'generator'], deep: ['control', 'engine', 'sewer'], outdoor: ['walkway', 'scaffold_yard'], caves: ['sewer', 'maintenance'], boss: ['engine', 'sewer'] },
    'Inlet screens at the river, settling tanks and pump halls in a line, the control room and outfall tunnels last.',
    { landmarks: ['pump', 'pipe_junction', 'storage_tank'], scene: ['pipe_elbow', 'puddle', 'hose_reel'] }),

  // ---------------------------------------------------------------- post-apocalyptic
  P('postapoc', 'collapsed_city', 'Collapsed city', ['town', 'ruins'], ['grid', 'branching', 'hub'], ['courtyard', 'chamber', 'storage', 'ambush', 'overlook'],
    { entry: ['ruined_building', 'garage'], core: ['ruined_building', 'abandoned_house', 'garage', 'storage'], halls: ['ruined_building', 'parking', 'warehouse'], small: ['storage', 'garage', 'abandoned_house'], deep: ['ruined_building', 'depot', 'sewer'], outdoor: ['wasteland', 'scaffold_yard', 'badlands'], caves: ['sewer', 'subway'], boss: ['parking', 'wasteland'] },
    'Rubble-choked avenues, gutted towers either side, a crossing through the old car park to the deep ruins downtown.',
    { landmarks: ['bus_shelter', 'traffic_light', 'sedan', 'utility_pole'], scene: ['ceiling_debris', 'debris_scatter', 'shattered_glass'] }),
  P('postapoc', 'survivor_camp', 'Survivor camp', ['town', 'wilderness'], ['hub', 'ring', 'grid'], ['defence', 'courtyard', 'storage', 'checkpoint', 'story'],
    { entry: ['garage', 'depot'], core: ['garage', 'abandoned_house', 'storage', 'depot'], halls: ['warehouse', 'parking', 'ruined_building'], small: ['storage', 'garage'], deep: ['depot', 'warehouse', 'storage'], outdoor: ['wasteland', 'scaffold_yard', 'rocky_desert'], caves: ['sewer', 'mine'], boss: ['warehouse', 'wasteland'] },
    'Scrap walls and a lookout at the gate, shacks round the fire, water and fuel kept in the strongest shelter.',
    { landmarks: ['bonfire', 'water_trough', 'generator_portable'], scene: ['supply_crates', 'barrel_wood', 'mattress_dirty'] }),
  P('postapoc', 'shelter_vault', 'Fallout shelter', ['indoor', 'caves'], ['line', 'hub', 'branching'], ['checkpoint', 'storage', 'maintenance', 'control', 'story'],
    { entry: ['bunker', 'security'], core: ['bunker', 'storage', 'cafeteria', 'apartment'], halls: ['cafeteria', 'depot', 'bunker'], small: ['storage', 'bathroom', 'maintenance'], deep: ['generator', 'command', 'server'], outdoor: ['wasteland', 'badlands'], caves: ['sewer', 'mine'], boss: ['depot', 'generator'] },
    'The great door and the decontamination room, living levels below, the reactor and the overseer’s office at the bottom.',
    { landmarks: ['oxygen_tanks', 'life_support', 'generator_portable'], scene: ['ration_boxes', 'bunk_bed', 'radiation_floor'] }),
  P('postapoc', 'wasteland_outpost', 'Wasteland outpost', ['wilderness', 'town', 'mixed'], ['branching', 'ring', 'horseshoe'], ['courtyard', 'defence', 'storage', 'longrange', 'overlook'],
    { entry: ['garage', 'depot'], core: ['garage', 'depot', 'storage', 'ruined_building'], halls: ['warehouse', 'ruined_building'], small: ['storage', 'garage'], deep: ['depot', 'warehouse'], outdoor: ['wasteland', 'rocky_desert', 'badlands'], caves: ['mine', 'sewer'], boss: ['wasteland', 'badlands'] },
    'A fuel stop on the old road, a ring of wrecks for a wall, the raiders’ hold in the old depot at the back.',
    { landmarks: ['pickup_truck', 'fuel_tank', 'antenna_mast'], scene: ['oil_stain', 'tyre_tracks', 'barrel_wood'] }),
  P('postapoc', 'ruined_highway', 'Ruined highway', ['wilderness', 'ruins', 'town'], ['line', 'lanes', 'branching'], ['longrange', 'courtyard', 'ambush', 'storage', 'junction'],
    { entry: ['garage', 'ruined_building'], core: ['garage', 'ruined_building', 'storage', 'shop'], halls: ['parking', 'ruined_building', 'warehouse'], small: ['storage', 'garage'], deep: ['depot', 'parking'], outdoor: ['wasteland', 'badlands', 'rocky_desert'], caves: ['sewer', 'subway'], boss: ['parking', 'wasteland'] },
    'A jammed road with wrecks for cover, a service station halfway, the collapsed overpass and the toll plaza at the end.',
    { landmarks: ['sedan', 'cargo_truck', 'road_sign_stop', 'traffic_light'], scene: ['tyre_tracks', 'debris_scatter', 'roadblock'] }),
  P('postapoc', 'scrap_fortress', 'Scrap fortress', ['fortress', 'town'], ['ring', 'hub', 'horseshoe'], ['defence', 'courtyard', 'arena', 'storage', 'overlook'],
    { entry: ['garage', 'depot'], core: ['depot', 'garage', 'ruined_building', 'storage'], halls: ['warehouse', 'parking', 'ruined_building'], small: ['storage', 'garage'], deep: ['depot', 'warehouse'], outdoor: ['scaffold_yard', 'wasteland'], caves: ['mine', 'sewer'], boss: ['warehouse', 'scaffold_yard'] },
    'Walls of welded wrecks and towers, a fighting pit in the yard, the warlord’s hall in the old factory.',
    { landmarks: ['bulldozer', 'cargo_container', 'scaffolding'], scene: ['barrel_wood', 'scorch_mark', 'jersey_barrier'] }),
  P('postapoc', 'fallout_zone', 'Fallout zone', ['ruins', 'wilderness', 'town'], ['branching', 'line', 'grid'], ['chamber', 'storage', 'courtyard', 'checkpoint', 'story'],
    { entry: ['checkpoint', 'garage'], core: ['ruined_building', 'abandoned_house', 'storage'], halls: ['ruined_building', 'warehouse'], small: ['storage', 'abandoned_house'], deep: ['reactor', 'bunker', 'depot'], outdoor: ['wasteland', 'badlands'], caves: ['sewer', 'mine'], boss: ['wasteland', 'reactor'] },
    'A warning line of signs at the edge, dead streets towards the crater, the broken plant at ground zero.',
    { landmarks: ['radar_dish', 'antenna_mast', 'storage_tank'], scene: ['radiation_floor', 'debris_scatter', 'oxygen_tanks'] }),

  // ---------------------------------------------------------------- modern and urban
  P('urban', 'office_tower', 'Office tower', ['indoor'], ['hub', 'grid', 'line'], ['atrium', 'checkpoint', 'control', 'storage', 'junction'],
    { entry: ['security', 'atrium'], core: ['office', 'server', 'cafeteria', 'bathroom'], halls: ['atrium', 'cafeteria', 'office'], small: ['bathroom', 'server', 'storage'], deep: ['server', 'security', 'office'], outdoor: ['rooftop', 'street'], caves: ['parking', 'sewer'], boss: ['atrium', 'rooftop'] },
    'The lobby and security desk at street level, open-plan floors above, the server room and the boardroom at the top.',
    { landmarks: ['reception_desk', 'vending_machine', 'copier'], scene: ['scattered_papers', 'desk_abandoned', 'paper_stack'] }),
  P('urban', 'downtown', 'Downtown district', ['town', 'mixed'], ['grid', 'lanes', 'hub'], ['courtyard', 'junction', 'ambush', 'storage', 'overlook'],
    { entry: ['shop', 'restaurant'], core: ['shop', 'restaurant', 'office', 'apartment'], halls: ['atrium', 'parking', 'cafeteria'], small: ['bathroom', 'storage', 'shop'], deep: ['police', 'security', 'office'], outdoor: ['street', 'rooftop', 'courtyard'], caves: ['subway', 'sewer'], boss: ['parking', 'street'] },
    'Shopfronts on the main street, offices above them, a plaza at the crossroads, the police precinct down the far block.',
    { landmarks: ['traffic_light', 'phone_booth', 'bus_shelter', 'newspaper_stand'], scene: ['newspaper_box', 'shopping_cart', 'dumpster'] }),
  P('urban', 'apartment_block', 'Apartment block', ['indoor', 'town'], ['line', 'grid', 'branching'], ['junction', 'story', 'storage', 'ambush', 'maintenance'],
    { entry: ['security', 'shop'], core: ['apartment', 'bathroom', 'locker_room', 'storage'], halls: ['parking', 'cafeteria', 'atrium'], small: ['bathroom', 'storage', 'apartment'], deep: ['apartment', 'maintenance', 'generator'], outdoor: ['rooftop', 'street', 'courtyard'], caves: ['sewer', 'parking'], boss: ['rooftop', 'parking'] },
    'The lobby and mailboxes downstairs, flats along each landing, the boiler room below and the roof above.',
    { landmarks: ['mailbox', 'vending_machine', 'dumpster'], scene: ['belongings', 'toys_abandoned', 'mattress'] }),
  P('urban', 'city_hospital', 'City hospital', ['indoor', 'mixed'], ['hub', 'branching', 'grid'], ['atrium', 'checkpoint', 'story', 'storage', 'control'],
    { entry: ['clinic', 'security'], core: ['clinic', 'ward', 'office', 'bathroom'], halls: ['atrium', 'cafeteria', 'ward'], small: ['bathroom', 'storage', 'server'], deep: ['operating', 'morgue', 'server'], outdoor: ['street', 'courtyard', 'rooftop'], caves: ['parking'], boss: ['parking', 'atrium'] },
    'Emergency and reception at the front, wards and clinics up the floors, theatres and records deep inside.',
    { landmarks: ['ambulance', 'medical_cart', 'vitals_monitor'], scene: ['stretcher_field', 'medical_cart', 'surgical_tray'] }),
  P('urban', 'school', 'School', ['indoor', 'mixed'], ['grid', 'line', 'hub'], ['junction', 'story', 'storage', 'atrium', 'ambush'],
    { entry: ['office', 'locker_room'], core: ['classroom', 'library', 'bathroom', 'locker_room'], halls: ['cafeteria', 'atrium', 'library'], small: ['bathroom', 'storage', 'office'], deep: ['office', 'server', 'storage'], outdoor: ['courtyard', 'street'], caves: ['maintenance'], boss: ['cafeteria', 'courtyard'] },
    'The office and lockers by the entrance, classrooms along the corridors, the hall and canteen in the middle, the boiler room below.',
    { landmarks: ['whiteboard', 'lockers', 'bookcase'], scene: ['books_stack', 'chair_broken', 'scattered_papers'] }),
  P('urban', 'hotel', 'Grand hotel', ['indoor'], ['line', 'hub', 'branching'], ['atrium', 'story', 'storage', 'junction', 'overlook'],
    { entry: ['atrium', 'restaurant'], core: ['hotel_room', 'restaurant', 'bathroom', 'office'], halls: ['atrium', 'restaurant', 'cafeteria'], small: ['hotel_room', 'bathroom', 'storage'], deep: ['hotel_room', 'office', 'server'], outdoor: ['rooftop', 'garden', 'street'], caves: ['parking', 'sewer'], boss: ['atrium', 'rooftop'] },
    'The lobby and bar, the restaurant behind, guest floors up the stairs, kitchens and laundry in the service wing.',
    { landmarks: ['reception_desk', 'luggage_pile', 'armchair'], scene: ['suitcase', 'luggage_pile', 'sofa'] }),
  P('urban', 'parking_garage', 'Parking garage', ['indoor'], ['ring', 'grid', 'line'], ['hall', 'junction', 'ambush', 'storage', 'longrange'],
    { entry: ['security', 'office'], core: ['parking', 'storage', 'maintenance', 'bathroom'], halls: ['parking', 'warehouse'], small: ['storage', 'maintenance', 'security'], deep: ['generator', 'security', 'parking'], outdoor: ['rooftop', 'street'], caves: ['sewer'], boss: ['parking', 'rooftop'] },
    'The barrier and pay booth at street level, ramps up through the decks, the plant room in the basement.',
    { landmarks: ['sedan', 'police_car', 'parking_meter'], scene: ['oil_stain', 'tyre_tracks', 'parking_lines'] }),
  P('urban', 'subway_station', 'Subway station', ['indoor', 'caves'], ['line', 'branching', 'hub'], ['tunnel', 'junction', 'hall', 'maintenance', 'ambush'],
    { entry: ['subway', 'shop'], core: ['subway', 'maintenance', 'bathroom', 'storage'], halls: ['subway', 'atrium'], small: ['maintenance', 'storage', 'bathroom'], deep: ['maintenance', 'generator', 'control'], outdoor: ['street'], caves: ['subway', 'sewer'], boss: ['subway'] },
    'Stairs down from the street, the ticket hall, platforms either side of the tracks, service tunnels and the control room beyond.',
    { landmarks: ['subway_car', 'vending_machine', 'kiosk'], scene: ['newspaper_stand', 'graffiti_tag', 'luggage_pile'] }),
  P('urban', 'train_station', 'Train station', ['indoor', 'mixed'], ['line', 'hub', 'lanes'], ['atrium', 'hall', 'junction', 'storage', 'longrange'],
    { entry: ['shop', 'restaurant'], core: ['shop', 'restaurant', 'office', 'bathroom'], halls: ['atrium', 'warehouse', 'cafeteria'], small: ['storage', 'bathroom', 'office'], deep: ['warehouse', 'control', 'maintenance'], outdoor: ['walkway', 'street'], caves: ['subway'], boss: ['atrium', 'warehouse'] },
    'The concourse and ticket hall at the front, platforms under the roof, goods sheds and the signal box down the line.',
    { landmarks: ['locomotive', 'kiosk', 'bench_wood'], scene: ['luggage_pile', 'newspaper_stand', 'suitcase'] }),
  P('urban', 'rooftops', 'City rooftops', ['town', 'mixed'], ['branching', 'grid', 'horseshoe'], ['overlook', 'courtyard', 'longrange', 'junction', 'storage'],
    { entry: ['apartment', 'office'], core: ['office', 'apartment', 'server', 'storage'], halls: ['atrium', 'office'], small: ['storage', 'maintenance', 'bathroom'], deep: ['server', 'office', 'security'], outdoor: ['rooftop', 'walkway'], caves: ['maintenance'], boss: ['rooftop'] },
    'Roofs joined by walkways and fire escapes, plant rooms between them, the penthouse on the tallest tower.',
    { landmarks: ['antenna_mast', 'vent_unit', 'industrial_fan'], scene: ['vent_unit', 'cable_spool', 'scaffolding'] }),
  P('urban', 'government_building', 'Government building', ['indoor'], ['hub', 'grid', 'ring'], ['checkpoint', 'atrium', 'control', 'story', 'storage'],
    { entry: ['security', 'atrium'], core: ['office', 'library', 'server', 'bathroom'], halls: ['atrium', 'library', 'cafeteria'], small: ['server', 'security', 'storage'], deep: ['server', 'security', 'office'], outdoor: ['courtyard', 'street'], caves: ['parking', 'sewer'], boss: ['atrium'] },
    'Steps and a security hall at the front, departments round the central hall, the archive and the secure wing at the back.',
    { landmarks: ['reception_desk', 'flower_bed', 'bollards'], scene: ['folder_box', 'paper_stack', 'scattered_papers'] }),
  P('urban', 'construction_site', 'Construction site', ['mixed', 'town'], ['grid', 'branching', 'ring'], ['courtyard', 'overlook', 'storage', 'longrange', 'junction'],
    { entry: ['field_tent', 'office'], core: ['ruined_building', 'storage', 'office', 'garage'], halls: ['parking', 'warehouse', 'ruined_building'], small: ['storage', 'field_tent'], deep: ['ruined_building', 'parking'], outdoor: ['scaffold_yard', 'street', 'rooftop'], caves: ['sewer', 'subway'], boss: ['scaffold_yard', 'parking'] },
    'Site huts and the gate on the road, stacked materials in the yard, the bare frame of the tower climbing at the back.',
    { landmarks: ['cement_mixer', 'excavator', 'scaffolding', 'mobile_crane'], scene: ['wheelbarrow', 'cable_spool', 'jersey_barrier'] }),

  // ---------------------------------------------------------------- western
  P('western', 'frontier_town', 'Frontier town', ['town', 'mixed'], ['line', 'grid', 'branching'], ['courtyard', 'story', 'storage', 'defence', 'overlook'],
    { entry: ['stable', 'cabin'], core: ['tavern', 'cabin', 'village_house', 'harbour_store'], halls: ['tavern', 'longhouse', 'stable'], small: ['cabin', 'stable'], deep: ['harbour_store', 'tavern', 'cabin'], outdoor: ['desert_village', 'desert', 'caravan'], caves: ['mine', 'cave'], boss: ['desert', 'canyon'] },
    'One main street: the livery at one end, the saloon and store in the middle, the bank and the sheriff’s office facing each other at the other end.',
    { landmarks: ['water_trough', 'horse_cart', 'well', 'barrel_wood'], scene: ['barrel_wood', 'hay_bales', 'chair_wood'] }),
  P('western', 'mining_town', 'Mining town', ['town', 'caves', 'mixed'], ['line', 'branching', 'hub'], ['tunnel', 'storage', 'courtyard', 'cavern', 'story'],
    { entry: ['cabin', 'stable'], core: ['cabin', 'tavern', 'harbour_store', 'storage'], halls: ['tavern', 'longhouse'], small: ['cabin', 'storage'], deep: ['storage', 'cabin'], outdoor: ['canyon', 'rocky_desert', 'desert_village'], caves: ['mine', 'cave'], boss: ['mine', 'canyon'] },
    'Shacks and the assay office along the creek, the stamp mill below the hill, the mine mouth and the deep shafts above.',
    { landmarks: ['mine_cart', 'ore_vein', 'water_trough'], scene: ['mine_cart', 'lantern', 'barrel_wood'] }),
  P('western', 'ranch', 'Ranch', ['wilderness', 'mixed', 'town'], ['ring', 'branching', 'horseshoe'], ['courtyard', 'storage', 'defence', 'story', 'longrange'],
    { entry: ['stable', 'cabin'], core: ['cabin', 'stable', 'village_house', 'storage'], halls: ['stable', 'longhouse'], small: ['cabin', 'storage'], deep: ['cabin', 'stable'], outdoor: ['grassland', 'desert', 'farm_village'], caves: ['cave'], boss: ['grassland', 'stable'] },
    'The gate and corral by the trail, the barn and bunkhouse round the yard, the ranch house with the family’s strongbox at the back.',
    { landmarks: ['water_trough', 'hay_bales', 'well', 'horse_cart'], scene: ['hay_bales', 'wheelbarrow', 'barrel_wood'] }),
  P('western', 'rail_station', 'Railroad depot', ['town', 'mixed'], ['line', 'lanes', 'grid'], ['longrange', 'storage', 'courtyard', 'junction', 'defence'],
    { entry: ['harbour_store', 'stable'], core: ['harbour_store', 'tavern', 'cabin', 'storage'], halls: ['longhouse', 'tavern', 'stable'], small: ['cabin', 'storage'], deep: ['harbour_store', 'storage'], outdoor: ['desert', 'caravan', 'desert_village'], caves: ['mine', 'cave'], boss: ['desert', 'caravan'] },
    'The water tower and depot by the track, freight sheds along it, the express office with the strongroom at the far end.',
    { landmarks: ['locomotive', 'boxcar', 'water_trough'], scene: ['shipping_crate', 'barrel_wood', 'chest_wood'] }),
  P('western', 'ghost_town', 'Ghost town', ['town', 'ruins'], ['line', 'branching', 'grid'], ['story', 'chamber', 'courtyard', 'ambush', 'storage'],
    { entry: ['stable', 'cabin'], core: ['tavern', 'cabin', 'village_house'], halls: ['tavern', 'longhouse'], small: ['cabin', 'stable'], deep: ['cabin', 'tavern'], outdoor: ['desert_village', 'badlands', 'desert'], caves: ['mine', 'cave'], boss: ['badlands', 'canyon'] },
    'A broken sign at the edge of town, empty storefronts down the street, the church and the graveyard on the rise.',
    { landmarks: ['grave_cross', 'tombstone', 'well'], scene: ['tombstone', 'chair_broken', 'branches_pile'] }),
  P('western', 'fort', 'Frontier fort', ['fortress', 'mixed'], ['ring', 'hub', 'horseshoe'], ['defence', 'courtyard', 'storage', 'overlook', 'hall'],
    { entry: ['stable', 'cabin'], core: ['longhouse', 'cabin', 'storage', 'stable'], halls: ['longhouse', 'tavern'], small: ['cabin', 'storage'], deep: ['storage', 'longhouse'], outdoor: ['desert', 'grassland', 'caravan'], caves: ['cave', 'mine'], boss: ['desert', 'longhouse'] },
    'A gate in the stockade, barracks and stables round the parade ground, the powder store and the commander’s quarters inside the inner wall.',
    { landmarks: ['banner_pole', 'artillery_gun', 'water_trough'], scene: ['ammo_cache', 'barrel_wood', 'weapon_rack_medieval'] }),
  P('western', 'canyon_hideout', 'Canyon hideout', ['wilderness', 'caves'], ['line', 'branching', 'horseshoe'], ['tunnel', 'overlook', 'cavern', 'longrange', 'ambush'],
    { entry: ['cabin', 'stable'], core: ['cabin', 'storage'], halls: ['longhouse', 'cabin'], small: ['cabin', 'storage'], deep: ['cabin', 'storage'], outdoor: ['canyon', 'badlands', 'rocky_desert'], caves: ['cave', 'mine'], boss: ['canyon', 'badlands'] },
    'A narrow trail into the canyon, lookouts on the rims, the gang’s cabin and the stolen gold in the box canyon at the end.',
    { landmarks: ['rock_arch', 'horse_cart', 'cliff_face'], scene: ['campfire', 'chest_wood', 'cash_bundles'] }),

  // ---------------------------------------------------------------- classic boomer / hell
  P('hell', 'demon_fortress', 'Demonic fortress', ['fortress', 'indoor'], ['hub', 'ring', 'grid'], ['arena', 'multilevel', 'courtyard', 'overlook', 'keyroom'],
    { entry: ['vault', 'crypt'], core: ['ritual', 'vault', 'trap_room', 'chapel'], halls: ['arena', 'boss_arena', 'sunken_hall'], small: ['vault', 'crypt', 'generator'], deep: ['ritual', 'flesh_pit', 'boss_arena'], outdoor: ['volcanic', 'lava_field'], caves: ['volcanic_cave', 'flesh_pit'], boss: ['boss_arena', 'ritual'] },
    'A gate over a lava moat, arenas linked by bridges round a central spire, the throne of the master at the top of it.',
    { landmarks: ['gargoyle', 'biomech_pillar', 'stone_altar'], scene: ['ritual_objects', 'hanging_chains', 'lava_rocks'] }),
  P('hell', 'infernal_temple', 'Infernal temple', ['ruins', 'caves', 'indoor'], ['line', 'horseshoe', 'hub'], ['chamber', 'atrium', 'arena', 'keyroom', 'overlook'],
    { entry: ['chapel', 'crypt'], core: ['ritual', 'chapel', 'crypt', 'catacomb'], halls: ['sunken_hall', 'arena', 'boss_arena'], small: ['crypt', 'vault'], deep: ['ritual', 'flesh_pit'], outdoor: ['volcanic', 'lava_field'], caves: ['volcanic_cave', 'catacomb'], boss: ['ritual', 'boss_arena'] },
    'Stairs down through the antechambers, the pillared hall of offerings, the pit of summoning at the bottom.',
    { landmarks: ['ritual_altar', 'stone_altar', 'gargoyle'], scene: ['candles_floor', 'ritual_objects', 'grave_cross'] }),
  P('hell', 'corrupted_base', 'Corrupted tech base', ['indoor', 'mixed'], ['grid', 'hub', 'line'], ['hall', 'control', 'arena', 'maintenance', 'checkpoint'],
    { entry: ['generator', 'vault'], core: ['reactor', 'generator', 'vault', 'trap_room'], halls: ['hangar', 'arena', 'sunken_hall'], small: ['generator', 'vault', 'crypt'], deep: ['reactor', 'ritual', 'flesh_pit'], outdoor: ['volcanic', 'lava_field'], caves: ['flesh_pit', 'volcanic_cave'], boss: ['boss_arena', 'reactor'] },
    'The airlock and armoury at the front, labs and computer halls overrun, the gateway chamber where the breach began.',
    { landmarks: ['teleporter_pad', 'scifi_generator', 'containment_chamber'], scene: ['scorch_mark', 'organic_growth', 'scifi_crate'] }),
  P('hell', 'hell_foundry', 'Hell foundry', ['indoor', 'caves'], ['grid', 'line', 'lanes'], ['hall', 'arena', 'maintenance', 'overlook', 'multilevel'],
    { entry: ['generator', 'vault'], core: ['generator', 'reactor', 'trap_room', 'vault'], halls: ['hangar', 'sunken_hall', 'arena'], small: ['generator', 'vault'], deep: ['flesh_pit', 'ritual', 'reactor'], outdoor: ['lava_field', 'volcanic'], caves: ['volcanic_cave', 'flesh_pit'], boss: ['boss_arena', 'sunken_hall'] },
    'Lava channels feed the casting halls, walkways cross over them, the great furnace burns at the end.',
    { landmarks: ['forge', 'jib_crane', 'lava_rocks'], scene: ['hanging_chains', 'meat_hooks', 'scorch_mark'] }),
  P('hell', 'catacombs', 'Catacombs', ['caves', 'indoor'], ['branching', 'line', 'grid'], ['tunnel', 'chamber', 'ambush', 'keyroom', 'storage'],
    { entry: ['crypt', 'chapel'], core: ['catacomb', 'crypt', 'trap_room', 'vault'], halls: ['sunken_hall', 'chapel', 'arena'], small: ['crypt', 'vault'], deep: ['ritual', 'flesh_pit', 'treasure'], outdoor: ['volcanic'], caves: ['catacomb', 'volcanic_cave'], boss: ['ritual', 'boss_arena'] },
    'A chapel above, bone-lined galleries below it, ossuaries off the side passages, the oldest tomb at the bottom.',
    { landmarks: ['sarcophagus', 'coffin_open', 'gargoyle'], scene: ['candles_floor', 'tombstone', 'coffin'] }),
  P('hell', 'fallen_abbey', 'Fallen abbey', ['fortress', 'ruins', 'indoor'], ['ring', 'horseshoe', 'hub'], ['courtyard', 'chamber', 'atrium', 'arena', 'overlook'],
    { entry: ['chapel', 'crypt'], core: ['chapel', 'crypt', 'vault', 'catacomb'], halls: ['chapel', 'sunken_hall', 'arena'], small: ['crypt', 'vault'], deep: ['ritual', 'catacomb'], outdoor: ['volcanic', 'lava_field'], caves: ['catacomb', 'flesh_pit'], boss: ['ritual', 'chapel'] },
    'The broken gate and the burned cloister, the nave turned into an arena, the desecrated altar and the vaults below.',
    { landmarks: ['stone_altar', 'grave_cross', 'statue_knight'], scene: ['ritual_objects', 'tombstone', 'candles_floor'] }),
  P('hell', 'otherworld_arena', 'Otherworldly arena', ['arena', 'fortress', 'caves'], ['ring', 'hub', 'grid'], ['arena', 'multilevel', 'overlook', 'courtyard', 'junction'],
    { entry: ['vault', 'generator'], core: ['arena', 'trap_room', 'vault', 'ritual'], halls: ['arena', 'boss_arena', 'sunken_hall'], small: ['vault', 'generator'], deep: ['boss_arena', 'ritual'], outdoor: ['lava_field', 'volcanic'], caves: ['volcanic_cave', 'flesh_pit'], boss: ['boss_arena', 'arena'] },
    'Floating platforms round a central pit, raised galleries over each fighting floor, the champion’s stage last.',
    { landmarks: ['biomech_pillar', 'teleporter_pad', 'gargoyle'], scene: ['lava_rocks', 'hanging_chains', 'scorch_mark'] }),

  // ---------------------------------------------------------------- wilderness and hunting
  P('wilderness', 'forest_trail', 'Forest trail', ['wilderness', 'mixed'], ['line', 'branching', 'horseshoe'], ['longrange', 'courtyard', 'cavern', 'chamber', 'overlook'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'field_tent', 'stable'], halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'], deep: ['cabin', 'longhouse'], outdoor: ['forest', 'autumn_forest', 'redwood', 'river'], caves: ['cave', 'cavern'], boss: ['forest', 'redwood'] },
    'A trailhead and car park, the path along the creek, a bridge, and the old lodge deep in the trees.',
    { landmarks: ['tree_sequoia', 'fallen_tree', 'trail_marker'], scene: ['log_fallen', 'tree_stump', 'campfire'] }),
  P('wilderness', 'mountain_pass', 'Mountain pass', ['wilderness', 'caves'], ['line', 'horseshoe', 'branching'], ['longrange', 'overlook', 'tunnel', 'cavern', 'courtyard'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'field_tent'], halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'], deep: ['cabin'], outdoor: ['alpine', 'mountain', 'snowy_peak', 'snowfield'], caves: ['cave', 'ice_cave'], boss: ['mountain', 'snowy_peak'] },
    'The valley floor and a shelter hut, switchbacks up the slope, a tunnel through the ridge and the summit beyond.',
    { landmarks: ['rock_arch', 'tree_pine_snowy', 'cliff_face'], scene: ['snowdrift', 'rocks_small', 'campfire'] }),
  P('wilderness', 'ranger_station', 'Ranger station', ['wilderness', 'mixed'], ['hub', 'branching', 'ring'], ['courtyard', 'storage', 'overlook', 'story', 'longrange'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'office', 'storage', 'stable'], halls: ['longhouse', 'cabin'], small: ['cabin', 'storage'], deep: ['cabin', 'storage'], outdoor: ['forest', 'coastal_forest', 'grassland', 'lake'], caves: ['cave'], boss: ['forest', 'grassland'] },
    'The station and its radio mast by the road, sheds and the fire tower behind, trails out to the far camps.',
    { landmarks: ['antenna_mast', 'pickup_truck', 'park_sign'], scene: ['field_kit', 'supply_crates', 'lantern'] }),
  P('wilderness', 'hunting_lodge', 'Hunting lodge', ['wilderness', 'mixed'], ['ring', 'branching', 'horseshoe'], ['courtyard', 'story', 'storage', 'overlook', 'ambush'],
    { entry: ['cabin', 'stable'], core: ['longhouse', 'cabin', 'stable', 'storage'], halls: ['longhouse', 'cabin'], small: ['cabin', 'storage'], deep: ['cabin', 'longhouse'], outdoor: ['forest', 'autumn_forest', 'grassland', 'lake'], caves: ['cave', 'cavern'], boss: ['forest', 'autumn_forest'] },
    'The lodge with its trophy hall by the lake, kennels and the smokehouse behind, hides and blinds out in the woods.',
    { landmarks: ['trophy_head', 'fire_pit', 'tree_oak'], scene: ['animal_den', 'campfire', 'log_fallen'] }),
  P('wilderness', 'swamp', 'Swamp', ['wilderness', 'caves'], ['branching', 'line', 'ring'], ['courtyard', 'cavern', 'chamber', 'ambush', 'tunnel'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'field_tent'], halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'], deep: ['cabin'], outdoor: ['swamp', 'marsh', 'delta'], caves: ['cave', 'cavern'], boss: ['swamp', 'marsh'] },
    'A jetty at the edge of the water, boardwalks between islands, a stilt shack in the heart of the bog.',
    { landmarks: ['tree_willow', 'tree_mangrove', 'river_boat'], scene: ['reeds', 'log_fallen', 'lantern'] }),
  P('wilderness', 'arctic', 'Frozen wilderness', ['wilderness', 'caves'], ['branching', 'horseshoe', 'line'], ['longrange', 'cavern', 'courtyard', 'tunnel', 'overlook'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'field_tent'], halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'], deep: ['cabin'], outdoor: ['snowfield', 'tundra', 'glacier'], caves: ['ice_cave', 'cave'], boss: ['glacier', 'snowfield'] },
    'A camp by a frozen lake, open snowfields in the middle, the glacier and its ice caves at the far end.',
    { landmarks: ['tree_pine_snowy', 'ice_chunks', 'snowdrift'], scene: ['snowdrift', 'campfire', 'field_kit'] }),
  P('wilderness', 'river_valley', 'River valley', ['wilderness', 'mixed'], ['line', 'branching', 'ring'], ['longrange', 'courtyard', 'overlook', 'cavern', 'storage'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'stable', 'field_tent'], halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'], deep: ['cabin', 'longhouse'], outdoor: ['river', 'grassland', 'waterfall', 'lake'], caves: ['cave', 'cavern'], boss: ['waterfall', 'river'] },
    'A ford at the valley mouth, meadows and woods either side of the river, the falls and the gorge upstream.',
    { landmarks: ['waterfall', 'tree_willow', 'driftwood'], scene: ['log_fallen', 'reeds', 'rocks_small'] }),
  P('wilderness', 'canyon_lands', 'Canyon lands', ['wilderness', 'caves'], ['line', 'horseshoe', 'branching'], ['longrange', 'overlook', 'tunnel', 'cavern', 'courtyard'],
    { entry: ['cabin', 'field_tent'], core: ['cabin', 'field_tent'], halls: ['longhouse'], small: ['cabin', 'field_tent'], deep: ['cabin'], outdoor: ['canyon', 'desert', 'rocky_desert', 'badlands'], caves: ['cave', 'cavern'], boss: ['canyon', 'badlands'] },
    'The dry wash at the mouth, narrow slots between the walls, the mesa top and a hidden spring at the end.',
    { landmarks: ['rock_arch', 'cactus', 'cliff_face'], scene: ['rocks_small', 'cactus', 'animal_den'] }),
];

/**
 * Each theme's architectural grammar (spec §51): how its places are put together, as changes to the design personality
 * the map is built with (plot size, how much of its plot a room takes, corridor width, loops, room shapes, outdoor
 * ground, big halls). Campaign and co-op maps only.
 */
export interface Grammar {
  /** The grammar in plain words. */
  words: string;
  plot?: number;
  roomShare?: number;
  width?: number;
  loops?: number;
  shapes?: number;
  outdoor?: number;
  /** Extra two-plot halls. */
  big?: number;
  /** The building outlines the theme's places usually have. */
  forms: FormId[];
}

/** Places whose outline is their own (a hospital's wings, a mall round its atrium, a ship's length). */
export const PLACE_FORMS: Readonly<Record<string, FormId[]>> = {
  hospital: ['H', 'comb', 'L'],
  dark_hospital: ['H', 'comb'],
  city_hospital: ['H', 'comb', 'block'],
  mall: ['cloister', 'cross', 'block'],
  prison: ['cross', 'H', 'cloister'],
  military_prison: ['cross', 'H'],
  airport: ['comb', 'linear'],
  transit_hub: ['cross', 'linear', 'T'],
  suburb: ['scatter'],
  farmstead: ['compound', 'scatter'],
  settlement: ['cloister', 'scatter'],
  quarantine_zone: ['compound', 'scatter', 'U'],
  bunker: ['linear', 'comb', 'block'],
  command_bunker: ['linear', 'block', 'cross'],
  haunted_house: ['L', 'block', 'T'],
  asylum: ['H', 'comb', 'U'],
  monastery: ['cloister', 'L'],
  cathedral: ['cross', 'T'],
  fallen_abbey: ['cloister', 'cross'],
  ship: ['linear'],
  starship: ['linear', 'comb'],
  space_station: ['cross', 'cloister', 'H'],
  castle: ['cloister', 'U'],
  walled_town: ['cloister', 'scatter'],
  village: ['scatter', 'compound'],
  wizard_tower: ['stepped', 'block'],
  dungeon: ['comb', 'linear', 'cross'],
  tomb: ['linear', 'cross'],
  necropolis: ['scatter', 'cross'],
  temple_complex: ['cross', 'cloister'],
  palace: ['U', 'cloister', 'H'],
  mine: ['linear', 'stepped', 'comb'],
  mining_outpost: ['linear', 'comb'],
  rail_yard: ['linear', 'comb'],
  rail_station: ['linear', 'T'],
  train_station: ['linear', 'T'],
  subway_station: ['linear', 'cross'],
  office_tower: ['block', 'cross'],
  apartment_block: ['block', 'comb', 'H'],
  hotel: ['T', 'H', 'block'],
  school: ['U', 'L', 'H'],
  parking_garage: ['block', 'stepped'],
  rooftops: ['stepped', 'scatter'],
  downtown: ['scatter', 'cross'],
  frontier_town: ['linear', 'T'],
  ghost_town: ['linear', 'scatter'],
  fort: ['cloister', 'U'],
  ranch: ['compound', 'scatter'],
  mountain_pass: ['stepped', 'linear'],
  forest_trail: ['linear', 'stepped'],
  ruined_highway: ['linear', 'stepped'],
  river_valley: ['linear', 'scatter'],
  factory: ['comb', 'block'],
  refinery: ['comb', 'compound'],
  power_plant: ['block', 'comb'],
  warehouse_district: ['scatter', 'comb'],
  shelter_vault: ['comb', 'cross'],
  demon_fortress: ['cloister', 'cross'],
  otherworld_arena: ['cross', 'cloister'],
};

/** The outlines a place may have. */
export function formsFor(place: PlaceKind): FormId[] {
  return PLACE_FORMS[place.id] ?? GRAMMAR[place.theme]?.forms ?? ['L', 'T', 'H', 'block'];
}

export const GRAMMAR: Readonly<Record<string, Grammar>> = {
  military: { words: 'Controlled access through checkpoints, defensive positions, vehicle-wide main ways, supply routes to the command post.', forms: ['compound', 'U', 'block', 'L', 'H'], width: 1, loops: -0.05, roomShare: 0.1 },
  fantasy: { words: 'Walls and towers round courtyards, gates on the approaches, halls inside, the keep at the heart.', forms: ['cloister', 'cross', 'L', 'stepped', 'T'], outdoor: 0.2, big: 1, shapes: 0.2 },
  ancient: { words: 'Monumental public spaces, processional ways, temples raised above residential quarters, water and walls.', forms: ['cross', 'cloister', 'T', 'linear', 'stepped'], big: 1, width: 1, shapes: 0.3 },
  prehistoric: { words: 'Natural terrain: caves, water, vegetation, animal territories and natural chokepoints.', forms: ['scatter', 'stepped', 'linear', 'compound'], outdoor: 0.3, loops: 0.1 },
  industrial: { words: 'Processing halls joined by transport routes, narrow maintenance access, storage beside its operation, control rooms overlooking.', forms: ['comb', 'block', 'linear', 'compound', 'L'], big: 1, roomShare: 0.1, plot: 1 },
  urban: { words: 'Street networks, building entrances off them, pedestrian routes, service access behind.', forms: ['block', 'scatter', 'T', 'L', 'H'], loops: 0.1, roomShare: 0.05 },
  western: { words: 'One main street, the settlement centre on it, rail and water at its ends, homes behind.', forms: ['linear', 'scatter', 'T', 'compound'], outdoor: 0.2, width: 1 },
  hell: { words: 'Distinct arenas, monumental structures, unusual transitions, high contrast, complex combat routes, strong landmarks.', forms: ['cross', 'stepped', 'cloister', 'compound', 'U'], big: 1, roomShare: 0.15, shapes: 0.4, loops: 0.1 },
  wilderness: { words: 'Terrain-driven routes, natural obstacles, water crossings, elevation changes and long sightlines.', forms: ['scatter', 'linear', 'stepped', 'compound'], outdoor: 0.3, loops: 0.1 },
  zombie: { words: 'Ordinary buildings turned into a maze: barricaded front doors, back ways, safe rooms, overrun public spaces.', forms: ['H', 'comb', 'scatter', 'block', 'L', 'T'], roomShare: 0.1, shapes: 0.1 },
  horror: { words: 'Long halls and closed doors, rooms off them, a deep wing nobody should open, few ways out.', forms: ['L', 'U', 'linear', 'cloister', 'T'], roomShare: 0.05, loops: -0.05, shapes: 0.2 },
  scifi: { words: 'Decks and modules on a spine, airlocks between sections, the core shielded at the centre.', forms: ['cross', 'linear', 'comb', 'H', 'compound'], roomShare: 0.1, shapes: 0.3 },
  postapoc: { words: 'Ruins picked over, rubble walls, makeshift defences round water and fuel, scavenging routes.', forms: ['scatter', 'compound', 'U', 'stepped', 'L'], outdoor: 0.15, shapes: 0.2 },
};

/** Every place kind, by theme (each theme's list, the usual ones first). */
export const PLACE_KINDS: Readonly<Record<string, readonly PlaceKind[]>> = LIST.reduce<Record<string, PlaceKind[]>>((acc, p) => {
  (acc[p.theme] ??= []).push(p);
  return acc;
}, {});

/** Every place kind in one list. */
export const PLACE_LIST: readonly PlaceKind[] = LIST;

/** A place kind by its id (ids are unique across themes). */
export function placeKindById(id: string | null | undefined): PlaceKind | undefined {
  return id ? LIST.find((p) => p.id === id) : undefined;
}

/** The place kinds of a theme (a pack theme uses the theme it is built on, by its packs; none: an empty list). */
export function placeKindsFor(themeId: string): readonly PlaceKind[] {
  return PLACE_KINDS[themeId] ?? [];
}

/** A made-up proper name for a place, in its theme's manner (deterministic from `pick`, a seeded choice). */
export function placeTitle(place: PlaceKind, pick: <T>(list: readonly T[]) => T, num: (lo: number, hi: number) => number): string {
  const t = place.theme;
  let proper: string;
  if (t === 'scifi') proper = `${pick(['Vega', 'Tycho', 'Kestrel', 'Orison', 'Halcyon', 'Meridian', 'Corvus', 'Ardent', 'Solace', 'Talos', 'Helix', 'Lumen', 'Perihelion', 'Cassia'])}-${num(2, 99)}`;
  else if (t === 'hell')
    proper = `The ${pick(['Ninth', 'Ashen', 'Weeping', 'Burning', 'Hollow', 'Black', 'Sunken', 'Screaming', 'Last'])} ${pick(['Gate', 'Pit', 'Spire', 'Throne', 'Maw', 'Furnace', 'Choir', 'Wound', 'Altar'])}`;
  else if (t === 'fantasy' || t === 'ancient' || t === 'prehistoric') {
    const a = pick(['Kar', 'Vel', 'Ith', 'Om', 'Sar', 'Tal', 'Ur', 'Ner', 'Ash', 'Mor', 'Bel', 'Quen', 'Dra', 'Hel', 'Zan', 'Ora']);
    const b = pick(['an', 'eth', 'os', 'ar', 'im', 'ul', 'esh', 'or', 'ia', 'ath', 'enn', 'is', 'ura']);
    proper = a + b;
  } else if (t === 'military') proper = `${pick(['Outpost', 'Site', 'Camp', 'Station', 'Point'])} ${pick(['Kilo', 'Sierra', 'Tango', 'Juliet', 'Echo', 'Victor', 'Bravo', 'Delta', 'Oscar', 'Romeo'])}-${num(1, 9)}`;
  else {
    const a = pick(['Grey', 'Ash', 'Cold', 'Black', 'Red', 'North', 'Stone', 'Iron', 'Hollow', 'Mill', 'Raven', 'Elm', 'Salt', 'High', 'Thorn', 'Fen', 'Wolf', 'Marsh', 'Crow', 'Pale', 'Copper', 'Dust', 'Hart', 'Lark', 'Bram', 'Cinder', 'Gall']);
    const b = pick(['water', 'field', 'ford', 'moor', 'gate', 'hill', 'wood', 'brook', 'vale', 'haven', 'ridge', 'well', 'mere', 'stead', 'wick', 'crest', 'fall', 'reach', 'bury', 'ton', 'mouth', 'combe', 'end']);
    proper = a + b;
  }
  return `${proper}: ${place.name}`;
}
