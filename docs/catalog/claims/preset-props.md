# Room styles: props they could use

The room styles in `src/project/presets.ts` furnish rooms with built-in decorations and
some library props (`src/assets/builtin/props/props-*.json`). Where nothing fits yet, a
piece stands in for something else: a barrel for a storage jar, a chair for a throne, a
brazier for a hearth.

For each style this lists:

- **Has now**: the library props in the style's furniture lists today.
- **More that would suit it**: library props that exist and fit the style but are not in
  its lists yet.
- **To make**: props the style still needs. Nothing in the library fits these yet.

197 styles, as the furniture lists in `src/project/presets.ts` stood when this was written; the
seven added later for the floor and ceiling list are at the end.

## Modern

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Office (`office`) | none | `desk_wood`, `computer_pc`, `phone_desk`, `printer`, `whiteboard`, `wastebasket` | water cooler |
| Security office (`security`) | none | `security_camera`, `command_console`, `desk_metal` | monitor wall, key cabinet |
| Server room (`server`) | none | `breaker_panel` | cable trays, raised-floor tile lifter |
| Cell block (`cellblock`) | none | `mattress_dirty`, `toilet` | steel bunk, cell sink |
| Apartment (`apartment`) | `armchair`, `bookcase`, `coffee_table`, `dresser`, `fridge`, `rug`, `sofa`, `tv_flat` | `bed_double` | kitchen unit |
| Shop (`shop`) | `counter`, `display_shelves`, `shopping_cart`, `vending_machine` | `cash_register`, `shopping_basket` | freezer cabinet, checkout belt |
| Restaurant (`restaurant`) | `cafe_table`, `chair_wood`, `dining_table`, `kitchen_commercial` | `counter` | booth seat, menu board |
| Cafeteria (`cafeteria`) | `chair_wood`, `counter`, `dining_table`, `kitchen_commercial`, `stool_bar` | none | food tray stack |
| Classroom (`classroom`) | `bookcase`, `chair_wood`, `desk_wood`, `whiteboard` | `books_stack` | school desk with seat |
| Police station (`police`) | `cabinet_steel`, `desk_metal`, `lockers`, `map_board` | `computer_pc` | holding-cell bench, evidence shelf |
| Fire station (`fire_station`) | `fire_truck`, `hose_reel`, `lockers` | none | turnout gear rack, fire pole |
| Library (`library`) | `armchair`, `bookcase`, `dining_table` | `books_stack`, `desk_lamp` | reading lamp table, card catalogue |
| Bathroom (`bathroom`) | `mirror_wall`, `shower`, `sink_kitchen`, `toilet` | `bathtub` | urinal, cubicle wall |
| Locker room (`locker_room`) | `bench_wood`, `lockers`, `shower`, `wastebasket` | none | towel rack |
| Vehicle garage (`garage`) | `air_compressor`, `chain_hoist`, `sedan`, `welding_cart` | none | car on a lift, tyre stack |
| Parking garage (`parking`) | `oil_stain`, `parking_lines`, `sedan` | `road_arrow`, `boom_barrier`, `pickup_truck` | ticket machine |
| Subway platform (`subway`) | `bench_wood`, `sign_directions` | `subway_car` | ticket barrier, platform bench |
| Street (open sky) (`street`) | `dumpster`, `fire_hydrant`, `mailbox`, `newspaper_box`, `parking_meter`, `sedan`, `street_lamp`, `street_name_sign` | `road_sign_stop`, `jersey_barrier`, `pickup_truck` | post box, bus stop |
| Courtyard (open sky) (`courtyard`) | `flower_bed`, `gas_lamp`, `park_bench`, `tree_oak` | `bench_wood`, `grass_patch` | fountain, planter |
| Rooftop (open sky) (`rooftop`) | `antenna_mast`, `radar_dish`, `vent_unit` | none | water tank, AC unit |
| Atrium (open sky) (`atrium`) | `bench_wood`, `flower_bed`, `reception_desk`, `tropical_plant` | none | planter, fountain |
| Garden (open sky) (`garden`) | `bush`, `flower_bed`, `park_bench`, `shrub_flowering`, `tree_maple` | `bench_wood`, `water_lilies` | fountain, statue |

