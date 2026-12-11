// Turns MANUAL.md and its pictures into one self-contained page:
// release/Simple FPS Maker - Manual.html (pictures and fonts inside, works offline).
// With --ship it is also copied to the user's Downloads folder; --out <file> writes it elsewhere.
// Links to other files of the project (docs/…) point at them on GitHub: the page has no folder beside it.
// Usage: npm run manual:html [-- --ship] [-- --out <file>]
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const md = readFileSync('MANUAL.md', 'utf8').replace(/\r\n/g, '\n');
const outAt = process.argv.indexOf('--out');
const outFile = outAt > 0 && process.argv[outAt + 1] ? process.argv[outAt + 1] : 'release/Simple FPS Maker - Manual.html';
/** Where the project's own files are read online: its GitHub repository (package.json), main branch. */
const repoUrl = String(pkg.repository?.url ?? pkg.repository ?? 'https://github.com/eonstoeons/simple-fps-maker')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');
/** A link as the page needs it: a heading (#…) or a web address stays; a project file (docs/X.md) opens on GitHub. */
const linkTo = (href) => (/^(#|[a-z][a-z0-9+.-]*:)/i.test(href) ? href : `${repoUrl}/blob/main/${href.replace(/^\.\//, '')}`);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The same anchors GitHub makes for headings, so the contents links work in both. */
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .replace(/ /g, '-');
/** A picture as a data URL with its size, so the page doesn't jump while pictures load. */
function picture(src) {
  const bytes = readFileSync(src);
  let width = 0;
  let height = 0;
  if (src.endsWith('.png')) {
    width = bytes.readUInt32BE(16);
    height = bytes.readUInt32BE(20);
  } else {
    for (let at = 2; at < bytes.length;) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xc2) {
        height = bytes.readUInt16BE(at + 5);
        width = bytes.readUInt16BE(at + 7);
        break;
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  const type = src.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return { src: `data:${type};base64,${bytes.toString('base64')}`, width, height };
}

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => `<a href="${linkTo(href)}">${t}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/→/g, '<span class="arrow">→</span>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

const lines = md.split('\n');
const html = [];
/** The list starting at line i with its items `indent` spaces in; an item's more indented list ("  - …") is its sub-list. */
function list(indent, ordered) {
  const pad = ' '.repeat(indent);
  const mark = ordered ? /^\d+\. / : /^- /;
  const items = [];
  while (i < lines.length && lines[i].startsWith(pad) && mark.test(lines[i].slice(indent))) {
    const item = { text: lines[i++].slice(indent).replace(mark, ''), sub: null };
    const deeper = i < lines.length ? /^( +)(- |\d+\. )/.exec(lines[i]) : null;
    if (deeper && deeper[1].length > indent) item.sub = { ordered: deeper[2] !== '- ', items: list(deeper[1].length, deeper[2] !== '- ') };
    items.push(item);
  }
  return items;
}
const listHtml = (items, ordered) => {
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((t) => `<li>${inline(t.text)}${t.sub ? listHtml(t.sub.items, t.sub.ordered) : ''}</li>`).join('')}</${tag}>`;
};
const toc = [];
let title = 'Manual';
let i = 0;
const isBlockStart = (l) => /^(#{1,3} |---$|> |- |\d+\. |\||!\[)/.test(l) || l.trim() === '';

while (i < lines.length) {
  const line = lines[i];
  if (line.trim() === '') {
    i++;
    continue;
  }
  let m;
  if ((m = /^(#{1,3}) (.*)$/.exec(line))) {
    const level = m[1].length;
    const text = m[2];
    if (level === 1) {
      title = text;
      const [name, part] = text.split(/:\s*/);
      html.push(
        `<header class="cover"><p class="kicker">Version ${esc(pkg.version)}</p><h1>${esc(name)}</h1>${part ? `<p class="cover-sub">${esc(part)}</p>` : ''}</header>`,
      );
    } else {
      const id = slug(text);
      const num = /^(\d+)\.\s+(.*)$/.exec(text);
      if (level === 2 && num) toc.push({ id, n: num[1], text: num[2] });
      const inner = num && level === 2 ? `<span class="num">${num[1]}</span>${inline(num[2])}` : inline(text);
      html.push(`<h${level} id="${id}">${inner}</h${level}>`);
    }
    i++;
  } else if (line === '---') {
    html.push('<hr>');
    i++;
  } else if ((m = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line))) {
    const pic = picture(m[2]);
    html.push(`<figure><img src="${pic.src}" width="${pic.width}" height="${pic.height}" alt="${esc(m[1])}"><figcaption>${inline(m[1])}</figcaption></figure>`);
    i++;
  } else if (line.startsWith('> ')) {
    const body = [];
    while (i < lines.length && lines[i].startsWith('> ')) body.push(lines[i++].slice(2));
    html.push(`<aside class="note">${inline(body.join(' '))}</aside>`);
  } else if (line.startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
    const cells = (r) =>
      r
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
    const head = cells(rows[0]);
    const body = rows.slice(2).map(cells);
    html.push(
      `<div class="table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`,
    );
  } else if (/^(- |\d+\. )/.test(line)) {
    const ordered = /^\d+\. /.test(line);
    const items = list(0, ordered);
    // The contents list is drawn in the side bar instead.
    if (ordered && items.every((t) => !t.sub && /^\[[^\]]+\]\(#[^)]+\)$/.test(t.text))) continue;
    html.push(listHtml(items, ordered));
  } else {
    const para = [];
    while (i < lines.length && !isBlockStart(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
}

// Drop the now empty "Contents" heading and the rule after it.
const contentsAt = html.findIndex((h) => /^<h2 id="contents">/.test(h));
if (contentsAt >= 0) html.splice(contentsAt, html[contentsAt + 1] === '<hr>' ? 2 : 1);

const font = (file) => readFileSync(join('node_modules/@fontsource', file)).toString('base64');
const fonts = [
  ['Big Shoulders Display', 800, 'big-shoulders-display/files/big-shoulders-display-latin-800-normal.woff2'],
  ['Barlow', 400, 'barlow/files/barlow-latin-400-normal.woff2'],
  ['Barlow', 600, 'barlow/files/barlow-latin-600-normal.woff2'],
  ['JetBrains Mono', 400, 'jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'],
]
  .map(
    ([family, weight, file]) =>
      `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;font-display:swap;src:url(data:font/woff2;base64,${font(file)}) format('woff2')}`,
  )
  .join('\n');

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${fonts}
:root {
  --bg: #0b0c0e; --panel: #121418; --panel-2: #181b20; --line: #262a31;
  --text: #e9e4d8; --text-2: #a9a59b; --text-3: #6f6c66;
  --accent: #f2a33a; --accent-soft: rgba(242, 163, 58, 0.12);
  --ui: 'Barlow', 'Segoe UI', sans-serif; --display: 'Big Shoulders Display', 'Barlow', sans-serif; --mono: 'JetBrains Mono', Consolas, monospace;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 24px; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 17px/1.65 var(--ui); -webkit-font-smoothing: antialiased; }
body::before { content: ''; position: fixed; inset: 0; pointer-events: none; z-index: 0;
  background: radial-gradient(1200px 700px at 85% -10%, rgba(242,163,58,0.08), transparent 60%),
    repeating-linear-gradient(0deg, rgba(255,255,255,0.012) 0 1px, transparent 1px 3px); }
.layout { position: relative; z-index: 1; display: grid; grid-template-columns: 290px minmax(0, 1fr); max-width: 1280px; margin: 0 auto; }
nav { position: sticky; top: 0; height: 100vh; overflow-y: auto; padding: 36px 22px 40px 28px; border-right: 1px solid var(--line); }
nav .brand { font: 800 22px/1 var(--display); letter-spacing: 0.02em; text-transform: uppercase; color: var(--text); margin: 0 0 4px; }
nav .brand span { color: var(--accent); }
nav .ver { font: 400 12px var(--mono); color: var(--text-3); margin: 0 0 26px; }
nav ol { list-style: none; margin: 0; padding: 0; }
nav a { display: grid; grid-template-columns: 30px 1fr; gap: 4px; padding: 6px 8px; border-radius: 4px; color: var(--text-2); text-decoration: none; font-size: 14.5px; line-height: 1.35; }
nav a b { font: 400 12px/1.6 var(--mono); color: var(--text-3); }
nav a:hover { background: var(--panel-2); color: var(--text); }
nav a.on { background: var(--accent-soft); color: var(--text); }
nav a.on b { color: var(--accent); }
main { padding: 56px 64px 120px; max-width: 900px; }
.cover { padding: 12px 0 40px; border-bottom: 1px solid var(--line); margin-bottom: 8px; }
.kicker { font: 400 13px var(--mono); color: var(--accent); letter-spacing: 0.08em; text-transform: uppercase; margin: 0 0 10px; }
h1 { font: 800 clamp(54px, 8vw, 92px)/0.92 var(--display); text-transform: uppercase; margin: 0; letter-spacing: 0.01em; }
.cover-sub { font: 800 26px var(--display); text-transform: uppercase; color: var(--text-2); margin: 10px 0 0; letter-spacing: 0.04em; }
h2 { font: 800 40px/1.05 var(--display); text-transform: uppercase; margin: 72px 0 18px; display: flex; align-items: baseline; gap: 16px; letter-spacing: 0.01em; }
h2 .num { font: 400 15px var(--mono); color: var(--bg); background: var(--accent); padding: 3px 9px; border-radius: 3px; transform: translateY(-6px); }
h3 { font: 800 24px var(--display); text-transform: uppercase; letter-spacing: 0.03em; margin: 40px 0 10px; color: var(--accent); }
p, li { color: var(--text); }
p { margin: 0 0 16px; }
strong { color: #fff; font-weight: 600; }
em { color: var(--text-2); }
a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 3px; }
code { font: 400 0.84em var(--mono); background: var(--panel-2); border: 1px solid var(--line); padding: 1px 6px; border-radius: 3px; color: #ffd59a; }
ul, ol { padding-left: 22px; margin: 0 0 18px; }
li { margin: 4px 0; }
li::marker { color: var(--accent); }
.arrow { color: var(--accent); }
hr { display: none; }
.note { border-left: 3px solid var(--accent); background: var(--accent-soft); padding: 14px 18px; border-radius: 0 6px 6px 0; margin: 18px 0 22px; }
figure { margin: 22px 0 30px; }
figure img { display: block; max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--line); box-shadow: 0 18px 40px rgba(0,0,0,0.55); cursor: zoom-in; }
figcaption { font-size: 13.5px; color: var(--text-3); margin-top: 9px; }
figcaption::before { content: '▲ '; color: var(--accent); font-size: 10px; vertical-align: 2px; }
.table { overflow-x: auto; margin: 10px 0 24px; border: 1px solid var(--line); border-radius: 6px; }
table { border-collapse: collapse; width: 100%; font-size: 15.5px; }
th { text-align: left; font: 600 12.5px var(--ui); letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-2); background: var(--panel-2); }
th, td { padding: 9px 14px; border-bottom: 1px solid var(--line); vertical-align: top; }
tr:last-child td { border-bottom: 0; }
td:first-child { white-space: nowrap; }
.zoom { position: fixed; inset: 0; z-index: 10; background: rgba(5,6,8,0.92); display: flex; align-items: center; justify-content: center; padding: 3vw; cursor: zoom-out; }
.zoom img { max-width: 100%; max-height: 100%; border-radius: 6px; box-shadow: 0 30px 80px rgba(0,0,0,0.7); }
footer { margin-top: 80px; padding-top: 20px; border-top: 1px solid var(--line); color: var(--text-3); font-size: 14px; }
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; }
  nav { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); padding: 24px 20px; }
  main { padding: 32px 20px 80px; }
  h2 { font-size: 32px; margin-top: 56px; }
  td:first-child { white-space: normal; }
}
@media print {
  /* On paper (and in the PDF, npm run manual:pdf): a light palette, each chapter on a new page. */
  :root { --bg: #fff; --panel: #f6f4ef; --panel-2: #efece5; --line: #d6d0c4; --text: #111; --text-2: #3d3b37; --text-3: #5c5953; --accent: #a65600; --accent-soft: rgba(166, 86, 0, 0.08); }
  nav, body::before { display: none; }
  .layout { display: block; }
  body { background: #fff; color: #111; }
  p, li, strong { color: #111; }
  code { color: #6b3a00; }
  main { max-width: none; padding: 0; }
  h2 { break-before: page; }
  h2, h3, h4 { break-after: avoid; }
  .table { overflow: visible; }
  tr { break-inside: avoid; }
  figure { break-inside: avoid; }
  figure img { box-shadow: none; }
}
</style>
</head>
<body>
<div class="layout">
<nav aria-label="Contents">
  <p class="brand">Simple FPS <span>Maker</span></p>
  <p class="ver">User manual · v${esc(pkg.version)}</p>
  <ol>${toc.map((t) => `<li><a href="#${t.id}"><b>${t.n.padStart(2, '0')}</b>${esc(t.text)}</a></li>`).join('')}</ol>
</nav>
<main>
${html.join('\n')}
</main>
</div>
<script>
// Click a picture to see it full size; highlight where you are in the contents.
document.addEventListener('click', (e) => {
  const img = e.target.closest('figure img');
  const open = document.querySelector('.zoom');
  if (open) { open.remove(); return; }
  if (!img) return;
  const z = document.createElement('div');
  z.className = 'zoom';
  z.innerHTML = '<img alt="">';
  z.firstChild.src = img.src;
  document.body.append(z);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelector('.zoom')?.remove(); });
const links = [...document.querySelectorAll('nav a')];
const spy = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.hash === '#' + en.target.id));
}, { rootMargin: '0px 0px -75% 0px' });
document.querySelectorAll('main h2[id]').forEach((h) => spy.observe(h));
</script>
</body>
</html>
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, page);
console.log(`manual-html: wrote ${outFile} (${Math.round(page.length / 1024)} KB)`);
if (process.argv.includes('--ship')) {
  const target = join(homedir(), 'Downloads', 'Simple FPS Maker - Retro - Manual.html');
  copyFileSync(outFile, target);
  console.log(`manual-html: copied to ${target}`);
}
