/**
 * Building blocks for phase B (Missions 02 and 03), taken from phase A's specs (02, 03, 04) so each mission's specs stay
 * short. Every function clicks, drags and types in the visible editor; the only window.sfm calls are READ-ONLY checks
 * (getCell, getLevel, getProject) to log what happened. Nothing here creates or changes project data through the API.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { cell, clickCell, commit, dragCells, note, openTab, pickFloor, setToggle, shot } from './helpers';

export type Spot = [number, number];
export type Rect = { name: string; from: Spot; to: Spot; style?: string; wall?: string; floor?: string; ceiling?: string; height?: number };
export type DoorSpec = { at: Spot; key?: 'Red' | 'Blue' | 'Yellow'; tex?: string; remote?: boolean; what: string };

/** Log lines start with this (the spec's number), so the run log says which spec wrote them. */
let TAG = 'B';
export function tag(t: string): void {
  TAG = t;
}
export function say(line: string): void {
  note(`${TAG}: ${line}`);
}

/** The floor being edited: an index into the map's floors, 0 = the lowest. Kept in step by `floor()`. */
let floorNow = 0;
export async function floor(page: Page, index: number): Promise<void> {
  await pickFloor(page, index);
  floorNow = index;
}

/** Open a map with the Maps tab (click its row), then show all of it (fitWhole). */
export async function openMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  const row = page.getByTestId('map-row').filter({ hasText: name });
  await row.click();
  await expect(row).toHaveClass(/\bon\b/);
  await fitWhole(page);
}

/**
 * Show the whole 48 × 48 map clear of the floating zoom bar (bottom right) and the "pick on the map" banner (top), with
 * the view buttons an owner uses: "Show the whole map", then "Zoom out" until it fits. At the zoom a map opens with, the
 * bottom rows lie under the zoom bar, and a click or drag there never reaches the map (the first 07a run's B1 ↔ B2 stairs).
 */
export async function fitWhole(page: Page): Promise<void> {
  const vc = page.getByTestId('view-controls');
  for (let i = 0; i < 10; i++) {
    const c = (await page.getByTestId('map-canvas').boundingBox())!;
    const v = (await vc.boundingBox())!;
    const a = await cellPointB(page, 0, 0);
    const b = await cellPointB(page, 47, 47);
    const z = (await page.evaluate(() => window.sfm.getView())).zoom;
    const ok = a.y - z / 2 >= c.y + 64 && b.y + z / 2 <= v.y - 6 && a.x - z / 2 >= c.x + 4 && b.x + z / 2 <= c.x + c.width - 4;
    if (ok) {
      say(`map view: zoom ${z.toFixed(1)} px a cell; rows 0-47 at y ${Math.round(a.y)}-${Math.round(b.y)}, zoom bar from y ${Math.round(v.y)}`);
      return;
    }
    if (i === 0) {
      const fit = page.getByTestId('view-fit');
      if ((await fit.getAttribute('data-fit')) !== 'drawn') await fit.click();
      else {
        await fit.click();
        await fit.click();
      }
    } else await vc.locator('button').first().click();
    await page.waitForTimeout(150);
  }
  throw new Error('could not fit the whole map in view with the zoom buttons');
}

async function cellPointB(page: Page, x: number, y: number) {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  return { x: box.x + v.x + (x + 0.5) * v.zoom, y: box.y + v.y + (y + 0.5) * v.zoom };
}

// ------------------------------------------------------------------ rooms, doors, stairs

/** Click a texture card in a library tab: it becomes the brush for that slot. */
export async function brush(page: Page, tab: 'walls' | 'floors' | 'ceilings', id: string): Promise<void> {
  await openTab(page, tab);
  await page.getByTestId('tex-search').fill('');
  const card = page.getByTestId(`tex-${id}`).or(page.getByTestId(`door-tex-${id}`));
  await card.first().scrollIntoViewIfNeeded();
  await card.first().click();
}

