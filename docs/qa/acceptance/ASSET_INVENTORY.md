# Asset inventory: THE SIGNAL BELOW (Part 3)

Made 2026-12-07 on build A (see [TEST_LOG.md](TEST_LOG.md)) by `tests/acceptance/signal-below/00-inventory.spec.ts`:
every library tab was opened by clicking it and every search was typed into its search box; the cards were
counted and named from the page. Raw data: `.agents/acceptance/inventory.json`. Screenshots: `shots/inv-*.png`.

**Columns.** *Exists:* the library panel shows it. *Usable:* "played" means it was placed in Mission 01 and worked
in the playtest (see the test log for each); "placed" means placed and saved, not yet seen in play; "listed" means
only seen in the library. *Mission:* where THE SIGNAL BELOW uses it (M02 and M03 are suggestions for phase B).

## Totals the panels show

| Library tab | What it shows |
|---|---|
| Textures (walls, doors, steps) | 247 cards |
| Floors | 161 cards (incl. "Opening (hole)") |
| Ceilings | 76 cards (incl. "Open Sky") |
| Creatures | 9 classic enemies, then library groups: Undead 31, Demons 16, Insects 22, Aliens 21, Mutants 17, Human enemies 52, Robots 20, Fantasy 29, Bosses 15, Animals 289, Dinosaurs 68, People 184 |
| Weapons | 28 of the game's own (13 guns and close combat, 7 bows, 8 crossbows) + "Weapon library (262)" |
| Objects | 26 (health, armour, ammo, battery, keys, switches, exit, barrels, teleporters, stations) |
| Power-ups | 12 |
| Decorations | 21 groups, from "Ancient and Bronze Age (29)" to "Vehicles (44)"; the largest are Decals 56, Signs 59, Lights 40, Vehicles 44 |
| Story | Wall sign, Sign on a post, Document, Wall computer, Computer console, Person to talk to, Artifact |
| Sounds (Game settings → Sounds) | 109 replaceable game sounds |
| Music (Music window) | 40 built-in tunes in 9 groups (Horror ambient, Dark industrial, Action rock/metal, Military march, Sci-fi synth, Retro 90s FPS, Fantasy/medieval, Survival tension, Menu/title) |

## Weapons

| Asked for | Name in the library | Category | Exists | Usable | Mission | Substitute |
|---|---|---|---|---|---|---|
| Knife | Knife [weapon_knife] (+17 more knives and daggers in the library) | close combat | yes | see test log (start weapon) | M01 start | no |
| Pistol | Pistol [weapon_pistol] (+18 pistols) | gun | yes | placed (security office) | M01 | no |
| Shotgun | Shotgun [weapon_shotgun], Double-barrel [weapon_double] (+13) | gun | yes | placed (storage, behind the yellow door) | M01 | no |
| Assault rifle | Assault rifle [weapon_rifle] (+9) | gun | yes | placed (M02 security station, M03 abandoned lab); 4 selects it, fires and reloads (T-18) | M02, M03 | no |
| Minigun | Minigun [weapon_minigun], Rotary cannon, Gatling gun | gun | yes | placed (M03 security room); 5 selects it, it spins up and fires (T-20) | M03 | no |
| Rocket launcher | Rocket launcher [weapon_rocket] (+4) | launcher | yes | placed (M03 preparation room); used on THE SOURCE (T-20) | M03 | no |
| Other firearms | Magnum revolver, Submachine gun, Sniper rifle, Plasma rifle, Grenade launcher; library: 9 SMGs, 29 "rifle" matches | gun | yes | listed | M02/M03 | no |
| Other melee | Fire axe [weapon_axe]; library: 157 "melee" matches (swords, axes, hammers, spears, improvised, chainsaws, sci-fi melee) | close combat | yes | listed | optional | no |

## Enemies

