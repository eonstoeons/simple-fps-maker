# Creature voice presets

Set `"voice": { "preset": "<id>", "pitch": <number> }` in a creature pack. The
sounds are made in code by `src/runtime/voices.ts` (`playVoice`), with several
variations of every sound so a creature does not repeat itself.

Every preset has all six kinds: `idle` (now and then), `alert` (sees you),
`attack`, `pain`, `death` and `step` (its footfall, wingbeat, slither or hum).

**Pitch** follows size: `1` is the size the preset was made for (in brackets).
Lower is bigger and slower (0.8 is a big one, 0.6 is huge); higher is smaller
and quicker (1.3 small, 1.8 tiny). Stay between 0.5 and 2. An unknown preset
falls back to a generic beast voice, so a typo is never silent, but please use
the ids below.

The nine built-in enemies already use: Soldier `soldier`, Zombie `zombie`,
Fire demon `demon`, Skitter `insect`, Warlord `demon-lord`, Stalker `alien`,
Heavy gunner `gunner`, Hellhound `hellhound`, Bloater `bloater`.

## Undead and horror

| id         | sounds like                                             | suits                                                                | pitch hints                                      |
| ---------- | ------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------ |
| `zombie`   | wet moans, groans, gurgling bites                       | every ordinary zombie, ghoul, infected person, possessed corpse      | 1 person; 0.8 brute; 0.7 giant; 1.1 fast or thin |
| `screamer` | piercing shrieks and rasping breaths                    | screamers, banshees, fast infected, shrieking horrors                | 1; 0.85 big                                      |
| `skeleton` | dry bone rattles, jaw clacks, a hollow hiss (no breath) | skeleton warriors, archers, champions, bone demons                   | 1; 0.8 brute; 0.7 giant                          |
| `ghost`    | airy wails, whistling moans, whispers                   | ghosts, wraiths, specters, revenants, cursed spirits                 | 1; 0.8 for a big wraith                          |
| `lich`     | a hollow, echoing growl and a magic shimmer             | liches, necromancers, skeleton mages, undead casters, cursed wizards | 1; 0.85 for a lord                               |

## Demons

| id           | sounds like                                          | suits                                                                       | pitch hints                             |
| ------------ | ---------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------- |
| `demon`      | deep roars and snarls with a fiery crackle           | fire demons, demon warriors, hell knights, horned beasts, lava beasts       | 1 (person-sized); 0.8 large; 1.2 lesser |
| `imp`        | hissing cackles, spitting shrieks                    | imps, small demons, fire-spitters, parasitic demons                         | 1; 1.3 tiny                             |
| `hellhound`  | snarls, snapping bites, yelps                        | demon hounds, undead hounds, zombie dogs                                    | 1; 0.85 big                             |
| `demon-lord` | colossal roars with a sub-bass rumble                | demon lords, giant and ancient demons, boss demons, hell beasts             | 1 (huge); 0.8 colossal                  |
| `shadow`     | whooshing breaths, reversed swells, hissing whispers | shadow demons, shadow creatures, abyssal stalkers, soul eaters, teleporters | 1                                       |
| `eldritch`   | wet squelches, gurgling bellows, gibbering           | tentacle horrors, eldritch things, flesh monsters, abominations             | 1; 0.75 huge                            |

## Insects and arachnids

| id        | sounds like                                    | suits                                                                                     | pitch hints                          |
| --------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| `spider`  | skittering legs, hisses, fang clicks           | giant spiders, ceiling and wall crawlers, tarantulas                                      | 1 (dog-sized); 1.4 small; 0.75 queen |
| `insect`  | clicking mandibles, chitters, carapace scrapes | beetles, ants, mantises, centipedes, scorpions, cockroaches, larvae                       | 1 (dog-sized); 1.4 small; 0.75 giant |
| `wasp`    | an angry wing buzz                             | wasps, hornets, bees (1.2), flies (1.4), mosquitoes (1.9), dragonflies (0.9), moths (1.1) | as listed                            |
| `swarm`   | a cloud of tiny skitters and buzzes            | insect, spider, rat, parasite and corpse swarms                                           | 1                                    |
| `cricket` | chirping stridulation                          | crickets, grasshoppers, locusts, cicadas (0.8)                                            | as listed                            |

## Aliens

