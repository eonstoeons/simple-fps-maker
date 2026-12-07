# Name scan: built-in names that borrow other works' names

Scanned on 2026-12-07. A script read every built-in name, with its id, tags and notes, from the
project's files: 764 creatures, 9 classic enemies, 272 pack weapons, 28 base weapons, 7 pack ammo
pickups, 595 props, 389 built-in sprites (decorations, pickups, power-ups, effects, documents,
artifacts), 482 textures (walls, floors, ceilings, steps, doors), about 290 sound presets,
92 voice presets, 43 ambience loops, 40 music tracks, 19 music styles, 7 stingers, the HUD,
sign, document and artifact templates, 6 genre templates, 4 map templates, the hand looks and the
sample projects in `tools/`. Each name was checked against games, films, TV, books and brands. The
pictures' text was checked too: the shop signs, posters and logos drawn by `tools/art/props.py`.

## Already renamed

- Shambler (`undead_shambler`) is now **Lost clerk** (`undead_lost_clerk`). Quake has a Shambler.
- Revenant (`undead_revenant`) is now **Rustbound knight** (`undead_rustbound_knight`). Doom has a Revenant.
- Imp (`demon_imp`) is now **Cinderling** (`demon_cinderling`), and its voice preset `imp` is now `cinderling`. Doom has an Imp.
- Gravity gun (`gravity_gun`) is now **Implosion projector** (`implosion_projector`), and the sound preset `gravity` is now `implosion`. Half-Life 2 has a Gravity Gun.

## Flagged names

Risk: **high** is a coined name or a registered trademark that belongs to one franchise or one
company. **Medium** is a name strongly tied to one game or film, though it is also used elsewhere.
**Low** is mostly common words that one game also happens to use. Any new made-up name should be
searched on the web before it is used. A search that finds nothing is not a full trademark check.

