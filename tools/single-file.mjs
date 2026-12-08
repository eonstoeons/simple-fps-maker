// Turns the Vite build in dist/ into ONE self-contained HTML file:
//   release/Simple FPS Maker.html
// With --ship it is also copied to the user's Downloads folder and to the top of
// the repository ("Simple FPS Maker - Retro.html", which the owner asked to keep current
// on GitHub: commit it with each round).
//
// Pictures and fonts are already inlined by Vite (assetsInlineLimit), so only
// the script and the stylesheet are pulled in here. Replacer functions are
// used on purpose: their return value is inserted literally, so "$&" or "$1"
// inside the bundle cannot garble the output.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const outDir = join(root, 'release');
const outFile = join(outDir, 'Simple FPS Maker.html');

let html = readFileSync(join(dist, 'index.html'), 'utf8');
let scripts = 0;
let styles = 0;

html = html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, (_m, src) => {
  scripts++;
  const js = readFileSync(join(dist, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (_m, href) => {
  styles++;
  const css = readFileSync(join(dist, href), 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>${css}</style>`;
});
html = html.replace(/<link rel="modulepreload"[^>]*>/g, () => '');

if (scripts !== 1 || styles !== 1) {
  console.error(`single-file: expected 1 script and 1 stylesheet, found ${scripts} and ${styles}.`);
  process.exit(1);
}
// Anything still pointing into ./assets would be missing from the single file.
const leftovers = html.match(/["'(]\.?\/?assets\/[^"')]+/g);
if (leftovers) {
  console.error('single-file: references to separate files remain:', leftovers.slice(0, 5));
  process.exit(1);
}
const extra = readdirSync(join(dist, 'assets')).filter((f) => !/\.(js|css)$/.test(f));
if (extra.length) {
  console.error('single-file: dist/assets has files that were not inlined:', extra);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, html);
console.log(`single-file: wrote ${outFile} (${(statSync(outFile).size / 1024).toFixed(0)} KB)`);

if (process.argv.includes('--ship')) {
  const target = join(homedir(), 'Downloads', 'Simple FPS Maker - Retro.html');
  copyFileSync(outFile, target);
  console.log(`single-file: copied to ${target}`);
  copyFileSync(outFile, 'Simple FPS Maker - Retro.html');
  console.log('single-file: copied to Simple FPS Maker - Retro.html at the top of the repository (commit it)');
}