| id            | sounds like                                | suits                                                                       | pitch hints                             |
| ------------- | ------------------------------------------ | --------------------------------------------------------------------------- | --------------------------------------- |
| `alien`       | warbling, birdlike cries                   | alien scouts, stalkers, infiltrators, telepaths                             | 1; 0.8 big                              |
| `xeno`        | hissing shrieks and clicking chitters      | hive aliens: warriors, drones, crawlers, hunters, hive guardians, ambushers | 1; 0.75 queen or broodmother; 1.3 small |
| `alien-brute` | heavy rasping bellows with a metallic ring | alien brutes and beasts, colossal aliens, overlords                         | 1; 0.8 colossal                         |
| `parasite`    | squeals, squeaks and quick skitters        | face-huggers, parasites, alien worms (0.8), larvae                          | 1; 0.8 worm                             |
| `biomech`     | hissing pistons and organic groans         | biomechanical monsters, symbiotes, cyborg experiments                       | 1; 0.8 big                              |

## Mutants

| id        | sounds like                                        | suits                                                                           | pitch hints   |
| --------- | -------------------------------------------------- | ------------------------------------------------------------------------------- | ------------- |
| `mutant`  | strained snarls, ragged breathing, howling screams | mutated humans, brutes, failed experiments, super-soldiers, radioactive mutants | 1; 0.75 giant |
| `bloater` | wet gurgles and belches; a burst when it dies      | bloated or exploding zombies, toxic mutants, spitters                           | 1; 0.8 big    |
| `sludge`  | bubbling slime, squelches, plops                   | sludge creatures, living biomass, slimes, fungal humanoids (1.2)                | 1             |

## People

| id        | sounds like                                         | suits                                               | pitch hints                 |
| --------- | --------------------------------------------------- | --------------------------------------------------- | --------------------------- |
| `soldier` | gas-masked barks and a radio crackle                | soldiers, guards, mercenaries, police, raiders      | 1                           |
| `gunner`  | deep grunts and heavy breathing                     | heavy gunners, armored troopers, big soldiers       | 1                           |
| `human`   | wordless grunts, gasps, pain cries and death groans | any person: civilians, scientists, bandits, workers | 1 man; 1.4 woman; 1.7 child |
| `cultist` | low droning chant murmurs                           | cultists, cult priests and leaders, robed fanatics  | 1; 1.3 for a high voice     |

## Robots and machines

| id        | sounds like                                    | suits                                                                           | pitch hints     |
| --------- | ---------------------------------------------- | ------------------------------------------------------------------------------- | --------------- |
| `robot`   | servo whirs, alert beeps, a power-down         | security and combat robots, factory robots, robot dogs (1.2), mechanical guards | 1; 0.8 heavy    |
| `android` | a buzzing vocoder voice and glitches           | androids, android soldiers, cybernetic hunters, rogue AI bodies                 | 1               |
| `drone`   | a rotor hum, chirping beeps, a falling crash   | flying drones, surveillance and repair drones, hover platforms (0.7)            | 1; 1.3 small    |
| `turret`  | swivel servos, lock-on beeps, a wind-down      | turrets of every kind, AI defense systems                                       | 1; 0.8 heavy    |
| `mech`    | heavy hydraulics, deep servos, clanking stomps | mechs, walkers, autonomous tanks, war machines, giant robots                    | 1; 0.8 colossal |

## Fantasy

| id               | sounds like                                      | suits                                                  | pitch hints                  |
| ---------------- | ------------------------------------------------ | ------------------------------------------------------ | ---------------------------- |
| `orc`            | guttural war barks and grunts                    | orcs, hobgoblins, lizard warriors (1.1), dark warriors | 1                            |
| `goblin`         | cackling chatter and squeals                     | goblins, kobolds, gremlins                             | 1; 1.2 tiny                  |
| `ogre`           | deep, slow grunts and bellows                    | ogres, trolls, giants (0.8), minotaurs (0.9), cyclopes | as listed                    |
| `golem`          | grinding stone, a deep rumble, a crumbling death | stone and iron golems, gargoyles, ancient guardians    | 1; 0.8 huge                  |
| `fire-elemental` | roaring flames and crackles                      | fire elementals, lava creatures, burning spirits       | 1                            |
| `ice-elemental`  | crystal chimes, cracking ice, cold wind          | ice elementals, frost spirits, frozen guardians        | 1                            |
| `spirit`         | soft airy chimes and breathy calls               | forest spirits, wisps, fairies, kindly ghosts          | 1                            |
| `dragon`         | huge roars with a fiery rasp, wingbeats          | dragons, wyverns (1.3), drakes (1.2)                   | 1 (house-sized); 0.8 ancient |
| `harpy`          | shrill screeches and flapping                    | harpies, flying demons, screeching flyers              | 1                            |
| `werewolf`       | snarls, howls, bestial roars                     | werewolves, beast-men                                  | 1                            |
| `vampire`        | sharp hisses, cold breaths, bat-like shrieks     | vampires, nosferatu, blood fiends                      | 1                            |