## Industrial

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Storage room (`storage`) | none | `supply_crates`, `pallet_rack` | shelving unit |
| Warehouse (`warehouse`) | none | `pallet_rack`, `shipping_crate`, `forklift` | none |
| Engine room (`engine`) | none | `pump`, `pressure_tank`, `gauge_panel` | turbine |
| Factory floor (`factory`) | `conveyor`, `hydraulic_press`, `industrial_fan`, `machine_lathe`, `robot_arm` | none | assembly line section |
| Racked warehouse (`racked_store`) | `forklift`, `pallet_rack`, `shipping_crate` | none | none |
| Loading bay (`loading_bay`) | `forklift`, `jib_crane`, `shipping_crate` | none | dock leveller, truck back |
| Generator room (`generator`) | `breaker_panel`, `generator_portable`, `transformer` | none | big diesel generator |
| Control room (`control`) | `cabinet_steel`, `command_console`, `desk_metal`, `gauge_panel` | `computer_pc` | wall of dials |
| Mine (`mine`) | `cable_spool`, `mine_cart`, `ore_vein`, `rocks_small` | none | ore pile, pit props |
| Maintenance tunnel (`maintenance`) | `breaker_panel`, `maintenance_cart`, `pipe_elbow`, `pipe_junction` | none | valve wheel |

## Military

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Bunker (`bunker`) | none | `bunk_bed`, `field_kit`, `ration_boxes` | periscope |
| Armory (`armory`) | none | `weapon_case`, `target_dummy` | gun locker |
| Barracks (`barracks`) | `bunk_bed`, `lockers` | none | kit bag |
| Command centre (`command`) | `command_console`, `comms_station`, `map_board`, `tactical_table` | none | plotting board |
| Checkpoint (open sky) (`checkpoint`) | `boom_barrier`, `jersey_barrier`, `roadblock` | `warning_beacon` | guard booth |
| Hangar (`hangar`) | `chain_hoist`, `fighter_jet`, `fuel_tank` | none | tow tractor |
| Supply depot (`depot`) | `fuel_tank`, `ration_boxes`, `shipping_crate`, `supply_crates` | none | fuel bladder |
| Trench (open sky) (`trench`) | `ammo_cache`, `camo_net`, `field_kit` | none | duckboards, firing step, barbed wire |
| Field tent (`field_tent`) | `comms_station`, `field_kit`, `lantern`, `stretcher_field`, `tactical_table` | `tent_military` | camp table |
| Vehicle depot (open sky) (`motor_pool`) | `fuel_tank`, `generator_trailer`, `jeep_military`, `jersey_barrier` | `cargo_truck`, `pickup_truck` | none |
| Extraction zone (open sky) (`extraction`) | `ammo_cache`, `helicopter`, `supply_crates`, `warning_beacon` | none | landing lights |

## Medical and horror

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Hospital ward (`ward`) | none | `vitals_monitor`, `privacy_screen`, `medical_cart` | bedside cabinet |
| Morgue (`morgue`) | none | `corpse_covered`, `exam_table` | body drawers, autopsy scale |
| Operating room (`operating`) | `oxygen_tanks`, `surgical_lamp`, `surgical_tray`, `vitals_monitor` | none | anaesthetic machine |
| Clinic (`clinic`) | `exam_table`, `medical_cart`, `medical_waste_bin`, `privacy_screen` | `med_pod` | waiting chairs |
| Asylum cell (`asylum`) | `chair_broken`, `claw_marks`, `mattress_dirty`, `scattered_papers` | none | straitjacket, restraint chair |
| Abandoned classroom (`classroom_abandoned`) | `chair_broken`, `desk_abandoned`, `scattered_papers`, `table_overturned`, `toys_abandoned` | none | overturned school desk |
| Hotel room (`hotel_room`) | `armchair`, `bed_double`, `curtain_torn`, `dresser`, `luggage_pile`, `suitcase`, `tv_crt` | none | room-service trolley |
| Sewer (`sewer`) | `drain_grate`, `leak_stain`, `puddle` | none | sewer grate, rats |
| Catacomb (`catacomb`) | `candles_floor`, `cobweb_corner`, `coffin` | none | skull wall niche |
| Cemetery chapel (`chapel`) | `candles_floor`, `candlestick`, `coffin`, `stone_altar` | none | pews, lectern |
| Ritual chamber (`ritual`) | `candles_floor`, `meat_hooks`, `ritual_altar`, `symbol_cult` | none | summoning circle |
| Flesh pit (`flesh_pit`) | `blood_pool`, `meat_hooks`, `organic_growth` | none | pulsing sac |
| Fungal cave (`fungal`) | `fungal_growth`, `mold_patch`, `mushrooms` | none | none |
| Quarantine lab (`quarantine`) | `containment_chamber`, `medical_waste_bin`, `quarantine_barrier`, `sign_biohazard` | none | decontamination shower |

