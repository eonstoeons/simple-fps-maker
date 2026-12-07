/**
 * THE SIGNAL BELOW, part 3: the asset inventory, read from the editor's own library panels.
 * Every tab is opened by clicking it, every search is typed into its search box, and the cards the
 * panel shows are counted and named from the page. Screenshots: docs/qa/acceptance/shots/inv-*.png.
 * The counts go to .agents/acceptance/inventory.json; docs/qa/acceptance/ASSET_INVENTORY.md is written from it.
 * No window.sfm call is used here at all.
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BACKUPS, collectErrors, home, newProject, note, openGameSettings, openTab, shot } from './helpers';

type Card = { id: string; name: string };

/** The cards the open library panel shows now (built-in ones and the weapon library), with their names. */
async function cards(page: Page): Promise<Card[]> {
  return page
    .locator('.side-panel')
    .locator('[data-testid^="thing-"].thing-card, [data-testid^="tex-"].tex-card, [data-testid^="deco-"].tex-card')
    .evaluateAll((els) =>
      els.map((e) => ({
        id: e.getAttribute('data-testid') ?? '',
        name: (e.querySelector('.thing-card-name, .tex-card-name')?.textContent ?? e.getAttribute('data-tip') ?? '').trim(),
      })),
    );
}

/** Group headings with their "(n)" counts, as the panel prints them. */
async function headings(page: Page): Promise<string[]> {
  return page
    .locator('.side-panel h3.sub-head')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));
}

async function search(page: Page, box: string, words: string): Promise<Card[]> {
  await page.getByTestId(box).fill(words);
  await page.waitForTimeout(250);
  return cards(page);
}

const WEAPON_WORDS = ['knife', 'pistol', 'shotgun', 'assault rifle', 'minigun', 'rocket', 'melee', 'rifle', 'smg', 'axe'];
const CREATURE_WORDS = ['zombie', 'soldier', 'demon', 'spider', 'skitter', 'mutant', 'boss', 'alien', 'scientist', 'guard'];
const WALL_WORDS = ['concrete', 'lab', 'industrial', 'metal', 'hospital', 'office', 'door', 'glass', 'vent', 'pipe', 'elevator', 'warning', 'blood'];
const FLOOR_WORDS = ['metal', 'concrete', 'tile', 'grate', 'lab', 'blood', 'opening'];
const CEILING_WORDS = ['panel', 'industrial', 'concrete', 'light', 'vent', 'pipe', 'metal', 'sky'];
const DECO_WORDS = [
  'desk',
  'chair',
  'bed',
  'computer',
  'monitor',
  'cabinet',
  'locker',
  'shelf',
  'cart',
  'lab',
  'medical',
  'barrel',
  'crate',
  'electrical',
  'sign',
  'emergency light',
  'light',
  'cable',
  'debris',
  'pipe',
  'machine',
  'vent',
  'generator',
  'blood',
  'body',
  'elevator',
  'radio',
  'specimen',
];
const OBJECT_WORDS = ['health', 'armor', 'ammo', 'shells', 'bullets', 'battery', 'key', 'switch', 'button', 'exit', 'barrel', 'station', 'teleport'];

