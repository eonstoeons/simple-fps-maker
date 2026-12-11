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

test('a 5-map zombie campaign: plan, change, build, save and reopen, play map 1 to the exit, map 2 starts with its story, export', async ({ page }) => {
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
  await expect(page.getByTestId('cg-note')).toContainText('Mission 3 changed');
  expect(await page.getByTestId('cg-mission-0').innerText()).toBe(before0);
  console.log('mission 3 before:', before2.replace(/\s+/g, ' '), '| after:', (await page.getByTestId('cg-mission-2').innerText()).replace(/\s+/g, ' '));
  await page.getByTestId('cg-tabs').locator('button', { hasText: 'World and people' }).click();
  await expect(page.getByTestId('cg-bible')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/3-bible.png` });
  await page.getByTestId('cg-tabs').locator('button', { hasText: 'Checks' }).click();
  await expect(page.getByTestId('cg-originality')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-checks.png` });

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
      first: { name: first.name, intro: seq(first.story.intro)?.slides[0]?.title ?? null, objectives: (first.story.objectives ?? []).map((o) => o.text) },
      second: { id: second.id, name: second.name, intro: seq(second.story.intro)?.slides[0]?.title ?? null },
      docs: p.story.documents.filter((d) => d.id.startsWith('doc_b_')).length,
      dialogues: p.story.dialogues.length,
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
  expect(info.first.intro).toBeTruthy();
  expect(info.second.intro).toBeTruthy();
  expect(info.first.objectives.length).toBeGreaterThan(0);
  expect(info.docs).toBeGreaterThan(4);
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

  // Play the campaign: map 1 to its exit, then map 2 starts with its own intro card.
  expect(await page.evaluate((c) => window.sfm.play.startGame('campaign:' + c), info.campaign)).toBe(true);
  const slides: string[] = [];
  await toPlay(page, slides);
  await page.screenshot({ path: `${SHOTS}/6-map1.png` });
  console.log('slides before map 1:', JSON.stringify(slides));
  expect(slides).toContain(info.first.intro);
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
  // Reaching the exit plays the mission's last words first (a dialogue on "finish"); talk through them.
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
  expect(after).toContain(info.second.intro);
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
