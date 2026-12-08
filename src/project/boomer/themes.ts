/**
 * Pure Boomer Shooter themes, as data: each is a look and a cast laid over one of the map generator's theme kits
 * (its textures, props and weapons) and some of its place kinds (generator/places.ts), so a new theme needs no new
 * building code. Per theme: the places it can be a map of, its creatures by rarity (common, rare, boss), the
 * power-ups that fit, its hazard, and its look (sky, fog, light, weather, outdoor ground and walls).
 *
 * Only real library ids are used (a test checks every one). What a theme would still like to have one day is listed
 * in `wants`, in plain words, and never referenced.
 */
import type { PlaceCondition } from '../generator/brief';
import type { SkyId } from '../skies';
import type { HazardKind, PowerId, WeatherKind } from '../types';

export interface BoomerTheme {
  id: string;
  name: string;
  /** One line for the theme list. */
  hint: string;
  /** The generator theme whose kit (textures, props, weapons) it builds on. */
  base: string;
  /** Place kinds (generator/places.ts) a map of this theme can be. */
  places: string[];
  /** How the place looks when the player arrives (absent: damaged). */
  condition?: PlaceCondition;
  /** Creature ids: most fights, now and then, and the big one at the end. */
  creatures: { common: string[]; rare: string[]; boss: string[] };
  /** Power-ups that suit it, besides the classic ones every map may have (CLASSIC_POWERS). */
  powers: PowerId[];
  /** The floor that hurts on this theme's maps (lava, acid, slime), or none. */
  hazard?: HazardKind;
  look?: {
    skies?: SkyId[];
    fog?: string;
    /** Added to the kit's fog (−50 … 50). */
    fog2?: number;
    tint?: string;
    /** Added to the darkest light. */
    ambient?: number;
    weather?: WeatherKind[];
    /** Outdoor ground textures, in place of the kit's. */
    ground?: string[];
    /** Outdoor boundary walls, in place of the kit's. */
    groundWall?: string[];
  };
  /** Themes that can share a map with this one (Random Everything mixes one in now and then). */
  partners?: string[];
  /** Original assets this theme would use if they existed (future asset needs, never referenced). */
  wants?: string[];
}

/** Power-ups any theme may have (the generator's secret rewards are among them). */
export const CLASSIC_POWERS: readonly PowerId[] = ['mega', 'berserk', 'invuln', 'health_bonus', 'armor_bonus', 'backpack'];