## Sci-fi

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Laboratory (`lab`) | none | `lab_bench`, `microscope`, `test_tube_rack`, `specimen_jars` | fume hood |
| Reactor room (`reactor`) | `pressure_tank`, `reactor_light`, `sign_radiation` | `quantum_core` | control rods |
| Spaceship corridor (`ship_corridor`) | `scifi_airlock_sign` | `scifi_deck_sign` | wall conduit |
| Ship bridge (`ship_bridge`) | `holo_table`, `nav_console`, `observation_screen` | none | captain's chair |
| Observation deck (`observation_deck`) | `bench_wood`, `cafe_table`, `observation_screen`, `tropical_plant` | none | telescope |
| Cryo bay (`cryo_bay`) | `life_support` | `med_pod` | cryo control panel |
| Alien hive (`hive`) | `biomech_pillar`, `creature_nest`, `organic_growth` | none | egg cluster |
| Corrupted lab (`corrupted_lab`) | `blood_splat`, `lab_bench`, `organic_growth`, `research_hologram` | none | burst tank |
| Terraforming bay (`terraform`) | `research_hologram`, `storage_tank`, `tree_jungle`, `tropical_plant` | none | seed vault, grow lamp |
| Teleporter chamber (`teleporter`) | `energy_barrier`, `scifi_terminal`, `teleporter_pad` | none | control lectern |
| Holo suite (`holo_suite`) | `holo_projector`, `holo_table`, `research_hologram` | none | holo emitter |
| Alien world (open sky) (`alien_world`) | `alien_artifact`, `alien_machine`, `bioluminescent_pods` | `alien_glyphs` | alien plant |

## Fantasy and medieval

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Stone hall (`hall`) | none | `dining_table`, `heraldry_shield`, `banner_wall`, `fire_pit` | none |
| Castle great hall (`castle_hall`) | `armor_stand`, `banner_wall`, `chandelier`, `dining_table` | `heraldry_shield`, `fire_pit` | none |
| Throne room (`throne_room`) | `armor_stand`, `banner_wall`, `heraldry_shield`, `throne` | `carpet` | none |
| Dungeon cell (`dungeon_cell`) | `hay_bales`, `mattress_dirty` | none | shackles, straw pile |
| Tower room (`tower`) | `bookcase`, `bookshelf_old`, `chest_wood`, `scroll_rack` | `books_stack`, `desk_wood` | telescope, globe |
| Temple (`temple`) | `pedestal`, `stone_altar`, `symbol_sun_disc` | `ritual_altar`, `pottery_group` | statue |
| Crypt (`crypt`) | `candles_floor`, `cobweb_corner`, `coffin`, `sarcophagus` | none | tomb effigy |
| Village house (`village_house`) | `barrel_wood`, `chair_wood`, `chest_wood`, `dining_table`, `fire_pit`, `grain_barrel`, `loom` | none | cooking pot |
| Magic chamber (`magic`) | `alchemy_table`, `cauldron`, `crystal_cluster`, `crystal_lamp`, `runes_stone`, `spellbook_lectern` | `books_stack`, `candles_floor`, `potions` | crystal ball |
| Old library (`old_library`) | `bookshelf_old`, `spellbook_lectern` | `bookcase`, `books_stack`, `desk_lamp` | lectern |
| Tavern (`tavern`) | `barrel_wood`, `barrels_stack`, `chair_wood`, `dining_table`, `fire_pit`, `inn_sign`, `stool_bar` | `counter` | keg rack |
| Stable (`stable`) | `barrel_wood`, `grain_barrel`, `hand_cart`, `hay_bales`, `horse_cart`, `water_trough` | `bench_wood` | horse stall, trough |
| Longhouse (`longhouse`) | `barrel_wood`, `bench_wood`, `chest_wood`, `dining_table`, `fire_pit`, `shield_round` | none | shield wall |
| Castle keep (eastern) (`castle_keep`) | `carpet` | none | low table, paper screen, armour stand |
| Ruin (open sky) (`ruin`) | `bush`, `ivy_wall`, `mosaic_fragment` | `ancient_inscription` | fallen column |
| Jungle ruin (`jungle_ruin`) | `carving_relief`, `ferns`, `hanging_vines`, `tropical_plant` | `ancient_symbols`, `ivy_wall` | stone head |
| Crystal cave (`crystal_cave`) | `crystal_cluster`, `crystals_natural`, `stalagmites` | none | none |

