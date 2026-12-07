/**
 * Critic 4 (editor) probes: EDT-30..35, ACC-2 and the weapon library UI. Records what happens.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject, openTab } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'Rows probe', 'starter-room');
}

test('R1 EDT-33/34/35 filters, layout at 1100x760, hover sentences', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1100, height: 760 });
  await start(page);
  for (const tab of ['floors', 'ceilings'] as const) {
    await openTab(page, tab);
    await page.screenshot({ path: `${SHOTS}/r1-${tab}-1100.png` });
    const slot = tab === 'floors' ? 'floor' : 'ceiling';
    const buttons = await page.locator('[data-testid^="tex-condition-"], [data-testid^="tex-structure-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
    for (const b of buttons) {
      await page.getByTestId(b).click();
      const names = await page
        .getByTestId(`tex-grid-${slot}`)
        .locator('.tex-card')
        .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
      console.log(`R1 ${tab} ${b} (${names.length}): ${names.join(' | ')}`);
      await page.getByTestId(b).click();
    }
  }
  // hover sentences: a sample
  await page.setViewportSize({ width: 1600, height: 940 });
  for (const tab of ['walls', 'floors', 'ceilings'] as const) {
    await openTab(page, tab);
    const tips = await page
      .getByTestId('sidebar')
      .locator('.tex-card')
      .evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}: ${e.getAttribute('aria-description') ?? '(none)'}`));
    console.log(`R1 tips ${tab} ${tips.length}`);
    for (let i = 0; i < tips.length; i += Math.max(1, Math.floor(tips.length / 14))) console.log(`R1 tip ${tips[i]}`);
    const odd = tips.filter((t) => /,\s*\w+,\s*\w+,\s*\w+,/.test(t) || / · /.test(t) || /\b(\w+) \1\b/i.test(t));
    console.log(`R1 odd tips ${tab}: ${odd.length} ${odd.slice(0, 12).join(' || ')}`);
  }
  const first = page.getByTestId('sidebar').locator('.tex-card').nth(3);
  await first.hover();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/r1-hover.png` });
  console.log('R1 errors', JSON.stringify(errors));
});

test('R2 EDT-32 this room: rug, pool, stairs, style centre', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const presets = await page.evaluate(async () => {
    await window.sfm.newProject('Rooms', 'empty');
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 18, 14);
    sfm.paint([{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }], 'floor', 'floor_carpet');
    sfm.setWater({ x: 12, y: 10, w: 3, h: 3 }, { depth: 3 });
    sfm.createStairs({ x: 4, y: 12 }, { x: 8, y: 12 });
    sfm.placePlayerStart(4, 4, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
    return sfm.roomPresets().map((p) => p.id);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('v');
  for (const [x, y, what] of [
    [10, 4, 'plain'],
    [5, 5, 'rug'],
    [13, 11, 'pool'],
    [6, 12, 'stairs'],
  ] as const) {
    const p = await cellPoint(page, x, y);
    await page.mouse.dblclick(p.x, p.y);
    const n = (await page.getByTestId('properties').innerText()).replace(/\s+/g, ' ').slice(0, 160);
    const title = '';
    const sel = '';
    console.log(`R2 dbl-click ${what}: selection count api=${n} title=${title} ${sel}`);
    await page.screenshot({ path: `${SHOTS}/r2-dbl-${what}.png` });
    await page.keyboard.press('Escape');
  }
  // room style centres: add each preset and select from its centre; count the cells against the whole room
  const out: string[] = [];
  for (const id of presets) {
    const r = await page.evaluate((id) => {
      const sfm = window.sfm;
      sfm.addMap('empty', id);
      sfm.addRoomPreset(4, 4, 16, 14, id);
      const centre = { x: 12, y: 11 };
      const a = sfm.selectRoom(4 + 2, 4 + 2);
      const b = sfm.selectRoom(centre.x, centre.y);
      return { a, b, al: 0 };
    }, id);
    out.push(`${id}: ${r.a} / ${r.b}${r.a !== r.b ? ' DIFF' : ''}`);
  }
  console.log('R2 presets', out.length, out.filter((o) => o.includes('DIFF')).join(' || ') || 'all same', out.slice(0, 4).join(' || '));
  console.log('R2 errors', JSON.stringify(errors));
});

test('R3 ACC-2: floor brush on Opening, stairs by mouse (in a room, and to floor 2)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Acc2', 'empty');
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 22, 12);
    sfm.addFloor('top');
    sfm.switchFloor(1);
    sfm.createRoom(2, 2, 22, 12);
    sfm.switchFloor(0);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await page.getByTestId('tex-search').fill('');
  for (const [a, b] of [
    [[4, 8], [15, 8]],
    [[4, 11], [8, 11]],
  ] as [[number, number], [number, number]][]) {
    await page.keyboard.press('s');
    const pa = await cellPoint(page, a[0], a[1]);
    const pb = await cellPoint(page, b[0], b[1]);
    await page.mouse.move(pa.x, pa.y);
    await page.mouse.down();
    await page.mouse.move(pb.x, pb.y, { steps: 8 });
    await page.mouse.up();
    const cells = await page.evaluate(([a, b]) => {
      const out: string[] = [];
      for (let x = a[0]; x <= b[0]; x++) {
        const c = window.sfm.getCell(x, a[1])!;
        out.push(`${c.floor}/${c.floorHeight}`);
      }
      return out;
    }, [a, b]);
    console.log(`R3 stairs ${JSON.stringify(a)}->${JSON.stringify(b)}: ${cells.join(' ')}`);
  }
  // the brush is still Opening: painting floor makes holes as asked
  console.log('R3 problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  // Side walls brush: what are the stairs' side walls / step textures?
  await page.screenshot({ path: `${SHOTS}/r3-acc2.png` });
  console.log('R3 errors', JSON.stringify(errors));
});

test('R4 WEAPON-UI: Weapons tab search and filters; Game settings Weapons start and numbers', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'weapons');
  const grid = page.getByTestId('weapon-library-grid');
  console.log('R4 library cards', await grid.locator('.thing-card').count(), 'sfm.weapons', await page.evaluate(() => window.sfm.weapons().length));
  await page.screenshot({ path: `${SHOTS}/r4-01-weapons-tab.png` });
  const kinds = await page.getByTestId('weapon-kinds').locator('button').evaluateAll((b) => b.map((x) => `${x.getAttribute('data-testid')}:${x.textContent}`));
  console.log('R4 kinds', JSON.stringify(kinds));
  const groups = await page.getByTestId('weapon-group').locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value + '=' + x.textContent));
  console.log('R4 groups', JSON.stringify(groups));
  for (const q of ['zzqx', 'pistol', 'talwar', 'sword', 'BOW', '  axe  ', 'rocket launcher', 'melee']) {
    await page.getByTestId('things-weapons-search').fill(q);
    await page.waitForTimeout(150);
    const own = await page.getByTestId('thing-grid-weapons').locator('.thing-card').count().catch(() => -1);
    const lib = await grid.locator('.thing-card').count();
    const none = await page.getByTestId('things-weapons-none').count();
    console.log(`R4 search "${q}": own ${own} library ${lib} nothing-note ${none}`);
  }
  await page.getByTestId('things-weapons-search').fill('');
  // kind + group combos that give nothing
  await page.getByTestId('weapon-kind-melee').click();
  const firstGroup = groups.find((g) => /pistol/i.test(g))?.split('=')[0];
  if (firstGroup) await page.getByTestId('weapon-group').selectOption(firstGroup);
  console.log('R4 melee+pistols: lib', await grid.locator('.thing-card').count(), 'none-note', await page.getByTestId('things-weapons-none').count(), 'own', await page.getByTestId('thing-grid-weapons').locator('.thing-card').count().catch(() => -1));
  await page.screenshot({ path: `${SHOTS}/r4-02-melee-pistols.png` });
  await page.getByTestId('weapon-group').selectOption('');
  await page.getByTestId('weapon-kind-melee').click();
  // Game settings
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/r4-03-gs-weapons.png` });
  const t0 = Date.now();
  await page.getByTestId('gs-weapons-show').selectOption('all');
  const rows = await page.locator('[data-testid^="gs-weapon-"][data-testid$="-start"]').count();
  console.log('R4 gs all rows', rows, 'ms', Date.now() - t0);
  await page.screenshot({ path: `${SHOTS}/r4-04-gs-all.png` });
  // pick a melee library weapon, start with it, bad numbers
  const w = await page.evaluate(() => {
    const x = window.sfm.weapons({ kind: 'melee' })[0];
    return { id: x.id, name: x.name, type: x.type, dmg: x.numbers.damage };
  });
  await page.getByTestId('gs-weapons-search').fill(w.name);
  const dmg = page.getByTestId(`gs-weapon-${w.id}-damage`);
  for (const v of ['abc', '-5', '999999', '', '12.7']) {
    await dmg.fill(v);
    await dmg.press('Enter');
    const stored = await page.evaluate((id) => (window.sfm.gameSettings().weapons as Record<string, { damage: number } | undefined>)[id]?.damage ?? null, w.id);
    console.log(`R4 damage typed "${v}" -> box ${await dmg.inputValue()} stored ${stored}`);
  }
  await dmg.fill('55');
  await page.keyboard.press('Escape');
  console.log('R4 after Esc in damage: dialog open', await page.getByTestId('gs-weapons').count(), 'stored', await page.evaluate((id) => JSON.stringify((window.sfm.gameSettings().weapons as Record<string, unknown>)[id] ?? null), w.id));
  if (!(await page.getByTestId('gs-weapons').count())) await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('gs-weapons-search').fill(w.name);
  await page.getByTestId(`gs-weapon-${w.id}-start`).check();
  console.log('R4 starts with', await page.getByTestId('gs-start-weapons').innerText());
  // Undo the tick with Ctrl+Z inside the dialog?
  console.log('R4 focus before ctrl+z', await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'search', await page.getByTestId('gs-weapons-search').inputValue());
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  console.log('R4 after ctrl+z: dialog', await page.getByTestId('gs-weapons').count(), 'search', await page.getByTestId('gs-weapons-search').inputValue().catch(() => 'n/a'), 'settings', await page.evaluate((id) => JSON.stringify((window.sfm.gameSettings().weapons as Record<string, unknown>)[id] ?? null), w.id));
  await page.screenshot({ path: `${SHOTS}/r4-06-after-ctrl-z.png` });
  if (!(await page.getByTestId('gs-weapons').count())) await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('gs-weapons-search').fill(w.name);
  console.log('R4 after ctrl+z start ticked', await page.getByTestId(`gs-weapon-${w.id}-start`).isChecked(), await page.getByTestId('gs-start-weapons').innerText());
  await page.getByTestId(`gs-weapon-${w.id}-start`).check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const st = await page.evaluate(() => { const s = window.sfm.play.state()!; return { weapon: s.weapon, owned: s.owned }; });
  console.log('R4 playtest start weapon', JSON.stringify(st), 'want', w.id);
  await page.screenshot({ path: `${SHOTS}/r4-05-play-melee-start.png` });
  await page.evaluate(() => window.sfm.play.stop());
  console.log('R4 errors', JSON.stringify(errors));
  void clickCell;
});

test('R5 EDT-31 sprite sheet: only a name, only a size, editing a saved sheet', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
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
  const open = async () => {
    await openTab(page, 'library');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import-sheet').click();
    await (await chooser).setFiles({ name: 'walker.png', mimeType: 'image/png', buffer: Buffer.from(png) });
    await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  };
  await open();
  await page.getByTestId('sheet-name').fill('Renamed only');
  await page.keyboard.press('Escape');
  console.log('R5 name only, Esc: asks', await page.getByTestId('sheet-closing').count(), 'open', await page.getByTestId('sprite-sheet').count());
  if (await page.getByTestId('sheet-closing').count()) await page.getByTestId('sheet-discard').click();
  if (await page.getByTestId('sprite-sheet').count()) await page.keyboard.press('Escape');
  await open();
  const inputs = await page.getByTestId('sprite-sheet').locator('input').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${(e as HTMLInputElement).type}:${(e as HTMLInputElement).value}`));
  console.log('R5 inputs', JSON.stringify(inputs));
  const fw = page.getByTestId('sprite-sheet').locator('input').nth(1);
  await fw.fill('32');
  await fw.press('Tab');
  await page.keyboard.press('Escape');
  console.log('R5 size only, Esc: asks', await page.getByTestId('sheet-closing').count(), 'open', await page.getByTestId('sprite-sheet').count());
  await page.screenshot({ path: `${SHOTS}/r5-size-only.png` });
  if (await page.getByTestId('sheet-closing').count()) await page.getByTestId('sheet-keep').click();
  // Ctrl+N with frames set up
  const grid = (await page.getByTestId('sheet-grid').boundingBox())!;
  await page.mouse.click(grid.x + grid.width / 8, grid.y + grid.height / 2);
  await page.keyboard.press('Control+n');
  await page.waitForTimeout(400);
  console.log('R5 Ctrl+N with frames: sheet open', await page.getByTestId('sprite-sheet').count(), 'asks', await page.getByTestId('sheet-closing').count(), 'new-project dialog', await page.getByTestId('project-name-input').count());
  await page.screenshot({ path: `${SHOTS}/r5-ctrl-n.png` });
  console.log('R5 errors', JSON.stringify(errors));
});