## Mammals

| id         | sounds like                          | suits                                                                                                             | pitch hints |
| ---------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------- |
| `big-cat`  | grunting roars, growls, snarls       | lions (1), leopards, jaguars and panthers (1.15), cougars (1.25)                                                  | as listed   |
| `tiger`    | long rasping growl-roars and chuffs  | tigers (1), sabre-tooth cats (0.85), snow leopards (1.15)                                                         | as listed   |
| `cat`      | meows, hisses, yowls                 | house and feral cats (1), lynx and bobcats (0.8), caracals (0.85)                                                 | as listed   |
| `wolf`     | howls, growls, yelps                 | wolves (1), dire wolves (0.85), coyotes (1.2), jackals (1.25), dingoes (1.1)                                      | as listed   |
| `dog`      | barks, growls, whimpers              | dogs of every size (big 0.8, small 1.4), wild dogs, mutated dogs (0.9)                                            | as listed   |
| `fox`      | shrill screams and yips              | foxes, arctic foxes (1.1)                                                                                         | 1           |
| `hyena`    | whooping calls and giggling cackles  | hyenas, cave hyenas (0.9), African wild dogs (1.15)                                                               | as listed   |
| `bear`     | deep growls, huffs, roars            | brown and grizzly bears (1), polar bears (0.9), cave and short-faced bears (0.8), black bears (1.1), pandas (1.2) | as listed   |
| `pig`      | grunts and squeals                   | pigs (1), boars and wild boars (0.85), warthogs                                                                   | as listed   |
| `elephant` | trumpets and deep rumbles            | elephants (1), mammoths and mastodons (0.8)                                                                       | as listed   |
| `rhino`    | snorts, bellows, wheezing honks      | rhinos (1), hippos (0.85), woolly rhinos (0.85), tapirs (1.3)                                                     | as listed   |
| `horse`    | neighs, whinnies, snorts             | horses (1), ponies (1.2), prehistoric horses (1.1)                                                                | as listed   |
| `donkey`   | hee-haw brays                        | donkeys and mules (1), zebras (1.2), penguins (1.6)                                                               | as listed   |
| `cattle`   | moos and bellows                     | cows (1), bulls and oxen (0.85), bison and buffalo (0.75), yaks, camels (0.9)                                     | as listed   |
| `deer`     | bleats, alarm barks, rutting bellows | deer, reindeer, caribou (1), moose (0.75), antelope and gazelles (1.2)                                            | as listed   |
| `elk`      | rising bugle whistles                | elk (1), Irish elk / megaloceros (0.85)                                                                           | as listed   |
| `goat`     | bleats (baa and meh)                 | goats (1), sheep and rams (0.9), lambs (1.3), llamas and alpacas (1.1)                                            | as listed   |
| `monkey`   | hoots, screeches, chatters           | monkeys and macaques (1), baboons and mandrills (0.8), lemurs (1.3), gibbons (1.1)                                | as listed   |
| `ape`      | hoots building to roars, chest beats | gorillas (1), chimpanzees (1.2), orangutans (0.95), hostile primates                                              | as listed   |
| `rodent`   | squeaks and scrabbling               | rats (1), mice and hamsters (1.5), squirrels (1.3), rabbits (1.2), giant rats (0.7)                               | as listed   |
| `bat`      | high squeaks and wing flutter        | bats (1), giant bats (0.7)                                                                                        | as listed   |
| `seal`     | barks, grunts, bellows               | seals and sea lions (1), walruses (0.7), manatees (0.8)                                                           | as listed   |
| `whale`    | long moaning songs                   | humpbacks (1), blue whales (0.6), other big whales                                                                | as listed   |
| `dolphin`  | clicks and whistles                  | dolphins, porpoises (1.1), orcas (0.75)                                                                           | as listed   |

## Reptiles, amphibians, fish and small creatures

