/**
 * Critic 3 (editor) probes for the bug rows EDT-6, 27, 28, 29, 30. Print and screenshot; not regression tests.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { collectErrors, newProject, openTab } from './helpers';

const SHOTS = '.agents/critic3-editor/shots';
mkdirSync(SHOTS, { recursive: true });

async function start(page: Page, name = 'Critic Three') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'starter-room');
}
async function command(page: Page, q: string) {
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill(q);
  await page.keyboard.press('Enter');
}
async function stroke(page: Page, id: string, dy = 0) {
  const box = (await page.getByTestId(id).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20 + dy);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
}
const studioPixels = (page: Page) => page.evaluate(async () => { const x = await (window as unknown as { studio: { exportSheet: () => Promise<{ png: string }> | { png: string } } }).studio.exportSheet(); return x.png.length + ':' + x.png.slice(-40); });

test('Q1 studio: every way to lose an unsaved animation', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const arts = () => page.evaluate(() => window.sfm.art().map((a) => a.name));
  await command(page, 'animation studio');
  await page.getByTestId('st-begin').click();
  await stroke(page, 'st-canvas');
  const drawn = await studioPixels(page);
  // A studio file to open.
  const dl = page.waitForEvent('download');
  await page.getByTestId('st-dl-studio').click();
  const buffer = readFileSync(await (await dl).path());
  await stroke(page, 'st-canvas', 40);
  const drawn2 = await studioPixels(page);
  console.log('two strokes differ from one', drawn !== drawn2);
  const openFile = async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('st-open-file').click();
    await (await chooser).setFiles({ name: 'Other.sfmsprite', mimeType: 'application/json', buffer });
  };
  // Keep drawing: pixels the same, and undo still takes the last stroke back.
  await openFile();
  await page.screenshot({ path: `${SHOTS}/q1-open-question.png` });
  await page.getByTestId('st-keep').click();
  console.log('KEEP: pixels same', (await studioPixels(page)) === drawn2);
  await page.getByTestId('st-undo').click();
  console.log('KEEP: undo goes back one stroke', (await studioPixels(page)) === drawn);
  await page.getByTestId('st-redo').click();
  // Ctrl+Z inside the studio.
  await page.keyboard.press('Control+z');
  console.log('Ctrl+Z in studio undoes', (await studioPixels(page)) === drawn);
  await page.keyboard.press('Control+y');
  // Save, then open: the drawing is saved to the project, then the other opens.
  const before = await arts();
  await openFile();
  console.log('SAVE-THEN-OPEN label', await page.getByTestId('st-save-close').innerText());
  await page.getByTestId('st-save-close').click();
  await expect(page.getByTestId('st-closing')).toBeHidden();
  const after = await arts();
  console.log('SAVE-THEN-OPEN arts', before.length, '->', after.length, JSON.stringify(after.slice(-2)));
  console.log('SAVE-THEN-OPEN now shows', (await studioPixels(page)) === drawn ? 'the opened file (one stroke)' : 'something else', 'title', await page.locator('[data-testid=studio] .modal-head, [data-testid=studio] h2').first().innerText().catch(() => '?'));
  console.log('SAVE-THEN-OPEN undo enabled', await page.getByTestId('st-undo').isEnabled(), 'save label', await page.getByTestId('st-save').innerText());
  // Open without saving: the file's drawing, undo empty.
  await stroke(page, 'st-canvas', 80);
  await openFile();
  await page.getByTestId('st-discard').click();
  console.log('DISCARD: shows the file', (await studioPixels(page)) === drawn, 'undo enabled', await page.getByTestId('st-undo').isEnabled());
  // Open the same file while nothing is changed: no question.
  await openFile();
  console.log('UNCHANGED: question shown', await page.getByTestId('st-closing').isVisible());
  // Draw on it, then the browser Back button.
  await stroke(page, 'st-canvas', 60);
  let dialogType = '';
  page.once('dialog', async (d) => {
    dialogType = d.type();
    await d.dismiss();
  });
  await page.goBack({ timeout: 3000 }).catch(() => null);
  await page.waitForTimeout(800);
  console.log('BACK: dialog', JSON.stringify(dialogType), 'url', page.url(), 'studio visible', await page.getByTestId('studio').isVisible().catch(() => false));
  // Ctrl+N / Ctrl+O / Ctrl+K while drawing.
  for (const k of ['Control+n', 'Control+o', 'Control+k', 'F5', '?']) {
    await page.keyboard.press(k);
    await page.waitForTimeout(200);
    console.log(k, 'studio still there', await page.getByTestId('studio').isVisible(), 'editor', await page.getByTestId('editor').isVisible(), 'dialog', await page.evaluate(() => document.querySelectorAll('.modal').length));
  }
  console.log('ERRORS', JSON.stringify(errors));
});

test('Q2 pixel art maker: Animate… carries the drawing and asks', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await command(page, 'draw a sprite');
  await stroke(page, 'pa-canvas');
  await page.getByTestId('pa-animate').click();
  await expect(page.getByTestId('studio')).toBeVisible();
  console.log('pixel art still open', await page.getByTestId('pixel-art').isVisible().catch(() => false));
  await page.screenshot({ path: `${SHOTS}/q2-animate.png` });
  await page.keyboard.press('Escape');
  console.log('Esc in studio after Animate asks', await page.getByTestId('st-closing').isVisible());
  await page.mouse.click(5, 5);
  console.log('click outside: studio still', await page.getByTestId('studio').isVisible());
  // Close without saving: does the pixel art drawing come back, or is it gone?
  await page.getByTestId('st-discard').click();
  console.log('after discard: pixel-art', await page.getByTestId('pixel-art').isVisible().catch(() => false), 'studio', await page.getByTestId('studio').isVisible().catch(() => false));
  // Animate an existing sprite saved before.
  console.log('ERRORS', JSON.stringify(errors));
});

test('Q3 sprite sheet maker: does Esc throw away frames set up?', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  // A sheet picture: 4 frames of 16x16.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 16;
    const g = c.getContext('2d')!;
    ['#f00', '#0f0', '#00f', '#ff0'].forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(i * 16 + 2, 2, 12, 12);
    });
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await page.getByTestId('lib-import-sheet').click();
  const fc = await chooser.catch(() => null);
  if (!fc) {
    console.log('no file chooser from the "sprite sheet" command');
    return;
  }
  await fc.setFiles({ name: 'walker.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  await page.getByTestId('sheet-frame-w').locator('input').fill('16').catch(() => null);
  const grid = (await page.getByTestId('sheet-grid').boundingBox())!;
  for (let i = 0; i < 4; i++) await page.mouse.click(grid.x + ((i + 0.5) * grid.width) / 4, grid.y + grid.height / 2);
  await page.getByTestId('sheet-name').fill('My walker');
  await page.screenshot({ path: `${SHOTS}/q3-sheet-set-up.png` });
  await page.keyboard.press('Escape');
  console.log('SHEET after Esc visible', await page.getByTestId('sprite-sheet').isVisible().catch(() => false), 'question', await page.locator('.modal').innerText().catch(() => ''));
  console.log('ERRORS', JSON.stringify(errors));
});

test('Q4 EDT-6 name boxes not covered by the builder: Ctrl+S then go on typing; undo', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  // Map name with Tab, click-away and undo.
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  const map = page.getByTestId('prop-map-name');
  const before = await map.inputValue();
  await map.click();
  await map.fill('Castle ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Gate');
  console.log('MAP box', JSON.stringify(await map.inputValue()));
  await page.getByTestId('properties').locator('.panel-head h2').click(); // click-away
  const level = () => page.evaluate(() => window.sfm.getLevel()!.name);
  console.log('MAP after click-away', JSON.stringify(await level()), 'box', JSON.stringify(await map.inputValue()));
  console.log('HISTORY', JSON.stringify((await page.evaluate(() => window.sfm.history().undo)).slice(-3)));
  await page.keyboard.press('Control+z');
  console.log('MAP after 1 undo', JSON.stringify(await level()), 'box', JSON.stringify(await map.inputValue()));
  await page.keyboard.press('Control+z');
  console.log('MAP after 2 undo', JSON.stringify(await level()), 'before was', JSON.stringify(before));
  // Esc after Ctrl+S.
  await map.click();
  await map.fill('Tower ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Top');
  await page.keyboard.press('Escape');
  console.log('MAP Ctrl+S then Esc', JSON.stringify(await level()), 'box', JSON.stringify(await map.inputValue()), 'dirty', await page.evaluate(() => window.sfm.isDirty()));
  // Project rename (top bar prompt).
  await page.locator('.tb-project-name').click();
  const box = page.locator('.modal input').first();
  await box.fill('Big ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Game');
  console.log('PROJECT prompt box', JSON.stringify(await box.inputValue()), 'modal still', await page.locator('.modal').count());
  await page.keyboard.press('Enter');
  console.log('PROJECT name', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.name)));
  // Episode name.
  await openTab(page, 'campaigns').catch(() => null);
  if (await page.getByTestId('episode-new').isVisible().catch(() => false)) {
    await page.getByTestId('episode-new').click();
    const ep = page.getByTestId('episode-name');
    await ep.click();
    await ep.fill('Part ');
    await page.keyboard.press('Control+s');
    await page.keyboard.type('One');
    await page.keyboard.press('Tab');
    console.log('EPISODE', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes?.at(-1)?.name)), 'box', JSON.stringify(await ep.inputValue().catch(() => '?')));
    await page.keyboard.press('Escape');
  } else console.log('no episode-new button');
  // Speaker name.
  await openTab(page, 'story');
  const sp = page.getByTestId('story-speakers-new').or(page.getByTestId('story-speakers').getByRole('button', { name: /new|add/i }).first());
  if (await sp.first().isVisible().catch(() => false)) {
    await sp.first().click();
    const n = page.getByTestId('speaker-name');
    if (await n.isVisible().catch(() => false)) {
      await n.click();
      await n.fill('Old ');
      await page.keyboard.press('Control+s');
      await page.keyboard.type('Bob');
      await page.keyboard.press('Enter');
      console.log('SPEAKER box', JSON.stringify(await n.inputValue()), 'saved', JSON.stringify(await page.evaluate(() => window.sfm.speakers().at(-1)?.name)));
    } else console.log('speaker-name not visible');
    await page.keyboard.press('Escape');
  } else console.log('no speaker add button');
  console.log('ERRORS', JSON.stringify(errors));
});

test('Q5 EDT-28 drop-downs: letters, tool keys, type-ahead in windows', async ({ page }) => {
  await start(page);
  await page.keyboard.press('Escape');
  const weather = page.getByTestId('prop-weather');
  const options = await weather.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  console.log('WEATHER options', JSON.stringify(options));
  await weather.selectOption(options[2]);
  await weather.focus();
  const tool = () => page.evaluate(() => window.sfm.getView());
  for (const k of ['n', 's', 'c', 'f', 'w', 'r', 'v', '1', 'z']) {
    await weather.focus();
    await page.keyboard.press(k);
    console.log('key', k, 'weather', await weather.inputValue(), 'tool', JSON.stringify((await tool()) as unknown).slice(0, 80));
  }
  // Space and Alt+ArrowDown still reach the drop-down?
  await weather.focus();
  await page.keyboard.press('ArrowDown');
  console.log('ArrowDown weather', await weather.inputValue());
  // Ctrl+Z right after.
  await page.keyboard.press('Control+z');
  console.log('Ctrl+Z weather', await weather.inputValue());
});

test('Q6 EDT-29 top bar at five widths with three names', async ({ page }) => {
  await start(page, 'Maze');
  const names = ['Maze', 'Layout Check With A Long Project Name', 'The Extremely Long And Rather Silly Name Of My Very First Horror Shooter Game Ever'];
  for (const name of names) {
    await page.evaluate((n) => window.sfm.getProject() && (window as unknown as { sfm: { renameProject?: (n: string) => void } }).sfm.renameProject?.(n), name);
    await page.locator('.tb-project-name').click();
    await page.locator('.modal input').first().fill(name);
    await page.keyboard.press('Enter');
    for (const w of [1024, 1100, 1180, 1280, 1440]) {
      await page.setViewportSize({ width: w, height: 760 });
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const b = document.querySelector('.tb-project-name') as HTMLElement;
        const rect = (e: Element | null) => e?.getBoundingClientRect();
        const bar = document.querySelector('.toolbar') as HTMLElement;
        const kids = [...bar.querySelectorAll('button, .tb-status')].filter((e) => (e as HTMLElement).offsetParent);
        const over: string[] = [];
        for (let i = 0; i < kids.length; i++)
          for (let j = i + 1; j < kids.length; j++) {
            const a = kids[i].getBoundingClientRect();
            const c = kids[j].getBoundingClientRect();
            if (kids[i].contains(kids[j]) || kids[j].contains(kids[i])) continue;
            if (a.width && c.width && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1)
              over.push(`${(kids[i] as HTMLElement).innerText || kids[i].getAttribute('data-testid')} x ${(kids[j] as HTMLElement).innerText || kids[j].getAttribute('data-testid')}`);
          }
        const off = kids.filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => (e as HTMLElement).innerText || e.getAttribute('data-testid'));
        return {
          cut: b.scrollWidth > b.clientWidth + 1,
          shownW: Math.round(b.clientWidth),
          fullW: b.scrollWidth,
          barScroll: bar.scrollWidth > bar.clientWidth + 1,
          left: Math.round(rect(b)!.left),
          exportRight: Math.round(rect(document.querySelector('[data-testid=export-button]'))!.right),
          over,
          off,
        };
      });
      console.log(`W${w} "${name.slice(0, 12)}…"(${name.length})`, JSON.stringify(r));
      await page.locator('.toolbar').screenshot({ path: `${SHOTS}/q6-topbar-${w}-${name.length}.png` });
    }
    await page.setViewportSize({ width: 1600, height: 940 });
  }
});

test('Q7 EDT-30 every genre in the Creatures tab, then All; search finds every creature', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'enemies');
  const all = await page.evaluate(() => window.sfm.creatures().map((c) => ({ type: c.type, name: c.name, packs: c.packs })));
  console.log('CREATURES', all.length);
  const genres = await page.getByTestId('creature-packs').locator('button').evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')!.replace('creature-pack-', '')));
  console.log('GENRES', JSON.stringify(genres));
  const grid = page.getByTestId('creature-grid');
  for (const g of genres.filter((x) => x !== 'all')) {
    await page.getByTestId(`creature-pack-${g}`).click();
    const want = all.filter((c) => c.packs.includes(g)).map((c) => c.type);
    const shownTypes = await page.locator('[data-testid=sidebar] .thing-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(6)));
    const more = await grid.getByRole('button', { name: /^Show all/ }).allInnerTexts().catch(() => []);
    const missing = want.filter((t) => !shownTypes.includes(t));
    const extra = shownTypes.filter((t) => !want.includes(t));
    console.log(`GENRE ${g}: want ${want.length}, shown ${shownTypes.length}, missing ${missing.length} ${JSON.stringify(missing.slice(0, 5))}, extra ${extra.length} ${JSON.stringify(extra.slice(0, 5))}, showAll ${JSON.stringify(more)}`);
  }
  await page.screenshot({ path: `${SHOTS}/q7-last-genre.png` });
  await page.getByTestId('creature-pack-all').click();
  const classic = await page.getByTestId('thing-grid-enemies').locator('.thing-card').count();
  console.log('ALL again: classic cards', classic, 'show-all buttons', JSON.stringify(await grid.getByRole('button', { name: /^Show all/ }).allInnerTexts()));
  // Search for every creature by its name: each is found.
  const search = page.getByTestId('things-enemies-search');
  const notFound: string[] = [];
  for (const c of all) {
    await search.fill(c.name);
    const ok = await page.getByTestId(`thing-${c.type}`).count();
    if (!ok) notFound.push(`${c.type} "${c.name}"`);
  }
  console.log('SEARCH not found by own name', notFound.length, JSON.stringify(notFound.slice(0, 20)));
  console.log('ERRORS', JSON.stringify(errors.slice(0, 5)));
});