test('part 3: the asset inventory from the library panels', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const errors = collectErrors(page);
  const inv: Record<string, unknown> = { when: new Date().toISOString() };

  await home(page);
  await shot(page, 'inv-00-home');
  await newProject(page, 'Inventory (scratch)');

  // Textures, floors, ceilings: everything, the theme packs, then the searches.
  for (const [tab, words] of [
    ['walls', WALL_WORDS],
    ['floors', FLOOR_WORDS],
    ['ceilings', CEILING_WORDS],
  ] as const) {
    await openTab(page, tab);
    await page.getByTestId('tex-search').fill('');
    const all = await cards(page);
    inv[tab] = { total: all.length, names: all.map((c) => c.name) };
    await shot(page.getByTestId('sidebar'), `inv-${tab}`);
    const found: Record<string, string[]> = {};
    for (const w of words) found[w] = (await search(page, 'tex-search', w)).map((c) => `${c.name} [${c.id.replace(/^tex-/, '')}]`);
    inv[`${tab}-search`] = found;
    await search(page, 'tex-search', words[0]);
    await shot(page.getByTestId('sidebar'), `inv-${tab}-search-${words[0]}`);
    await page.getByTestId('tex-search').fill('');
  }

  // Creatures: the classic enemies and every library group ("Show all" is not needed for the headings' counts).
  await openTab(page, 'enemies');
  inv.creatureHeadings = await headings(page);
  inv.creaturesShown = (await cards(page)).length;
  await shot(page.getByTestId('sidebar'), 'inv-creatures');
  const creatureFound: Record<string, string[]> = {};
  for (const w of CREATURE_WORDS) {
    creatureFound[w] = (await search(page, 'things-enemies-search', w)).map((c) => `${c.name} [${c.id.replace(/^thing-/, '')}]`);
    if (['zombie', 'demon', 'boss'].includes(w)) await shot(page.getByTestId('sidebar'), `inv-creatures-search-${w}`);
  }
  inv['creatures-search'] = creatureFound;
  await page.getByTestId('things-enemies-search').fill('');

  // Weapons: the game's own weapons and the weapon library.
  await openTab(page, 'weapons');
  const allWeapons = await cards(page);
  inv.weaponHeadings = await headings(page);
  inv.weaponsOwn = (await page.getByTestId('thing-grid-weapons').locator('.thing-card').evaluateAll((e) => e.map((x) => x.querySelector('.thing-card-name')?.textContent))).filter(Boolean);
  inv.weaponLibraryShown = await page.getByTestId('weapon-library-grid').locator('.thing-card').count();
  inv.weaponLibraryText = (await page.getByTestId('weapon-library').innerText()).slice(0, 600);
  inv.weaponsShown = allWeapons.length;
  await shot(page.getByTestId('sidebar'), 'inv-weapons');
  const weaponFound: Record<string, string[]> = {};
  for (const w of WEAPON_WORDS) weaponFound[w] = (await search(page, 'things-weapons-search', w)).map((c) => `${c.name} [${c.id.replace(/^thing-/, '')}]`);
  inv['weapons-search'] = weaponFound;
  await search(page, 'things-weapons-search', 'shotgun');
  await shot(page.getByTestId('sidebar'), 'inv-weapons-search-shotgun');
  await page.getByTestId('things-weapons-search').fill('');

  // Objects and power-ups.
  await openTab(page, 'objects');
  const objs = await cards(page);
  inv.objects = { total: objs.length, names: objs.map((c) => `${c.name} [${c.id.replace(/^thing-/, '')}]`), headings: await headings(page) };
  await shot(page.getByTestId('sidebar'), 'inv-objects');
  const objFound: Record<string, string[]> = {};
  for (const w of OBJECT_WORDS) objFound[w] = (await search(page, 'things-objects-search', w)).map((c) => c.name);
  inv['objects-search'] = objFound;
  await page.getByTestId('things-objects-search').fill('');
  await openTab(page, 'powerups');
  inv.powerups = (await cards(page)).map((c) => c.name);
  await shot(page.getByTestId('sidebar'), 'inv-powerups');

  // Decorations: the built-in ones and the prop library's groups.
  await openTab(page, 'decorations');
  inv.decoHeadings = await headings(page);
  inv.decoShown = (await cards(page)).length;
  await shot(page.getByTestId('sidebar'), 'inv-decorations');
  const decoFound: Record<string, string[]> = {};
  for (const w of DECO_WORDS) {
    decoFound[w] = (await search(page, 'deco-search', w)).map((c) => `${c.name} [${c.id.replace(/^deco-/, '')}]`);
    if (['desk', 'bed', 'computer', 'emergency light', 'sign'].includes(w)) await shot(page.getByTestId('sidebar'), `inv-deco-search-${w.replace(/\s+/g, '-')}`);
  }
  inv['deco-search'] = decoFound;
  await page.getByTestId('deco-search').fill('');

  // Story objects.
  await openTab(page, 'story');
  inv.story = (await cards(page)).map((c) => `${c.name} [${c.id.replace(/^thing-/, '')}]`);
  await shot(page.getByTestId('sidebar'), 'inv-story');

  // My files (the project's own art and sounds; empty in a new project).
  await openTab(page, 'library');
  inv.myFiles = (await page.locator('.side-panel').innerText()).slice(0, 800);
  await shot(page.getByTestId('sidebar'), 'inv-myfiles');

  // Audio: Game settings → Sounds (the game's own sounds that can be replaced).
  await openGameSettings(page, 'Sounds');
  inv.sounds = await page
    .getByTestId('gs-sounds')
    .locator('[data-testid^="gs-sound-row-"]')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)));
  await shot(page.getByTestId('game-settings'), 'inv-sounds');
  await page.getByTestId('game-settings-done').click();

  // Music: the Music window's built-in tunes.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Music…$/ }).first().click();
  await expect(page.getByTestId('music-library')).toBeVisible();
  inv.musicGroups = await page
    .getByTestId('music-list')
    .locator('[data-testid^="music-group-"]')
    .evaluateAll((els) => els.map((e) => (e.querySelector('h3,h4,summary,.sub-head')?.textContent ?? e.getAttribute('data-testid') ?? '').replace(/\s+/g, ' ').trim()));
  inv.musicTunes = await page
    .getByTestId('music-list')
    .locator('[data-testid^="music-tune-"]')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)));
  await shot(page, 'inv-music');
  await page.getByTestId('music-done').click();

  inv.errors = errors;
  writeFileSync(resolve(BACKUPS, 'inventory.json'), JSON.stringify(inv, null, 1));
  note(`00-inventory: ${(inv.walls as { total: number }).total} wall textures, ${inv.weaponsShown} weapon cards shown, errors ${errors.length}`);
  expect(errors).toEqual([]);
});
