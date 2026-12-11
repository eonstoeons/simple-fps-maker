/**
 * Theme profiles for the map generator, as data. A profile names the room presets its rooms use (by role), the asset
 * packs its creatures, weapons, props and textures come from, its light, sky and weather, its hazards and its music.
 * Everything else is looked up in the built-in catalogs by pack, so a new pack's assets show up without code changes,
 * and a pack no profile covers becomes a theme of its own (or a "Mix in" choice) automatically (see allThemes).
 */
import type { CreatureGroup } from '../../assets/creatures';
import type { PackWeaponKind } from '../../assets/weaponPacks';
import type { GenreId, MoodId } from '../../music/types';
import type { SkyId } from '../skies';
import type { AmmoType, ClassicEnemyId, HazardKind, LightFx, WaterColor, WeaponId, WeatherKind } from '../types';

export type SettingId = 'indoor' | 'town' | 'wilderness' | 'caves' | 'fortress' | 'ruins' | 'arena' | 'mixed';
export const SETTING_IDS: readonly SettingId[] = ['indoor', 'town', 'wilderness', 'caves', 'fortress', 'ruins', 'arena', 'mixed'];

export const SETTING_INFO: Record<SettingId | 'random', { name: string; hint: string }> = {
  indoor: { name: 'Indoor complex', hint: 'Rooms of every size joined by corridors, with loops and side rooms.' },
  town: { name: 'Town or city', hint: 'Streets and squares with buildings you can go into.' },
  wilderness: { name: 'Wilderness', hint: 'Open ground with hills, water, cabins and camps.' },
  caves: { name: 'Caves', hint: 'Winding caverns and tunnels underground.' },
  fortress: { name: 'Fortress or castle', hint: 'Walls and towers round a courtyard, a keep, and a dungeon below.' },
  ruins: { name: 'Ruins or temple', hint: 'A great temple among broken walls, with tombs below.' },
  arena: { name: 'Arena', hint: 'A compact place built for fighting, with loops everywhere.' },
  mixed: { name: 'Mixed', hint: 'Outdoors joining two or three buildings.' },
  random: { name: 'Random', hint: 'Let the generator pick a setting that fits the theme.' },
};

/** Room presets by the job a room does in a map. Every list is optional except rooms. */
export interface ThemeRooms {
  /** Ordinary rooms. */
  rooms: string[];
  /** Big rooms: the hub, the halls. */
  halls?: string[];
  /** Closets and side rooms. */
  small?: string[];
  /** Outdoor ground (streets, clearings, courtyards). */
  outdoor?: string[];
  /** Caverns. */
  caves?: string[];
  /** The boss room and the finale. */
  boss?: string[];
}

export interface ThemeProfile {
  id: string;
  name: string;
  description: string;
  /** Asset packs (textures, props, creatures, weapons) the theme draws from, the first the main one. */
  packs: string[];
  presets: ThemeRooms;
  /** Settings that fit, the first the usual one ("Random" picks among them). */
  settings: SettingId[];
  /** ERA: times the usual ammunition on the floor (a wasteland's is scarce); absent: 1. */
  scarceAmmo?: number;
  creatures: {
    /** Creature groups that fit (with a pack of the theme). */
    groups: CreatureGroup[];
    /** The game's own enemies that fit. */
    classic: ClassicEnemyId[];
    /** Extra creatures by id, whatever their packs. */
    extra?: string[];
    /** Big enemies for a boss room (bosses of the theme's packs are added). */
    boss?: string[];
    /** Leave these out. */
    not?: string[];
    /**
     * THEMEV: the groups that make the theme (a sci-fi map's aliens): a map's roster leads with them and they make about
     * two of every three of its kinds (catalog.ts leadFirst); the other groups add variety. Absent: no lead.
     */
    lead?: CreatureGroup[];
  };
  weapons: {
    /** The game's own weapons that fit. */
    classic: WeaponId[];
    /** Library weapon kinds that fit (with a pack of the theme). */
    kinds: PackWeaponKind[];
    /** Library weapons that fit whatever their packs. */
    extra?: string[];
    /** Leave these out. */
    not?: string[];
    /** Only weapons that use this ammunition (melee weapons always fit). */
    ammo?: AmmoType[];
    /** What a player starts a map of this theme with (those the theme has; absent: the game's own, if they fit). */
    start?: string[];
  };
  /** Light: a base level for rooms (0–100), the lights' effect, the map's tint and its darkest level. */
  light: { base: number; fx?: LightFx; tint: string; ambient: number };
  env: { skies: SkyId[]; fog: string; fogDensity: number; weather: WeatherKind[]; rain?: number };
  hazards: HazardKind[];
  water: WaterColor[];
  music: { moods: MoodId[]; genres: GenreId[] };
  /** Props for staged scenes (bodies, barricades, camps…) and for landmarks (big pieces). */
  scene: string[];
  landmarks: string[];
  /** Light props (stand or wall). */
  lamps: string[];
  /** Door textures: ordinary, key doors, the exit. */
  doors: { plain: string; key: string; exit: string };
  /** The wall round outdoor ground. */
  outdoorWall: string;
  /** Generic notes left on the map (story spots to fill in later). */
  notes: string[];
}

