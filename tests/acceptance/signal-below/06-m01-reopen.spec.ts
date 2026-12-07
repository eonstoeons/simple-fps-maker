/**
 * THE SIGNAL BELOW, Part 12: save, close and reopen. Opens the backup of 04 (MISSION 01 built), saves, closes the
 * project (Open → the home screen), reopens it from its card, then reloads the browser page and opens it again; each
 * time a read-only digest of the project (sfm.getProject) is compared with the one before. Then an edit after
 * reopening (a health vial), saved and reopened; and the game's progress (title screen → New game, then Continue
 * after reopening). Ends with a backup: .agents/acceptance/signal-below-06-m01-reopened.sfm.
 */
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { BACKUPS, backup, clickCell, collectErrors, importBackup, note, openTab, pickFloor, save, serious, shot } from './helpers';
import { EPISODES, MAPS, PROJECT } from './names';

/** Read-only digest of what Part 12 says must survive. */
async function digest(page: Page) {
  return page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = p.levels[0];
    const things = l.floors.flatMap((f, i) => f.things.map((t) => `${i}:${t.type}@${Math.floor(t.x)},${Math.floor(t.y)}${t.props.hidden ? ' hidden' : ''}${t.type === 'sign' ? ` "${t.props.text}"` : ''}`)).sort();
    const doors = l.floors.flatMap((f, i) => f.cells.flatMap((c, j) => (c.door ? [`${i}:${j % f.width},${Math.floor(j / f.width)} ${c.door.texture} ${c.door.key ?? '-'}`] : [])));
    const assetIds = new Set(p.assets.map((a) => a.id));
    const refs: string[] = [];
    for (const lv of p.levels) {
      if (lv.environment?.music && !assetIds.has(lv.environment.music)) refs.push(`map music ${lv.environment.music}`);
      for (const e of lv.story.events)
        for (const a of e.actions) {
          if (a.do === 'music' && a.asset && !assetIds.has(a.asset)) refs.push(`event ${e.name} music ${a.asset}`);
          if (a.do === 'dialogue' && !p.story.dialogues.some((d) => d.id === a.id)) refs.push(`event ${e.name} dialogue ${a.id}`);
          if (a.do === 'cutscene' && !lv.story.cutscenes.some((c) => c.id === a.id)) refs.push(`event ${e.name} cutscene ${a.id}`);
          if ((a.do === 'show' || a.do === 'hide') && !lv.floors.some((f) => f.things.some((t) => t.id === a.thing))) refs.push(`event ${e.name} thing ${a.thing}`);
        }
      for (const c of lv.story.cutscenes)
        for (const s of c.steps) if (s.do === 'dialogue' && !p.story.dialogues.some((d) => d.id === s.id)) refs.push(`cutscene ${c.name} dialogue ${s.id}`);
    }
    for (const lv of p.levels)
      for (const f of lv.floors)
        for (const t of f.things) if (typeof t.props.doc === 'string' && !p.story.documents.some((d) => d.id === t.props.doc)) refs.push(`thing ${t.id} document ${t.props.doc}`);
    return {
      name: p.name,
      maps: p.levels.map((x) => `${x.name} (${x.floors.length} floors)`),
      episodes: p.episodes.map((e) => `${e.name}: ${e.levels.map((id) => p.levels.find((x) => x.id === id)?.name ?? `missing ${id}`).join(', ')}`),
      campaigns: p.campaigns.map((c) => `${c.name}: ${c.episodes.length} episodes`),
      speakers: p.story.speakers.length,
      dialogues: p.story.dialogues.map((d) => `${d.name}: ${d.lines.length} lines, ${d.lines.reduce((n, x) => n + x.choices.length, 0)} choices, ${d.lines.filter((x) => x.when).length} conditions`),
      documents: p.story.documents.map((d) => `${d.title}: ${d.pages.map((x) => x.text.length).join('+')} letters`),
      events: l.story.events.map((e) => `${e.name} [${e.trigger.kind}] ${e.actions.map((a) => a.do).join('+')}`),
      cutscenes: l.story.cutscenes.map((c) => `${c.name}: ${c.steps.length} steps`),
      objectives: (l.story.objectives ?? []).map((o) => `${o.text} (${o.goal})`),
      startWeapons: Object.entries(p.settings.weapons ?? {})
        .filter(([, w]) => (w as { start?: boolean }).start)
        .map(([k]) => k),
      assets: p.assets.map((a) => `${a.kind}:${a.name}`),
      things: things.length,
      thingList: things,
      doors,
      brokenRefs: refs,
    };
  });
}

