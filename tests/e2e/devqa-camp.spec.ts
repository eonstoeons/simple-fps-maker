/**
 * DEVQA integration: the campaign generator (CAMP + STORY + LVL) end to end, where the owner clicks.
 * Maps → Generate a campaign → length and seed → Plan → Build; the maps, episodes and story in the project; one Undo
 * takes the whole campaign away and Redo brings it back; the first map in 3D and in Playtest; save → reload; the plan
 * opened again and built again replaces (never doubles) its maps; a second campaign leaves the first one's story alone
 * (DQA-5); the exported game offline starts the campaign.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 60_000 });
const OUT = resolve('.agents/devqa/shots');

const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
        )
      : v;

const projectSummary = (page: Page) =>
  page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return {
      levels: p.levels.map((l) => l.id),
      episodes: p.episodes.map((e) => ({ id: e.id, levels: e.levels.length })),
      campaigns: p.campaigns.length,
      plans:
        (p as unknown as { campaignPlans?: { id: string; built: { levelId: string }[] }[] }).campaignPlans?.map((r) => ({
          id: r.id,
          built: r.built.map((b) => b.levelId),
        })) ?? [],
      docs: p.story.documents.length,
      dialogues: p.story.dialogues.length,
    };
  });

/** The story items a set of maps point at (documents, dialogues, sequences, speakers), as text. */
const storyOf = (page: Page, ids: string[]) =>
  page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    const levels = p.levels.filter((l) => ids.includes(l.id));
    const text = JSON.stringify(levels.map((l) => ({ s: l.story, t: l.floors.map((f) => f.things.map((t) => t.props)) })));
    const refs = new Set([...text.matchAll(/"((?:doc|dlg|spk|seq|sld|evt|chc|lin)_[a-z0-9_]+)"/g)].map((m) => m[1]));
    const pick = <T extends { id: string }>(l: readonly T[]) => l.filter((x) => refs.has(x.id));
    return JSON.stringify([pick(p.story.documents), pick(p.story.dialogues), pick(p.story.sequences), pick(p.story.speakers)]);
  }, ids);

async function planAndBuild(page: Page, seed: string, length: number): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  const box = page.getByTestId('cg-length').locator('input');
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(length));
  await page.keyboard.press('Enter');
  await page.getByTestId('cg-seed').fill(seed);
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-build')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('cg-build')).toContainText(`Build ${length} map`, { timeout: 60_000 });
  await page.getByTestId('cg-build').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeHidden({ timeout: 120_000 });
}