/** Room tool, a style (or the textures), drag corner to corner. */
export async function room(page: Page, r: Rect): Promise<void> {
  if (r.wall) await brush(page, 'walls', r.wall);
  if (r.floor) await brush(page, 'floors', r.floor);
  if (r.ceiling) await brush(page, 'ceilings', r.ceiling);
  await page.locator('[data-tool="room"]').click();
  await page.getByTestId('opt-room-style').selectOption(r.style ?? '');
  // "Room height" in the tool's options (8 when the editor opens): typed, then Enter; put back to 8 after.
  const tall = page.getByTestId('tool-options').locator('.opt', { hasText: 'Room height' }).locator('input');
  if (r.height) {
    await tall.fill(String(r.height));
    await tall.press('Enter');
  }
  await dragCells(page, r.from, r.to);
  if (r.height) {
    await tall.fill('8');
    await tall.press('Enter');
  }
  const mid = await cell(page, Math.floor((r.from[0] + r.to[0]) / 2), Math.floor((r.from[1] + r.to[1]) / 2));
  say(`room ${r.name} ${JSON.stringify(r.from)}-${JSON.stringify(r.to)} style ${r.style ?? 'plain'} → middle cell ${mid?.kind} floor ${mid?.floor} ceiling ${mid?.ceiling} h ${mid?.floorHeight}/${mid?.ceilingHeight}`);
  expect(mid?.kind, `room ${r.name}`).toBe('floor');
}

/** Door tool (its key radio), click the wall cell; "Opens only with a switch" is set in the cell's Properties. */
export async function door(page: Page, d: DoorSpec): Promise<void> {
  if (d.tex) await brush(page, 'walls', d.tex);
  await page.locator('[data-tool="door"]').click();
  await page.getByTestId('tool-options').getByRole('radio', { name: d.key ?? 'None' }).click();
  await clickCell(page, d.at[0], d.at[1]);
  if (d.remote) {
    // Select the door's cell with the Select tool: the Properties panel's Door section has the switch.
    await page.locator('[data-tool="select"]').click();
    await clickCell(page, d.at[0], d.at[1]);
    await setToggle(page, 'prop-door-remote', true);
    await page.keyboard.press('Escape');
  }
  const c = await cell(page, d.at[0], d.at[1]);
  say(`door ${d.what} at ${d.at} → ${JSON.stringify(c?.door)} (cell ${c?.kind})`);
  expect(c?.door, `a door at ${d.at} (${d.what})`).toBeTruthy();
  if (d.key) expect(c?.door?.key).toBe(d.key.toLowerCase());
  if (d.remote) expect(c?.door?.remote).toBe(true);
}

/** Wall tool drags (shaft walls round a stair opening). */
export async function walls(page: Page, lines: [Spot, Spot][]): Promise<void> {
  await page.locator('[data-tool="wall"]').click();
  for (const [a, b] of lines) await dragCells(page, a, b);
}

/**
 * The Stairs tool as the owner now uses it: drag from the bottom to the cell under the floor above, let go. Only the
 * optional extras are touched: Tall steps, 2 wide. The floor and wall brushes are set first (ACC-2's lesson).
 */
export async function stairs(page: Page, from: Spot, to: Spot, floorTex = 'floor_concrete', wallTex = 'wall_concrete'): Promise<string[]> {
  await brush(page, 'floors', floorTex);
  await brush(page, 'walls', wallTex);
  await page.locator('[data-tool="stairs"]').click();
  const opts = page.getByTestId('tool-options');
  if ((await opts.getByRole('radio', { name: 'Tall' }).count()) === 0) await page.getByTestId('opt-stairs-more').click();
  await opts.getByRole('radio', { name: 'Tall' }).click();
  await opts.getByRole('radio', { name: '2', exact: true }).click();
  await dragCells(page, from, to);
  const col: string[] = [];
  const [x, y0, y1] = [from[0], Math.min(from[1], to[1]) - 1, Math.max(from[1], to[1]) + 1];
  for (let y = y0; y <= y1; y++) {
    const a = await cell(page, x, y);
    const b = await cell(page, x + 1, y);
    col.push(`y${y}: ${a?.kind}/${a?.floorHeight} ${b?.kind}/${b?.floorHeight}`);
  }
  say(`stairs ${JSON.stringify(from)}→${JSON.stringify(to)} on floor ${floorNow}: ${col.join(' | ')}`);
  return col;
}

