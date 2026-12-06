# Testing

```
npm run typecheck   # TypeScript, no output means no errors
npm test            # unit tests (Vitest), about 1 second
npm run build       # needed before the browser tests: they use the built app
npm run test:e2e    # browser tests (Playwright driving the installed Google Chrome)
npm run test:all    # everything above, in order
```

Browser tests run one at a time (`workers: 1`) in headless Chrome. Each test starts with an
empty browser profile, so saved projects from one test never leak into another.
Playwright starts `vite preview` on port 5191 itself.

To look at the app rather than test it: `node tools/shots.mjs` takes a screenshot tour
of the built single file into `test-results/shots/`, including a two-floor map and the
game. Set `SFM_VIEW=1366x768` to try a smaller screen. The game and phone tests also save
screenshots, into `test-results/play-shots/` and `test-results/mobile-shots/`.

## Unit tests (`src/project/*.test.ts`)

| File | Covers |
| --- | --- |
| `space.test.ts` | the space model: boxes on separate floors, overlapping boxes merging (stairs into the next floor), openings, sky capped by floors and walls above, roof spans, pits, solid empty columns |
| `ops.test.ts` | rooms (walls, overlaps, minimum size, headroom), corridors (cut through walls, L-shapes, heights), stairs (step heights, direction, width), doors made from walls, painting, fill, repainting a room's walls, room selection, raising floors, player start, resizing; edits never change the original map |
| `validate.test.ts` | the step and headroom rule, reachability (stairs yes, high ledges no, dropping down one way), missing start and floor, start in a wall, missing textures, low ceilings, badly placed doors, open edges; every template is problem-free; two-storey cases (upstairs unreachable without stairs, stairs join the floors, a hole with nothing below); a 64-floor tower walkable from bottom to top |
| `normalize.test.ts` | repair of damaged data with a readable list of fixes; a map is added if none survive; files that are not projects are refused; version 1 projects open as single-floor maps; packed floors are under a tenth of the plain size; floors sorted and the size limit enforced |
| `package.test.ts` | `.sfm` ZIP round trip with assets, bare JSON import, damaged and missing files |
| `storage.test.ts` | IndexedDB (via fake-indexeddb): save and load, save keeps a backup, the recovery copy stays apart from the saved project, duplicate with files, rename, delete, missing and damaged projects |

## Browser tests (`tests/e2e/`)

These use the real mouse, keyboard and touch on the real app, then check the map data and
the game through `window.sfm`.

### `editor.spec.ts`

1. Build a level with the mouse: two rooms, player start (Problems shows the second room
   is unreachable), a corridor (problem goes away), stairs, a door, undo/redo by keyboard,
   save, reload, everything still there. No errors in the console.
2. Painting: a wall stroke is one undo step; fill; eraser with a 3×3 brush.
3. Double-click selects a room; change its floor height in the properties panel;
   right-click menu lowers one cell.
4. Drag a texture from the library onto a room to repaint all its walls.
5. Maps: add from a template, rename, delete, undo brings the map back.
6. Crash safety: unsaved changes survive a page reload and are offered back; after saving
   they are not offered again.
7. Backup: download a `.sfm` file, import it back as a copy, open it, data intact.
8. A damaged import file is refused with a clear message.
9. The single-file build works opened straight from disk (`file://`): create, save,
   reload, all textures decoded, Play draws the map, no console errors.
10. The automation API example in ARCHITECTURE.md works exactly as written.

### `play.spec.ts` (the game)

1. Courtyard House: walk up the stairs to Floor 2 (the HUD says so) and back down; the
   closed door stops the player, E opens it, the player walks through; rain falls in the
   courtyard; the balcony view; rain switched off in the pause menu; each visual style
   draws a full picture; back to the editor. No console errors.
2. A map without a player start does not play; the reason is shown.
3. A sprite placed on the upper floor appears in the picture.
4. Phone (touch): the on-screen stick moves the player; the pause button opens the menu.
5. A 64-floor tower built through `window.sfm`: no problems; the player climbs the first
   and the last flight; the time per frame with all floors loaded is printed and must be
   under 100 ms (about 4 ms in headless Chrome).

### `mobile.spec.ts` (editing on a phone, 390×844 with touch)

1. The compact layout: nothing wider than the screen, the map fitted to it, Play visible;
   the library slides over the map and closes after a texture is picked; a room drawn
   with one finger; a two-finger pinch zooms without painting or adding an undo step;
   holding a finger opens the menu; the properties sheet and its rain switch; the
   problems tab.
2. The start screen and the New Project dialog fit a phone screen.

Touch input is sent through Chrome's DevTools protocol (`Input.dispatchTouchEvent`), so
the page receives real touch pointer events, as on a phone.

## What is not covered yet

- Browsers other than Chrome (Edge uses the same engine; Firefox and Safari are untested).
- Real phones and tablets (only Chrome's phone emulation so far), and pen input.
- Very large maps (256 × 256 on many floors) for speed; tests use up to 48 × 48 maps and
  a 64-floor 16 × 16 tower.
- Sound (the rain sound plays, but nothing checks what it sounds like).
- Imports, gameplay, story tools, AI editing, campaigns and exports (later phases).