function compare(a: Awaited<ReturnType<typeof digest>>, b: Awaited<ReturnType<typeof digest>>): string[] {
  const diff: string[] = [];
  for (const k of Object.keys(a) as (keyof typeof a)[]) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) diff.push(`${k}: ${JSON.stringify(a[k]).slice(0, 200)} → ${JSON.stringify(b[k]).slice(0, 200)}`);
  return diff;
}

/** Close the project as an owner does: the toolbar's Open button, which goes to the home screen. */
async function close(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    if (await page.getByTestId('home').waitFor({ timeout: 10_000 }).then(() => true, () => false)) return;
    note(`06: the toolbar's Open button did not show the home screen (try ${i + 1})`);
  }
  throw new Error("the toolbar's Open button did not go to the home screen");
}

/** Episodes tab → the campaign's Play button (it starts at the campaign's title screen). */
async function playCampaign(page: Page): Promise<void> {
  await openTab(page, 'campaigns');
  await page.getByTestId('campaigns-list').getByRole('button', { name: `Play ${PROJECT}`, exact: true }).click();
  // Missions 02 and 03 are empty maps until phase B: the campaign may refuse to start. Then MISSION 01's own Play.
  const notReady = page.getByRole('dialog', { name: 'Not ready to play yet' });
  const refused = await notReady.waitFor({ timeout: 3000 }).then(() => true, () => false);
  if (refused) {
    note(`06: the campaign's Play: ${(await notReady.innerText()).replace(/\s+/g, ' ')}`);
    await shot(page, 'p12-03-campaign-not-ready');
    await notReady.getByRole('button', { name: 'OK' }).click();
    note(`06: playing the episode ${EPISODES[0]} instead (its own Play button)`);
    await page.getByRole('button', { name: `Play ${EPISODES[0]}`, exact: true }).click();
  }
}

async function reopen(page: Page): Promise<void> {
  await expect(page.getByTestId('home')).toBeVisible();
  const cards = page.getByTestId('project-card');
  note(`06: home lists ${await cards.count()} project(s): ${JSON.stringify(await cards.allInnerTexts())}`);
  await page.getByRole('button', { name: `Open ${PROJECT}` }).first().click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
}

