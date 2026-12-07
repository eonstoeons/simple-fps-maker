# Textures and room styles

All textures are 64 × 64 pictures in `src/assets/builtin/textures/`, painted from code
(noise, shapes and colour ramps, no source images, no photos, no AI generation).
Running `python tools/art/textures.py` makes them again exactly, because the script is
seeded. The first 120 are described in ASSET_LICENSES.md; the sets below were added after them.

- The first 120 textures (concrete, brick, metal, wood, tiles, doors, industrial, military, sci-fi and horror sets): 120 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Structural materials (reinforced concrete, marble, granite, limestone, sandstone, slate, steel, aluminium, copper, bronze, plaster, glass, damaged and bullet-marked versions): 35 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Doors and gates (wooden, office, hotel, apartment, metal, industrial, security, reinforced, vault, sliding, blast, hospital, quarantine, prison bars, dungeon, castle gate, portcullis, drawbridge, garage, elevator, temple, tomb, broken and barricaded): 33 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Windows and openings (sash, office, hospital, lab, armoured, broken, boarded, stained glass, gothic, rose, prison, blinds, curtains, shutters, bars, grilles, shop fronts, arrow slits, portholes, a skylight): 30 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Ground (mud, gravel, pebbles, rock, moss, forest floor, swamp, ash, basalt, seabed, coral, beach, desert, tundra, frost, leaves, roots, salt, savanna, tar, ferns, fossils, nests, farmland, riverbed, burnt and battlefield ground): 39 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Nature walls and ceilings (cliffs, canyon, ice, snow, tree lines, jungle, ferns, bamboo, hedges, reeds, redwood, reef, volcanic rock, mine, earth, trench, sewer, waterfall, crystal; cave, mine, tent, rafter and canopy ceilings): 25 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Ancient and medieval (castle and dungeon stone, painted tombs, mud brick, glazed brick, Roman and fresco walls, giant fitted stones, wattle, stave, carved and rune walls, bones, crypts, tapestry, leather; cobbles, mosaics, parquet, carpets, rushes, reed mats; vaults, coffers and a collapsed ceiling): 37 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Modern, military, sci-fi and horror materials (industrial panels, partitions, timber frame, fungus, flesh, camouflage, tactical fabric, canvas, armour plate, composite, energy and holographic panels, contamination, corrupted lab, ward paint, lockers, racking, shelves, bookshelves, chalkboards; steel, bunker, hangar, reactor, hive, carpet, asphalt, paving and platform floors; factory, hospital, lab, hangar, reactor, cryo, alien and garage ceilings): 39 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Traversal pieces (catwalks, boardwalks, docks, rope bridges, ramps, scaffolding, girders, ladders, fences, barricades, railings, gabions, tunnels, columns, arches, stone, metal and wooden stair risers): 19 pictures, painted in Python; made for Simple FPS Maker by its own scripts (tools/art/textures.py). MIT.
- Room styles (197 presets: each a choice of built-in textures, light, built-in decorations and library props, some with a raised, sunken or flooded middle): `src/project/presets.ts`, written for Simple FPS Maker. MIT.

The posters, signs, glyphs and murals have no real writing and copy no real logo, artwork
or inscription; the ancient patterns are made up in the spirit of their periods.
