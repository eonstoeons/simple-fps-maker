# Export guide

Exporting a finished game is Phase 10 of the current plan. Nothing in this file is built yet. It records the
plan and the build requirements, so they are settled before the work starts. The
**Export** button in the editor is greyed out until then, with a tooltip saying so.

The owner's instruction: build and test the **HTML exporter first**, then set up the
desktop packaging pipeline.

## How an export is put together

The game runtime (`src/runtime/`) is built on its own, without the editor. It already
runs inside the editor as the playtest.
An export is:

1. the runtime bundle (JavaScript, no React, no editor code);
2. the project data (`project.json`) after validation; an export with errors is refused
   with the list of problems;
3. every texture, sprite and sound the project uses, and nothing it doesn't use.

The exporter checks its own output before calling it a success: the file exists, it
loads, and the game reaches its first frame (automated in tests with headless Chrome).

## A. Standalone HTML (first target)

One `.html` file with everything embedded (images and sounds as data URLs, the project
as JSON). It runs by double-clicking it, offline, in any current browser. It doesn't need
the editor or a server.

Fallback for very large games: a ZIP containing `index.html` plus an `assets/` folder,
offered only when the single file would be very large (the limit will be set by testing
in Phase 10). Single-file HTML stays the main target. The game needs WebGL 2, which every
current desktop and phone browser has.

The editor app itself already ships this way (`release/Simple FPS Maker.html`, made by
`tools/single-file.mjs`), so the method is proven.

## B. Windows (.exe)

- Electron + electron-builder wrap the same runtime bundle in a desktop window.
- Formats: portable `.exe` (one file, no install) and an NSIS installer.
- Build machine: Windows (this PC works). Electron and electron-builder are installed
  with npm; nothing else is required.
- Without a code-signing certificate, Windows SmartScreen shows a warning on first launch
  ("Windows protected your PC" → More info → Run anyway). Removing the warning needs a
  paid code-signing certificate (OV or EV). That is optional and only matters for public distribution.

## C. macOS (.dmg)

- Same Electron packaging, DMG output.
- **Needs a Mac** (or a hosted macOS build machine, e.g. GitHub Actions `macos-latest`).
  A DMG cannot be built and signed reliably on Windows.
- Public distribution needs an Apple Developer account (paid yearly), signing with a
  "Developer ID Application" certificate, and **notarization** (Apple's automated malware
  scan, done with `notarytool`). Without them, macOS blocks the app by default and users
  must right-click → Open.
- Both Apple Silicon (arm64) and Intel (x64) builds, or one universal build.

## D. Linux (AppImage)

- Same Electron packaging, AppImage output (one file, runs on most distributions).
- Build on Linux, or on Windows inside WSL2 or Docker. Signing is not required.

## How the editor will drive desktop builds

A web page cannot run a compiler. Two ways around that, both planned:

1. **Packaging companion** (local): a small command-line tool in this repository
   (`npm run package-game -- <exported game folder> --win`) that runs electron-builder on
   the machine. It is used for Windows on this PC, and for macOS/Linux on those machines.
2. **Build pipeline** (remote, optional): the same script run by a CI service with
   Windows, macOS and Linux machines, producing all three from one export. This needs a
   code-hosting account and is only set up if the owner wants it.

In both cases the editor's Export screen produces the HTML game first; the desktop
formats are made from that, so every target runs the same game code.

## E. Android (.apk)

Added by spec v3.

- The exported HTML game goes inside a native Android app made with **Capacitor**
  (an Android WebView with the game's files bundled in the app, so it works offline).
  The touch controls already in the game are what the player uses.
- Build machine: this PC can do it. It needs the **Android SDK** (command-line tools
  are enough; Android Studio is optional) and a **Java JDK 17 or newer**. Gradle,
  run by Capacitor, produces the APK.
- **Signing:** every APK must be signed. A signing key (keystore file and password) is
  made once and kept safe by the owner. The same key is needed for every update of the
  same game; if it is lost, the game cannot be updated on Google Play.
- Installing on a phone for testing: copy the APK to the phone and allow "install unknown
  apps" for the file manager, or use `adb install` over USB.
- Google Play needs an Android App Bundle (`.aab`) instead of an APK, and a Google Play
  developer account (one-time fee). The same build makes both.
