/**
 * CMP: Generate campaign in the real window: a 5-map zombie campaign planned, changed (a mission locked, another made
 * again), built; saved and reopened with its plan; then played from the title screen: map 1 to its exit, and map 2
 * starts with its own story (its intro card). Last, the game exports as one page.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(300_000);
const SHOTS = process.env.SFM_SHOTS ?? '.agents/camp/shots';

/** Click through title, cards, story screens and dialogues until the map is running. */
async function toPlay(page: Page, slides: string[]): Promise<void> {
  for (let k = 0; k < 80; k++) {
    const running = await page.evaluate(() => {
      const s = window.sfm.play.state();
      return (
        !!s &&
        s.frames > 2 &&
        !s.finished &&
        !document.querySelector(
          '[data-testid="story-sequence"],[data-testid="episode-card"],[data-testid="title-screen"],[data-testid="play-next"],[data-testid="episode-done"]',
        )
      );
    });
    if (running) return;
    const title = page.getByTestId('story-slide-title');
    if (await title.isVisible().catch(() => false)) slides.push((await title.textContent()) ?? '');
    for (const id of ['title-new', 'episode-card-go', 'episode-done-go', 'story-next', 'play-next']) {
      const b = page.getByTestId(id);
      if (await b.isVisible().catch(() => false)) {
        await b.click().catch(() => undefined);
        break;
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('the map never started');
}

// GAMEPLAY (owner, 2026-12-11): the campaign is gameplay only: no intro cards, people, dialogue or notes are written.
test('a 5-map zombie campaign: plan, change, build, save and reopen, play map 1 to the exit, map 2 starts, export', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('CMP campaign', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');

  // Choose.
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await page.getByTestId('cg-preset').selectOption('classic-zombie');
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('5');
  await len.press('Enter');
  await page.getByTestId('cg-seed').fill('BROWSER5');
  await page.screenshot({ path: `${SHOTS}/1-choices.png` });

  // Plan, then change: lock mission 1, make mission 3 again.
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });
  // The originality check's summary (ORIG's part) is shown with the plan, in plain words.
  await expect(page.getByTestId('originality-summary')).toBeVisible();
  await expect(page.getByTestId('originality-summary-text')).toHaveText(/^Originality check: /);
  await expect(page.getByTestId('originality-summary')).toContainText('not a legal clearance');
  await expect(page.getByTestId('cg-mission-4')).toBeVisible();
  await expect(page.getByTestId('cg-mission-5')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/2-outline.png` });
  const before0 = await page.getByTestId('cg-mission-0').innerText();
  const before2 = await page.getByTestId('cg-mission-2').innerText();
  await page.getByTestId('cg-lock-0').click();
  await expect(page.getByTestId('cg-new-mission-0')).toBeDisabled();
  await page.getByTestId('cg-new-mission-2').click();
  await expect(page.getByTestId('cg-note')).toContainText('Map 3 will be made again');
  expect(await page.getByTestId('cg-mission-0').innerText()).toBe(before0);
  console.log('mission 3 before:', before2.replace(/\s+/g, ' '), '| after:', (await page.getByTestId('cg-mission-2').innerText()).replace(/\s+/g, ' '));
  // No story pages in the plan: no world and people, no story checks.
  await expect(page.getByTestId('cg-tabs')).not.toContainText('World and people');
  await expect(page.getByTestId('cg-tabs')).not.toContainText('Checks');
  await expect(page.getByTestId('cg-bible')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/3-plan.png` });

  // Build.
  const t0 = Date.now();
  await page.getByTestId('cg-build').click();
  // It says how far it is while it builds (a map at a time), then closes.
  const progress = await page
    .getByTestId('cg-progress')
    .textContent({ timeout: 5_000 })
    .catch(() => null);
  console.log('progress note:', progress);
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0, { timeout: 180_000 });
  console.log('build took', Date.now() - t0, 'ms');
  const info = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const r = p.campaignPlans![0];
    const c = p.campaigns.find((x) => x.id === r.campaignId)!;
    const lv = (id: string) => p.levels.find((l) => l.id === id)!;
    const first = lv(r.built[0].levelId);
    const second = lv(r.built[1].levelId);
    const seq = (id: string | null) => p.story.sequences.find((s) => s.id === id);
    return {
      maps: p.levels.length,
      start: p.settings.startLevelId,
      names: p.levels.map((l) => l.name),
      built: r.built.length,
      campaign: c.id,
      episodes: c.episodes.length,
      chapters: r.bible.plan.chapters.length,
      locks: r.bible.locks.length,
      first: { name: first.name, intro: seq(first.story.intro)?.slides[0]?.title ?? null, objectives: (first.story.objectives ?? []).map((o) => o.goal) },
      second: { id: second.id, name: second.name, intro: seq(second.story.intro)?.slides[0]?.title ?? null },
      docs: p.story.documents.length,
      dialogues: p.story.dialogues.length,
      sequences: p.story.sequences.length,
      speakers: p.story.speakers.length,
      npcs: p.levels.flatMap((l) => l.floors.flatMap((f) => f.things)).filter((t) => t.type === 'npc' || t.type === 'document').length,
      cards: [c.intro, c.ending, ...p.episodes.map((e) => e.intro)].filter(Boolean).length,
    };
  });
  console.log(JSON.stringify(info));
  expect(info.built).toBe(5);
  // The new project's blank Map 1 made way: only the campaign's maps, and the game starts on the first.
  expect(info.maps).toBe(5);
  expect(info.names).not.toContain('Map 1');
  expect(info.start).toBe(await page.evaluate(() => window.sfm.getProject()!.campaignPlans![0].built[0].levelId));
  expect(info.episodes).toBe(info.chapters);
  expect(info.locks).toBe(1);
  // Gameplay only: the one objective is the exit; no cards, people, dialogue or notes.
  expect(info.first.intro).toBeNull();
  expect(info.second.intro).toBeNull();
  expect(info.first.objectives).toEqual(['exit']);
  expect({ docs: info.docs, dialogues: info.dialogues, sequences: info.sequences, speakers: info.speakers, npcs: info.npcs, cards: info.cards }).toEqual({
    docs: 0,
    dialogues: 0,
    sequences: 0,
    speakers: 0,
    npcs: 0,
    cards: 0,
  });
  await page.screenshot({ path: `${SHOTS}/5-built.png` });
  // One Undo takes the whole campaign away and gives the blank Map 1 back; Redo brings the campaign again.
  const undone = await page.evaluate(() => {
    window.sfm.undo();
    const p = window.sfm.getProject()!;
    const u = { maps: p.levels.map((l) => l.name), plans: (p.campaignPlans ?? []).length };
    window.sfm.redo();
    const q = window.sfm.getProject()!;
    return { ...u, again: q.levels.length };
  });
  expect(undone).toEqual({ maps: ['Map 1'], plans: 0, again: 5 });

  // Save, reopen: the plan is still there and opens in the window.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  // The editor reopens the last project (Settings: reopen last, on by default), or shows home: either way, open it.
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  const kept = await page.evaluate(() => {
    const r = window.sfm.getProject()!.campaignPlans?.[0];
    return r ? { built: r.built.length, missions: r.bible.outline.length, locks: r.bible.locks.length } : null;
  });
  expect(kept).toEqual({ built: 5, missions: 5, locks: 1 });
  await openTab(page, 'maps');
  await page.getByTestId(`campaign-plan-${info.campaign}`).click();
  await expect(page.getByTestId('cg-outline')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0);

  // Play the campaign: map 1 to its exit, then map 2 starts (no story cards on the way).
  expect(await page.evaluate((c) => window.sfm.play.startGame('campaign:' + c), info.campaign)).toBe(true);
  const slides: string[] = [];
  await toPlay(page, slides);
  await page.screenshot({ path: `${SHOTS}/6-map1.png` });
  console.log('slides before map 1:', JSON.stringify(slides));
  expect(slides).toEqual([]);
  const exit = await page.evaluate(() => {
    const at = window.sfm.shell.position()!;
    const l = window.sfm.getProject()!.levels.find((x) => x.id === at.levelId);
    const t = l?.floors.flatMap((f, k) => f.things.map((x) => ({ ...x, floor: k }))).find((x) => x.type === 'exit');
    return t ? { x: t.x, y: t.y, floor: t.floor, level: at.levelId } : null;
  });
  expect(exit).not.toBeNull();
  expect(exit!.level).toBe(await page.evaluate(() => window.sfm.getProject()!.campaignPlans![0].built[0].levelId));
  await page.evaluate((e) => {
    const p = window.sfm.play;
    p.holdTime(true);
    // Things stand at their own point (a cell's centre is n.5).
    p.teleport(e!.x, e!.y, e!.floor);
    p.simulate({}, 0.2);
  }, exit);
  // Reaching the exit ends the map (a dialogue, if any, is talked through).
  const ended = await page.evaluate(() => {
    const p = window.sfm.play;
    const said: string[] = [];
    for (let k = 0; k < 60 && !p.state()?.finished; k++) {
      const d = p.dialogue();
      if (d) {
        said.push(d.line.text);
        if (d.choices.length) p.choose(0);
        else p.dialogueNext();
      }
      p.simulate({}, 0.3);
    }
    return { finished: !!p.state()?.finished, said, pos: p.state() ? [p.state()!.x, p.state()!.y] : null };
  });
  console.log('map 1 end:', JSON.stringify(ended).slice(0, 600));
  await expect
    .poll(() => page.evaluate(() => !!window.sfm.play.state()?.finished || !!document.querySelector('[data-testid="play-next"],[data-testid="episode-done"]')))
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/6b-map1-done.png` });
  const after: string[] = [];
  await toPlay(page, after);
  const now = await page.evaluate(() => window.sfm.shell.position()?.levelId);
  console.log('slides between map 1 and map 2:', JSON.stringify(after));
  expect(now).toBe(info.second.id);
  expect(after).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/7-map2.png` });
  await page.evaluate(() => window.sfm.play.stop());

  // Export: one page with the campaign in it.
  const f = await page.evaluate(async () => {
    const r = await window.sfm.exportGame();
    return { name: r?.name ?? '', bytes: r?.bytes ?? 0, error: r ? null : window.sfm.lastError() };
  });
  console.log('export:', JSON.stringify(f));
  expect(f.bytes).toBeGreaterThan(100_000);
  expect(errors).toEqual([]);
});