## Ancient

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Bronze Age house (`bronze_house`) | `ancient_chair`, `fire_pit`, `grain_basket`, `grinding_stone`, `loom`, `pottery_group`, `storage_jars` | none | none |
| Ancient market (open sky) (`market`) | `amphorae`, `basket_apples`, `grain_basket`, `market_stall`, `storage_jars`, `trade_goods` | none | basket of goods |
| Palace hall (`palace`) | `ancient_chair`, `ceremonial_vessel`, `incense_burner` | `carpet`, `throne` | column, bronze statue |
| Palace of frescoes (`minoan`) | `amphorae`, `mosaic_fragment`, `offering_table`, `storage_jars` | none | column |
| Royal tomb (`tomb`) | `ceremonial_vessel`, `golden_idol`, `mummy_case`, `sarcophagus`, `urn_ancient` | `pottery_group` | statue, grave goods |
| Harbour store (`harbour_store`) | `amphorae`, `anchor`, `barrel_wood`, `fishing_net`, `ship_fittings`, `storage_jars`, `trade_goods` | none | rope coil, net |
| Desert city street (open sky) (`egypt_street`) | `amphorae`, `papyrus_table`, `storage_jars`, `trade_goods`, `tree_palm` | `symbol_sun_disc`, `obelisk` | none |
| Riverbank (open sky) (`riverbank`) | `lotus`, `reeds`, `tree_palm` | `water_lilies`, `river_boat` | none |
| Desert settlement (open sky) (`desert_village`) | `grain_basket`, `grinding_stone`, `storage_jars`, `tree_palm`, `well` | `fire_pit` | none |
| Pyramid complex (open sky) (`pyramid`) | `obelisk`, `stele` | `ancient_inscription` | sphinx statue |
| Necropolis (open sky) (`necropolis`) | `stele`, `tombstone` | `sarcophagus` | mastaba |
| Temple precinct (open sky) (`temple_court`) | `incense_burner`, `obelisk`, `offering_table` | `symbol_sun_disc` | statue |
| Mud-brick city (open sky) (`meso_street`) | `amphorae`, `grain_basket`, `pottery_group`, `storage_jars`, `trade_goods` | `hand_cart`, `market_stall` | none |
| Ziggurat terrace (open sky) (`ziggurat`) | `incense_burner`, `offering_table`, `stele` | `carving_relief`, `stone_altar` | stair block |
| Palace courtyard (open sky) (`palace_court`) | `amphorae`, `tree_palm` | `mosaic_fragment` | fountain, column |
| Bronze Age fortress (open sky) (`bronze_fort`) | `barrel_wood`, `bow_rack`, `bronze_weapons` | none | spear rack, shield stack, gate tower |
| Citadel of giant stones (open sky) (`citadel`) | `boundary_stone`, `stele` | `ancient_inscription` | lion gate, column |
| Ancient harbour (open sky) (`harbour`) | `amphorae`, `anchor`, `barrel_wood`, `fishing_net`, `ship_fittings`, `trade_goods` | `sailing_ship` | mooring post |
| Brick city street (open sky) (`indus_street`) | `pottery_group`, `storage_jars`, `trade_goods`, `well` | none | drain cover |
| Farming village (open sky) (`farm_village`) | `grain_barrel`, `grain_basket`, `hand_cart`, `hay_bales`, `well` | none | plough, livestock pen |
| Irrigation canal (open sky) (`canal`) | `aquatic_plants`, `reeds` | none | shaduf (water lift), sluice |
| Ancient battlefield (open sky) (`ancient_battlefield`) | `bronze_weapons`, `scorch_mark` | none | chariot wreck, spear and shield litter |
| Caravan route (open sky) (`caravan`) | `amphorae`, `grain_basket`, `trade_goods` | `animal_tracks` | camel, saddle bags |
| Quarry (open sky) (`quarry`) | `rocks_small` | none | cut stone block, wooden sledge |
| Copper mine (`copper_mine`) | `grain_basket`, `ore_vein` | `pottery_group` | ore basket, pit props |
| Bronze workshop (`bronze_workshop`) | `anvil`, `barrel_wood`, `bronze_tools`, `forge` | `fire_pit`, `pottery_group` | bellows, ingot pile |
| Ancient shipyard (open sky) (`shipyard`) | `anchor`, `barrel_wood`, `log_fallen`, `ship_fittings` | `longship` | timber stack |