// ------------------------------------------------------------------ things

/** Read-only: the things at a cell of the floor being edited. */
export async function at(page: Page, [x, y]: Spot) {
  return page.evaluate(
    ([cx, cy, f]) => window.sfm.getLevel()!.floors[f].things.filter((t) => Math.floor(t.x) === cx && Math.floor(t.y) === cy),
    [x, y, floorNow] as const,
  );
}

/** A library card (Creatures, Weapons, Objects, Story tabs), then a click on the map. Hidden: its Properties switch. */
export async function place(page: Page, tab: string, type: string, spot: Spot, opts: { hidden?: boolean; search?: string } = {}): Promise<void> {
  await openTab(page, tab);
  const box = page.getByTestId(`things-${tab}-search`);
  if (opts.search && (await box.count())) await box.fill(opts.search);
  await page.getByTestId(`thing-${type}`).first().click();
  await clickCell(page, spot[0], spot[1]);
  if (opts.search && (await box.count())) await box.fill('');
  const here = await at(page, spot);
  say(`${type} at ${spot} → ${JSON.stringify(here.map((t) => t.type))}`);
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

/** An enemy made a boss in its Properties, with a name over its health bar and its own health. */
export async function boss(page: Page, type: string, spot: Spot, name: string, health: number, search: string): Promise<void> {
  await place(page, 'enemies', type, spot, { search });
  await setToggle(page, 'prop-enemy-boss', true);
  const n = page.getByTestId('prop-enemy-name');
  await n.fill(name);
  await n.press('Enter');
  const h = page.getByTestId('prop-enemy-health');
  const base = await h.getAttribute('placeholder');
  await h.fill(String(health));
  await h.press('Enter');
  const t = (await at(page, spot)).find((x) => x.type === type);
  // A library boss (the Living reactor) is a boss by its kind: the switch reads "Always" and nothing is stored.
  const always = (await page.getByRole('checkbox', { name: 'Always' }).count()) > 0;
  say(`boss ${type} at ${spot}: props ${JSON.stringify(t?.props)} (its library health was ${base}; Boss switch ${always ? '"Always"' : 'Yes'})`);
  if (!always) expect(t?.props.boss).toBe(true);
  expect(t?.props.name).toBe(name);
}

export async function deco(page: Page, id: string, words: string, spot: Spot): Promise<void> {
  await openTab(page, 'decorations');
  await page.getByTestId('deco-search').fill(words);
  await page.getByTestId(`deco-${id}`).first().click();
  await clickCell(page, spot[0], spot[1]);
  await page.getByTestId('deco-search').fill('');
  say(`decoration ${id} at ${spot} → ${JSON.stringify((await at(page, spot)).map((t) => `${t.type}:${t.props.art}`))}`);
}

/** A wall sign beside a wall: the Words box has the cursor when it is placed; optionally a kind (template). */
export async function sign(page: Page, words: string, spot: Spot, kind?: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('thing-sign').click();
  await clickCell(page, spot[0], spot[1]);
  const text = page.getByTestId('prop-sign-text');
  await expect(text).toBeVisible();
  if (kind) await page.getByTestId('prop-sign-template').selectOption({ label: kind });
  await text.fill(words);
  await text.press('Tab');
  const here = await at(page, spot);
  say(`sign "${words}"${kind ? ` (kind ${kind})` : ''} at ${spot} → ${JSON.stringify(here.filter((t) => t.type === 'sign').map((t) => ({ props: t.props, angle: t.angle })))}`);
  expect(here.find((t) => t.type === 'sign')?.props.text).toBe(words);
}

export type Doc = { kind: string; title: string; author?: string; text: string };

/** A Document, Wall computer or Computer console: its writing window opens when it is placed. */
export async function writing(page: Page, type: 'document' | 'terminal' | 'computer', spot: Spot, doc: Doc, opts: { hidden?: boolean } = {}): Promise<void> {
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
  await shot(page, `b-doc-${doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`);
  await page.getByTestId('story-doc-done').click();
  if (opts.hidden) await setToggle(page, 'prop-hidden', true);
  const saved = await page.evaluate((t) => window.sfm.getProject()!.story.documents.find((d) => d.title === t), doc.title);
  say(`${type} "${doc.title}" at ${spot} → kind ${saved?.kind}, text ok ${saved?.pages[0]?.text === doc.text}${opts.hidden ? ', hidden' : ''}`);
  expect(saved?.pages[0]?.text).toBe(doc.text);
}

// ------------------------------------------------------------------ story: speakers, dialogues

export async function speaker(page: Page, name: string, color: string, radio = true): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-speakers-new').click();
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();
  await commit(page, 'speaker-name', name);
  await page.getByTestId('speaker-color').fill(color);
  if (radio) {
    await page.getByTestId('speaker-style').selectOption('radio');
    await setToggle(page, 'speaker-radio', true);
  }
  await page.getByTestId('story-speaker-done').click();
}

