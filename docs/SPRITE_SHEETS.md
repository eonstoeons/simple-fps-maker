# Sprite sheets: the exact format

A sprite sheet is how Simple FPS Maker - Retro animates a picture: an enemy walking, a weapon firing
and reloading, a torch flickering. It is **two things**:

1. **One picture** (PNG), with every frame on a grid.
2. **A description** (JSON): how big one frame is, and which frames make which animation.

The Animation studio saves both (**Sheet + data**: `name.png` and `name.json`). The Asset
Library's **Import a sprite sheet** reads both when you choose them together. Scripts give
both to `sfm.addSheet(name, png, description)`.

## The picture

- Frames are all the same size, `frameW` × `frameH` pixels.
- They sit on a grid, **left to right, then top to bottom**, counted from **0**.
- The number of columns is `floor(picture width / frameW)`. The studio always puts **8**
  frames in a row (fewer when there are fewer than 8 frames).
- Pixels outside the last whole column or row are left out.
- See-through pixels are see-through in the game.
- Limits: the picture up to **4096** pixels across; a frame **4 to 512** pixels; up to
  **256** frames and **40** animations.

Frame `n` starts at `x = (n % columns) × frameW`, `y = floor(n / columns) × frameH`.

## The description

```json
{
  "frameW": 32,
  "frameH": 48,
  "animations": [
    { "name": "idle", "frames": [0], "fps": 4, "loop": true },
    { "name": "walk", "frames": [1, 2, 3, 4], "fps": 8, "loop": true },
    { "name": "attack", "frames": [5, 6], "fps": 6, "loop": false },
    { "name": "pain", "frames": [7], "fps": 6, "loop": false },
    { "name": "death", "frames": [8, 9, 10, 11], "fps": 8, "loop": false }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `frameW`, `frameH` | One frame's size in pixels (4 to 512). |
| `animations[].name` | What it is for (see below). Up to 24 letters. |
| `animations[].frames` | Frame numbers in the order they play. A frame can be used more than once, and by more than one animation. |
| `animations[].fps` | Frames a second, 1 to 30. |
| `animations[].loop` | `true` plays it round and round; `false` stops on the last frame. |

The studio leaves out an animation with nothing drawn in it (an attack not drawn yet), so the
game uses the next best one. A description that is a little wrong is repaired when it is read: numbers are rounded and
kept inside the limits, frames that are not in the picture are dropped, and an animation
with no frames left is dropped. If nothing is left, the sheet gets one `idle` animation of
frame 0.

## Animation names the game uses

Set the sheet as a look in **Game settings → Looks** (or `sfm.setLook`, or **Use it for**
in the studio). The game then plays these animations:

| Used for | Animations | When |
| --- | --- | --- |
| An enemy | `idle`, `walk`, `attack`, `pain`, `death` | Standing; chasing; attacking; hurt; dying (death stays on its last frame). A missing one falls back: attack and pain to idle, then walk; death to pain, and with neither the body disappears. |
| A weapon in hand | `idle`, `fire`, `reload` | Held; firing (spread over the weapon's firing time); reloading (spread over its reload time). With no `reload`, the weapon dips out of sight to reload. |
| An object or decoration | `idle` | Always. |

When none of the names is in the sheet, the game shows the sheet's first animation.

### Enemies seen from the side and the back

An enemy can have an animation for each side the player sees it from. Add the view to the
name:

| Name | Seen from |
| --- | --- |
| `walk` | the front (the enemy looks at you) |
| `walk-front-side` | half way between the front and the side |
| `walk-side` | the side; **draw it facing right**: the game mirrors it for the other side |
| `walk-back-side` | half way between the side and the back |
| `walk-back` | the back |

The same goes for `idle`, `attack`, `pain` and `death`. Draw only the views you want: a
missing view uses the nearest one drawn, and an enemy with only `walk` looks the same from
every side. The studio's **Front, side, back** and **8 directions** choices lay these out
for you.

## In a project

Inside a project the sheet is one of the project's sprites: the picture is stored as a PNG,
and the description as the sprite's `sheet`. A sprite drawn in the Animation studio also
keeps its layers (`studio`: each layer as a PNG on the same grid), so it opens again with
them; exported games leave the layers out.

The studio's own file (`.sfmsprite`) is JSON:
`{ "format": "sfm-studio", "version": 1, "name", "sheet": <the description>, "studio": <the layers> }`.