## Nature

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Cave (`cave`) | none | `animal_tracks`, `stalagmites` | none |
| Log cabin (`cabin`) | none | `bed_single`, `chair_wood`, `stove`, `fire_pit` | antlers |
| Yard (open sky) (`yard`) | none | `grass_patch` | garden bench |
| Underground cavern (`cavern`) | `stalactites`, `stalagmites` | none | stalactite |
| Volcanic cave (`volcanic_cave`) | `lava_rocks` | none | steam vent |
| Forest (open sky) (`forest`) | `bush`, `ferns`, `log_fallen`, `tree_beech`, `tree_oak`, `tree_stump` | `leaves_scatter`, `animal_tracks` | none |
| Autumn wood (open sky) (`autumn_forest`) | `bush`, `leaves_scatter`, `log_fallen`, `tree_maple`, `tree_stump` | none | none |
| Ancient forest (`ancient_forest`) | `ferns`, `log_fallen`, `moss_floor`, `roots_exposed`, `tree_ancient` | none | none |
| Redwood forest (open sky) (`redwood`) | `ferns`, `log_fallen`, `tree_redwood`, `tree_sequoia`, `tree_stump` | none | none |
| Coastal forest (open sky) (`coastal_forest`) | `bush`, `driftwood`, `ferns`, `tree_pine`, `tree_spruce` | `moss_floor` | none |
| Rainforest (`rainforest`) | `ferns`, `hanging_vines`, `tree_fern`, `tree_jungle`, `tropical_plant` | none | vines, giant leaves |
| Jungle clearing (open sky) (`jungle`) | `ferns`, `tree_fern`, `tree_jungle`, `tree_palm`, `tropical_plant` | none | vines, big leaves |
| Bamboo forest (open sky) (`bamboo`) | `bamboo`, `grass_clump` | none | bamboo clump |
| Savanna (open sky) (`savanna`) | `grass_clump`, `tall_grass`, `termite_mound`, `tree_acacia` | `animal_tracks` | none |
| Grassland (open sky) (`grassland`) | `flowers`, `grass_clump`, `tall_grass` | `grass_patch` | none |
| Alpine meadow (open sky) (`alpine`) | `flowers`, `grass_clump`, `tree_pine`, `tree_spruce` | none | boulder |
| Desert (open sky) (`desert`) | `cactus`, `succulents` | `animal_tracks` | dune ripple, skull |
| Rocky desert (open sky) (`rocky_desert`) | `cactus`, `rocks_small` | none | boulder |
| Canyon (open sky) (`canyon`) | `branches_pile` | none | boulder, dry bush |
| Badlands (open sky) (`badlands`) | `rocks_small` | none | hoodoo rock |
| Salt flat (open sky) (`salt_flat`) | `rocks_small` | none | salt crust mound |
| Oasis (open sky) (`oasis`) | `reeds`, `tree_palm` | `water_lilies` | none |
| Mountain (open sky) (`mountain`) | `rocks_small`, `tree_fir`, `tree_pine` | none | boulder |
| Snowy mountain (open sky) (`snowy_peak`) | `ice_chunks`, `snowdrift`, `tree_pine_snowy` | none | ice rock |
| Snowfield (open sky) (`snowfield`) | `footprints_mud`, `snowdrift`, `tree_pine_snowy` | none | none |
| Tundra (open sky) (`tundra`) | `grass_clump`, `rocks_small` | none | low shrub, caribou antler |
| Glacier (open sky) (`glacier`) | `ice_chunks`, `snowdrift` | none | ice block, crevasse edge |
| Swamp (open sky) (`swamp`) | `aquatic_plants`, `reeds`, `tree_mangrove`, `tree_willow` | `water_lilies` | dead tree |
| Marsh (open sky) (`marsh`) | `aquatic_plants`, `grass_clump`, `reeds` | `water_lilies` | none |
| Mangrove swamp (`mangrove`) | `aquatic_plants`, `roots_exposed`, `tree_mangrove` | none | none |
| River delta (open sky) (`delta`) | `aquatic_plants`, `reeds` | `water_lilies` | none |
| River (open sky) (`river`) | `log_fallen`, `pebbles`, `reeds`, `tree_willow` | none | stepping stones |
| Lake (open sky) (`lake`) | `pebbles`, `reeds`, `tree_birch`, `tree_willow` | `water_lilies`, `river_boat` | jetty |
| Waterfall (open sky) (`waterfall`) | `bush`, `ferns`, `waterfall` | none | mossy boulder |
| Beach (open sky) (`beach`) | `beach_debris`, `driftwood`, `shells`, `tree_palm` | none | none |
| Coastal cliff (open sky) (`sea_cliff`) | `bird_nest`, `grass_clump`, `rocks_small` | none | sea stack |
| Coral atoll (open sky) (`atoll`) | `driftwood`, `shells`, `tree_palm`, `tropical_plant` | none | none |
| Ocean (open sky) (`ocean`) | `beach_debris` | none | buoy, floating debris |
| Underwater reef (`reef`) | `coral`, `kelp`, `seaweed_pile` | none | fish |
| Underwater trench (`abyss`) | `kelp` | none | wreck |
| Volcanic slope (open sky) (`volcanic`) | `lava_rocks`, `scorch_mark` | none | steam vent |
| Lava field (open sky) (`lava_field`) | `lava_rocks`, `scorch_mark` | none | steam vent, cooled lava crust |
| Wasteland (open sky) (`wasteland`) | `debris_scatter`, `tyre_tracks` | `toxic_slime` | car wreck |