| id            | sounds like                                | suits                                                                                             | pitch hints |
| ------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------- | ----------- |
| `crocodile`   | hisses and low rumbling growls             | crocodiles, alligators, caimans (1.2), gharials, Komodo dragons (1.3), ancient crocodilians (0.8) | as listed   |
| `snake`       | long hisses and strikes                    | snakes, cobras, pythons, giant snakes (0.6), lizards (1.4), basilisks (0.7), turtles (0.8)        | as listed   |
| `rattlesnake` | a buzzing tail rattle and hiss             | rattlesnakes, vipers                                                                              | 1           |
| `frog`        | croaks and ribbits                         | frogs (1), toads (0.8), tree frogs (1.6), giant frogs (0.6)                                       | as listed   |
| `fish`        | no voice: bubbles, tail splashes, a thrash | fish, sharks (0.7), rays, eels, squid and octopus (0.8), jellyfish                                | as listed   |
| `crab`        | clicking claws and scuttles                | crabs, lobsters, giant spider crabs (0.7), horseshoe crabs                                        | as listed   |

## Birds

| id             | sounds like                     | suits                                                                            | pitch hints |
| -------------- | ------------------------------- | -------------------------------------------------------------------------------- | ----------- |
| `bird-of-prey` | piercing screams ("kee-ee-arr") | eagles (1), hawks (1.15), falcons and kestrels (1.3), vultures and condors (0.8) | as listed   |
| `owl`          | hoots and screeches             | owls (1), big eagle-owls (0.85)                                                  | as listed   |
| `crow`         | harsh caws                      | crows (1), ravens (0.8), magpies and jackdaws (1.2)                              | as listed   |
| `songbird`     | trills, chirps and warbles      | small birds: finches, sparrows, robins, kingfishers, woodpeckers                 | 1; 1.3 tiny |
| `parrot`       | loud squawks and screeches      | parrots (1), macaws (0.85), cockatoos (0.95), toucans (1.1)                      | as listed   |
| `chicken`      | clucks, a rooster crow, squawks | chickens, roosters, turkeys (0.8), pheasants and quail (1.3)                     | as listed   |
| `duck`         | quacks                          | ducks (1), ducklings (1.6)                                                       | as listed   |
| `goose`        | honks and hisses                | geese (1), swans (0.9), cranes and herons (1.1)                                  | as listed   |
| `gull`         | laughing "kee-ow" calls         | gulls (1), albatrosses (0.8), terns and puffins (1.2), peacocks (0.85)           | as listed   |
| `dove`         | soft coos                       | pigeons and doves                                                                | 1           |
| `big-bird`     | booming grunts and hisses       | ostriches, emus, cassowaries (1), terror birds (0.8)                             | as listed   |

## Dinosaurs and prehistoric reptiles

| id               | sounds like                                            | suits                                                                                                                                                    | pitch hints |
| ---------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `theropod`       | deep rumbling roars, closed-mouth booms, heavy breaths | T. rex (1), Allosaurus (1.1), Spinosaurus (0.9), Giganotosaurus (0.85), Carnotaurus (1.15), Dilophosaurus (1.3), Baryonyx (1.1)                          | as listed   |
| `raptor`         | chirps, barks, hissing shrieks                         | Velociraptor (1.15), Deinonychus (1), Utahraptor (0.85), Compsognathus (1.6), Oviraptor and Gallimimus (1.3), Therizinosaurus (0.8)                      | as listed   |
| `sauropod`       | deep rumbles and slow moans                            | Brachiosaurus, Diplodocus, Apatosaurus (1), Argentinosaurus (0.85), Plateosaurus (1.3)                                                                   | as listed   |
| `hadrosaur`      | resonant horn-like honks                               | Parasaurolophus (1), Corythosaurus (1.1), Edmontosaurus and Iguanodon (0.9), Maiasaura (1)                                                               | as listed   |
| `ceratopsian`    | snorts, bellows, grunts                                | Triceratops (1), Styracosaurus and Centrosaurus (1.1), Stegosaurus and Ankylosaurus (0.9), Pachycephalosaurus (1.2), Glyptodon (1.2), giant sloths (0.9) | as listed   |
| `pterosaur`      | screeches, croaks, leathery wingbeats                  | Pteranodon (1), Quetzalcoatlus (0.75), Dimorphodon and Rhamphorhynchus (1.4)                                                                             | as listed   |
| `marine-reptile` | deep bubbling bellows underwater                       | Mosasaurus (1), Liopleurodon and Kronosaurus (0.85), plesiosaurs (1.1), ichthyosaurs (1.25), Dunkleosteus (0.9)                                          | as listed   |