// prettier-ignore
export const BOOMER_THEMES: readonly BoomerTheme[] = [
  {
    id: 'military', name: 'Military', hint: 'A base, a bunker or an outpost held by soldiers and their machines.',
    base: 'military', places: ['forward_base', 'command_bunker', 'hangar_base', 'weapons_depot', 'border_post', 'training_camp', 'military_prison'],
    creatures: {
      common: ['soldier', 'ppl_rifleman', 'ppl_shotgunner', 'ppl_patrol_guard', 'ppl_scout', 'robot_dog', 'robot_attack_drone'],
      rare: ['ppl_machine_gunner', 'ppl_heavy_armored', 'ppl_rocket_soldier', 'robot_trooper', 'gunner', 'ppl_shield_soldier'],
      boss: ['boss_giant_mech', 'robot_heavy', 'ppl_heavy_armored'],
    },
    powers: ['damage', 'speed', 'goggles', 'map'], partners: ['industrial', 'scifi', 'urban'],
  },
  {
    id: 'scifi', name: 'Science fiction', hint: 'Labs and colonies overrun by aliens and rogue machines.',
    base: 'scifi', places: ['research_colony', 'terraform_plant', 'ai_core', 'starship', 'megacity'],
    creatures: {
      common: ['alien', 'alien_scout', 'alien_crawler', 'alien_hound', 'robot_android', 'alien_drone', 'alien_spitter'],
      rare: ['alien_trooper', 'alien_hunter', 'alien_biomech', 'robot_security', 'alien_brute', 'alien_commander'],
      boss: ['boss_alien_queen', 'alien_colossus', 'boss_reactor'],
    },
    powers: ['suit', 'invis', 'goggles', 'speed', 'damage'], hazard: 'acid', partners: ['military', 'industrial'],
  },
  {
    id: 'fantasy', name: 'Fantasy and medieval', hint: 'Castles, dungeons and towers held by the undead, orcs and worse.',
    base: 'fantasy', places: ['castle', 'dungeon', 'wizard_tower', 'cathedral', 'mountain_hold', 'walled_town', 'village'],
    creatures: {
      common: ['undead_skeleton', 'undead_skeleton_warrior', 'undead_skeleton_archer', 'fantasy_goblin', 'fantasy_cultist', 'fantasy_harpy', 'fantasy_dark_elf'],
      rare: ['fantasy_orc', 'undead_knight', 'fantasy_werewolf', 'fantasy_gargoyle', 'fantasy_troll', 'fantasy_ogre', 'fantasy_necromancer'],
      boss: ['boss_dragon', 'fantasy_giant', 'boss_bone_colossus'],
    },
    powers: ['damage', 'speed', 'invis'], hazard: 'lava', partners: ['ancient'],
  },
  {
    id: 'ancient', name: 'Ancient civilization', hint: 'Temples, tombs and palaces of the old empires, still guarded.',
    base: 'ancient', places: ['temple_complex', 'tomb', 'buried_city', 'palace', 'citadel', 'necropolis'],
    creatures: {
      common: ['ppl_tomb_guardian', 'ppl_ancient_warrior', 'undead_skeleton', 'bug_scorpion_swarm', 'ppl_legion_enemy', 'fantasy_cult_archer'],
      rare: ['bug_giant_scorpion', 'fantasy_lizardman', 'undead_rustbound_knight', 'fantasy_serpent', 'fantasy_minotaur', 'fantasy_gargoyle'],
      boss: ['boss_corrupted_guardian', 'fantasy_golem', 'fantasy_minotaur'],
    },
    powers: ['damage', 'speed'], hazard: 'lava', partners: ['fantasy'],
  },
  {
    id: 'prehistoric', name: 'Prehistoric and dinosaurs', hint: 'Jungle valleys, nesting grounds and caves ruled by dinosaurs.',
    base: 'prehistoric', places: ['jungle_valley', 'research_park', 'nesting_grounds', 'dig_site', 'cave_tribe', 'river_delta'],
    creatures: {
      common: ['velociraptor', 'compsognathus', 'deinonychus', 'dire_wolf', 'pteranodon', 'terror_bird', 'dimorphodon'],
      rare: ['utahraptor', 'dilophosaurus', 'smilodon', 'carnotaurus', 'ceratosaurus', 'cave_hyena'],
      boss: ['trex', 'spinosaurus', 'giganotosaurus'],
    },
    powers: ['speed', 'damage'], hazard: 'lava', partners: ['wilderness'],
    wants: ['tribal masks and totems as props'],
  },
  {
    id: 'industrial', name: 'Industrial', hint: 'Factories, foundries and mines where the machines turned on their keepers.',
    base: 'industrial', places: ['factory', 'power_plant', 'foundry', 'warehouse_district', 'rail_yard', 'chemical_plant', 'mine'],
    creatures: {
      common: ['robot_broken', 'robot_dog', 'ppl_corp_security', 'mutant_rat', 'robot_repair_drone', 'ppl_guard_hostile'],
      rare: ['robot_factory', 'robot_security', 'mutant_cyborg', 'robot_spider', 'robot_miner', 'gunner'],
      boss: ['boss_giant_mech', 'robot_heavy', 'boss_reactor'],
    },
    powers: ['suit', 'damage', 'goggles'], hazard: 'acid', partners: ['military', 'postapoc'],
  },
  {
    id: 'postapoc', name: 'Post-apocalyptic', hint: 'A ruined city and wasteland camps, picked over by raiders and mutants.',
    base: 'postapoc', places: ['collapsed_city', 'survivor_camp', 'wasteland_outpost', 'ruined_highway', 'scrap_fortress', 'fallout_zone'],
    creatures: {
      common: ['ppl_raider', 'ppl_bandit', 'ppl_hostile_survivor', 'mutant_human', 'feral_dog', 'mutant_crawler', 'mutant_rat'],
      rare: ['mutant_radioactive', 'mutant_fungal', 'razorback', 'ppl_armored_trooper', 'robot_security'],
      boss: ['boss_mutant_titan', 'mutant_brute', 'robot_miner'],
    },
    powers: ['suit', 'damage', 'speed'], hazard: 'acid', partners: ['industrial', 'zombie'],
  },
  {
    id: 'urban', name: 'Modern city', hint: 'Offices, apartments, garages and streets taken over by gangs and worse.',
    base: 'urban', places: ['office_tower', 'downtown', 'apartment_block', 'hotel', 'parking_garage', 'subway_station', 'construction_site', 'government_building'],
    creatures: {
      common: ['ppl_gang_member', 'ppl_criminal', 'ppl_corp_security', 'ppl_police_hostile', 'robot_dog', 'ppl_bandit'],
      rare: ['ppl_riot_officer', 'ppl_shield_soldier', 'ppl_armored_trooper', 'robot_security', 'gunner'],
      boss: ['ppl_heavy_armored', 'robot_heavy', 'robot_factory'],
    },
    powers: ['damage', 'speed', 'goggles'], partners: ['military', 'zombie'],
  },
  {
    id: 'western', name: 'Western frontier', hint: 'Frontier towns, ranches and canyons full of outlaws and wild animals.',
    base: 'western', places: ['frontier_town', 'mining_town', 'ranch', 'rail_station', 'ghost_town', 'fort', 'canyon_hideout'],
    creatures: {
      common: ['ppl_outlaw', 'ppl_bandit', 'ppl_raider', 'rabid_wolf', 'soldier'],
      rare: ['ppl_bounty_hunter', 'mountain_lion', 'giant_snake', 'bug_giant_scorpion'],
      boss: ['maneater_bear', 'ppl_heavy_armored'],
    },
    powers: ['speed', 'damage'], partners: ['wilderness'],
    look: { skies: ['sunny', 'dusk'], weather: ['dust', 'wind', 'none'] },
    wants: ['cowboy-hat outlaw boss', 'stagecoach and wagon props'],
  },
  {
    id: 'hell', name: 'Classic boomer / Hell', hint: 'Lava, bone and burning techbases: demons everywhere.',
    base: 'hell', places: ['demon_fortress', 'infernal_temple', 'corrupted_base', 'hell_foundry', 'catacombs', 'otherworld_arena', 'fallen_abbey'],
    creatures: {
      common: ['demon_possessed', 'demon_cinderling', 'demon_possessed_soldier', 'demon_parasite', 'zombie', 'skitter', 'demon_winged'],
      rare: ['demon', 'demon_knight', 'demon_bone', 'demon_hell_crawler', 'demon_sorcerer', 'demon_soul_eater'],
      boss: ['boss_demon_lord', 'boss_hell_beast', 'demon_brute'],
    },
    powers: ['damage', 'speed', 'suit'], hazard: 'lava', partners: ['industrial', 'fantasy'],
  },
  {
    id: 'wilderness', name: 'Wilderness and hunting', hint: 'Forests, mountain passes and lodges where the animals hunt you.',
    base: 'wilderness', places: ['forest_trail', 'mountain_pass', 'ranger_station', 'hunting_lodge', 'river_valley', 'canyon_lands'],
    creatures: {
      common: ['rabid_wolf', 'feral_dog', 'giant_rat', 'hyena', 'giant_bat', 'razorback'],
      rare: ['mountain_lion', 'tiger', 'giant_snake', 'mutant_stag', 'cave_stalker'],
      boss: ['maneater_bear', 'mutant_bear', 'polar_bear'],
    },
    powers: ['speed', 'goggles'], partners: ['western', 'prehistoric'],
  },
  {
    id: 'zombie', name: 'Zombie outbreak', hint: 'Malls, hospitals and suburbs overrun by every kind of infected.',
    base: 'zombie', places: ['hospital', 'mall', 'prison', 'suburb', 'quarantine_zone', 'transit_hub', 'airport', 'bunker', 'lab', 'farmstead', 'settlement'],
    creatures: {
      common: ['zombie', 'undead_runner', 'undead_crawler', 'undead_worker', 'undead_patient', 'undead_dog', 'undead_lost_clerk'],
      rare: ['bloater', 'undead_spitter', 'undead_screamer', 'undead_riot', 'undead_hazmat', 'undead_brute'],
      boss: ['undead_brute', 'boss_mutant_titan'],
    },
    powers: ['speed', 'damage', 'suit'], hazard: 'acid', partners: ['urban', 'postapoc'],
  },
  {
    id: 'horror', name: 'Supernatural horror', hint: 'Haunted houses, asylums and a silent monastery. Something walks the halls.',
    base: 'horror', places: ['haunted_house', 'asylum', 'monastery', 'research_station', 'excavation', 'ship', 'dark_hospital'],
    creatures: {
      common: ['undead_patient', 'undead_ghost', 'undead_crawler', 'mutant_experiment', 'undead_hand_swarm', 'giant_rat'],
      rare: ['undead_wraith', 'undead_shroud', 'mutant_stitched', 'undead_executioner', 'bug_giant_spider'],
      boss: ['boss_cult_leader', 'boss_spider_queen', 'boss_bone_colossus'],
    },
    powers: ['goggles', 'invis'], hazard: 'slime', partners: ['zombie'],
  },
  // The spec's own settings, made from the kits above with their own look and cast.
  {
    id: 'alien_world', name: 'Alien world', hint: 'Strange soil under a strange sky: hives, worms and things that fly.',
    base: 'scifi', places: ['alien_world', 'mining_outpost', 'research_colony'],
    creatures: {
      common: ['alien_crawler', 'alien_hound', 'alien_swarm', 'alien_parasite', 'alien_flyer', 'alien_spitter', 'alien_prowler'],
      rare: ['alien_worm', 'alien_hunter', 'alien_mimic', 'alien_brute', 'alien_sentinel', 'alien_telepath'],
      boss: ['boss_alien_queen', 'alien_colossus'],
    },
    powers: ['suit', 'speed', 'damage'], hazard: 'acid', partners: ['scifi'],
    look: { skies: ['dusk', 'night'], fog: '#2a1036', fog2: 10, tint: '#e0c8ff', weather: ['spores', 'mist', 'none'], ground: ['floor_alien_soil', 'floor_alien_metal'], groundWall: ['wall_alien'] },
    wants: ['alien plants and glowing pods as props'],
  },
  {
    id: 'underground', name: 'Underground facility', hint: 'A sealed bunker and its labs, deep below: the experiments got out.',
    base: 'military', places: ['command_bunker', 'shelter_vault', 'bunker', 'lab', 'research_site', 'weapons_depot'],
    condition: 'damaged',
    creatures: {
      common: ['mutant_scientist', 'mutant_experiment', 'undead_hazmat', 'robot_security', 'ppl_corp_security', 'mutant_clone'],
      rare: ['mutant_hybrid', 'mutant_bioweapon', 'robot_spider', 'mutant_stitched', 'mutant_cyborg'],
      boss: ['boss_mutant_titan', 'boss_reactor'],
    },
    powers: ['suit', 'goggles', 'map'], hazard: 'acid', partners: ['scifi', 'industrial'],
    look: { fog: '#0c100c', fog2: 10, tint: '#d8f0d0', ambient: -2 },
  },
  {
    id: 'future_war', name: 'Futuristic military', hint: 'Starships and machine cores held by armed robots and drones.',
    base: 'scifi', places: ['starship', 'ai_core', 'terraform_plant', 'space_station'],
    creatures: {
      common: ['robot_trooper', 'robot_android', 'robot_attack_drone', 'robot_dog', 'ppl_rogue_android', 'robot_eye_drone'],
      rare: ['robot_strider', 'robot_tank', 'robot_platform', 'robot_hunter', 'robot_security'],
      boss: ['boss_giant_mech', 'robot_heavy'],
    },
    powers: ['speed', 'damage', 'invis', 'goggles'], partners: ['military'],
    look: { tint: '#d0e4ff', fog: '#08101c' },
  },
  {
    id: 'abandoned', name: 'Abandoned civilization', hint: 'A buried city taken back by roots, spiders and its old guardians.',
    base: 'ancient', places: ['buried_city', 'necropolis', 'harbour_town', 'citadel'],
    condition: 'reclaimed',
    creatures: {
      common: ['undead_shroud', 'undead_skeleton', 'ppl_tomb_guardian', 'bug_venom_spider', 'vampire_bat', 'bug_spiderling'],
      rare: ['fantasy_gargoyle', 'fantasy_basilisk', 'undead_ghost_knight', 'bug_armored_spider', 'giant_snake'],
      boss: ['boss_corrupted_guardian', 'boss_bone_colossus', 'boss_spider_queen'],
    },
    powers: ['damage', 'invis'], partners: ['ancient', 'jungle'],
    look: { tint: '#e8f0d8', weather: ['leaves', 'mist', 'none'], ground: ['floor_moss', 'floor_grass', 'floor_jungle'], groundWall: ['wall_jungle_ruin'] },
  },
  {
    id: 'arctic', name: 'Arctic', hint: 'A frozen research base and the ice around it: soldiers and what thawed out.',
    base: 'military', places: ['arctic_station', 'arctic', 'research_station', 'mountain_pass'],
    creatures: {
      common: ['undead_frozen', 'rabid_wolf', 'ppl_rifleman', 'soldier', 'robot_dog', 'ppl_scout'],
      rare: ['fantasy_ice_elemental', 'polar_bear', 'ppl_machine_gunner', 'robot_strider', 'ppl_heavy_armored'],
      boss: ['boss_giant_mech', 'polar_bear', 'robot_heavy'],
    },
    powers: ['speed', 'goggles', 'suit'], partners: ['military', 'wilderness'],
    look: { skies: ['cloudy'], fog: '#c8d4e0', fog2: 5, tint: '#e2ecff', ambient: 4, weather: ['snow', 'blizzard'], ground: ['floor_snow', 'floor_snow_packed', 'floor_ice'], groundWall: ['wall_snow', 'wall_ice'] },
    wants: ['parka-wearing enemy soldiers', 'snowmobile and ice-drill props'],
  },
  {
    id: 'desert', name: 'Desert', hint: 'Sun-baked canyons and a refinery in the dunes: raiders, scorpions and sand worms.',
    base: 'postapoc', places: ['refinery', 'canyon_lands', 'canyon_hideout', 'wasteland_outpost', 'ruined_highway'],
    creatures: {
      common: ['ppl_raider', 'ppl_bandit', 'bug_scorpion_swarm', 'hyena', 'ppl_outlaw', 'bug_giant_ant'],
      rare: ['bug_giant_scorpion', 'giant_snake', 'giant_worm', 'komodo_dragon', 'ppl_armored_trooper'],
      boss: ['boss_titan_beetle', 'giant_worm'],
    },
    powers: ['speed', 'damage', 'suit'], partners: ['western', 'ancient'],
    look: { skies: ['sunny', 'dusk'], fog: '#c9a46a', fog2: -10, tint: '#fff0d0', ambient: 6, weather: ['sandstorm', 'heat', 'dust'], ground: ['floor_sand', 'floor_desert', 'floor_desert_cracked'], groundWall: ['wall_sandstone', 'wall_mudbrick'] },
    wants: ['cacti and dune props'],
  },
  {
    id: 'volcanic', name: 'Volcanic', hint: 'Lava fields, an obsidian forge and fire things that crawl out of the cracks.',
    base: 'hell', places: ['volcanic_valley', 'hell_foundry', 'infernal_temple', 'otherworld_arena'],
    creatures: {
      common: ['demon_cinderling', 'demon_bomb_cinderling', 'demon_cinder_swarm', 'demon_hell_crawler', 'demon_possessed'],
      rare: ['fantasy_fire_elemental', 'demon_brute', 'demon_knight', 'demon_bone'],
      boss: ['boss_hell_beast', 'boss_demon_lord'],
    },
    powers: ['suit', 'damage', 'speed'], hazard: 'lava', partners: ['hell', 'prehistoric'],
    look: { skies: ['dusk'], fog: '#3a1408', fog2: 10, tint: '#ffc090', weather: ['ash', 'embers'], ground: ['floor_basalt', 'floor_ash'], groundWall: ['wall_volcanic'] },
  },
  {
    id: 'swamp', name: 'Swamp', hint: 'A rotting bayou of stilt houses, leeches and things under the water.',
    base: 'wilderness', places: ['swamp', 'river_delta', 'farmstead', 'haunted_house'],
    condition: 'reclaimed',
    creatures: {
      common: ['giant_leech', 'mosquito_swarm', 'plague_rat', 'undead_crawler', 'mutant_fungal', 'bug_fly_swarm', 'crocodile'],
      rare: ['swamp_beast', 'giant_snake', 'mutant_sludge', 'fantasy_lizardman'],
      boss: ['deinosuchus', 'swamp_beast'],
    },
    powers: ['suit', 'goggles'], hazard: 'slime', partners: ['horror', 'wilderness'],
    look: { skies: ['cloudy', 'dusk'], fog: '#2c3a22', fog2: 15, tint: '#d4e8b0', weather: ['mist', 'spores'], ground: ['floor_swamp', 'floor_mud', 'floor_moss'] },
    wants: ['reeds, cypress trees and lily pads as props'],
  },
  {
    id: 'jungle', name: 'Jungle', hint: 'Dense jungle, overgrown ruins and a river: big cats, snakes and giant insects.',
    base: 'wilderness', places: ['jungle_valley', 'river_delta', 'temple_complex', 'river_valley'],
    condition: 'reclaimed',
    creatures: {
      common: ['jaguar', 'panther', 'leopard', 'hornet', 'rabid_baboon', 'bug_giant_ant', 'bug_venom_spider'],
      rare: ['tiger', 'komodo_dragon', 'bug_mantis', 'bug_armored_spider', 'giant_snake'],
      boss: ['boss_spider_queen', 'boss_titan_beetle'],
    },
    powers: ['speed', 'invis'], partners: ['prehistoric', 'abandoned'],
    look: { skies: ['sunny', 'cloudy'], fog: '#1e3a1a', fog2: 10, tint: '#e0ffd0', weather: ['pollen', 'leaves', 'mist'], ground: ['floor_jungle', 'floor_grass', 'floor_moss'], groundWall: ['wall_jungle', 'wall_jungle_ruin'] },
  },
  {
    id: 'underwater', name: 'Underwater facility', hint: 'A flooded deep-sea station: pumps, pipes and things from the dark water.',
    base: 'industrial', places: ['water_treatment', 'research_station', 'naval_yard', 'lab'],
    creatures: {
      common: ['giant_spider_crab', 'giant_leech', 'mutant_sludge', 'alien_parasite', 'mutant_experiment', 'robot_repair_drone'],
      rare: ['alien_worm', 'mutant_hybrid', 'alien_mimic', 'robot_security', 'crocodile'],
      boss: ['boss_mutant_titan', 'boss_reactor'],
    },
    powers: ['suit', 'goggles'], hazard: 'slime', partners: ['scifi'],
    look: { skies: ['night'], fog: '#0a2a3a', fog2: 20, tint: '#a8e0f0', ambient: -2, weather: ['none'], ground: ['floor_coral'] },
    wants: ['fish, eels and sharks as creatures', 'divers as enemies', 'porthole windows and kelp props'],
  },
  {
    id: 'space_station', name: 'Space station', hint: 'An orbital station and its docked ships, gone quiet.',
    base: 'scifi', places: ['space_station', 'starship', 'ai_core', 'mining_outpost'],
    creatures: {
      common: ['alien', 'alien_crawler', 'alien_parasite', 'robot_android', 'robot_eye_drone', 'mutant_clone', 'alien_infiltrator'],
      rare: ['alien_parasite_host', 'alien_trooper', 'robot_hunter', 'alien_brute', 'robot_spider'],
      boss: ['boss_alien_queen', 'boss_reactor'],
    },
    powers: ['suit', 'invis', 'speed', 'goggles'], hazard: 'acid', partners: ['scifi', 'future_war'],
    look: { skies: ['night'], fog: '#05060c', tint: '#d8e0ff' },
    wants: ['space-suit enemies', 'airlock door textures'],
  },
  // Two original combinations.
  {
    id: 'haunted_frontier', name: 'Haunted frontier', hint: 'A ghost town where the outlaws never stopped riding, dead or not.',
    base: 'western', places: ['ghost_town', 'mining_town', 'canyon_hideout', 'frontier_town'],
    creatures: {
      common: ['ppl_outlaw', 'undead_skeleton', 'undead_ghost', 'rabid_wolf', 'undead_burned', 'ppl_bandit'],
      rare: ['undead_wraith', 'giant_snake', 'undead_skeleton_brute', 'ppl_bounty_hunter'],
      boss: ['boss_bone_colossus', 'undead_executioner'],
    },
    powers: ['speed', 'invis'], partners: ['horror'],
    look: { skies: ['night', 'dusk'], fog: '#1a1410', fog2: 15, tint: '#e8d8c0', weather: ['dust', 'wind', 'mist'] },
  },
  {
    id: 'demon_techbase', name: 'Infested techbase', hint: 'A research base where the portal opened: possessed staff and demons.',
    base: 'hell', places: ['corrupted_base', 'hell_foundry', 'demon_fortress'],
    creatures: {
      common: ['demon_possessed_soldier', 'demon_possessed_scientist', 'zombie', 'soldier', 'demon_cinderling', 'demon_parasite'],
      rare: ['demon', 'demon_tentacle', 'demon_knight', 'demon_soul_eater', 'gunner'],
      boss: ['boss_demon_lord', 'boss_reactor'],
    },
    powers: ['damage', 'suit', 'speed'], hazard: 'acid', partners: ['industrial', 'scifi'],
    look: { tint: '#ffd8c8', fog: '#1a0806' },
  },
];

export const boomerTheme = (id: string): BoomerTheme | undefined => BOOMER_THEMES.find((t) => t.id === id);

/** The theme list for the window: the themes, then Random theme and Random everything. */
export const THEME_CHOICES: readonly { id: string; name: string; hint: string }[] = [
  ...BOOMER_THEMES.map((t) => ({ id: t.id, name: t.name, hint: t.hint })),
  { id: 'random', name: 'Random theme', hint: 'A theme picked from the seed; you choose the rest.' },
  { id: 'everything', name: 'Random everything', hint: 'Theme, size, pace and indoor/outdoor all picked from the seed, sometimes two themes together.' },
];
