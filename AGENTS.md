# Notes for coding agents

Simple FPS Maker - Retro is a browser studio for making retro first-person shooters
without code: a map editor, the game, and exports, all in one HTML file. The
owner is not a programmer. Keep reports short, plain and honest.

**Read [CLAUDE.md](CLAUDE.md) first.** The owner's permanent rule there applies to every change: check what else depends on what you change, never knowingly break another feature, fix any regression you cause before finishing, and report only what was actually tested.

## Building a map

Read [docs/MAP_SCRIPTING.md](docs/MAP_SCRIPTING.md). In short:

```sh
npm install
npm run build                          # release/Simple FPS Maker.html
npm run map:example -- "My Map.sfm"    # a worked example: build, check, play-test, save
```

Drive the app through `window.sfm` (the automation API). Don't write project JSON
by hand. Hand the owner a `.sfm` backup file made by `sfm.backupFile()`; they
open it with Open → Import. Put map scripts in `tools/` or `maps/`, not `src/`.
Working for the owner on their map, by file (`npm run sfm -- run <script>`) or live in their open editor: read [docs/AI_GUIDE.md](docs/AI_GUIDE.md).

## Rules

- **Original art only.** Use the built-in textures, sprites and sounds, or make
  pixel art with `sfm.addArt`. No pictures, sounds or models from other games,
  asset sites or asset libraries, and no AI-generated assets.
- Every map should pass `sfm.problems()` with no errors or warnings, and be
  play-tested with `sfm.play` from the start to the exit.
- Don't edit `Simple FPS Maker - Retro.html` at the root by hand. `npm run ship` makes it.

## Changing the code

- TypeScript and React, built with Vite. The source is in `src/`. ARCHITECTURE.md
  explains the modules.
- Before you finish: `npm run typecheck`, `npm test`, `npm run build`, then
  `npx playwright test --workers=1` (it uses installed Chrome).
- Format changed files with
  `npx prettier --single-quote --print-width 160 --write <files>`.
- Never force-push.