// GAMEPLAY (owner, 2026-12-11): every customization stays; story controls are gone; one click makes every map.
test('Generate N maps in one step: every choice is still there, no story controls, all maps built and playable', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('CMP one step', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  for (const id of [
    'cg-preset',
    'cg-genre',
    'cg-genre2',
    'cg-outbreak',
    'cg-length-kind',
    'cg-length',
    'cg-size',
    'cg-difficulty',
    'cg-enemy-density',
    'cg-powerups',
    'cg-checkpoints',
    'cg-combat',
    'cg-explore',
    'cg-horror',
    'cg-seed',
    'cg-plan',
    'cg-generate',
  ])
    await expect(page.getByTestId(id), id).toBeVisible();
  for (const id of ['cg-story', 'cg-docs', 'cg-narrator']) await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByTestId('cg-gameplay-note')).toContainText('No story is written for you');
  await page.getByTestId('cg-preset').selectOption('classic-zombie');
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('7');
  await len.press('Enter');
  await page.getByTestId('cg-seed').fill('ONESTEP7');
  await expect(page.getByTestId('cg-generate')).toContainText('Generate 7 maps');
  await page.screenshot({ path: `${SHOTS}/8-one-step.png` });
  await page.getByTestId('cg-generate').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0, { timeout: 300_000 });
  const r = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const rec = p.campaignPlans![0];
    const ids = rec.built.map((b) => b.levelId);
    const c = p.campaigns.find((x) => x.id === rec.campaignId)!;
    const order = c.episodes.flatMap((e) => p.episodes.find((x) => x.id === e)!.levels);
    return {
      built: ids.length,
      inOrder: JSON.stringify(order) === JSON.stringify(ids),
      gameplayOnly: !!rec.bible.settings.gameplayOnly,
      story: p.story.documents.length + p.story.dialogues.length + p.story.sequences.length + p.story.speakers.length,
      problems: window.sfm.checkCampaign(c.id)?.problems ?? ['no check'],
    };
  });
  console.log(JSON.stringify(r));
  expect(r).toEqual({ built: 7, inOrder: true, gameplayOnly: true, story: 0, problems: [] });
  expect(errors).toEqual([]);
});