| Name | Id | Kind | Where it's from | Risk | Suggested rename |
| --- | --- | --- | --- | --- | --- |
| Company logo: Omnivex | `logo_omnivex` | prop (sign) | Omnivex Corporation is a real Canadian digital-signage software company. It holds the US trademark OMNIVEX. The picture says "OMNIVEX". | high | Company logo: Kestrovane (a web search found nothing by that name) |
| Hell knight | `demon_knight` | creature | Doom's Hell Knight is also a horned, armoured demon. | medium | Brimstone knight |
| Hellspawn swarm | `demon_cinder_swarm` | creature | "Hellspawn" is the name Spawn (Todd McFarlane's comics) uses. It is also an old word for demons. `demon_hell_crawler` has a `hellspawn` tag too. | medium | Cinder swarm (to match its new id); change the tag to "hell-born" |
| Bloater | classic enemy `bloater` (`enemy_bloater`), voice preset `bloater` | creature, voice | The Last of Us calls its swollen infected a Bloater, and Dying Light also has one. | medium | Swell-belly (change the shown name only; the id can stay) |
| Spitter | `undead_spitter` | creature | Left 4 Dead 2's Spitter is the same idea: an infected that spits acid. | medium | Acid gargler |
| Military jeep | `jeep_military` (also the tag "jeep" on `vehicle_headlight`) | prop | Jeep is a registered trademark (Stellantis). | medium | Military 4×4 |
| Quorva Biotech | `logo_quorva` | prop (sign) | No company has this exact name. It is close to Qorvo, a large listed company that had a "Qorvo Biotechnologies" unit, and it is used here as a sinister biotech firm. | medium | Ostrevan Biotech (a web search found nothing by that name) |
| Dr. Vance | sample dialogue demo, `tools/dialogue-demo.mjs` (`npm run map:dialogue`) | sample project | Half-Life 2's Dr. Eli Vance is also a scientist in a sealed research site. | medium | Dr. Varga |
| Energy sword | `energy_sword` | weapon | This is Halo's signature melee weapon, and our tags even say "hard light". The words themselves are generic. | medium | Arc sword |
| Warhammer | `warhammer` | weapon | WARHAMMER is Games Workshop's registered trademark. The real weapon is usually written "war hammer". | low | War hammer (two words) |
| Dragonbone sword | `dragonbone_sword` | weapon | Skyrim (Dawnguard) has a "Dragonbone Sword". "Dragonbone" also appears in many other fantasy works. | low | Wyrmbone blade |
| Power fist | sound preset `fist` (weapon id `power_fist`; that weapon is already shown as "Mechanical fist") | sound | Warhammer 40,000 and Fallout both have a "Power Fist". | low | Piston punch |
| Xeno | voice preset `xeno` | voice | Fans use "xeno" as short for Alien's xenomorph. It is also just Greek for "foreign". | low | Hive alien (`hive`) |
| Alien queen | `boss_alien_queen` (and the decoration "Alien egg", `deco_alien_pod`) | creature, decoration | "Alien Queen" is the usual name of the creature in Aliens (1986). Ours also has scythe arms and an egg sac. | low | Hive matriarch; Hive egg |
| Skitter | classic enemy `skitter` | creature | The TV series Falling Skies calls its aliens "Skitters". It is also a plain verb. | low | Scuttler (or keep it) |
| Pulse rifle | sound preset `pulse` | sound | The M41A Pulse Rifle in Aliens. It is now a common sci-fi term. | low | Energy repeater |
| Flak cannon | sound preset `flak` | sound | Unreal Tournament's Flak Cannon. It is also a real Second World War term. | low | Shrapnel cannon |
| Tesla / shock gun | sound preset `tesla` (and the prop id `tesla_device`, already shown as "Experimental device") | sound | Tesla is a car maker's trademark. The name also refers to Nikola Tesla and the generic "Tesla coil". | low | Arc / shock gun |
| Berserk, Computer map, Mega health, Health bonus, Armor bonus (with Invulnerability, Light goggles, Backpack) | `power_berserk`, `power_map`, `power_mega`, `power_health_bonus`, `power_armor_bonus` … | pickups | Each name alone is generic. Together, the set mirrors Doom's power-ups (Berserk, Computer Area Map, Health Bonus, Armor Bonus) and Quake's Megahealth. | low | Fury tonic, Area scanner, Overcharge kit, Health drop, Armor plate (small) |
| Max ammo box | `ammo_all` | pickup | "Max Ammo" is a power-up in Call of Duty: Zombies. | low | Full ammo crate |
| Iron golem | `fantasy_iron_golem` | creature | Minecraft has an Iron Golem, and so does D&D. Golems themselves are folklore. | low | Furnace golem (it has a furnace in its chest) |
| Soul eater | `demon_soul_eater` | creature | Soul Eater is a manga and anime title. It is also a plain phrase. | low | Soul gorger |
| Dumpster | `dumpster` | prop | "Dumpster" started as a brand name (Dempster). It is now generic in the US. | low | Waste skip |
| Last Light, Hell Gate, Blood Forge | music `last-light`, `hell-gate`, `blood-forge` | music | These match the titles of other games: Metro: Last Light, Hellgate: London and Blood Forge (2012). Titles of single works are rarely trademarks. | low | Final Ember, Gate of Cinders, Red Anvil |

## Borderline, judged fine

- **Runner, Screamer, Crawler** (zombies): The Last of Us and Dying Light use these too, but they are plain words for what the creatures do.
- **Stalker** (classic enemy `alien`), **Warlord** (boss), **Hellhound**, **Fire demon**, **Heavy gunner**: common words or folklore. S.T.A.L.K.E.R.'s own title is stylised.
- **Lich, Wraith, Ghoul, Gargoyle, Basilisk, Wyvern, Harpy, Minotaur, Orc, Goblin, Troll, Ogre, Dark elf, Fire/Ice elemental**: myth and long-shared fantasy words. None of D&D's protected names (beholder, mind flayer, displacer beast, owlbear and so on) is used.
- **Crate mimic**: "mimic" is now a general fantasy word for a monster disguised as a chest.
- **Plasma rifle, Railgun, Chainsaw, Nail gun, Crowbar, Minigun, Gatling gun, Rocket launcher**: real tools, or terms every shooter uses. Doom, Quake and Half-Life use them, but they do not own them.
- **Magnum revolver, Claymore, Bowie knife**: old generic weapon terms. No gun brand or model name (Glock, Desert Eagle, Uzi, AK-47 and so on) is used anywhere, in names or in tags.
- **Spartan-style warrior, Samurai, Pharaoh, Legionary, SWAT officer, Android**: history and everyday words. Halo's Spartans and Google's Android do not own them.
- **Orbital marine** (`ppl_orbital_marine`): already avoids "Space Marine" (a Games Workshop trademark).
- **Mechanical fist** (`power_fist`) and **Experimental device** (`tesla_device`): the shown names are already original. Only the hidden ids keep the old words.
- **Starfighter, Mech walker, Four-legged walker, Hover tank**: generic science-fiction vehicles.
- **Biomechanical monster, Hive drone, Hive mind, Corrupted AI core**: descriptions, not names.
- **Braxton-Hale, Bubblo soda, Molly's Diner, Rosa Bakery, the "Night Drive" film poster, the "Elm St" street sign, "Ashworth", "Pine Ridge"**: made-up names or common names. Web searches found no brand called Braxton-Hale or Bubblo. The nearest is PepsiCo's "bubly", which is spelled and said differently. Elm Street is one of the commonest street names.
- **Other music titles** (Ward 13, Steel Rain, Whiteout, Starfall, The Gatekeeper, Tech Base, Beachhead, Something Follows, Dragon Pass): common phrases. Some are also titles of other works, but titles are not owned.
- **Real animals and dinosaurs** (Dire wolf, Velociraptor, Tyrannosaurus rex, Komodo dragon, Black widow, Razorback): real species and common names.
- **"Boomer shooter"** (a genre filter) and **"Classic shooter"** (a HUD style): names for a genre, not for one game.
- **Textures, sign templates, document kinds, artifacts, ambience loops and stingers**: all plain descriptions ("Hospital Tiles", "Codex entry", "Audio log transcript"). Nothing was flagged.

Nothing here has been renamed. The owner decides.
