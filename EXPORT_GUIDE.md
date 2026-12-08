# Export guide

How Simple FPS Maker - Retro turns a project into a game players can run, for each system.
Built in 0.6.0 (Phase 10). For the steps a creator follows, see the
[manual](MANUAL.md#15-exporting-your-game).

Everything happens in the browser, with no build tools, servers or accounts. That
includes the Android app (.apk): it is made and signed in the browser too (see E below).

## How an export is put together

**An exported game is the app itself, with the project inside.**

1. When the app starts, it keeps a copy of its own page (`captureAppHtml()` in
   `src/export/game.ts`). The released app is one HTML file, so that copy holds
   all its code and styles. When it runs from the development server, the script and
   styles are fetched and put inline first.
2. The Export window checks the game (`exportProblems()` in `src/project/exporting.ts`,
   plus every map's own checks). Errors stop the export. Warnings are listed but don't.
3. The project is packed as for a backup (`buildPackage()`: `project.json` plus every
   texture, sprite and sound it uses) and placed in the page as base64, in
   `<script type="application/x-sfm-game" id="sfm-game" data-play="…">`. `data-play`
   says what to play: every map, a campaign, an episode or one map.
4. When that page opens, `main.tsx` finds the embedded game (`embeddedGame()`) and
   shows only the player (`src/player/PlayerApp.tsx`): the title screen, story,
   maps, saves and options. The editor isn't shown.

So an exported game plays exactly like **Play it as players will** in the editor. Each
file also holds the whole project, so **Import project** can open any exported game
again as a project (`readAnyProject()`).

The game needs WebGL 2, which every current desktop and phone browser has. Saves (Continue)
and the player's options are kept in the browser's storage (`sfm.save.<project id>`). The
desktop versions give every game its own browser profile, named after the game's id
(`<name>-<6 characters of the project id>`), so games never share saves.

## A. Web page (.html)

One file, everything inside, about 2.5 MB plus the project's own pictures and sounds.
Players double-click it. It works offline in any modern browser, on computers and phones,
and can be put on any website as it is.

## B. Windows (.exe)

`src/export/desktop/windows.ts`. A small launcher program, prebuilt from
`tools/launchers/windows/Launcher.cs` with the C# compiler that comes with Windows
(`node tools/launchers/build.mjs`). The prebuilt program is stored base64 in
`windows-stub.gen.ts`. The export is that launcher with the game HTML and a short
settings block (title, game id, version, full screen, window size) appended. The `.exe`
has the standard Simple FPS Maker - Retro icon; the creator's own icon is used for the Mac,
Linux and Android versions. Putting it in the `.exe` too is on the list for later.

When it runs, the launcher:

- copies the game to `%LOCALAPPDATA%\Simple FPS Maker Games\<game id>\game.html`;
- opens it as an app window (no address bar) in Microsoft Edge, which every
  Windows 10 and 11 has, with its own browser profile next to it so saves are kept
  per game. If Edge is missing it uses Chrome, Brave or Chromium, and failing those
  the default browser.

**Signing:** the program is not signed. Windows SmartScreen says "Windows protected your
PC" the first time, and players choose **More info → Run anyway**. On PCs with Smart App
Control turned on, unsigned programs are blocked completely, so share the web page too.
Removing the warning needs a paid code-signing certificate, which is optional and only
matters for public distribution.

## C. macOS (.zip with an app)

`src/export/desktop/mac.ts`. A zip holding:

- **`<Title>.app`**: an app bundle whose program is a shell script
  (`scripts/mac-launcher.sh`) with the game beside it. It copies the game to
  `~/Library/Application Support/<game id>/` and opens it as an app window in Google
  Chrome, Microsoft Edge, Brave or Chromium (whichever is installed), with its own
  profile. With none of those it opens in Safari.
- **`Make DMG.command`**: makes a `.dmg` disk image from the app on a Mac (`hdiutil`).
- **`READ ME FIRST.txt`**: the first launch, explained.

The zip keeps the Unix file permissions, so the app runs once unzipped. It is not signed
or notarized, which needs a paid Apple Developer account. The first time, players
right-click the app and choose **Open**. On macOS 15 and later they go to System Settings →
Privacy & Security → **Open Anyway**.

## D. Linux (.sh)

`src/export/desktop/linux.ts`. One self-extracting shell script
(`scripts/linux-game.sh`) with the game appended, checked with `cksum` before use.
Running it:

- copies the game to `~/.local/share/simple-fps-maker-games/<game id>/`;
- adds it to the applications menu (`~/.local/share/applications/`) with its icon;
- opens it as an app window in Chromium, Chrome, Brave or Edge, with its own profile,
  or in the default browser (`xdg-open`).

`--extract-only DIR` only writes the game page; `--print-command` shows what it would run.

## E. Android app (.apk)

The Export window's main Android choice: **Android → Make: Android app (.apk)**. It
makes one `.apk` file that installs on Android phones and tablets (Android 7.0 or newer),
signed and ready. Nothing needs to be installed on the computer.

**Installing it on a phone.** Copy the `.apk` to the phone (by USB cable, a cloud drive,
a chat message to yourself, or download it on the phone) and tap it. The first time, the
phone asks you to allow installing apps from that place (for example your file manager
or your browser): tap **Settings**, turn on **Allow from this source**, go back and tap
**Install**. Google Play Protect may say it doesn't know the developer: choose to install
anyway (**More details → Install anyway**). If your computer's browser asks whether to
keep the downloaded `.apk`, choose **Keep**.

**Updates.** An update installs over the old app, keeping the player's saves, when it has:

- the same **app id** (like `com.yourname.yourgame`; the **App id from the title** button
  makes one from the game's title),
- a higher **version number** (a whole number: raise it by one for every update), and
- the same **signing key**. The first APK export makes the key and saves it in the
  project (`settings.export.signingKey`), so every later export of that project uses it.
  The key goes into the project's backups (`.sfm`), but never into exported games. Keep
  a backup of the project: a project without the key (for example one opened again from
  an exported game) makes a new key, and its apps then install only after the old app is
  removed.

**How it works.**

1. **The shell.** `android-shell/` is a tiny Android app: one full-screen WebView
   (`MainActivity.java`, a plain Activity with no extra libraries) that keeps the screen
   on, follows the chosen orientation, turns the Back button into Esc (pause), plays
   sounds without a tap, and keeps its state when the phone rotates. It shows
   `assets/game.html` from the address `https://appassets.androidplatform.net/game.html`
   (served from inside the app, not the internet), so the game runs as a secure page:
   saves, IndexedDB and WebRTC (for multiplayer later) all work.
2. **Built once on GitHub.** `.github/workflows/android-shell.yml` builds the shell on
   GitHub's machines (Java 17, Gradle, the Android SDK they already have) whenever
   `android-shell/` changes. The result is downloaded with
   `gh run download <run id> -n shell-apk -D src/export/apk` and committed as
   `src/export/apk/shell.apk`. The editor carries it inside (Vite inlines it, about 74 KB).
   The shell's manifest holds placeholders (`SHELL_PLACEHOLDERS` in
   `src/export/apk/apk.ts`): the app id `org.simplefpsmaker.placeholder`, version code
   `1234567890`, version name `SFM_VERSION_NAME_PLACEHOLDER`, the app name
   `SFM_APP_LABEL_PLACEHOLDER` and the orientation `sensorLandscape`.
3. **Each export** (`buildApk()` in `src/export/apk/apk.ts`):
   - patches the binary `AndroidManifest.xml` (`axml.ts`): app id, version code and
     name, app name and orientation. New strings go at the end of the string pool, which
     is written again with its sizes and offsets;
   - replaces the icon pictures (`ICON_SIZES`: 48 dp launcher icons and 108 dp adaptive
     icon layers, told apart by size) with the game's icon;
   - puts the game page in `assets/game.html`;
   - drops any old signature files in `META-INF/` and writes the ZIP the way Android
     wants it (`apkzip.ts`, like `zipalign`): uncompressed files start on 4-byte
     boundaries, `resources.arsc` is stored uncompressed;
   - signs it with **APK Signature Scheme v2** (`apksign.ts`): an RSA 2048 key made by
     the browser (WebCrypto), a self-signed certificate written by hand (`der.ts`),
     SHA-256 digests over 1 MB chunks, and the signing block placed before the ZIP's
     file list. It then checks its own signature before saving the file.

**Checked on GitHub.** The same workflow builds a test game with this code from the
committed shell and checks it with Android's own tools: `apksigner verify`, `aapt2 dump
badging` and `zipalign -c`. It also runs the export test (`tests/e2e/export.spec.ts`)
on the built single-file app and checks the real game it exports the same way. Then it
installs both on an Android 14 emulator and opens them: the test page must report that
it runs as a secure page with saves, IndexedDB and WebRTC, and the real game must be on
screen with no errors in its log.

## F. Android Studio project (.zip)

The other Android choice: **Android → Make: Android Studio project (.zip)**, for
building the app yourself (for example for the Google Play Store, which wants an app
bundle signed with your upload key).

`src/export/android.ts`. The export is a zip that **Android Studio** (free) opens and
builds:

- a Gradle project (Android Gradle Plugin 8.5, Gradle 8.7, compile SDK 34, minimum
  Android 7.0 / SDK 24) with the game in `app/src/main/assets/game.html`;
- `MainActivity.java`: a full-screen WebView that loads the game offline, keeps the
  screen on, follows the chosen orientation, and turns the Back button into Esc (pause);
- the icon, and the app's name, id and version;
- `READ ME FIRST.txt`: open, build (Build → Build App Bundle(s) / APK(s) → Build APK(s)),
  install on a phone, and sign for Google Play (Build → Generate Signed App Bundle / APK).

The game uses its own on-screen controls (Phase 9) on phones.

**App id:** like `com.yourname.yourgame`. The Export window checks it. Once a game is on a
store its id can never change. **Version code:** a whole number that must go up by one
for every update.

**Signing:** every APK must be signed. Android Studio makes a debug key for testing. For
Google Play the creator makes an upload key once and keeps it safe; the same key is needed
for every update. (This key is Android Studio's own, not the one the `.apk` export keeps
in the project.)

## Importing games back

`extractGameHtml()` (`src/export/desktop/extract.ts`) finds the game page inside any of
the exports (`.html`, `.exe`, `.sh`, the Mac `.zip`, the Android `.apk` or Android Studio
`.zip`). `packageFromExport()` reads the embedded package out of it. The home screen's
**Import project** and **Bring in…** (maps, episodes, story) both accept all of them.

## Tests

- `src/export/desktop/desktop.test.ts`, `zip-mode.test.ts`: the files each exporter
  writes, and getting the game back out of each.
- `src/export/apk/*.test.ts`: the manifest patcher (reads the real shell, writes it back
  byte for byte, patches and reads again, UTF-8 and UTF-16 string pools), ZIP alignment,
  the v2 signature (the block parses, the signature verifies, the digest matches one
  worked out separately with Node's SHA-256, any change is noticed), and a whole APK.
- `tests/e2e/export.spec.ts`: exports a game with story and a campaign to all five
  systems from the released single-file app, both Android choices included (two APKs
  in a row carry the same certificate, and the key is in neither game). It plays the
  exported web page on its own (title screen, story, the map, no editor), imports every
  file back as a project, and brings a map and its story into another project, then
  undoes it.
- `.github/workflows/android-shell.yml`: builds the shell, and checks an APK made by the
  TypeScript code with `apksigner`, `aapt2` and `zipalign` and on an emulator (see E).
- `tools/launchers/smoke.mjs`: builds a small game for Windows, macOS and Linux and runs
  each launcher for real, with `--extract-only` and `--print-command` (and fake browsers
  and Mac tools), so no window opens. Opening a real window is left to a person.
