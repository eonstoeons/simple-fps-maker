/**
 * Run a map script against Simple FPS Maker - Retro without opening a window, and save
 * the result as a .sfm file the owner opens with Open → Import.
 *
 *   npm run sfm -- run <script.js> [--in game.sfm] [--out game.sfm] [--check] [--play]
 *   npm run sfm -- help [name]          (the sfm reference, e.g. help createRoom)
 *
 * The script is a module whose default export gets window.sfm:
 *
 *   export default async (sfm) => {
 *     sfm.createRoom(2, 2, 10, 8);
 *     sfm.placePlayerStart(4, 5, 0);
 *   };
 *
 * It runs inside ONE sfm.batch, so everything it builds is one undo step for
 * the owner (and nothing is kept if it throws). It runs in the page, so it can
 * use sfm and plain JavaScript but cannot import files or use Node.
 *
 * Options:
 *   --in <file.sfm>    start from this map (otherwise a new project with an empty map)
 *   --out <file.sfm>   where to save (default: the script's name with .sfm, in this folder)
 *   --check            fail (exit code 1) when the map checker finds errors or warnings
 *   --play             a short play-test: start, walk, health, enemies, can it be finished
 *   --name <text>      the new project's name (default: the script's name)
 *   --label <text>     the undo step's name (default: "AI: <script name>")
 *   --app <file.html>  the app to use (default: release/Simple FPS Maker.html, or SFM_APP)
 *   --no-save          run and report, but write no file
 *
 * Exit code 0 when the script ran (and, with --check, the map has no errors or
 * warnings); 1 otherwise.
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `Usage:
  npm run sfm -- run <script.js> [--in game.sfm] [--out game.sfm] [--check] [--play]
                     [--name text] [--label text] [--app app.html] [--no-save]
  npm run sfm -- help [name]`;

function parse(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) args._.push(a);
    else if (['--check', '--play', '--no-save', '--help'].includes(a)) args[a.slice(2)] = true;
    else if (['--in', '--out', '--app', '--label', '--name'].includes(a)) {
      if (i + 1 >= argv.length) fail(`${a} needs a value.`);
      args[a.slice(2)] = argv[++i];
    } else fail(`Unknown option ${a}.`);
  }
  return args;
}

function fail(message) {
  console.error(`sfm: ${message}\n\n${USAGE}`);
  process.exit(1);
}

/** A file to read or write must not be a folder (Node would only say EISDIR). */
function notAFolder(path, what) {
  if (existsSync(path) && statSync(path).isDirectory()) fail(`${path} is a folder, not ${what}. Give the file itself.`);
}

const args = parse(process.argv.slice(2));
const [command, target] = args._;
if (args.help || !command) {
  // Asked for (--help): that is an answer, not a mistake. Nothing asked: say how, and fail.
  console.log(USAGE);
  process.exit(args.help ? 0 : 1);
}
if (command !== 'run' && command !== 'help') fail(`Unknown command "${command}".`);
if (command === 'run' && !target) fail('Give the script to run, e.g. npm run sfm -- run tools/examples/two-rooms.js');

const app = resolve(args.app ?? process.env.SFM_APP ?? 'release/Simple FPS Maker.html');
if (!existsSync(app)) fail(`No app at ${app}. Run "npm run build" first, or give the app's .html file with --app (or SFM_APP).`);
notAFolder(app, "the app's .html file");

async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch {
    return chromium.launch(); // Playwright's own Chromium: npx playwright install chromium
  }
}

const browser = await launch();
let code = 1;
try {
  code = await main(await browser.newPage({ viewport: { width: 1400, height: 900 } }));
} catch (e) {
  console.error(`sfm: ${e?.message ?? e}`);
} finally {
  await browser.close();
}
process.exit(code);