| Asked for | Name in the library | Exists | Usable | Mission | Substitute |
|---|---|---|---|---|---|
| Zombies | Zombie [enemy_zombie] (+19 undead: Runner, Lost clerk, Crawler, Zombie scientist, Toxic zombie, Zombie brute…) | yes | placed ×4 (M01); phase B: M02 zombie ×4 (2 hidden), Zombie scientist, Zombie patient, Runner (hidden), Zombie worker; M03 zombie ×2, Zombie patient | M01, M02, M03 | no |
| Soldiers | Soldier [enemy_soldier], Heavy gunner [enemy_gunner] (+51 human enemies) | yes | placed (observation room) | M01 | no |
| Demons | Fire demon [enemy_demon] (+19: Cinderling, Hell knight, Demon brute, Possessed scientist…) | yes | phase B: Fire demon (M02 generator room; M03 final access), Hell knight and Possessed scientist ×2 (M03) | M02, M03 | no |
| Spiders / skitters | Skitter [enemy_skitter], Skittering spider, Giant spider, Spider queen (boss) (13 "spider" matches) | yes | placed (hidden, maintenance, M01); phase B: M02 skitter ×3 (hidden), Skittering spider ×2 (one hidden); M03 skitter ×4, Skittering spider ×2 | M01, M02, M03 | no |
| Mutants | 22 "mutant" matches: Abomination, Failed experiment, Experimental hybrid, Mutant brute, Mutated scientist… | yes | phase B: Failed experiment (M02, M03), Mutant brute as the M02 mini-boss, Abomination (M03) | M02, M03 | no |
| Others | Hellhound [enemy_hound], Stalker [enemy_alien], Bloater [enemy_bloater]; library aliens 25, robots 20 | yes | Hellhound placed ×2 (hidden ambush) | M01 | no |
| Bosses | Warlord [enemy_boss] (classic) + 15 library bosses: Hive mind, Giant tentacle creature, Living reactor, Corrupted AI core, Demon lord, Spider queen… Any enemy can also be made a boss (Properties → Boss) | yes | phase B: Mutant brute made a boss in Properties (SPECIMEN 09-B, M02); Living reactor (THE SOURCE, M03; a library boss: its Boss switch is "Always") | M02 mini-boss, M03 final | no |
| Friendly people | Creatures → People: Researcher [enemy_ppl_researcher] and others; they talk through Properties → "What they say" (STY-44) | yes | phase B: RESEARCHER HALE (M02 B1 observation room) | M02 | no |

## Environment

| Asked for | In the library | Exists | Mission | Substitute |
|---|---|---|---|---|
| Walls: research facility | Laboratory Wall, White Lab Panel, Contaminated Lab, Corrupted Lab, Laboratory Window | yes | M02, M03 | no |
| Walls: concrete | 21 "concrete" walls (Concrete Wall, Concrete Panels, Cracked, Reinforced, Bunker…) | yes | M01 | no |
| Walls: industrial | 56 "industrial" (Steel Panel, Rusted Metal, Hazard Stripes, Machinery Panel, Control Panel, Pipes and Cables…) | yes | M01–M03 | no |
| Floors: metal | 14 (Metal Floor, Grating, Steel Deck, Deck Plating, Catwalk…) | yes | M01 (steel deck) | no |
| Floors: concrete | 14 (Concrete, Painted, Cracked, Hazard Stripe…) | yes | M01 | no |
| Ceilings: panels | 13 (Ceiling Panels, Light Panel, Lab Ceiling, Light Strip…) | yes | M01 | no |
| Ceilings: industrial | 22 (Concrete, Metal, Ventilation, Pipe, Air Duct…) | yes | M01 | no |
| Doors, security doors | 46 "door" textures: Metal, Security, Hospital, Office, Blast, Airlock, Quarantine, Elevator Door… | yes | M01 | no |
| Stairs | the Stairs tool (Up, Down, To floor above; Low/Tall steps; width 1–4) | yes | M01 | no |
| Elevators | no moving elevator between floors. Lifts (Special → Lift) move a floor up and down on one floor; "Elevator Door" is a texture; "Lift sign" a prop | partly | M01 (texture, exit) | **the exit stands in for the elevator ride** |
| Windows, glass | the Window tool (small, large); 17 "glass" wall textures (Wired Glass, One-Way Mirror, Laboratory Window…) | yes | M01 (reception → lobby) | no |
| Vents | Ventilation Ceiling, Air Duct Ceiling; props Floor vent grille, Ventilation unit, Industrial fan, Steam vent | yes | M01 (ceiling) | no |
| Pipes | Pipes and Cables, Pipe Bank (walls); Pipe Ceiling; props Pipes and valves, Pipe elbow, Pipe junction, Industrial pump | yes | M02 | no |
| Machinery | Machinery Panel (wall); props Diesel generator, Hydraulic press, Lathe, Industrial pump, Power generator (sci-fi), Life-support unit | yes | M02 | no |

## Decorations

