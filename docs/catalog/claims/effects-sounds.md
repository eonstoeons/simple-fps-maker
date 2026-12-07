# Sounds the effects and weather call

The effects (src/runtime/effects.ts) and the weather (src/runtime/weather.ts) play built-in
sound presets from src/runtime/sound.ts. Each call gives a list of ids; the first one that
exists is played, so a missing id falls back to the next, or to silence.

## Missing (wanted from the audio side)

| Id | Where | Falls back to | What it should be |
| --- | --- | --- | --- |
| `casing-drop` | a brass casing lands (pistol, rifle, SMG, minigun) | silence | a small bright metal tink, quiet, a little random pitch; often many per second from a minigun, so short (under 0.2 s) |
| `blood-drip` | Dripping blood and Bleeding wall drops land | `drip` | a thicker, duller drip than water |
| hail loop (no id yet) | Weather: Hail | silence | a soft patter of ice on the ground and roofs, looping, louder with strength |
| wind loop (no id yet) | Weather: Blizzard, Sandstorm, Dust storm, Wind | `wind-gust` now and then | a steady howling wind bed, looping, louder outdoors |

The two loops need a looping-ambience call that the effects code does not have yet (only
one-shot presets are played). An ambience layer that the game can fade with
`weather.outside` (0 indoors … 1 outdoors) would do it.

## Used and present

`bullet-ricochet`, `shotgun-shell-drop`, `steam-burst`, `drip`, `fuse-spark`, `fire-crackle`,
`lava-bubble`, `heal-chime`, `portal-hum`, `ghost-moan`, `whispers`, `object-rattle`, `knock`,
`flesh-squelch`, `breathing`, `flies-buzz`, `thunder`, `thunder-distant`, `wind-gust`.