async function main(page) {
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(pathToFileURL(app).href);
  await page.waitForFunction(() => window.sfm && document.querySelector('[data-testid="home"]'), null, { timeout: 30_000 });

  if (command === 'help') {
    // A name that is not a call gets the plain reason (with "did you mean"), not the page's stack.
    const said = await page.evaluate((name) => {
      try {
        return { text: window.sfm.help(name) };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    }, target);
    if (said.error !== undefined) {
      console.error(`sfm: ${said.error}`);
      return 1;
    }
    console.log(said.text);
    return 0;
  }

  const script = resolve(target);
  if (!existsSync(script)) fail(`No script at ${script}.`);
  notAFolder(script, 'a script (.js)');
  const stem = basename(script, extname(script));
  const label = args.label ?? `AI: ${stem}`;
  const out = resolve(args.out ?? `${stem}.sfm`);
  notAFolder(out, 'a file to save the map in (.sfm)');

  // 1. The project: the one given, or a new one with an empty map.
  if (args.in) {
    const file = resolve(args.in);
    if (!existsSync(file)) fail(`No map at ${file}.`);
    notAFolder(file, 'a map (.sfm)');
    const opened = await page.evaluate(async (b64) => {
      const id = await window.sfm.importBackup(b64);
      return { id, why: window.sfm.lastError() };
    }, readFileSync(file).toString('base64'));
    if (!opened.id) {
      console.error(`sfm: could not open ${file}: ${opened.why?.message ?? 'unknown reason'}`);
      return 1;
    }
    console.log(`Opened ${basename(file)}`);
  } else {
    await page.evaluate((name) => window.sfm.newProject(name, 'empty'), args.name ?? stem);
    console.log(`New project "${args.name ?? stem}" (an empty map)`);
  }

  // 2. The script, inside one batch. Its console.log lines are shown here.
  const logs = (m) => {
    if (['log', 'info', 'warning', 'error'].includes(m.type())) console.log(`  [script] ${m.text()}`);
  };
  page.on('console', logs);
  const ran = await page.evaluate(
    async ({ code, label }) => {
      const sfm = window.sfm;
      let fn;
      try {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        fn = (await import(/* @vite-ignore */ url)).default;
        URL.revokeObjectURL(url);
      } catch (e) {
        return { ok: false, error: `The script could not be loaded: ${e.message}` };
      }
      if (typeof fn !== 'function') return { ok: false, error: 'The script needs a default export: export default async (sfm) => { … }' };
      try {
        const result = await sfm.batch(label, (s) => fn(s));
        let shown = result;
        try {
          shown = result === undefined ? undefined : JSON.parse(JSON.stringify(result));
        } catch {
          shown = String(result);
        }
        return { ok: true, result: shown, change: sfm.changes().at(-1) ?? null };
      } catch (e) {
        return { ok: false, error: e?.message ?? String(e), why: sfm.lastError(), change: sfm.changes().at(-1) ?? null };
      }
    },
    { code: readFileSync(script, 'utf8'), label },
  );
  page.off('console', logs);
  if (!ran.ok) {
    console.error(`\nThe script failed: ${ran.error}`);
    if (ran.why?.hint) console.error(`  hint: ${ran.why.hint}`);
    console.error('Nothing it did was kept, and no file was written.');
    return 1;
  }
  console.log(`\nRan ${basename(script)} as one undo step, "${label}".`);
  if (ran.result !== undefined) console.log(`It returned: ${JSON.stringify(ran.result)}`);
  printChange(ran.change);

  // 3. The map checker, on every map.
  const checked = await page.evaluate(() => {
    const sfm = window.sfm;
    const here = sfm.getLevel()?.id;
    const maps = sfm.getProject().levels.map((l) => {
      sfm.switchMap(l.id);
      return { name: l.name, problems: sfm.problems() };
    });
    if (here) sfm.switchMap(here);
    return maps;
  });
  let serious = 0;
  console.log('\nMap checker:');
  for (const m of checked) {
    const list = m.problems.filter((p) => p.severity !== 'info');
    const info = m.problems.length - list.length;
    serious += list.length;
    console.log(`  ${m.name}: ${list.length ? `${list.length} to fix` : 'no errors or warnings'}${info ? ` (${info} note${info === 1 ? '' : 's'})` : ''}`);
    for (const p of m.problems)
      console.log(`    ${p.severity}: ${p.message}${p.at ? ` (at ${p.at.x}, ${p.at.y})` : ''}${p.hint && p.severity !== 'info' ? `\n      ${p.hint}` : ''}`);
  }

  // 4. A short play-test.
  if (args.play) printPlay(await page.evaluate(playTest));

  // 5. The file.
  if (!args['no-save']) {
    const file = await page.evaluate(() => window.sfm.backupFile());
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(file.base64, 'base64'));
    console.log(`\nWrote ${out} (${Math.round(file.bytes / 1024)} KB). Open it in Simple FPS Maker - Retro with Open → Import.`);
  }
  if (args.check && serious) {
    console.error(`\n--check: the map checker found ${serious} error${serious === 1 ? '' : 's'} or warning${serious === 1 ? '' : 's'}.`);
    return 1;
  }
  return 0;
}

