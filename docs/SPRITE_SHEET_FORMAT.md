# Sprite sheet format

A sprite sheet export is two files: a PNG picture and a JSON file that says where each frame is.

Code: `src/export/assets/layout.ts` (lays frames out) and `src/export/assets/meta.ts` (writes the JSON).

This is separate from the studio's own `sheet.json` (`{ frameW, frameH, animations }`). That file is unchanged.

## Coordinates and units

- The origin is the top-left corner of the PNG. X goes right. Y goes down.
- All numbers are pixels of the exported PNG. They are already multiplied by `scale`.
- Pixels are straight (non-premultiplied) RGBA, 8 bits per channel.
- Times are milliseconds.

## SFM JSON (`format: "simple-fps-maker/sprite-sheet"`)

| Field | Meaning |
| --- | --- |
| `format` | Always `simple-fps-maker/sprite-sheet`. |
| `version` | Always `1` for now. Readers should refuse other numbers. |
| `generator` | `Simple FPS Maker - Retro <version>`. |
| `name` | Name of the sprite. |
| `kind` | What it is: `sprite`, `enemy`, `weapon`, or text of your choice. |
| `image` | File name of the PNG. |
| `size` | `{ w, h }` of the PNG. |
| `scale` | Whole-number enlargement (1 to 16), nearest neighbour. |
| `frames` | One entry per cell in the sheet, in sheet order. |
| `animations` | The animations. |
| `notes` | List of text notes. May be empty. |

### Frame entry

| Field | Meaning |
| --- | --- |
| `name` | Frame name. The same name can appear twice when an animation repeats a frame. |
| `x`, `y`, `w`, `h` | The picture's rectangle in the PNG. Padding is not included. |
| `trimmed` | `true` if empty borders were cut off. |
| `spriteSourceSize` | `{ x, y, w, h }`. Where the cut picture sat inside the full frame. |
| `sourceSize` | `{ w, h }`. The full frame size before trimming. |
| `durationMs` | How long the frame shows. |
| `pivot` | `{ x, y }`. Anchor point. |

Trimming removes only rows and columns that are fully transparent (alpha 0). Visible pixels are never cut.

To draw a trimmed frame: put its top-left corner at `spriteSourceSize.x`, `spriteSourceSize.y` inside a box of `sourceSize`.

### Pivot

The pivot is measured from the top-left of the full, untrimmed frame. It is not moved by trimming.

The default is bottom centre: `{ x: sourceW / 2, y: sourceH }`. That is where an enemy's feet or a weapon's grip usually goes.

### Animation entry

| Field | Meaning |
| --- | --- |
| `name` | Animation name. |
| `frames` | Frame numbers (indexes into `frames`) in play order. Repeats are allowed. |
| `from`, `to` | Lowest and highest frame number used. |
| `fps` | Frames per second, rounded from the mean frame time. |
| `durationsMs` | One time per entry of `frames`. Use these for exact timing. |
| `loop` | `true` to repeat. |
| `direction` | `forward`, `reverse` or `pingpong`. |
| `tags` | Free text labels. |
| `events` | `{ frame, name }`. `frame` is the position inside this animation's `frames` list, starting at 0. |

Direction applies on top of `frames`. `reverse` plays the list backwards. `pingpong` plays it forward, then back without repeating the end frames.

### Layout options

- `horizontal`, `vertical`: a single row or column.
- `grid`: equal cells, `columns` wide (default: square root of the frame count, rounded up).
- `packed`: shelf packing inside `maxWidth` (default 2048). Tallest frames first, then by name.
- `order: "animations"`: each animation's frames sit side by side in play order, one animation after another. Repeated frames are copied. Frames no animation uses come last.
- `padding`: empty pixels around each frame inside its cell.
- `spacing`: empty pixels between cells.
- `margin`: empty pixels around the whole sheet.
- `trim`, `powerOfTwo`, `background`, `scale` as named.

The frame's `index` is its place in the frame list. For `packed`, that is not its place on the picture. Use `x` and `y`.

The largest sheet is 16384 by 16384 pixels.

## Aseprite-compatible profile

This is a metadata file in the shape of Aseprite's JSON export (`--format json-hash` and `json-array`). Tools that read that JSON can read it.

It is not a native `.aseprite` file. It has no layers, no cels and no palette. `layers` and `slices` are always empty. The `app` field says `Simple FPS Maker - Retro`, not Aseprite.

- `frames` has `frame`, `rotated` (always `false`), `trimmed`, `spriteSourceSize`, `sourceSize` and `duration` (ms).
- Hash variant: `frames` is an object. Keys look like `<name> <index>.png`.
- Array variant: `frames` is a list. Each entry has `filename` with that same text.
- `meta` has `app`, `version`, `image`, `format` (`RGBA8888`), `size`, `scale` (as text), `frameTags`, `layers`, `slices`.
- `frameTags` entries are `{ name, from, to, direction, color }`.

Aseprite tags are a range `from` to `to` of neighbouring frames. So only an animation whose frames are one run in sheet order becomes a tag. Others are skipped, and `asepriteTagWarnings` lists them. To fix this, lay the sheet out with `order: "animations"`.

## Use as a generic atlas

The hash variant works as a plain atlas. Look up a frame by key, read `frame` for the source rectangle, and `sourceSize` and `spriteSourceSize` to put it back in place. Many sprite and atlas loaders read this shape.

## Unity

This is guidance. It has not been tested against a Unity project, and no Unity files are exported.

1. Import the PNG. Set Texture Type to Sprite (2D and UI).
2. Set Sprite Mode to Multiple. Set Filter Mode to Point (no filter) and Compression to None for pixel art.
3. Untrimmed `grid` layout with no padding, spacing or margin: open the Sprite Editor, choose Slice, Type Grid By Cell Size, and enter the frame size (the PNG's frame width and height times `scale`).
4. Any other layout: slice by hand, or write an editor script that reads the JSON and creates one sprite rectangle per frame. Unity's origin is bottom-left, so flip Y: `unityY = sheetHeight - y - h`.
5. Set each sprite's pivot from `pivot`. Unity wants it as a fraction: `pivot.x / sourceW` and `1 - pivot.y / sourceH` (for untrimmed frames).
6. Build an Animation Clip from the frames and use `durationsMs` for the timing.

## Godot

This is guidance. It has not been tested in a Godot project, and no Godot files are exported.

1. Import the PNG. For pixel art, turn Filter off on the import.
2. For each frame, make an `AtlasTexture`. Set its `atlas` to the PNG and its `region` to `Rect2(x, y, w, h)`. Godot's origin is top-left, like this format, so no flip is needed.
3. For a trimmed frame, set the AtlasTexture `margin` to `Rect2(spriteSourceSize.x, spriteSourceSize.y, sourceW - w, sourceH - h)`.
4. Add the AtlasTextures to an `AnimatedSprite2D`'s `SpriteFrames`, one SpriteFrames animation per entry in `animations`. Set speed from `fps` and loop from `loop`. For different frame times, use each frame's relative duration (`durationMs` divided by the shortest).
5. A small script can do steps 2 to 4 from the JSON.
6. Use `pivot` to set the sprite's `offset` (unrotated, centred off): `offset = Vector2(-pivot.x, -pivot.y)`.