export async function newDialogue(page: Page, name: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-dialogues-new').click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  await commit(page, 'dialogue-name', name);
}

/** Line i of the open dialogue: its speaker (by name, or '' for the narrator) and words. */
export async function line(page: Page, i: number, who: string, text: string): Promise<void> {
  if ((await page.getByTestId(`dlg-line-${i}`).count()) === 0) await page.getByTestId('dialogue-add-line').click();
  await expect(page.getByTestId(`dlg-line-${i}`)).toBeVisible();
  if (who) await page.getByTestId(`dlg-line-${i}-speaker`).selectOption({ label: who });
  else await page.getByTestId(`dlg-line-${i}-speaker`).selectOption('');
  await commit(page, `dlg-line-${i}-text`, text);
}

/** Pick the option whose text starts with "Line n:" (a dialogue's "goes to" lists). */
export async function toLine(select: Locator, n: number): Promise<void> {
  const value = await select
    .locator('option')
    .filter({ hasText: new RegExp(`^Line ${n}:`) })
    .first()
    .getAttribute('value');
  expect(value, `option Line ${n}`).toBeTruthy();
  await select.selectOption(value!);
}

/** "Only said if" a flag is (or is not) set, on line i (its More… part). */
export async function lineIfFlag(page: Page, i: number, flag: string, set = true): Promise<void> {
  if ((await page.getByTestId(`dlg-line-${i}-when-if`).count()) === 0) await page.getByTestId(`dlg-line-${i}-more`).click();
  await page.getByTestId(`dlg-line-${i}-when-if`).selectOption(set ? 'flag' : 'no_flag');
  await commit(page, `dlg-line-${i}-when-flag`, flag);
}

/** Read the dialogue box once it has typed everything (the preview types the words out). */
export async function words(page: Page): Promise<string> {
  const t = page.getByTestId('dialogue-text');
  await expect(t).toHaveAttribute('data-full', 'yes', { timeout: 15_000 });
  return (await t.innerText()).trim();
}

// ------------------------------------------------------------------ story: cutscenes and events

/** A story window's "Pick …" button, then a click on the map; the window comes back. */
export async function pickCell(page: Page, testId: string, [x, y]: Spot, dialog: string): Promise<void> {
  await page.getByTestId(testId).click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await clickCell(page, x, y);
  await expect(page.getByTestId(dialog)).toBeVisible();
}

/** An area for an event. The pick banner covers the top rows of the map: drag from the lower corner up. */
export async function pickArea(page: Page, testId: string, from: Spot, to: Spot, dialog: string): Promise<void> {
  await page.getByTestId(testId).click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  const a: Spot = [Math.min(from[0], to[0]), Math.max(from[1], to[1])];
  const b: Spot = [Math.max(from[0], to[0]), Math.min(from[1], to[1])];
  await dragCells(page, a, b);
  await expect(page.getByTestId(dialog)).toBeVisible();
}

export async function number(input: Locator, v: number): Promise<void> {
  await input.fill(String(v));
  await input.press('Enter');
}

export async function newCutscene(page: Page, name: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  await commit(page, 'cutscene-name', name);
}

export async function step(page: Page, kind: string): Promise<Locator> {
  const n = await page.getByTestId('story-cutscene-dialog').locator('.story-card.compact').count();
  await page.getByTestId('cutscene-add-kind').selectOption(kind);
  await page.getByTestId('cutscene-add-step').click();
  const card = page.getByTestId(`cutscene-step-${n}`);
  await expect(card).toBeVisible();
  return card;
}

