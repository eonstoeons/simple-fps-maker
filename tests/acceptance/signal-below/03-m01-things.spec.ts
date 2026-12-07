/**
 * THE SIGNAL BELOW, part 5 (2 of 3): MISSION 01's enemies, weapons, pickups, keycards, exit, signs,
 * documents, computers and decorations, each picked in a library tab and clicked onto the map, then set
 * in the Properties panel or its writing window. Opens the backup of 02; ends with Save and a backup:
 * .agents/acceptance/signal-below-03-m01-things.sfm. Read-only checks: sfm.things / getProject / problems.
 */
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { BACKUPS, backup, clickCell, collectErrors, importBackup, note, openTab, pickFloor, save, serious, setToggle, shot } from './helpers';
import { MAPS } from './names';

type Spot = [number, number];

/** The floor being edited (this spec switches floors itself with the floor strip). */
let floorNow = 0;

/** Read-only: the things at a cell of the floor being edited (from sfm.getLevel()). */
async function at(page: Page, [x, y]: Spot) {
  return page.evaluate(
    ([cx, cy, f]) => window.sfm.getLevel()!.floors[f].things.filter((t) => Math.floor(t.x) === cx && Math.floor(t.y) === cy),
    [x, y, floorNow] as const,
  );
}

/** A library card (Creatures, Weapons, Objects, Story tabs), then a click on the map. */
async function place(page: Page, tab: string, type: string, spot: Spot, opts: { hidden?: boolean; search?: string } = {}): Promise<void> {
  await openTab(page, tab);
  const box = page.getByTestId(`things-${tab}-search`);
  if (opts.search && (await box.count())) await box.fill(opts.search);
  await page.getByTestId(`thing-${type}`).first().click();
  await clickCell(page, spot[0], spot[1]);
  if (opts.search && (await box.count())) await box.fill('');
  const here = await at(page, spot);
  note(`03: ${type} at ${spot} → ${JSON.stringify(here.map((t) => t.type))}`);
  expect(
    here.map((t) => t.type),
    `${type} at ${spot}`,
  ).toContain(type);
  if (opts.hidden) {
    await setToggle(page, 'prop-hidden', true);
    const after = await at(page, spot);
    expect(after.find((t) => t.type === type)?.props.hidden).toBe(true);
  }
}

async function deco(page: Page, id: string, words: string, spot: Spot): Promise<void> {
  await openTab(page, 'decorations');
  await page.getByTestId('deco-search').fill(words);
  await page.getByTestId(`deco-${id}`).click();
  await clickCell(page, spot[0], spot[1]);
  await page.getByTestId('deco-search').fill('');
  note(`03: decoration ${id} at ${spot} → ${JSON.stringify((await at(page, spot)).map((t) => `${t.type}:${t.props.art}`))}`);
}

/** A wall sign beside a wall: the Words box gets the cursor when it is placed. */
async function sign(page: Page, words: string, spot: Spot): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('thing-sign').click();
  await clickCell(page, spot[0], spot[1]);
  const text = page.getByTestId('prop-sign-text');
  await expect(text).toBeVisible();
  await text.fill(words);
  await text.press('Tab');
  const here = await at(page, spot);
  note(`03: sign "${words}" at ${spot} → ${JSON.stringify(here.map((t) => ({ type: t.type, text: t.props.text, angle: t.angle })))}`);
  expect(here.find((t) => t.type === 'sign')?.props.text).toBe(words);
}