/** Ammunition of weapons from before guns (bows, crossbows, slings, javelins, darts): ancient, fantasy and prehistoric maps. */
const OLD_WORLD_AMMO: AmmoType[] = ['arrows', 'bolts', 'rocks', 'javelins', 'stars', 'darts', 'blowdarts', 'harpoons'];

// prettier-ignore
export const THEMES: readonly ThemeProfile[] = [
  {
    id: 'horror', name: 'Horror', description: 'An asylum, a hospital or a dark facility. Flickering lights and the dead walking.',
    packs: ['horror', 'urban'],
    presets: {
      rooms: ['ward', 'morgue', 'operating', 'clinic', 'asylum', 'quarantine', 'abandoned_hospital', 'hotel_room', 'classroom_abandoned', 'bathroom', 'abandoned_house'],
      halls: ['abandoned_hospital', 'chapel', 'asylum', 'ward'], small: ['bathroom', 'morgue', 'hotel_room', 'storage'],
      outdoor: ['courtyard', 'yard', 'garden'], caves: ['sewer', 'catacomb'], boss: ['ritual', 'flesh_pit', 'chapel'],
    },
    settings: ['indoor', 'mixed', 'caves', 'town'],
    creatures: { groups: ['undead', 'mutants'], classic: ['zombie', 'bloater', 'skitter'], extra: ['giant_rat', 'feral_dog', 'bug_giant_spider'], boss: ['boss_cult_leader', 'boss_mutant_titan', 'boss_spider_queen'] },
    weapons: { classic: ['knife', 'axe', 'pistol', 'magnum', 'shotgun', 'double'], kinds: ['firearm', 'shotgun', 'melee'] },
    light: { base: 38, fx: 'flicker', tint: '#d8e4dc', ambient: 5 },
    env: { skies: ['night'], fog: '#0a0c0d', fogDensity: 55, weather: ['mist', 'storm', 'none'], rain: 0.4 },
    hazards: ['slime'], water: ['sewer', 'blood', 'murky'],
    music: { moods: ['dread', 'eerie'], genres: ['horror'] },
    scene: ['deco_body_bag', 'deco_gurney', 'deco_wheelchair', 'deco_broken_doll', 'deco_bones', 'deco_iv_stand'],
    landmarks: ['deco_operating_table', 'deco_rusty_cage', 'deco_specimen_tank', 'deco_hospital_bed'],
    lamps: ['bare_bulb', 'fluorescent_broken', 'candlestick', 'emergency_twin_light'],
    doors: { plain: 'door_hospital_old', key: 'door_hospital', exit: 'door_exit' }, outdoorWall: 'wall_brick',
    notes: ['They moved the patients from the east wing last night. Nobody came back.', 'Do not open the morgue doors after dark.', 'If you are reading this, the power is out again. Find the generator.'],
  },
  {
    id: 'zombie', name: 'Zombie / Survival', description: 'An overrun town: supplies, barricades and the hungry dead in the streets.',
    packs: ['survival', 'urban', 'horror'],
    presets: {
      rooms: ['apartment', 'shop', 'restaurant', 'police', 'garage', 'cafeteria', 'classroom', 'abandoned_house', 'ruined_building', 'locker_room', 'fire_station'],
      halls: ['cafeteria', 'parking', 'warehouse', 'shop'], small: ['bathroom', 'storage', 'apartment'],
      outdoor: ['street', 'courtyard', 'yard', 'rooftop'], caves: ['sewer', 'subway'], boss: ['parking', 'warehouse'],
    },
    settings: ['town', 'mixed', 'indoor'],
    creatures: { groups: ['undead'], classic: ['zombie', 'bloater', 'hound'], extra: ['feral_dog', 'plague_rat', 'mutant_rat'], boss: ['undead_brute', 'boss_mutant_titan'], not: ['undead_knight', 'undead_paladin', 'undead_lich', 'undead_ghost_knight', 'undead_rustbound_knight', 'undead_skeleton', 'undead_skeleton_archer', 'undead_skeleton_brute', 'undead_skeleton_mage', 'undead_skeleton_warrior', 'undead_shroud', 'undead_warden', 'undead_executioner', 'undead_ghost', 'undead_wraith'] },
    // WPV (owner: "especially machine guns"): a light machine gun, military gear left behind in the outbreak.
    weapons: { classic: ['knife', 'axe', 'pistol', 'shotgun', 'double', 'rifle', 'smg'], kinds: ['firearm', 'shotgun', 'melee'], extra: ['lmg'] },
    light: { base: 55, tint: '#f0e6d0', ambient: 10 },
    env: { skies: ['cloudy', 'dusk', 'night'], fog: '#2a2a28', fogDensity: 35, weather: ['none', 'wind', 'dust', 'storm'], rain: 0.3 },
    hazards: ['acid'], water: ['murky', 'sewer'],
    music: { moods: ['tense'], genres: ['survival'] },
    scene: ['quarantine_barrier', 'deco_body_bag', 'deco_trash', 'deco_cone', 'deco_jerry_cans', 'deco_crates'],
    landmarks: ['deco_cargo_container', 'deco_street_light', 'deco_generator'],
    lamps: ['street_lamp', 'floodlight_wall', 'industrial_pendant', 'lantern'],
    doors: { plain: 'door_apartment', key: 'door_reinforced', exit: 'door_exit' }, outdoorWall: 'wall_brick',
    notes: ['Supplies in the back. Barricade the door when you leave.', 'Day 12. The radio says the evacuation point is still open.', 'Bitten. Leaving the keys for whoever comes next.'],
  },
  {
    id: 'military', name: 'Military', description: 'A base, a bunker or an outpost held by soldiers and their machines.',
    packs: ['military', 'industrial'],
    presets: {
      rooms: ['bunker', 'armory', 'barracks', 'command', 'depot', 'military_facility', 'security', 'server', 'storage'],
      halls: ['hangar', 'depot', 'military_facility'], small: ['armory', 'storage', 'security'],
      outdoor: ['checkpoint', 'motor_pool', 'extraction', 'trench'], caves: ['bunker', 'maintenance'], boss: ['hangar', 'arena'],
    },
    settings: ['indoor', 'mixed', 'fortress', 'wilderness'],
    creatures: { groups: ['humans', 'robots'], classic: ['soldier', 'gunner', 'hound'], boss: ['boss_giant_mech', 'robot_heavy', 'ppl_heavy_armored'], not: ['ppl_turret_operator'], lead: ['humans'] },
    weapons: { classic: ['knife', 'pistol', 'shotgun', 'rifle', 'smg', 'minigun', 'rocket', 'grenade', 'sniper'], kinds: ['firearm', 'shotgun', 'launcher'] },
    light: { base: 62, tint: '#e8f0e0', ambient: 14 },
    env: { skies: ['cloudy', 'sunny', 'dusk'], fog: '#3a4030', fogDensity: 20, weather: ['none', 'dust', 'wind', 'storm'], rain: 0.2 },
    hazards: ['acid'], water: ['murky'],
    music: { moods: ['driving', 'tense'], genres: ['military'] },
    scene: ['deco_sandbags', 'deco_ammo_crates', 'deco_army_cot', 'deco_radio_set', 'deco_footlocker', 'deco_jerry_cans'],
    landmarks: ['deco_searchlight', 'deco_cargo_container', 'deco_hedgehog', 'deco_generator'],
    lamps: ['floodlight_wall', 'industrial_pendant', 'fluorescent_ceiling', 'emergency_twin_light'],
    doors: { plain: 'door_metal', key: 'door_security', exit: 'door_blast' }, outdoorWall: 'wall_fence_chain',
    notes: ['Orders: hold the east gate until relieved. Nobody has relieved us.', 'Armory code is on the back of the duty roster.', 'Radio silence since 0300. Something is in the lower levels.'],
  },
  {
    id: 'scifi', name: 'Sci-fi', description: 'A station, labs and an alien infestation.',
    packs: ['scifi'],
    presets: {
      rooms: ['lab', 'reactor', 'ship_corridor', 'ship_bridge', 'observation_deck', 'cryo_bay', 'teleporter', 'holo_suite', 'space_station', 'server', 'corrupted_lab'],
      halls: ['reactor', 'space_station', 'alien_facility', 'ship_bridge'], small: ['cryo_bay', 'server', 'ship_corridor'],
      outdoor: ['alien_world', 'terraform'], caves: ['hive', 'alien_facility'], boss: ['hive', 'reactor', 'alien_facility'],
    },
    settings: ['indoor', 'caves', 'mixed'],
    creatures: { groups: ['aliens', 'robots', 'mutants'], classic: ['alien', 'skitter'], boss: ['boss_alien_queen', 'boss_reactor', 'alien_colossus'], lead: ['aliens'] },
    weapons: { classic: ['knife', 'plasma'], kinds: ['energy'], ammo: ['cells'], start: ['knife', 'energy_pistol'] },
    light: { base: 60, fx: 'pulse', tint: '#d8ecff', ambient: 10 },
    env: { skies: ['night', 'dusk'], fog: '#081018', fogDensity: 30, weather: ['none', 'spores'], rain: 0 },
    hazards: ['acid', 'slime'], water: ['clear', 'murky'],
    music: { moods: ['eerie', 'driving', 'mysterious'], genres: ['scifi'] },
    scene: ['deco_cryo_pod', 'deco_specimen_tank', 'deco_alien_pod', 'deco_holo_terminal', 'deco_body_bag'],
    landmarks: ['deco_reactor_core', 'deco_energy_pylon', 'deco_specimen_tank', 'deco_server_rack'],
    lamps: ['scifi_ceiling_light', 'led_strip', 'energy_lamp', 'reactor_light'],
    doors: { plain: 'door_scifi', key: 'door_keypad', exit: 'door_airlock' }, outdoorWall: 'wall_crystal',
    notes: ['Containment breach in lab 4. Seal the deck.', 'The samples are moving again. Recommend we vent them.', 'Station log: life support at 40 percent. Shuttle bay is our only way out.'],
  },
  {
    id: 'fantasy', name: 'Fantasy / Medieval', description: 'A castle, a dungeon or a village under a dark spell.',
    packs: ['fantasy', 'medieval'],
    presets: {
      rooms: ['hall', 'castle_hall', 'throne_room', 'dungeon_cell', 'tower', 'temple', 'crypt', 'village_house', 'magic', 'old_library', 'tavern', 'stable', 'longhouse'],
      halls: ['castle_hall', 'throne_room', 'hall', 'temple'], small: ['dungeon_cell', 'crypt', 'tower'],
      outdoor: ['ruin', 'village_street', 'forest'], caves: ['crystal_cave', 'cave', 'crypt'], boss: ['throne_room', 'boss_arena', 'magic'],
    },
    settings: ['fortress', 'town', 'indoor', 'caves'],
    creatures: { groups: ['fantasy', 'undead'], classic: ['demon'], boss: ['boss_dragon', 'boss_corrupted_guardian', 'fantasy_giant'], not: ['undead_hazmat', 'undead_scientist', 'undead_worker', 'undead_lost_clerk', 'undead_riot', 'undead_patient', 'undead_soldier', 'undead_runner'] },
    weapons: {
      classic: ['knife', 'axe', 'shortbow', 'longbow', 'recurve', 'crossbow', 'medievalxbow', 'fantasybow', 'fantasyxbow'],
      kinds: ['melee', 'bow', 'crossbow', 'thrown'],
      // ERA: the old world's simplest ranged weapons too (a sling, a thrown stone, a javelin); their packs are not fantasy's.
      extra: ['shepherds_sling', 'throwing_rock', 'bronze_javelin'],
      ammo: OLD_WORLD_AMMO,
      start: ['arming_sword', 'shortbow'],
    },
    light: { base: 50, fx: 'fire', tint: '#ffe8c8', ambient: 8 },
    env: { skies: ['dusk', 'night', 'cloudy'], fog: '#1a1410', fogDensity: 35, weather: ['none', 'mist', 'leaves', 'snow'], rain: 0.2 },
    hazards: ['lava'], water: ['clear', 'murky'],
    music: { moods: ['heroic', 'mysterious', 'eerie'], genres: ['fantasy'] },
    scene: ['deco_bones', 'deco_candelabra', 'deco_brazier', 'deco_rusty_cage', 'deco_table'],
    landmarks: ['deco_brazier', 'deco_pillar', 'deco_light_pillar'],
    lamps: ['wall_torch', 'standing_torch', 'chandelier', 'brazier_tripod'],
    doors: { plain: 'door_dungeon', key: 'door_iron_gate', exit: 'door_castle_gate' }, outdoorWall: 'wall_castle',
    notes: ['The lord of the keep has not been seen since the storm.', 'Beware the lower cells. The bones there do not stay still.', 'A spell was cast on the old library. Take the stair by the chapel.'],
  },
  {
    id: 'ancient', name: 'Ancient', description: 'Temples, ruins and tombs of the old empires.',
    packs: ['ancient'],
    presets: {
      rooms: ['bronze_house', 'palace', 'minoan', 'tomb', 'harbour_store', 'bronze_workshop', 'temple'],
      halls: ['palace', 'temple', 'minoan'], small: ['tomb', 'bronze_house'],
      outdoor: ['market', 'egypt_street', 'desert_village', 'necropolis', 'temple_court', 'meso_street', 'citadel', 'palace_court', 'pyramid'],
      caves: ['tomb', 'copper_mine'], boss: ['temple', 'palace'],
    },
    settings: ['ruins', 'town', 'fortress', 'indoor'],
    creatures: { groups: ['humans', 'undead', 'fantasy', 'animals'], classic: [], extra: ['crocodile', 'bug_giant_scorpion', 'bug_scorpion_swarm'], boss: ['boss_corrupted_guardian', 'fantasy_minotaur', 'fantasy_golem'] },
    weapons: { classic: ['knife', 'axe', 'shortbow', 'longbow', 'recurve', 'crudebow'], kinds: ['melee', 'bow', 'thrown'], ammo: OLD_WORLD_AMMO, start: ['short_sword', 'shortbow'] },
    light: { base: 58, fx: 'fire', tint: '#fff0d0', ambient: 12 },
    env: { skies: ['sunny', 'dusk'], fog: '#c8a870', fogDensity: 15, weather: ['none', 'sandstorm', 'heat', 'dust'], rain: 0 },
    hazards: ['lava'], water: ['clear', 'murky'],
    music: { moods: ['heroic', 'mysterious', 'eerie'], genres: ['fantasy'] },
    scene: ['amphorae', 'deco_bones', 'balance_scale', 'deco_brazier'],
    landmarks: ['deco_pillar', 'deco_brazier', 'deco_light_pillar'],
    lamps: ['oil_lamp', 'brazier_tripod', 'standing_torch', 'wall_torch'],
    doors: { plain: 'door_temple', key: 'door_stone_sealed', exit: 'door_tomb' }, outdoorWall: 'wall_limestone',
    notes: ['The seal of the inner tomb must not be broken.', 'Offerings to the river god, counted at dawn.', 'The priests fled when the statues began to weep.'],
  },
  {
    id: 'prehistoric', name: 'Prehistoric / Dinosaur', description: 'Jungle, a research park and a volcanic valley ruled by dinosaurs.',
    packs: ['prehistoric', 'nature'],
    presets: {
      rooms: ['lab', 'bunker', 'storage', 'cabin', 'field_tent'],
      halls: ['hangar', 'lab'], small: ['storage', 'field_tent'],
      outdoor: ['fern_forest', 'cretaceous', 'fern_prairie', 'nesting', 'floodplain', 'fossil_bed', 'migration', 'watering_hole', 'jungle'],
      caves: ['dino_cave', 'cave', 'volcanic_cave'], boss: ['volcanic_island', 'nesting'],
    },
    settings: ['wilderness', 'caves', 'mixed'],
    creatures: { groups: ['dinosaurs', 'animals'], classic: [], boss: ['trex', 'giganotosaurus', 'spinosaurus'], lead: ['dinosaurs'] },
    weapons: { classic: ['knife', 'axe', 'shortbow', 'crudebow'], kinds: ['thrown', 'melee', 'bow'], ammo: OLD_WORLD_AMMO, start: ['spear', 'crudebow'] },
    light: { base: 70, tint: '#f0ffe0', ambient: 18 },
    env: { skies: ['sunny', 'cloudy', 'dusk'], fog: '#506848', fogDensity: 25, weather: ['none', 'mist', 'pollen', 'ash', 'storm'], rain: 0.3 },
    hazards: ['lava'], water: ['murky', 'clear'],
    music: { moods: ['tense', 'driving'], genres: ['survival', 'fantasy'] },
    scene: ['deco_bones', 'campfire', 'deco_crates', 'deco_jerry_cans'],
    landmarks: ['deco_tree', 'deco_rock', 'deco_generator'],
    lamps: ['campfire', 'standing_torch', 'floodlight_wall', 'lantern'],
    doors: { plain: 'door_metal', key: 'door_security', exit: 'door_hangar' }, outdoorWall: 'wall_ferns',
    notes: ['Paddock fences are down. Do not go out after dark.', 'Field note: the big ones follow the river at dawn.', 'Evacuation chopper lands at the north pad. Do not miss it.'],
  },
  {
    id: 'industrial', name: 'Industrial', description: 'A factory, a refinery or a mine where the machines never stop.',
    packs: ['industrial', 'military', 'urban'],
    presets: {
      rooms: ['storage', 'warehouse', 'engine', 'factory', 'racked_store', 'loading_bay', 'generator', 'control', 'maintenance'],
      halls: ['factory', 'warehouse', 'loading_bay'], small: ['generator', 'maintenance', 'storage'],
      outdoor: ['scaffold_yard', 'motor_pool', 'walkway'], caves: ['mine', 'copper_mine'], boss: ['factory', 'engine'],
    },
    settings: ['indoor', 'caves', 'mixed'],
    creatures: { groups: ['robots', 'mutants', 'humans'], classic: ['soldier', 'gunner', 'bloater'], boss: ['boss_giant_mech', 'robot_heavy', 'robot_miner'], lead: ['robots'] },
    weapons: { classic: ['knife', 'axe', 'pistol', 'shotgun', 'smg', 'rifle', 'grenade', 'minigun'], kinds: ['firearm', 'shotgun', 'melee', 'launcher'] },
    light: { base: 55, fx: 'flicker', tint: '#ffe8c0', ambient: 10 },
    env: { skies: ['cloudy', 'dusk'], fog: '#2a2018', fogDensity: 35, weather: ['none', 'dust', 'ash'], rain: 0.2 },
    hazards: ['acid', 'slime', 'lava'], water: ['sewer', 'murky'],
    music: { moods: ['tense', 'driving'], genres: ['industrial'] },
    scene: ['deco_pipes', 'deco_gas_tanks', 'deco_tool_cart', 'deco_pallet_boxes', 'deco_oil_drum', 'deco_workbench'],
    landmarks: ['deco_generator', 'deco_cargo_container', 'deco_gas_tanks'],
    lamps: ['industrial_pendant', 'floodlight_wall', 'mine_lantern', 'fluorescent_ceiling'],
    doors: { plain: 'door_industrial', key: 'door_pressure', exit: 'door_loading' }, outdoorWall: 'wall_corrugated',
    notes: ['Shift report: line 3 started by itself again.', 'Do not enter the smelter without a suit.', 'Mine elevator is jammed. Use the old ladder shaft.'],
  },
  {
    id: 'postapoc', name: 'Post-apocalyptic', description: 'A wasteland and a ruined city, picked over by raiders.',
    packs: ['postapoc', 'survival', 'urban'],
    presets: {
      rooms: ['ruined_building', 'garage', 'abandoned_house', 'depot', 'storage', 'sewer'],
      halls: ['ruined_building', 'parking', 'warehouse'], small: ['storage', 'garage'],
      outdoor: ['wasteland', 'badlands', 'rocky_desert', 'scaffold_yard'], caves: ['sewer', 'mine'], boss: ['parking', 'wasteland'],
    },
    settings: ['town', 'wilderness', 'ruins'],
    creatures: { groups: ['humans', 'mutants', 'robots'], classic: ['soldier', 'hound', 'bloater'], extra: ['rabid_wolf', 'feral_dog', 'razorback'], boss: ['mutant_brute', 'robot_miner', 'boss_mutant_titan'], not: ['ppl_corp_security', 'ppl_police_hostile'] },
    // WPV (owner: "especially machine guns"): scavenged military machine guns.
    weapons: { classic: ['knife', 'axe', 'pistol', 'shotgun', 'double', 'rifle', 'crudebow'], kinds: ['firearm', 'shotgun', 'melee', 'thrown'], extra: ['lmg', 'hmg'] },
    // ERA: a wasteland's ammunition is scarce (less of it on the floor; never less than the map check's minimum).
    scarceAmmo: 0.8,
    light: { base: 60, tint: '#f8e0b8', ambient: 14 },
    env: { skies: ['dusk', 'cloudy', 'sunny'], fog: '#706048', fogDensity: 30, weather: ['dust', 'wind', 'sandstorm', 'ash'], rain: 0 },
    hazards: ['acid', 'slime'], water: ['murky', 'sewer'],
    music: { moods: ['sad', 'tense'], genres: ['survival', 'industrial'] },
    scene: ['deco_trash', 'deco_oil_drum', 'deco_jerry_cans', 'deco_bones', 'campfire'],
    landmarks: ['deco_cargo_container', 'deco_rock', 'deco_generator'],
    lamps: ['campfire', 'lantern', 'floodlight_wall', 'bare_bulb'],
    doors: { plain: 'door_broken', key: 'door_reinforced', exit: 'door_shutter' }, outdoorWall: 'wall_barricade',
    notes: ['Water is worth more than bullets now.', 'Raiders hit the depot again. Moving camp east.', 'The old radio tower still works. Someone is answering.'],
  },
  {
    id: 'urban', name: 'Urban / Modern', description: 'Offices, apartments and streets taken over by gangs and worse.',
    packs: ['urban'],
    presets: {
      rooms: ['office', 'security', 'server', 'apartment', 'shop', 'restaurant', 'cafeteria', 'classroom', 'police', 'library', 'bathroom', 'locker_room'],
      halls: ['atrium', 'parking', 'cafeteria', 'subway'], small: ['bathroom', 'security', 'server'],
      outdoor: ['street', 'courtyard', 'rooftop', 'garden'], caves: ['subway', 'sewer'], boss: ['parking', 'atrium'],
    },
    settings: ['town', 'indoor', 'mixed'],
    creatures: { groups: ['humans', 'robots'], classic: ['soldier', 'gunner'], boss: ['robot_factory', 'ppl_heavy_armored', 'robot_heavy'], not: ['ppl_ancient_warrior', 'ppl_bronze_raider', 'ppl_legion_enemy', 'ppl_ronin', 'ppl_berserker', 'ppl_tomb_guardian', 'ppl_dark_archer', 'ppl_dark_halberdier', 'ppl_dark_knight', 'ppl_dark_mage', 'ppl_turret_operator'] },
    // WPV (owner: "especially machine guns"): a light machine gun.
    weapons: { classic: ['knife', 'pistol', 'magnum', 'shotgun', 'smg', 'rifle'], kinds: ['firearm', 'shotgun', 'melee'], extra: ['lmg'] },
    light: { base: 68, tint: '#f0f0ff', ambient: 14 },
    env: { skies: ['night', 'cloudy', 'dusk'], fog: '#202830', fogDensity: 20, weather: ['none', 'storm', 'wind'], rain: 0.4 },
    hazards: ['acid'], water: ['murky', 'sewer'],
    music: { moods: ['tense', 'driving'], genres: ['action'] },
    scene: ['deco_trash', 'deco_cone', 'deco_desk', 'deco_chair', 'deco_cabinet'],
    landmarks: ['deco_street_light', 'deco_plant', 'deco_cargo_container'],
    lamps: ['street_lamp', 'fluorescent_ceiling', 'neon_sign', 'desk_lamp'],
    doors: { plain: 'door_office', key: 'door_vault', exit: 'door_exit' }, outdoorWall: 'wall_brick',
    notes: ['Meeting moved to the 9th floor. Bring the files.', 'The gang runs the block after midnight. Stay inside.', 'Server room code changed. Ask security.'],
  },
  {
    id: 'western', name: 'Western / Frontier', description: 'A frontier town, canyons and outlaws.',
    packs: ['hunting', 'survival', 'urban'],
    presets: {
      rooms: ['tavern', 'stable', 'cabin', 'bronze_house', 'harbour_store', 'village_house'],
      halls: ['tavern', 'stable', 'longhouse'], small: ['cabin', 'stable'],
      outdoor: ['desert', 'rocky_desert', 'canyon', 'badlands', 'desert_village', 'caravan'], caves: ['mine', 'cave'], boss: ['canyon', 'desert'],
    },
    settings: ['town', 'wilderness', 'mixed'],
    creatures: { groups: [], classic: ['soldier'], extra: ['ppl_outlaw', 'ppl_bandit', 'ppl_raider', 'ppl_bounty_hunter', 'mountain_lion', 'giant_snake', 'rabid_wolf', 'bug_giant_scorpion'], boss: ['ppl_heavy_armored', 'maneater_bear'] },
    weapons: {
      classic: ['knife', 'axe', 'magnum', 'double', 'shotgun'],
      kinds: [],
      extra: ['bowie_knife', 'throwing_axe', 'antique_revolver', 'heavy_revolver', 'lever_rifle', 'lever_shotgun', 'hammer_double', 'gatling'],
      start: ['bowie_knife', 'antique_revolver'],
    },
    light: { base: 70, fx: 'fire', tint: '#ffe4b0', ambient: 18 },
    env: { skies: ['sunny', 'dusk'], fog: '#d0a060', fogDensity: 12, weather: ['none', 'dust', 'heat', 'wind'], rain: 0 },
    hazards: [], water: ['murky', 'clear'],
    music: { moods: ['tense', 'mysterious'], genres: ['survival'] },
    scene: ['deco_crates', 'deco_table', 'deco_chair', 'campfire', 'deco_bones'],
    landmarks: ['deco_rock', 'deco_tree', 'deco_crates'],
    lamps: ['lantern', 'oil_lamp', 'gas_lamp', 'campfire'],
    doors: { plain: 'door_wood', key: 'door_wood_double', exit: 'door_stable' }, outdoorWall: 'wall_canyon',
    notes: ['WANTED: the Hollow Creek gang. Reward paid at the sheriff.', 'Gold shipment leaves at noon. Guard the stage.', 'The mine caved in on the night shift. Nobody went back.'],
  },
  {
    id: 'hell', name: 'Classic boomer / Hell', description: 'Fast and loud: lava, demons and techbases gone wrong.',
    packs: ['classic', 'horror', 'industrial'],
    presets: {
      rooms: ['ritual', 'catacomb', 'chapel', 'arena', 'vault', 'trap_room', 'reactor', 'generator', 'crypt'],
      halls: ['arena', 'boss_arena', 'hangar', 'sunken_hall'], small: ['vault', 'crypt', 'generator'],
      outdoor: ['volcanic', 'lava_field'], caves: ['volcanic_cave', 'flesh_pit'], boss: ['boss_arena', 'flesh_pit', 'ritual'],
    },
    settings: ['indoor', 'caves', 'arena', 'fortress'],
    creatures: { groups: ['demons'], classic: ['demon', 'skitter', 'soldier', 'zombie'], boss: ['boss_demon_lord', 'boss_hell_beast', 'demon_brute'], lead: ['demons'] },
    weapons: { classic: ['knife', 'pistol', 'shotgun', 'double', 'minigun', 'rocket', 'plasma'], kinds: ['firearm', 'shotgun', 'launcher'] },
    light: { base: 55, fx: 'fire', tint: '#ffd0b0', ambient: 10 },
    env: { skies: ['dusk', 'night'], fog: '#300808', fogDensity: 30, weather: ['embers', 'ash', 'none'], rain: 0 },
    hazards: ['lava', 'slime'], water: ['blood'],
    music: { moods: ['driving', 'frantic', 'dread'], genres: ['retro', 'action', 'industrial'] },
    scene: ['deco_bones', 'deco_brazier', 'deco_barrel', 'deco_candelabra'],
    landmarks: ['deco_brazier', 'deco_light_pillar', 'deco_pillar'],
    lamps: ['brazier_tripod', 'wall_torch', 'alarm_light_red', 'lava_rocks'],
    doors: { plain: 'door_metal', key: 'door_boss', exit: 'door_exit' }, outdoorWall: 'wall_volcanic',
    notes: ['The gate opened at 0400. Everything that came through is still here.', 'Containment failed. Hell is leaking into the base.', 'Find the exit. Do not look at the walls.'],
  },
  {
    id: 'wilderness', name: 'Wilderness / Hunting', description: 'Forest, mountains, cabins and dangerous animals.',
    packs: ['nature', 'hunting', 'survival'],
    presets: {
      rooms: ['cabin', 'stable', 'field_tent', 'village_house'],
      halls: ['longhouse', 'cabin'], small: ['cabin', 'field_tent'],
      outdoor: ['forest', 'autumn_forest', 'redwood', 'alpine', 'mountain', 'grassland', 'snowfield', 'tundra', 'coastal_forest'],
      caves: ['cave', 'cavern', 'ice_cave'], boss: ['forest', 'mountain'],
    },
    settings: ['wilderness', 'caves', 'mixed'],
    creatures: { groups: ['animals'], classic: ['hound'], boss: ['maneater_bear', 'mutant_bear', 'polar_bear'] },
    weapons: { classic: ['knife', 'axe', 'huntbow', 'compound', 'huntxbow', 'rifle', 'shotgun'], kinds: ['bow', 'crossbow', 'melee', 'firearm'] },
    light: { base: 72, tint: '#f8fff0', ambient: 18 },
    env: { skies: ['sunny', 'cloudy', 'dusk'], fog: '#708870', fogDensity: 20, weather: ['none', 'leaves', 'mist', 'snow', 'wind'], rain: 0.3 },
    hazards: [], water: ['clear', 'murky'],
    music: { moods: ['calm', 'eerie', 'tense'], genres: ['fantasy', 'survival'] },
    scene: ['campfire', 'deco_crates', 'deco_bones', 'lantern'],
    landmarks: ['deco_tree', 'deco_rock'],
    lamps: ['lantern', 'campfire', 'standing_torch', 'mine_lantern'],
    doors: { plain: 'door_cellar', key: 'door_stable', exit: 'door_wood' }, outdoorWall: 'wall_treeline',
    notes: ['Trapline checked. Something big took the bait.', 'Ranger station is two ridges north. Follow the creek.', 'Do not camp by the water. They come down to drink at night.'],
  },
];