| Asked for | In the library (name [id]) | Exists | Mission |
|---|---|---|---|
| Desks | Computer desk, **Reception desk** (placed in M01), Steel office desk, Wooden office desk, Abandoned desk | yes | M01 |
| Chairs | Office chair, Wheelchair, Broken chair, Armchair… (9) | yes | M01 (room styles) |
| Medical beds | Hospital bed, Gurney, Examination table, Operating table, Medical pod | yes | M01 (clinic style), M02 |
| Computers, monitors | Desktop computer, Command console, Computer terminal, AI terminal, Patient monitor, Observation screen | yes | M01, M02 |
| Cabinets, storage, shelves, carts | Filing cabinet, Electrical cabinet, Medicine cabinet, Steel lockers, Footlocker, Bookcase, Specimen jar shelf, Medical cart, Maintenance cart, Tool chest | yes | M01 (styles), M02 |
| Lab and medical equipment | 28 "lab" matches: Specimen tank, Containment chamber, Lab bench, Microscope, Test tube rack, Surgical lamp… | yes | M02 |
| Barrels, crates | Barrel, Toxic barrel, Stacked barrels; Wooden crate, Stacked crates, Ammo crates, Sci-fi storage container (31 "crate" matches); Exploding barrel (Objects) | yes | M01 (storage style), M02 |
| Electrical equipment | Electrical cabinet, Circuit breaker panel, Transformer, Hanging wires, Electrical arcs | yes | M02 |
| Warning signs | Signs group (59): Authorized personnel, Biohazard, Danger, High voltage, Radiation, Security level, Laboratory, Maintenance, Stairs, Lift, Emergency exit (lit)… plus the Story tab's **Wall sign** with any words (used for all M01 signs) | yes | M01–M03 |
| Lights, emergency lights | Lights group (40); Emergency beacon (placed in M01), Red warning beacon (ceiling), Emergency twin-head light, Strobe light, Broken fluorescent light | yes | M01 |
| Cables, debris | Cables across the floor, Cable spool, Hanging wires; Debris (placed in M01), Collapsed ceiling debris, Hanging ceiling debris | yes | M01 |
| Horror dressing | Blood pool (placed), Body bag (placed), Blood drag marks, Bloody handprints, Scrawled warning: RUN, Covered body | yes | M01 |

## Pickups

| Asked for | In the library | Exists | Usable | Mission |
|---|---|---|---|---|
| Health packs, small health | Health vial (10), Health pack (25), Large medkit (50), Health station | yes | placed | M01 |
| Armour | Helmet (+25), Armor (100), Armor bonus (power-up) | yes | placed | M01 |
| Pistol / shotgun / rifle / heavy ammo | Bullets, Shells, Heavy rounds; also Rockets, Grenades, Energy cells, Arrows, Bolts, Max ammo box | yes | bullets and shells placed | M01 |
| Batteries | Battery (flashlight), Recharge station | yes | placed | M01 |
| Weapons | every weapon card is a pickup | yes | placed | M01 |
| Keys and keycards | **Red key, Blue key, Yellow key** only. No named keycards or access levels | partly | placed | M01 |

**Keycard substitution.** There are no "SECURITY KEYCARD — LEVEL 1 / RESEARCH KEYCARD — LEVEL 2 / FINAL ACCESS" items:
keys are three colours and cannot be renamed. THE SIGNAL BELOW uses **red = Level 1 (security)**, **blue = Level 2
(research)**, **yellow = optional rooms / final access**. The name shows only through story text (messages, signs,
the objective). An Artifact can be named and can give a key, but the brief asks for the real key settings, so it was not used.

## Story assets

| Asked for | In the library | Exists | Mission |
|---|---|---|---|
| Notes, journals | Story → Document (33 kinds: note, journal, diary, letter, research, incident, personnel, audio, transcript…) | yes | M01 (3 documents) |
| Terminals, computers | Story → Wall computer, Computer console | yes | M01 (incident report, monitor) |
| Signs | Story → Wall sign, Sign on a post (any words, colours, symbol) | yes | M01 (9 signs) |
| Audio logs | a Document can carry a recording (needs a sound file in My files); kinds "audio", "radio", "transcript" | partly | **no recording made** (no microphone in the test browser) |
| Interactive objects | Switch, Button, Artifact, Person to talk to | yes | M02 (generator switch) |

## Audio

| Asked for | What exists | Substitute |
|---|---|---|
| Facility ambience, horror ambience | no ambience sounds; built-in tunes "Ward 13", "The Basement", "Lost Signal" (Horror ambient / Sci-fi) | a tune as map music |
| Machinery | no machinery sound; tune "Assembly Line" (Dark industrial) | tune |
| Alarms | **no alarm sound** in the 109 game sounds; tune "Reactor Breach" (alarm-paced synth) | a made tune, or a game sound ("Locked door", "Explosion") |
| Doors | "Locked door" only (no door-open sound in the replaceable list) | — |
| Weapons, enemies | yes: every weapon's shot, reload, empty click; see / attack / hurt / die / growl for the 9 classic enemies | no |
| Music | 40 built-in tunes, plus the Music window's maker (mood, style, energy) | no |
| Radio transmissions | a Speaker with "Radio or intercom" looks and "Gritty radio sound" (device voice + static and clicks) | the device voice (none in headless Chrome: text only) |

## What was not available (substitutions to record)

1. Named keycards and access levels → red / blue / yellow keys (above).
2. An elevator that carries the player between floors or maps → stairs between floors; the level exit is "the elevator down".
3. Alarm and ambience sounds → built-in tunes (Change the music) and game sounds (Play a sound).
4. Audio logs with real voices → text documents and dialogue with the device voice; no recordings made.
5. The "Play a sound" event action only offers the game's own sounds and sounds in My files; "Change the music" only offers My files (a built-in tune must first be kept in My files from the Music window).
