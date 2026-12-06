// Smoke test for the desktop exports, using the same TypeScript the editor runs.
//
//   node tools/launchers/smoke.mjs [--out DIR]
//
// Builds a tiny test game as Windows .exe, macOS .zip and Linux .sh, then:
// - Windows (on Windows): runs the .exe with --extract-only and --print-command.
// - Linux script: runs it with dash and bash (Git for Windows has both, a Linux
//   machine has them too) against a throwaway HOME, with fake browsers on PATH
//   that only log their arguments. No window is ever opened.
// - macOS: unpacks the .zip, syntax-checks the scripts and runs the launcher and
//   "Make DMG.command" with fake `open`, `uname`, `ditto` and `hdiutil`.
// Opening a real window is left to a person: run the built .exe without
// switches. An Edge app window titled "SFM Smoke Test" should open, with its
// profile in %LOCALAPPDATA%\Simple FPS Maker Games\sfm-smoke-test\profile.

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outArg = process.argv.indexOf('--out');
const out = resolve(outArg > 0 ? process.argv[outArg + 1] : join(tmpdir(), 'sfm-desktop-smoke'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const load = async (file) => (await runnerImport(join(root, file), { configFile: false, root, logLevel: 'error' })).module;
const desktop = await load('src/export/desktop/index.ts');
const { readZip } = await load('src/project/zip.ts');

let failures = 0;
function check(ok, what, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${!ok && detail ? `\n      ${String(detail).replace(/\n/g, '\n      ')}` : ''}`);
  if (!ok) failures++;
}
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const slash = (p) => p.replace(/\\/g, '/');
// A path as the shell sees it: Git for Windows (MSYS) turns C:/x into /c/x.
const sp = (p) => (process.platform === 'win32' ? slash(p).replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`) : p);

const page = (n) =>
  `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>SFM Smoke Test</title></head>\n<body style="background:#222;color:#fb3;font:24px sans-serif">\n<h1>SFM Smoke Test ${n} ✓</h1><p id="c"></p>\n<script>const k='sfm-smoke';localStorage[k]=(+localStorage[k]||0)+1;c.textContent='Opened '+localStorage[k]+' time(s).'</script>\n</body></html>\n`;
const html = new TextEncoder().encode(page(1));
const opts = { title: 'Smoke Test', gameId: 'sfm-smoke-test', version: '1.0', fullscreen: false, width: 960, height: 600 };

const exe = await desktop.buildWindowsExe(html, opts);
const macZip = await desktop.buildMacZip(html, opts);
const sh = await desktop.buildLinuxSh(html, opts);
const files = { exe: join(out, 'Smoke Test.exe'), zip: join(out, 'Smoke Test (macOS).zip'), sh: join(out, 'Smoke Test.sh') };
writeFileSync(files.exe, exe);
writeFileSync(files.zip, macZip);
writeFileSync(files.sh, sh);
console.log(`built     ${files.exe} (${exe.length} bytes)\n          ${files.zip} (${macZip.length} bytes)\n          ${files.sh} (${sh.length} bytes)`);
for (const f of Object.values(files))
  check(same((await desktop.extractGameHtml(readFileSync(f))) ?? [], html), `extractGameHtml reads back ${f.split(/[\\/]/).pop()}`);

// ---- Windows ----------------------------------------------------------------

// Smart App Control (Windows 11) can refuse to start an unsigned .exe it has no
// reputation for. Its verdict depends on the file's bytes: most exports run, a
// few are blocked. That is reported, not hidden.
function runExe(file, args) {
  const r = spawnSync(file, args, { encoding: 'utf8', timeout: 120_000 });
  if (r.error) {
    console.log(`BLOCKED   Windows refused to start ${file.split(/[\\/]/).pop()} (${r.error.code ?? r.error.message}), probably Smart App Control`);
    return { blocked: true, status: null, stdout: '', stderr: String(r.error.message) };
  }
  return r;
}

if (process.platform === 'win32') {
  const t0 = Date.now();
  const dir = join(out, 'win-extract');
  const r = runExe(files.exe, ['--extract-only', dir]);
  const firstRunMs = Date.now() - t0;
  check(r.status === 0 && r.stdout.trim() === join(dir, 'game.html'), `exe --extract-only prints the path (first run ${firstRunMs} ms)`, r.stdout + r.stderr);
  check(existsSync(join(dir, 'game.html')) && same(readFileSync(join(dir, 'game.html')), html), 'exe --extract-only writes the exact game');
  const p = runExe(files.exe, ['--print-command']);
  const cmd = p.stdout.trim();
  console.log(`          command: ${cmd}`);
  check(p.status === 0 && /(msedge|chrome)\.exe"? /i.test(cmd), 'exe --print-command finds Edge (or Chrome)', cmd + p.stderr);
  check(cmd.includes('--app=file:///') && cmd.includes('/Simple%20FPS%20Maker%20Games/sfm-smoke-test/game.html'), 'exe opens game.html in app mode');
  check(cmd.includes('--user-data-dir=') && cmd.includes('Simple FPS Maker Games\\sfm-smoke-test\\profile'), 'exe uses its own browser profile');
  check(
    [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=msImplicitSignin',
      '--disable-sync',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=960,600',
    ].every((f) => cmd.includes(f)) && !cmd.includes('--start-fullscreen'),
    'exe passes the browser flags',
  );
  const fsExe = join(out, 'Fullscreen.exe');
  writeFileSync(fsExe, await desktop.buildWindowsExe(html, { ...opts, fullscreen: true }));
  const f = runExe(fsExe, ['--print-command']);
  if (!f.blocked) check(f.stdout.includes('--start-fullscreen'), 'exe adds --start-fullscreen when asked');
  // A cut-short download. If Windows blocks one cut, try another length.
  for (const cut of [5, 6, 7, 9, 13]) {
    const bad = join(out, `Broken-${cut}.exe`);
    writeFileSync(bad, exe.subarray(0, exe.length - cut));
    const b = runExe(bad, ['--print-command']);
    if (b.blocked) continue;
    check(b.status === 1 && /no game attached|damaged/i.test(b.stderr), `a cut-short exe reports a clear error (${b.stderr.trim()})`, b.stderr);
    break;
  }
}

// ---- POSIX shells ---------------------------------------------------------------

const gitUsrBin = ['C:/Program Files/Git/usr/bin', 'C:/Program Files (x86)/Git/usr/bin'].find((d) => existsSync(join(d, 'dash.exe')));
const shellDir = process.platform === 'win32' ? gitUsrBin : '/usr/bin';
const shells = shellDir ? ['dash', 'bash'].map((s) => join(shellDir, process.platform === 'win32' ? `${s}.exe` : s)).filter((s) => existsSync(s)) : [];
if (!shells.length) check(false, 'a POSIX shell (dash or bash) to test the Linux and macOS scripts');

function fake(dir, name, body) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}
function run(shell, args, { home, bins = [], cwd = out } = {}) {
  const env = { ...process.env, HOME: slash(home ?? out) };
  delete env.XDG_DATA_HOME;
  // Only the fake programs and the basic tools: no real browser can be found.
  env.PATH = process.platform === 'win32' ? [...bins, gitUsrBin].map((p) => p.replace(/\//g, '\\')).join(';') : [...bins, '/usr/bin', '/bin'].join(':');
  return spawnSync(shell, args.map(slash), { encoding: 'utf8', env, cwd, timeout: 60_000 });
}
async function waitFor(file, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (existsSync(file)) return true;
  return false;
}

// Syntax of every script, as written and as exported.
const shHeader = Buffer.from(sh.subarray(0, Buffer.from(sh).indexOf('\n__SFM_ICON_BEGIN__\n') + 1));
writeFileSync(join(out, 'linux-header.sh'), shHeader);
const zipFiles = await readZip(macZip);
const macDir = join(out, 'mac');
for (const [name, data] of zipFiles) {
  mkdirSync(dirname(join(macDir, name)), { recursive: true });
  writeFileSync(join(macDir, name), data);
}
const macLauncher = join(macDir, 'Smoke Test.app/Contents/MacOS/Smoke-Test');
const makeDmg = join(macDir, 'Make DMG.command');
const scriptsDir = join(root, 'src/export/desktop/scripts');
for (const shell of shells) {
  for (const f of [
    join(out, 'linux-header.sh'),
    macLauncher,
    makeDmg,
    ...['linux-game.sh', 'mac-launcher.sh', 'mac-make-dmg.sh'].map((s) => join(scriptsDir, s)),
  ]) {
    const r = run(shell, ['-n', f]);
    check(r.status === 0, `${shell.split(/[\\/]/).pop()} -n ${f.split(/[\\/]/).pop()}`, r.stderr);
  }
}

// ---- Linux .sh ------------------------------------------------------------------

for (const shell of shells) {
  const name = shell.split(/[\\/]/).pop().replace('.exe', '');
  const home = join(out, `home-linux-${name}`);
  const bin = join(out, `bin-chrome-${name}`);
  const log = join(home, 'browser.log');
  mkdirSync(home, { recursive: true });
  fake(bin, 'google-chrome', `for a in "$@"; do printf '%s\\n' "$a"; done > "$HOME/browser.log"`);

  let r = run(shell, [files.sh, '--extract-only', join(out, `sh-extract-${name}`)], { home });
  const extracted = join(out, `sh-extract-${name}`, 'game.html');
  check(r.status === 0 && slash(r.stdout.trim()).endsWith('/game.html'), `[${name}] .sh --extract-only prints the path`, r.stdout + r.stderr);
  check(existsSync(extracted) && same(readFileSync(extracted), html), `[${name}] .sh --extract-only writes the exact game`);

  r = run(shell, [files.sh, '--print-command'], { home, bins: [bin] });
  console.log(`          command: ${r.stdout.trim()}`);
  check(
    r.status === 0 && r.stdout.includes("google-chrome' '--app=file://") && r.stdout.includes('/.local/share/simple-fps-maker-games/sfm-smoke-test/game.html'),
    `[${name}] .sh --print-command picks the browser`,
    r.stdout + r.stderr,
  );
  check(!existsSync(join(home, '.local')), `[${name}] --print-command writes nothing`);

  r = run(shell, [files.sh], { home, bins: [bin] });
  const gameDir = join(home, '.local/share/simple-fps-maker-games/sfm-smoke-test');
  check(r.status === 0, `[${name}] .sh installs and opens`, r.stdout + r.stderr);
  check(same(readFileSync(join(gameDir, 'game.html')), html), `[${name}] game.html is installed`);
  const launch = readFileSync(join(gameDir, 'launch.sh'), 'utf8');
  check(
    launch.includes('\nSFM_INSTALLED=1\n') && launch.endsWith('\nexit 0\n') && !launch.includes('\n__SFM_ICON_BEGIN__\n') && launch.length < 20000,
    `[${name}] launch.sh is the script without the data`,
  );
  const icon = readFileSync(join(gameDir, 'icon.png'));
  check(icon.subarray(1, 4).toString() === 'PNG' && icon.readUInt32BE(16) === 256, `[${name}] icon.png is unpacked`);
  const desktopFile = readFileSync(join(home, '.local/share/applications/simple-fps-maker-sfm-smoke-test.desktop'), 'utf8');
  check(
    desktopFile.startsWith('[Desktop Entry]\nType=Application\nName=Smoke Test\n') &&
      desktopFile.includes(`Exec=sh "${sp(gameDir)}/launch.sh"`) &&
      desktopFile.includes(`Icon=${sp(gameDir)}/icon.png`),
    `[${name}] the .desktop menu entry is written`,
    desktopFile,
  );
  check(await waitFor(log), `[${name}] the browser is started`);
  const args = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  check(
    args[0]?.startsWith('--app=file://') &&
      args[0].endsWith('/.local/share/simple-fps-maker-games/sfm-smoke-test/game.html') &&
      args.includes(`--user-data-dir=${sp(gameDir)}/profile`) &&
      args.includes('--window-size=960,600') &&
      args.includes('--disable-features=msImplicitSignin') &&
      args.includes('--disable-sync') &&
      args.includes('--autoplay-policy=no-user-gesture-required'),
    `[${name}] with the right arguments`,
    args.join('\n'),
  );

  // Second run: unchanged game is not rewritten.
  const before = statSync(join(gameDir, 'game.html')).mtimeMs;
  rmSync(log, { force: true });
  await new Promise((res) => setTimeout(res, 1100));
  r = run(shell, [files.sh], { home, bins: [bin] });
  check(r.status === 0 && statSync(join(gameDir, 'game.html')).mtimeMs === before, `[${name}] a second run leaves game.html alone`, r.stderr);
  await waitFor(log);

  // A new version replaces it.
  const html2 = new TextEncoder().encode(page(2));
  const sh2 = join(out, `Smoke Test v2 ${name}.sh`);
  writeFileSync(sh2, await desktop.buildLinuxSh(html2, opts));
  r = run(shell, [sh2], { home, bins: [bin] });
  check(r.status === 0 && same(readFileSync(join(gameDir, 'game.html')), html2), `[${name}] a new version updates game.html`, r.stderr);
  await waitFor(log);

  // The installed launcher on its own.
  rmSync(log, { force: true });
  r = run(shell, [join(gameDir, 'launch.sh')], { home, bins: [bin] });
  check(r.status === 0 && (await waitFor(log)), `[${name}] launch.sh opens the installed game`, r.stderr);

  // A damaged download.
  const broken = join(out, `Broken ${name}.sh`);
  writeFileSync(broken, sh.subarray(0, sh.length - 7));
  r = run(shell, [broken], { home: join(out, `home-broken-${name}`), bins: [bin] });
  check(r.status === 1 && /damaged or incomplete/.test(r.stderr), `[${name}] a cut-short .sh reports a clear error`, r.stderr);

  // No browser at all, then only xdg-open, then a Flatpak Chromium.
  const homeX = join(out, `home-nobrowser-${name}`);
  mkdirSync(homeX, { recursive: true });
  r = run(shell, [files.sh, '--print-command'], { home: homeX });
  check(r.status === 1 && /No web browser was found/.test(r.stderr), `[${name}] no browser: clear error`, r.stdout + r.stderr);
  const xbin = join(out, `bin-xdg-${name}`);
  fake(xbin, 'xdg-open', 'echo "$1" > "$HOME/browser.log"');
  r = run(shell, [files.sh, '--print-command'], { home: homeX, bins: [xbin] });
  check(r.status === 0 && r.stdout.startsWith("'xdg-open' '"), `[${name}] falls back to xdg-open`, r.stdout + r.stderr);
  const fbin = join(out, `bin-flatpak-${name}`);
  fake(
    fbin,
    'flatpak',
    `case "$1" in info) [ "$2" = org.chromium.Chromium ] ;; run) shift; for a in "$@"; do printf '%s\\n' "$a"; done > "$HOME/browser.log" ;; esac`,
  );
  const homeF = join(out, `home-flatpak-${name}`);
  r = run(shell, [files.sh], { home: homeF, bins: [fbin] });
  const flatDir = join(homeF, '.var/app/org.chromium.Chromium/data/simple-fps-maker-games/sfm-smoke-test');
  check(r.status === 0 && (await waitFor(join(homeF, 'browser.log'))), `[${name}] Flatpak Chromium is used when it is the only browser`, r.stderr);
  const fargs = existsSync(join(homeF, 'browser.log')) ? readFileSync(join(homeF, 'browser.log'), 'utf8') : '';
  check(
    fargs.startsWith('org.chromium.Chromium\n--app=file://') &&
      fargs.includes(`--user-data-dir=${sp(flatDir)}/profile`) &&
      same(readFileSync(join(flatDir, 'game.html')), html),
    `[${name}] ...with the game copied where the sandbox can read it`,
    fargs,
  );
}

// ---- macOS .app -----------------------------------------------------------------

for (const shell of shells) {
  const name = shell.split(/[\\/]/).pop().replace('.exe', '');
  const home = join(out, `home-mac-${name}`);
  mkdirSync(home, { recursive: true });
  const supportDir = join(home, 'Library/Application Support/sfm-smoke-test');

  let r = run(shell, [macLauncher, '--print-command'], { home });
  check(
    r.status === 0 && r.stdout.trim() === `'open' '-a' 'Safari' '${sp(supportDir)}/game.html'`,
    `[${name}] mac launcher falls back to Safari`,
    r.stdout + r.stderr,
  );

  mkdirSync(join(home, 'Applications/Google Chrome.app'), { recursive: true });
  r = run(shell, [macLauncher, '--print-command'], { home });
  console.log(`          command: ${r.stdout.trim()}`);
  check(
    r.status === 0 &&
      r.stdout.startsWith(`'open' '-na' '${sp(home)}/Applications/Google Chrome.app' '--args' '--app=file://`) &&
      r.stdout.includes('/Library/Application%20Support/sfm-smoke-test/game.html') &&
      r.stdout.includes(`'--user-data-dir=${sp(supportDir)}/profile'`) &&
      r.stdout.includes("'--window-size=960,600'") &&
      r.stdout.includes("'--disable-features=msImplicitSignin' '--disable-sync'"),
    `[${name}] mac launcher opens Chrome in app mode`,
    r.stdout + r.stderr,
  );

  const bin = join(out, `bin-mac-${name}`);
  fake(bin, 'open', `for a in "$@"; do printf '%s\\n' "$a"; done > "$HOME/open.log"`);
  r = run(shell, [macLauncher], { home, bins: [bin] });
  check(r.status === 0 && same(readFileSync(join(supportDir, 'game.html')), html), `[${name}] mac launcher copies the game to Application Support`, r.stderr);
  const openArgs = existsSync(join(home, 'open.log')) ? readFileSync(join(home, 'open.log'), 'utf8').split('\n') : [];
  check(openArgs[0] === '-na' && openArgs[2] === '--args', `[${name}] mac launcher runs open -na ... --args ...`, openArgs.join('\n'));

  const dmgBin = join(out, `bin-dmg-${name}`);
  fake(dmgBin, 'uname', 'echo Darwin');
  fake(dmgBin, 'ditto', 'cp -R "$1" "$2"');
  fake(dmgBin, 'ln', 'mkdir -p "$3"'); // stands in for ln -s /Applications
  fake(dmgBin, 'hdiutil', `for a in "$@"; do printf '%s\\n' "$a"; done > "$HOME/hdiutil.log"; ls "$5" >> "$HOME/hdiutil.log"`);
  r = run(shell, [makeDmg], { home, bins: [dmgBin] });
  const hd = existsSync(join(home, 'hdiutil.log')) ? readFileSync(join(home, 'hdiutil.log'), 'utf8').trim().split('\n') : [];
  check(
    r.status === 0 &&
      hd.slice(0, 3).join(' ') === 'create -volname Smoke Test' &&
      hd.slice(5, 9).join(' ') === '-ov -format UDZO Smoke Test 1.0.dmg' &&
      hd.includes('Smoke Test.app') &&
      hd.includes('Applications'),
    `[${name}] Make DMG.command runs hdiutil create on a folder with the app and Applications`,
    r.stdout + r.stderr + hd.join('\n'),
  );
  r = run(shell, [makeDmg], { home });
  check(r.status === 1 && /only macOS has/.test(r.stdout), `[${name}] Make DMG.command explains it needs a Mac`, r.stdout);
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
