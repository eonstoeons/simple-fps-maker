# Effects and weather

All effect pictures are small pictures in `src/assets/builtin/sprites/` (`fx_*` frames and
the `emit_*` decoration icons), painted from code: shapes, noise, ordered dither and colour
ramps in Python (numpy and Pillow). No source images, no photos, no asset sites, no AI
picture generators (Claude wrote the code that makes them). Running `python tools/art/effects.py` makes them again exactly, because the
script is seeded; it also writes review sheets to `tools/art/out/effects/`.

- Combat effects (metal sparks, stone dust, dirt, glass shards, snow powder, ice burst, acid splash, magic burst, shield ripple, smoke, smoke trail, debris, embers, large explosion, brass casing, shotgun shell, electric arc): painted in Python; made for Simple FPS Maker by its own script (tools/art/effects.py). MIT.
- Environment effects (flames, brazier, fire barrel, steam and its vent, water drops, leaves, mist, toxic gas, lava blobs, broken wire): painted in Python; made for Simple FPS Maker by its own script (tools/art/effects.py). MIT.
- Fantasy effects (healing sparkles, magic sparkles, teleport swirl, holy light, dark energy, fire, ice, lightning, poison, holy and shadow spell glows, portal, rune circle, summoning circle, magic barrier): painted in Python; made for Simple FPS Maker by its own script (tools/art/effects.py). MIT.
- Horror effects (blood drops, bleeding wall, breathing flesh, creature nest, dark mist, shadow figure, apparition, wisps): painted in Python; made for Simple FPS Maker by its own script (tools/art/effects.py). MIT.
- Placeable effect decorations (42 `emit_*` icons shown in the editor): painted in Python from the frames above; made for Simple FPS Maker by its own script (tools/art/effects.py). MIT.
- Weather (snow, blizzard, hail, sandstorm, dust storm, ash, embers, pollen, spores, wind, mist, heat haze, storm lightning): no pictures; drawn in code as points and lines by `src/runtime/weather.ts` and `src/runtime/renderer.ts`, written for Simple FPS Maker. MIT.
- Screen effects (fear zone vignette, sway and grain; heat shimmer): shader code in `src/runtime/renderer.ts`, written for Simple FPS Maker. MIT. Nothing flashes quickly: lightning lights the sky at most twice per strike, strikes are at least five seconds apart.