/** A Document, Wall computer or Computer console: its writing window opens when it is placed. */
async function writing(page: Page, type: 'document' | 'terminal' | 'computer', spot: Spot, doc: { kind: string; title: string; author?: string; text: string }): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId(`thing-${type}`).click();
  await clickCell(page, spot[0], spot[1]);
  const dlg = page.getByTestId('story-doc-dialog');
  await expect(dlg).toBeVisible();
  await page.getByTestId('doc-kind').selectOption(doc.kind);
  await page.getByTestId('doc-title-input').fill(doc.title);
  await page.getByTestId('doc-title-input').press('Tab');
  if (doc.author) {
    await page.getByTestId('doc-author').fill(doc.author);
    await page.getByTestId('doc-author').press('Tab');
  }
  await page.getByTestId('doc-page-text-0').fill(doc.text);
  await page.getByTestId('doc-page-text-0').press('Tab');
  await shot(page, `p5-doc-${doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  await page.getByTestId('story-doc-done').click();
  const saved = await page.evaluate((t) => window.sfm.getProject()!.story.documents.find((d) => d.title === t), doc.title);
  note(`03: ${type} "${doc.title}" at ${spot} → kind ${saved?.kind}, text ok ${saved?.pages[0]?.text === doc.text}`);
  expect(saved?.pages[0]?.text).toBe(doc.text);
}

const DOCS = {
  receptionist: {
    kind: 'note',
    title: 'RECEPTIONIST NOTE',
    author: 'Front desk',
    text: 'Nobody told us what was happening downstairs. They told us to keep the lobby open and send everyone home. Then the alarms started. I saw something moving behind the glass in the elevator shaft.',
  },
  incident: {
    kind: 'incident',
    title: 'SECURITY INCIDENT REPORT',
    author: 'Facility 09 Security',
    text: 'Security personnel responded to an unauthorized containment access event. All lower-level doors have been placed under restricted access. Level 1 security authorization is now required.',
  },
  missing: {
    kind: 'personnel',
    title: 'MISSING PERSONS REPORT',
    author: 'Administration',
    text: 'Several employees have failed to report for scheduled shifts. Communications with the lower research departments remain unavailable.',
  },
  journal: {
    kind: 'journal',
    title: 'PERSONAL JOURNAL',
    author: 'Unknown',
    text: 'The signal is getting louder. I can hear it even when the monitors are switched off. Something is answering from below.',
  },
  monitor: { kind: 'computer', title: 'CONTAINMENT STATUS', author: 'Facility 09 systems', text: 'CONTAINMENT STATUS: CRITICAL' },
};

test('part 5: MISSION 01, enemies, weapons, pickups, keycards, signs and documents', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-02-m01-floors.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();
  await pickFloor(page, 0);
  floorNow = 0;

  // ---- Ground floor.
  // Security office: the pistol, bullets, the incident report on a wall computer (click the wall itself).
  await place(page, 'weapons', 'weapon_pistol', [4, 6]);
  await place(page, 'objects', 'ammo_bullets', [6, 7]);
  await writing(page, 'terminal', [0, 7], DOCS.incident);
  // Reception: a desk with the receptionist's note on it, a zombie at the far end, a health vial.
  await deco(page, 'reception_desk', 'reception desk', [14, 24]);
  await writing(page, 'document', [13, 23], DOCS.receptionist);
  await place(page, 'enemies', 'enemy_zombie', [26, 34]);
  await place(page, 'objects', 'pickup_vial', [20, 32]);
  // Checkpoint: a helmet. Administration: a zombie. Corridor: a zombie, an emergency light, debris.
  await place(page, 'objects', 'pickup_helmet', [4, 24]);
  await place(page, 'enemies', 'enemy_zombie', [20, 7]);
  await place(page, 'enemies', 'enemy_zombie', [30, 17]);
  await deco(page, 'deco_emergency_light', 'emergency beacon', [25, 15]);
  await deco(page, 'debris_scatter', 'debris', [35, 17]);
  // Medical: health pack and medkit. Storage (locked, yellow key): the shotgun, shells and bullets.
  await place(page, 'objects', 'pickup_health', [28, 6]);
  await place(page, 'objects', 'pickup_medkit', [30, 9]);
  await place(page, 'weapons', 'weapon_shotgun', [36, 6]);
  await place(page, 'objects', 'ammo_shells', [37, 9]);
  await place(page, 'objects', 'ammo_bullets', [35, 9]);
  // Maintenance: the yellow key, a battery, and a hidden skitter (the optional hidden encounter).
  await place(page, 'objects', 'key_yellow', [44, 6]);
  await place(page, 'objects', 'pickup_battery', [42, 10]);
  await place(page, 'enemies', 'enemy_skitter', [45, 10], { hidden: true });
  // Elevator lobby: a body bag and blood ("something behind the glass").
  await deco(page, 'deco_body_bag', 'body bag', [35, 30]);
  await deco(page, 'blood_pool', 'pool of blood', [34, 26]);
  // Signs.
  await sign(page, 'RESEARCH FACILITY 09', [16, 39]);
  await sign(page, 'AUTHORIZED PERSONNEL ONLY', [8, 18]);
  await sign(page, 'SECURITY OFFICE', [5, 15]);
  await sign(page, 'MEDICAL', [29, 15]);
  await sign(page, 'STORAGE', [37, 15]);
  await sign(page, 'MAINTENANCE', [44, 15]);
  await sign(page, 'EMERGENCY EXIT', [42, 18]);
  await shot(page, 'p5-06-ground-things');

  // ---- Floor 2.
  await pickFloor(page, 1);
  floorNow = 1;
  // Upper security office: SECURITY KEYCARD — LEVEL 1 (the red key). The brief wants it revealed when the player walks
  // in, but a key has no "Hidden" switch (Properties shows none for keys: ACC-3), so it lies there from the start and
  // the event points the camera at it instead.
  await place(page, 'objects', 'key_red', [35, 23]);
  await expect(page.getByTestId('prop-hidden')).toHaveCount(0);
  await writing(page, 'document', [24, 23], DOCS.missing);
  await writing(page, 'document', [24, 14], DOCS.journal);
  // Observation: a soldier (the more threatening type). Break room: a zombie and armour. Landing: a health vial.
  await place(page, 'enemies', 'enemy_soldier', [44, 14]);
  await place(page, 'enemies', 'enemy_zombie', [35, 14]);
  await place(page, 'objects', 'pickup_armor', [32, 11]);
  await place(page, 'objects', 'pickup_vial', [46, 30]);
  // Restricted hallway: the ambush, two hidden hellhounds. Research elevator: the monitor and the exit.
  await place(page, 'enemies', 'enemy_hound', [33, 36], { hidden: true, search: 'hellhound' });
  await place(page, 'enemies', 'enemy_hound', [32, 37], { hidden: true, search: 'hellhound' });
  await writing(page, 'computer', [36, 42], DOCS.monitor);
  await place(page, 'objects', 'exit', [34, 44]);
  await sign(page, 'RESTRICTED ACCESS', [42, 33]);
  await sign(page, 'LOWER LEVEL ACCESS', [35, 38]);
  await shot(page, 'p5-07-floor2-things');

  const problems = await serious(page);
  note(`03: problems: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'p5-08-problems');
  await save(page);
  await backup(page, 'signal-below-03-m01-things.sfm');
  note(`03: console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