export async function fade(page: Page, out: boolean, seconds: number): Promise<void> {
  const card = await step(page, 'fade');
  await card.getByRole('radio', { name: out ? 'To black' : 'Back from black' }).click();
  await number(card.locator('input.num'), seconds);
}

export async function caption(page: Page, text: string, seconds: number): Promise<void> {
  const card = await step(page, 'text');
  const id = await card.getAttribute('data-testid');
  await commit(page, `${id}-text`, text);
  await number(card.locator('input.num'), seconds);
}

export async function camera(page: Page, spot: Spot, looks: string, seconds: number): Promise<void> {
  const card = await step(page, 'camera');
  const id = await card.getAttribute('data-testid');
  await pickCell(page, `${id}-place`, spot, 'story-cutscene-dialog');
  await card.locator('label.mini-field', { hasText: 'Looks' }).locator('select').selectOption({ label: looks });
  await number(card.locator('label.mini-field', { hasText: 'Over' }).locator('input'), seconds);
}

/** A "Change the darkness" step or action (its slider: the value the map's Darkness setting takes). */
export async function light(page: Page, card: Locator, testId: string, level: number): Promise<void> {
  await page.getByTestId(testId).fill(String(level));
  say(`light ${testId} → "${(await card.innerText()).replace(/\s+/g, ' ').slice(0, 80)}"`);
}

export async function cutLight(page: Page, level: number): Promise<void> {
  const card = await step(page, 'light');
  await light(page, card, `${await card.getAttribute('data-testid')}-light`, level);
}

export async function cutWait(page: Page, seconds: number): Promise<void> {
  await number((await step(page, 'wait')).locator('input.num'), seconds);
}

export async function cutSound(page: Page, sound: string): Promise<void> {
  const card = await step(page, 'sound');
  await page.getByTestId(`${await card.getAttribute('data-testid')}-sound`).selectOption(sound);
}

export async function cutDialogue(page: Page, name: string): Promise<void> {
  const card = await step(page, 'dialogue');
  await page.getByTestId(`${await card.getAttribute('data-testid')}-dialogue`).selectOption({ label: name });
}

export async function doneCutscene(page: Page, name: string): Promise<void> {
  await shot(page.getByTestId('story-cutscene-dialog'), `b-cut-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`);
  await page.getByTestId('story-cutscene-done').click();
  const c = await page.evaluate((n) => window.sfm.getLevel()!.story.cutscenes.find((x) => x.name === n), name);
  say(`cutscene "${name}" → ${JSON.stringify(c?.steps.map((s) => s.do))}`);
  expect(c, name).toBeTruthy();
}

export async function newEvent(page: Page, name: string, trigger: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await commit(page, 'event-name', name);
  await page.getByTestId('event-trigger').selectOption(trigger);
}

/** Add an action to the open event; returns its index. */
export async function action(page: Page, kind: string): Promise<number> {
  const n = await page.getByTestId('story-event-dialog').locator('.story-card.compact').count();
  await page.getByTestId('event-add-kind').selectOption(kind);
  await page.getByTestId('event-add-action').click();
  await expect(page.getByTestId(`event-action-${n}`)).toBeVisible();
  return n;
}

export async function message(page: Page, text: string): Promise<void> {
  const i = await action(page, 'message');
  await commit(page, `event-action-${i}-text`, text);
}

export async function flagOn(page: Page, flag: string): Promise<void> {
  const i = await action(page, 'flag');
  await commit(page, `event-action-${i}-flag`, flag);
}

export async function doneEvent(page: Page, name: string): Promise<void> {
  await shot(page.getByTestId('story-event-dialog'), `b-ev-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`);
  await page.getByTestId('story-event-done').click();
  const ev = await page.evaluate((n) => window.sfm.getLevel()!.story.events.find((e) => e.name === n), name);
  say(`event "${name}" → ${JSON.stringify(ev)}`);
  expect(ev, name).toBeTruthy();
}

export { floorNow };