/** What the generator needs from the catalogs, passed in so the profiles stay plain data (and tests can fake it). */
export interface PackCounts {
  /** Pack → how many textures, props and creatures it has. */
  [pack: string]: { textures: number; props: number; creatures: number };
}

/** Packs no hand-made profile takes as its main pack become themes of their own when they have enough to build with. */
export function autoThemes(counts: PackCounts): ThemeProfile[] {
  const main = new Set(THEMES.map((t) => t.packs[0]));
  const out: ThemeProfile[] = [];
  for (const [pack, n] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
    if (main.has(pack) || n.textures < 12 || n.creatures + n.props < 6) continue;
    const base = THEMES.find((t) => t.packs.includes(pack)) ?? THEMES[0];
    out.push({
      ...base,
      id: `pack:${pack}`,
      name: pack.charAt(0).toUpperCase() + pack.slice(1),
      description: `Everything from the ${pack} pack.`,
      packs: [pack, ...base.packs.filter((p) => p !== pack)],
    });
  }
  return out;
}

/** Packs that can be mixed in at a low weight: every theme, plus any pack with a few assets. */
export function mixInPacks(counts: PackCounts): string[] {
  return Object.entries(counts)
    .filter(([, n]) => n.textures + n.props + n.creatures >= 3)
    .map(([p]) => p)
    .sort();
}