## Prehistoric

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Fern forest (open sky) (`fern_forest`) | `cycad`, `ferns`, `tree_fern`, `tree_prehistoric` | none | none |
| Conifer forest (`jurassic`) | `cycad`, `ferns`, `horsetails`, `tree_fern`, `tree_prehistoric` | `tree_sequoia` | none |
| Prehistoric jungle (open sky) (`cretaceous`) | `ancient_flower`, `cycad`, `ferns`, `tree_fern`, `tree_prehistoric` | none | early flowering plant |
| Fern prairie (open sky) (`fern_prairie`) | `ferns`, `horsetails` | none | none |
| Nesting ground (open sky) (`nesting`) | `feathers`, `ferns` | `creature_nest` | eggshell |
| Floodplain (open sky) (`floodplain`) | `animal_tracks`, `horsetails`, `reeds` | none | none |
| Volcanic island (open sky) (`volcanic_island`) | `cycad`, `lava_rocks`, `scorch_mark`, `tree_fern` | none | steam vent |
| Prehistoric shore (open sky) (`prehistoric_coast`) | `driftwood`, `shells` | none | ammonite shell |
| Ancient river (open sky) (`ancient_river`) | `horsetails`, `pebbles` | `reeds` | none |
| Swamp forest (`swamp_forest`) | `aquatic_plants`, `horsetails`, `tree_fern`, `tree_prehistoric` | `tree_mangrove` | none |
| Tar pit (open sky) (`tar_pit`) | `dino_fossil` | none | trapped skeleton, tar bubbles |
| Fossil bed (open sky) (`fossil_bed`) | `dino_fossil` | `fossil_imprint` | fossil skeleton, dig tools |
| Dinosaur cave (`dino_cave`) | `claw_marks`, `dino_fossil`, `stalagmites` | `animal_tracks` | dinosaur skull |
| Predator territory (`predator`) | `blood_pool`, `claw_marks`, `ferns` | `feathers` | carcass, giant ribcage |
| Migration route (open sky) (`migration`) | `animal_tracks`, `tall_grass` | none | bone pile |
| Watering hole (open sky) (`watering_hole`) | `animal_tracks`, `tall_grass`, `tree_acacia`, `tree_baobab` | none | dead tree |
| Ice Age steppe (open sky) (`steppe`) | `grass_clump` | none | mammoth skull, frozen shrub |
| Frozen plain (open sky) (`mammoth_plain`) | `snowdrift` | none | mammoth tusk, bone hut |
| Glacial valley (open sky) (`glacial_valley`) | `ice_chunks`, `rocks_small` | none | erratic boulder |
| Ancient tundra (open sky) (`permafrost`) | `grass_clump`, `snowdrift` | none | frozen shrub |
| Megafauna forest (`megafauna_forest`) | `bush`, `ferns`, `log_fallen`, `tree_ancient` | none | giant sloth tracks |
| Ice-age cave (`ice_cave`) | `campfire`, `ice_chunks`, `icicles` | none | cave painting, bone pile, hide bed |