test('part 12: save, close, reopen; edit and play after reopening', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-04-m01-story.sfm'));
  const before = await digest(page);
  note(`06: digest before: ${JSON.stringify({ ...before, thingList: undefined, doors: before.doors.length })}`);
  expect(before.brokenRefs, 'no broken references after import').toEqual([]);
  await save(page);

  // Close (the Open button goes to the home screen) and reopen from the project's card.
  await close(page);
  await shot(page, 'p12-01-home');
  await reopen(page);
  const after = await digest(page);
  const d1 = compare(before, after);
  note(`06: after close and reopen: ${d1.length ? d1.join(' | ') : 'identical'}`);
  expect(d1).toEqual([]);

  // Reload the browser page (like closing the tab and coming back), then open it again.
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible({ timeout: 60_000 });
  // What shows after the reload, over the first seconds (the app may open the last project by itself).
  const seen: string[] = [];
  for (let i = 0; i < 16; i++) {
    const now = (await page.getByTestId('editor').isVisible().catch(() => false)) ? 'editor' : (await page.getByTestId('home').isVisible().catch(() => false)) ? 'home' : 'loading';
    if (seen.at(-1) !== now) seen.push(now);
    await page.waitForTimeout(250);
  }
  note(`06: after a page reload the screens were: ${seen.join(' → ')}`);
  if (await page.getByTestId('editor').isVisible()) note('06: after a page reload the editor opened the project by itself');
  else await reopen(page);
  const after2 = await digest(page);
  const d2 = compare(before, after2);
  note(`06: after a page reload: ${d2.length ? d2.join(' | ') : 'identical'}`);
  expect(d2).toEqual([]);
  const problems = await serious(page);
  note(`06: problems after reopening: ${JSON.stringify(problems)}`);
  await shot(page, 'p12-02-reopened');

  // Editing after reopening: a health vial in reception, saved, closed, reopened.
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();
  await pickFloor(page, 0);
  await openTab(page, 'objects');
  await page.getByTestId('thing-pickup_vial').click();
  await clickCell(page, 24, 24);
  await save(page);
  await close(page);
  await reopen(page);
  const after3 = await digest(page);
  const added = after3.thingList.filter((t) => !before.thingList.includes(t));
  note(`06: edit after reopening, then close and reopen: added ${JSON.stringify(added)}`);
  expect(added).toEqual(['0:pickup_vial@24,24']);

  // Progress after reopening: the campaign from its title screen (Episodes tab → the campaign's Play); New game; leave;
  // reopen; the title offers Continue.
  await playCampaign(page);
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'p12-03-title');
  const titleBefore = (await page.getByTestId('title-screen').innerText()).replace(/\s+/g, ' ');
  note(`06: title screen: ${titleBefore.slice(0, 300)}`);
  await page.getByTestId('title-new').click();
  // Episode choice, card or story screens before the map: go on with the first button offered.
  for (let i = 0; i < 12; i++) {
    const running = await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2);
    if (running) break;
    const screen = await page.evaluate(() => window.sfm.shell.screen());
    note(`06: game screen "${screen}": ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`);
    await shot(page, `p12-04-screen-${i}`);
    // The game's own screens only (the editor's buttons are behind them): the episode card's Go, a story screen's next.
    const next = page.getByTestId('episode-card-go').or(page.getByTestId('story-next')).or(page.getByTestId('episode-done-go')).first();
    if (await next.isVisible().catch(() => false)) await next.click();
    else await page.keyboard.press('Space');
    await page.waitForTimeout(800);
  }
  const st = await page.evaluate(() => window.sfm.play.state());
  note(`06: the game is on ${st ? `"${st.floorName}" at ${st.x.toFixed(1)},${st.y.toFixed(1)}` : 'no map'}`);
  await page.waitForTimeout(1500);
  await shot(page, 'p12-05-whole-game-started');
  // Esc skips the opening cutscene (and a dialogue line), then opens the pause menu.
  for (let i = 0; i < 8 && !(await page.getByTestId('play-menu').isVisible().catch(() => false)); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
  }
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-exit').first().click();
  await expect(page.getByTestId('editor').or(page.getByTestId('title-screen')).first()).toBeVisible();
  if (await page.getByTestId('title-screen').isVisible().catch(() => false)) {
    note('06: leaving the map went back to the title screen; its "Back to the editor"');
    await page.getByTestId('title-exit').click();
    await expect(page.getByTestId('title-screen')).toBeHidden();
  }
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  await close(page);
  await reopen(page);
  await playCampaign(page);
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 30_000 });
  const titleAfter = (await page.getByTestId('title-screen').innerText()).replace(/\s+/g, ' ');
  await shot(page, 'p12-06-title-after-reopen');
  note(`06: title screen after reopening: ${titleAfter.slice(0, 300)}`);
  // (GameShell.tsx: the title keeps no save while playing from the editor, so no Continue is expected here.)
  note(`06: RESULT progress after reopening: ${/Continue/i.test(titleAfter) ? 'Continue offered' : 'no Continue (the editor keeps no game save: GameShell.tsx `saved = inEditor ? null : …`)'}`);
  await page.getByTestId('title-exit').click();
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, 'p12-07-back-in-editor');
  note(`06: back in the editor: ${(await page.locator('header, [role=banner]').first().innerText().catch(() => '')).replace(/\s+/g, ' ')}`);
  await backup(page, 'signal-below-06-m01-reopened.sfm');
  note(`06: console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