test('CAMP: plan and build a 4-map campaign, undo/redo, 3D, Playtest, save and reload, build again, a second campaign, export and play offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('DEVQA CAMP', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  const empty = await projectSummary(page);

  // 1-3. Plan and build.
  const t0 = Date.now();
  await planAndBuild(page, 'DQA-CAMP-1', 4);
  console.log(`[DQA] 4-map campaign built in ${Date.now() - t0} ms (plan + build, with the clicks)`);
  const a = await projectSummary(page);
  expect(a.levels.length, 'four maps added').toBe(empty.levels.length + 4);
  expect(a.plans.length, 'the plan is kept in the project').toBe(1);
  const aMaps = a.plans[0].built;
  expect(aMaps.length).toBe(4);
  expect(a.campaigns).toBeGreaterThan(empty.campaigns);
  // Every built map passes the map check (no errors).
  const probs = await page.evaluate((ids) => {
    const out: string[] = [];
    for (const id of ids) {
      window.sfm.switchMap(id);
      out.push(
        ...window.sfm
          .problems()
          .filter((p) => p.severity === 'error')
          .map((p) => `${id}: ${p.message}`),
      );
    }
    return out;
  }, aMaps);
  expect(probs, 'map check errors on the built maps').toEqual([]);
  // GAMEPLAY (owner, 2026-12-11): generated maps carry no story (no documents, dialogues, cards or speakers).
  const storyA = await storyOf(page, aMaps);
  expect(storyA, 'the maps carry no generated story').toBe('[[],[],[],[]]');

  // 4. One Undo takes the whole campaign away; Redo brings it back the same.
  const full = JSON.stringify(sorted(await page.evaluate(() => window.sfm.getProject())));
  await page.keyboard.press('Escape');
  await page
    .locator('body')
    .click({ position: { x: 5, y: 5 } })
    .catch(() => {});
  await page.evaluate(() => window.sfm.undo());
  await expect.poll(async () => (await projectSummary(page)).levels.length).toBe(empty.levels.length);
  expect((await projectSummary(page)).plans.length, 'undo takes the plan record too').toBe(0);
  await page.evaluate(() => window.sfm.redo());
  await expect.poll(async () => (await projectSummary(page)).levels.length).toBe(a.levels.length);
  expect(JSON.stringify(sorted(await page.evaluate(() => window.sfm.getProject()))), 'redo brings back the same').toBe(full);

  // 5. The first map in 3D, and in Playtest.
  await page.evaluate((id) => window.sfm.switchMap(id), aMaps[0]);
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByTestId('view-mode-map').click();
  expect(await page.evaluate(() => window.sfm.play.start())).toBeTruthy();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // 6. Save → reload: the same project, plan included.
  // A repeated id is renamed when the file is read back, cutting whatever pointed at it: list any before saving.
  const repeated = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const seen = new Map<string, number>();
    const add = (kind: string, id: string) => seen.set(`${kind} ${id}`, (seen.get(`${kind} ${id}`) ?? 0) + 1);
    for (const d of p.story.dialogues) {
      add('dialogue', d.id);
      for (const l of d.lines) add('line', l.id);
    }
    for (const d of p.story.documents) add('document', d.id);
    for (const d of p.story.sequences) add('sequence', d.id);
    for (const d of p.story.speakers) add('speaker', d.id);
    return [...seen].filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`);
  });
  console.log(`[DQA] repeated story ids before saving: ${repeated.length} ${repeated.slice(0, 6).join('; ')}`);
  expect.soft(repeated, 'story ids used more than once').toEqual([]);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  // Saving stamps the time it was saved (updatedAt): everything else must come back as it was.
  const reopened = JSON.stringify(sorted({ ...(await page.evaluate(() => window.sfm.getProject())), updatedAt: JSON.parse(full).updatedAt }));
  if (reopened !== full) {
    const diffs: string[] = [];
    const walk = (x: unknown, y: unknown, path: string) => {
      if (diffs.length >= 12) return;
      if (typeof x !== typeof y || x === null || y === null || typeof x !== 'object') {
        if (x !== y) diffs.push(`${path}: ${JSON.stringify(x)?.slice(0, 70)} -> ${JSON.stringify(y)?.slice(0, 70)}`);
        return;
      }
      for (const k of new Set([...Object.keys(x as object), ...Object.keys(y as object)]))
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(JSON.parse(full), JSON.parse(reopened), '');
    console.log(`[DQA] campaign project changed by save + reload: ${diffs.join(' | ')}`);
  }
  expect.soft(reopened === full, 'the campaign project is the same after save and reload').toBe(true);

  // 7. The plan opened again and built again: its maps replaced, never doubled; other maps kept.
  await openTab(page, 'maps');
  const planBtn = page.locator('[data-testid^="campaign-plan-"]').first();
  await expect(planBtn).toBeVisible();
  await planBtn.click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await page.getByTestId('cg-build').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeHidden({ timeout: 120_000 });
  const again = await projectSummary(page);
  expect(again.levels.length, 'built again: the same number of maps').toBe(a.levels.length);
  expect(again.plans.length).toBe(1);
  expect(again.episodes.length, 'no extra episodes').toBe(a.episodes.length);

  // 8. A second campaign: the first one's story stays as it was (DQA-5). The creator writes their own on its map 1 first.
  await page.evaluate((lid) => {
    const sfm = window.sfm;
    sfm.switchMap(lid);
    const d = sfm.addDialogue('Own words');
    sfm.addLine(d, 'My own story starts here.', { speaker: sfm.addSpeaker('Me') });
    sfm.triggerDialogue(d, 'start');
    sfm.story.addDocument('Own note', { text: 'Written by the creator.' });
  }, again.plans[0].built[0]);
  const storyBefore = await storyOf(page, again.plans[0].built);
  expect(storyBefore.length, 'the creator story is on campaign 1').toBeGreaterThan(60);
  await planAndBuild(page, 'DQA-CAMP-2', 3);
  const two = await projectSummary(page);
  expect(two.plans.length).toBe(2);
  const storyAfter = await storyOf(page, again.plans[0].built);
  expect.soft(storyAfter === storyBefore, 'campaign 1 story unchanged by campaign 2 (DQA-5)').toBe(true);

  // 9. Export and play offline: the title, New game or Campaign Select, the first map runs.
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  console.log(`[DQA] export with two campaigns: ${(out!.bytes / 1048576).toFixed(1)} MB`);
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'devqa-camp.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  // Campaign Select (several campaigns) or the story cards: on until a map plays.
  for (let s = 0; s < 8; s++) {
    if ((await game.evaluate(() => window.sfm.shell.screen())) === 'play') break;
    const sel = game.getByTestId('campaign-select-play');
    if (await sel.isVisible().catch(() => false)) await sel.click();
    else await game.evaluate(() => window.sfm.shell.skipStory());
    await game.waitForTimeout(800);
  }
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  console.log('[DQA] exported game is playing', await game.evaluate(() => window.sfm.shell.position()?.levelId));
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});