function printChange(c) {
  if (!c) return;
  const parts = [];
  if (c.maps.added.length) parts.push(`maps added: ${c.maps.added.map((m) => m.name).join(', ')}`);
  if (c.maps.removed.length) parts.push(`maps removed: ${c.maps.removed.map((m) => m.name).join(', ')}`);
  for (const f of c.floors) {
    const cells = f.cells;
    const t = f.things;
    const bits = [];
    if (cells.added || cells.removed || cells.changed)
      bits.push(
        `cells +${cells.added} -${cells.removed} ~${cells.changed}${cells.area ? ` in x ${cells.area.x}…${cells.area.x + cells.area.w - 1}, y ${cells.area.y}…${cells.area.y + cells.area.h - 1}` : ''}`,
      );
    if (t.added.length || t.removed.length || t.changed.length) bits.push(`objects +${t.added.length} -${t.removed.length} ~${t.changed.length}`);
    parts.push(`${f.mapName} / ${f.floorName}${f.status !== 'changed' ? ` (${f.status})` : ''}: ${bits.join(', ') || 'changed'}`);
  }
  if (c.other.length) parts.push(`also: ${c.other.join(', ')}`);
  console.log(parts.length ? `Changed:\n  ${parts.join('\n  ')}` : 'It changed nothing.');
}

function printPlay(r) {
  console.log('\nPlay-test:');
  if (!r.started) {
    console.log(`  The game did not start${r.why ? `: ${r.why}` : ''}.`);
    return;
  }
  console.log(`  Started on "${r.map}" at (${r.start.x.toFixed(1)}, ${r.start.y.toFixed(1)}), health ${r.start.health}, armour ${r.start.armor}.`);
  console.log(
    `  Walked forward for 1.5 s: moved ${r.walked.toFixed(1)} cells${r.walked < 0.5 ? ' (blocked: is there a wall right in front of the start?)' : ''}; health ${r.after.health}${r.after.dead ? ' (dead)' : ''}.`,
  );
  console.log(`  Enemies: ${r.enemies.alive} of ${r.enemies.total} alive${r.enemies.total ? `, ${r.enemies.awake} awake` : ''}.`);
  console.log(`  Can it be finished? ${r.finish}`);
}

/** Runs in the page: start the current map, walk a little, try the exit. */
async function playTest() {
  const sfm = window.sfm;
  const level = sfm.getLevel();
  const checks = sfm.problems().map((p) => p.id);
  if (!(await sfm.play.start())) {
    sfm.play.stop();
    return { started: false, why: checks.includes('no-start') ? 'the map has no player start' : 'see the map checker' };
  }
  sfm.play.holdTime(true);
  const start = sfm.play.state();
  const after = sfm.play.simulate({ forward: 1 }, 1.5);
  const walked = Math.hypot(after.x - start.x, after.y - start.y);
  const alive = after.enemies.filter((e) => e.health > 0);
  let finish;
  if (checks.includes('no-exit')) finish = 'no: the map has no exit.';
  else if (checks.includes('exit-unreachable')) finish = 'no: the map checker says the player cannot get to an exit.';
  else {
    const exits = [];
    level.floors.forEach((f, i) => f.things.filter((t) => t.type === 'exit').forEach((t) => exits.push({ x: t.x, y: t.y, floor: i })));
    if (!exits.length) finish = 'the map checker finds a way to the end (a switch ends this map).';
    else {
      const e = exits[0];
      sfm.play.teleport(Math.floor(e.x) + 0.5, Math.floor(e.y) + 0.5, e.floor);
      const end = sfm.play.simulate({}, 0.3);
      finish = end.finished
        ? 'yes: the map checker finds a way to the exit, and stepping onto it ends the map.'
        : 'the map checker finds a way to the exit, but stepping onto it did not end the map.';
    }
  }
  sfm.play.stop();
  return {
    started: true,
    map: level.name,
    start: { x: start.x, y: start.y, health: start.health, armor: start.armor },
    after: { health: after.health, dead: after.dead },
    walked,
    enemies: { total: after.enemies.length, alive: alive.length, awake: alive.filter((e) => e.awake).length },
    finish,
  };
}
