// Prints the user manual (release/Simple FPS Maker - Manual.html, made by `npm run manual:html`) to a PDF:
// release/Simple FPS Maker - Manual.pdf, A4, with page numbers and the headings as bookmarks. It uses the page's own
// print styles (tools/manual-html.mjs) and the installed Google Chrome, as the browser tests do. With --ship it is also copied to the
// user's Downloads folder as "Simple FPS Maker - Retro - Manual.pdf". Usage: npm run manual:pdf [-- --ship]
import { chromium } from '@playwright/test';
import { copyFileSync, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const html = resolve('release/Simple FPS Maker - Manual.html');
const out = resolve('release/Simple FPS Maker - Manual.pdf');
if (!existsSync(html)) {
  console.error('manual-pdf: no manual page yet: run npm run manual:html first');
  process.exit(1);
}
const footer = `<div style="width:100%;padding:0 16mm;font:8.5px Segoe UI,sans-serif;color:#666;display:flex;justify-content:space-between">
  <span>Simple FPS Maker - Retro: User Manual</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: out,
    format: 'A4',
    printBackground: true,
    margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: footer,
    outline: true,
    tagged: true,
  });
} finally {
  await browser.close();
}
console.log(`manual-pdf: wrote release/Simple FPS Maker - Manual.pdf (${Math.round(statSync(out).size / 1024)} KB)`);
if (process.argv.includes('--ship')) {
  const target = join(homedir(), 'Downloads', 'Simple FPS Maker - Retro - Manual.pdf');
  copyFileSync(out, target);
  console.log(`manual-pdf: copied to ${target}`);
}
