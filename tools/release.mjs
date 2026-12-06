// Makes the two files attached to a GitHub release, in release/:
//   Simple-FPS-Maker.html  the whole app in one file (works offline, no install)
//   Simple-FPS-Maker-Manual.html  the user manual with its pictures, in one file
//   simple-fps-maker.zip   every file of the project at the last commit, plus that HTML
// Usage: npm run release   (builds first; commit your changes before running it)
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const built = 'release/Simple FPS Maker.html';
if (!existsSync(built)) {
  console.error('release: run npm run build first.');
  process.exit(1);
}
const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
if (dirty) {
  console.error('release: commit your changes first. The zip is made from the last commit.\n' + dirty);
  process.exit(1);
}
copyFileSync(built, 'release/Simple-FPS-Maker.html');
const manual = 'release/Simple FPS Maker - Manual.html';
execFileSync(process.execPath, ['tools/manual-html.mjs'], { stdio: 'inherit' });
copyFileSync(manual, 'release/Simple-FPS-Maker-Manual.html');
execFileSync(
  'git',
  [
    'archive',
    '--format=zip',
    `--prefix=simple-fps-maker-${pkg.version}/`,
    '--add-file=release/Simple-FPS-Maker.html',
    '-o',
    'release/simple-fps-maker.zip',
    'HEAD',
  ],
  { stdio: 'inherit' },
);
console.log(`release: wrote release/Simple-FPS-Maker.html, release/Simple-FPS-Maker-Manual.html and release/simple-fps-maker.zip (version ${pkg.version})`);