## Corridors and arenas

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Corridor (`corridor`) | none | `sign_directions`, `sign_room_number` | wall conduit |
| Escape route (`escape`) | `sign_emergency_exit`, `sign_exit_pictogram` | `warning_tape` | emergency door bar |
| Crawl space (`crawlspace`) | `cobweb_corner` | none | insulation, joists |
| Stairwell (`stairwell`) | `sign_stairs` | none | handrail |
| Vertical shaft (`shaft`) | `sign_lift` | none | cable, pulley |
| Large chamber (`chamber`) | none | none | column |
| Open arena (`arena`) | `jersey_barrier`, `target_dummy` | none | cover wall |
| Boss arena (`boss_arena`) | `runes_stone` | none | boss pedestal |
| Sunken hall (`sunken_hall`) | none | none | handrail |
| Trap room (`trap_room`) | `hazard_floor`, `sign_danger` | none | spike trap, pressure plate |
| Puzzle room (`puzzle_room`) | `runes_stone`, `statue_knight` | none | lever, pressure plate, statue |
| Treasure room (`treasure`) | `chest_wood`, `gold_bars`, `golden_idol`, `treasure_chest`, `treasure_pile` | `gold_coins` | none |
| Vault room (`vault`) | `cabinet_steel`, `cash_briefcase`, `gold_bars` | none | safe deposit boxes |
| Observation room (`observation`) | `desk_metal`, `observation_screen` | `computer_pc` | intercom |
| Exterior walkway (open sky) (`walkway`) | `warning_tape` | none | handrail |
| Cliffside path (open sky) (`cliff_path`) | `trail_marker` | none | rope rail |
| Village street (open sky) (`village_street`) | `barrel_wood`, `barrels_stack`, `hand_cart`, `market_stall`, `standing_torch`, `well` | none | none |
| Ship deck (open sky) (`ship_deck`) | `anchor`, `barrel_wood`, `ship_fittings` | none | mast, ship's wheel, rope coil, cannon |
| Building site (open sky) (`scaffold_yard`) | `cable_spool`, `cement_mixer`, `scaffolding`, `wheelbarrow` | `warning_tape` | skip |

## Added for the floor and ceiling list

| Style | Has now | More that would suit it | To make |
| --- | --- | --- | --- |
| Abandoned hospital (`abandoned_hospital`) | `chair_broken`, `hanging_wires`, `mattress_dirty`, `medical_waste_bin` | `blood_pool`, `bed_single` | wheelchair, rusted hospital bed |
| Military facility (`military_facility`) | `cabinet_steel`, `comms_station`, `dome_camera`, `lockers`, `map_board`, `sign_military_zone`, `star_stencil_floor`, `supply_crates` | none | weapon rack wall |
| Space station (`space_station`) | `android_charger`, `holo_table`, `life_support`, `nav_console`, `repair_station`, `scifi_airlock_sign`, `scifi_terminal`, `space_rack` | none | sleeping pod |
| Abandoned house (`abandoned_house`) | `armchair_rotting`, `chair_broken`, `clock_broken`, `cobweb_hanging`, `curtain_torn`, `mattress_dirty`, `table_overturned`, `tv_broken` | none | rotten sofa |
| Alien facility (`alien_facility`) | `alien_artifact`, `alien_machine`, `biomech_pillar`, `quantum_core`, `tesla_device` | none | alien pod |
| Post-apocalyptic building (`ruined_building`) | `belongings`, `ceiling_debris`, `hanging_wires`, `mattress_dirty`, `shopping_cart`, `supply_crates`, `table_overturned` | none | scrap barricade |
| Cyberpunk interior (`cyberpunk`) | `atm`, `counter`, `holo_table`, `neon_sign`, `pa_speaker`, `scifi_terminal`, `stool_bar`, `vending_machine` | none | noodle stall |
