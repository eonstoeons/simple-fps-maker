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
of the built single file into `test-results/shots/`. Set `SFM_VIEW=1366x768` to try a
smaller screen.

## Unit tests (`src/project/*.test.ts`)

| File | Covers |
| --- | --- |
| `ops.test.ts` | rooms (walls, overlaps, minimum size, headroom), corridors (cut through walls, L-shapes, heights), stairs (step heights, direction, width), doors made from walls, painting, fill, repainting a room's walls, room selection, raising floors, player start, resizing; edits never change the original map |
| `validate.test.ts` | the step and headroom rule, reachability (stairs yes, high ledges no, dropping down one way), missing start and floor, start in a wall, missing textures, low ceilings, badly placed doors, open edges |
| `normalize.test.ts` | repair of damaged data with a readable list of fixes; a map is added if none survive; files that are not projects are refused |
| `package.test.ts` | `.sfm` ZIP round trip with assets, bare JSON import, damaged and missing files |
| `storage.test.ts` | IndexedDB (via fake-indexeddb): save and load, save keeps a backup, the recovery copy stays apart from the saved project, duplicate with files, rename, delete, missing and damaged projects |

## Browser tests (`tests/e2e/editor.spec.ts`)

These use the real mouse and keyboard on the real app, then check the map data through
`window.sfm`.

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
   reload, all textures decoded, no console errors.
10. The automation API example in ARCHITECTURE.md works exactly as written.

## What is not covered yet

- Browsers other than Chrome (Edge uses the same engine; Firefox and Safari are untested).
- Touch screens and pen input.
- Very large maps (256 × 256) for speed; the editor has been used up to 48 × 48 in tests.
- Everything from Phase 2 onwards (the game, imports, exports).
