# Drawing animations with a script: `window.studio`

The Animation studio can be driven from a script or an AI tool, the same way `window.sfm`
builds maps ([MAP_SCRIPTING.md](MAP_SCRIPTING.md)). Every call works on the picture open in
the studio, shows in its window, and is one step of undo.

- **Pixels:** x to the right, y downwards, from 0. The bottom edge is the floor for an
  enemy or object, and the bottom of the screen for a weapon in hand.
- **Frames and layers** are counted from 0. Layer 0 is the bottom one.
- **Colours** are `'#rrggbb'` (or `'#rrggbbaa'`); `''` is see-through and erases.
- **`at`:** calls that draw take an optional `{ frame, layer }` (or, for shapes,
  `{ frame, layer, filled }`). Without it they draw on the frame and layer selected in the
  window.
- Mistakes throw an `Error` that says what was wrong ("There is no frame 30: the picture has
  27").

The format of the sheets it makes is in [SPRITE_SHEETS.md](SPRITE_SHEETS.md).

## A walking enemy in a dozen lines

```js
const st = window.studio;
const pic = st.open({ kind: 'enemy', w: 32, h: 48, name: 'Stomper' });
const walk = pic.animations.find((a) => a.name === 'walk').frames; // [1, 2, 3, 4]
walk.forEach((f, i) => {
  st.ellipse(11, 0, 20, 9, '#c9a070', { frame: f, layer: 1, filled: true }); // head
  st.rect(10, 10, 21, 30, '#6a8a3a', { frame: f, layer: 1, filled: true }); // body
  const swing = [-4, -1, 4, 1][i];
  st.line(13, 31, 13 + swing, 47, '#3a2a1a', { frame: f, layer: 2 }); // legs
  st.line(18, 31, 18 - swing, 47, '#3a2a1a', { frame: f, layer: 2 });
});
st.copyFrame(walk[1], 0); // idle: standing like the second step
st.setAnimation('walk', walk, { fps: 8 });
const id = await st.save({ useFor: 'enemy_zombie' }); // every zombie now looks like this
```

## Opening and saving

| Call | What it does |
| --- | --- |
| `open({ kind, w, h, name, views, layers })` | A new picture, in the studio window. `kind`: `'sprite'` (an object: `idle`), `'enemy'` (`idle, walk, attack, pain, death`) or `'weapon'` (`idle, fire, reload`). `w`, `h`: 4 to 512 (default 64 × 64; weapons 128 × 96). `views` (enemies): `'one'`, `'three'` (front, side, back) or `'eight'`. `layers`: how many (default 3). Its frames start empty, already grouped into the animations. Returns `info()`. |
| `edit(spriteId)` | Open one of the project's sprites (with its layers if it was drawn in the studio). |
| `openSheet(png, description?, name?)` | Open a sprite sheet: a PNG data URL and its description. |
| `info()` | `{ name, kind, w, h, frames, frame, layer, layers, animations, palette, assetId, saved }`. |
| `select({ frame, layer, animation })` | Choose the frame and layer later calls use (and the window shows). |
| `save({ useFor, name })` | Save it to the project's sprites: a new one, or the one it was opened from. `useFor`: also make it the look of an enemy, weapon or object (`'enemy_zombie'`, `'hand_pistol'`… see `looks()`). Returns the sprite's id. |
| `looks()` | What a sprite can be the look of, and the animations each uses. |
| `exportSheet()` | `{ png, width, height, sheet, json }`: the sheet as a PNG data URL, and its description as an object and as JSON text. |
| `close()` | Close the window. Changes not saved are dropped. |
| `undo()`, `redo()` | Like Ctrl+Z and Ctrl+Y. |

## Drawing

| Call | What it does |
| --- | --- |
| `setPixel(x, y, colour, at?)` | One pixel. |
| `getPixel(x, y, at?)` | A pixel's colour (`''` when see-through). `{ layer: -1 }` gives what you see, every layer together. |
| `pixels(rows, x?, y?, at?)` | Rows of colours with their top left at (x, y); `rows[0]` is the top row. `''` or `null` leaves a pixel as it is. |
| `line(x0, y0, x1, y1, colour, at?)` | A straight line. |
| `rect(x0, y0, x1, y1, colour, { filled, frame, layer })` | A rectangle between two corners. |
| `ellipse(x0, y0, x1, y1, colour, { filled, frame, layer })` | The ellipse in the box between two corners. |
| `fill(x, y, colour, at?)` | Fill the area of one colour touching (x, y). |
| `erase(rect?, at?)` | Clear a rectangle `{ x, y, w, h }`, or the whole layer in that frame. |
| `move(dx, dy, rect?, at?)` | Move a layer's pixels (or a rectangle of them). |
| `mirror(at?)` | Mirror left to right: one layer, or every layer with `{ layer: -1 }`. |
| `palette(colours?)` | The colours kept with the drawing; a list replaces them. |
| `resize(w, h)` | A new size; drawings stay centred and standing on the bottom edge. |
| `rename(name)` | |

## Frames, layers and animations

| Call | What it does |
| --- | --- |
| `addFrame({ after, copyOf, animation })` | A new frame after `after` (default: the selected one), empty or a copy of frame `copyOf`. With `animation`, it is added to that animation too. Returns its number. |
| `copyFrame(from, to)` | Copy every layer of one frame over another. |
| `deleteFrame(n)`, `moveFrame(from, to)` | Animations follow: they keep showing the same pictures. |
| `addLayer(name?, at?)` | Returns its number (on top by default). |
| `setLayer(n, { name, visible, opacity })` | Opacity 0 to 1. |
| `deleteLayer(n)`, `mergeDown(n)` | |
| `setAnimation(name, frames, { fps, loop })` | Make or change an animation. Names the game uses are in [SPRITE_SHEETS.md](SPRITE_SHEETS.md): `idle, walk, attack, pain, death` (enemies; add `-side`, `-back`, `-front-side`, `-back-side` for views; draw side views facing right) and `idle, fire, reload` (weapons). |
| `deleteAnimation(name)` | Its frames stay. |

## Putting a sheet into a project without the studio

`window.sfm` has two calls for this (API version 8):

| Call | What it does |
| --- | --- |
| `sfm.addSheet(name, png, description)` | Add a sprite sheet (PNG data URL + description) to the project's sprites. Returns its id. |
| `sfm.setLook(look, spriteId)` | Use a sprite as the look of an enemy, a weapon in hand or an object; `null` goes back to the built-in look. |

```js
const { png, json } = await window.studio.exportSheet();
const id = await window.sfm.addSheet('Stomper', png, JSON.parse(json));
window.sfm.setLook('enemy_zombie', id);
```
