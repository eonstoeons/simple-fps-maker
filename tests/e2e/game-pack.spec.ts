/**
 * CMP: Generate a game pack in the real window (owner spec Part 12): a 2-map co-op campaign, a horde map, a
 * deathmatch map and a team map in one world, all checked before it is added. Then: saved and reopened with the
 * pack; one map of each mode played (the campaign map to its exit, co-op, horde from the title screen, deathmatch,
 * team); exported as one page and played offline from its title screen.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(420_000);
const SHOTS = process.env.SFM_SHOTS ?? '.agents/camp/shots';
const OUT = join(process.cwd(), '.agents', 'camp', 'pw-files');
const TITLE = ['title-new', 'title-coop', 'title-horde', 'title-multiplayer', 'title-join'] as const;

async function titleButtons(page: Page): Promise<string[]> {
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  const out: string[] = [];
  for (const id of TITLE) if (await page.getByTestId(id).count()) out.push(id);
  return out;
}

/** Click through title, cards, story screens and dialogues until the map is running. */
async function toPlay(page: Page): Promise<void> {
  for (let k = 0; k < 80; k++) {
    const running = await page.evaluate(() => {
      const s = window.sfm.play.state();
      return (
        !!s &&
        s.frames > 2 &&
        !s.finished &&
        !document.querySelector(
          '[data-testid="story-sequence"],[data-testid="episode-card"],[data-testid="title-screen"],[data-testid="play-next"],[data-testid="episode-done"],[data-testid="campaign-select"]',
        )
      );
    });
    if (running) return;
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

/** A multiplayer match started from the setup screen (with bots) is running in this mode. */
async function matchRuns(page: Page, mode: string): Promise<void> {
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.mode ?? null, { timeout: 30_000 }).toBe(mode);
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(5);
}

async function openGame(browser: Browser, file: string) {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, requests, close: () => ctx.close() };
}

test('a game pack: made and checked in the window, saved and reopened, one map of each mode played, exported and played offline', async ({ page, browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('Pack game', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');

  // Choose: plain choices first, more folded away.
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-dialog')).toBeVisible();
  await expect(page.getByTestId('pack-more')).not.toHaveAttribute('open', '');
  await page.getByTestId('pack-title').fill('Dead Harbour');
  await page.getByTestId('pack-theme').selectOption('zombie');
  await page
    .getByTestId('pack-theme-mode')
    .locator('[role=radio]', { hasText: /^Campaign places as arenas$/ })
    .click();
  const set = async (id: string, v: number) => {
    const box = page.getByTestId(id).locator('input');
    await box.fill(String(v));
    await box.press('Enter');
  };
  await set('pack-campaign-count', 2);
  await set('pack-horde', 1);
  await set('pack-deathmatch', 1);
  await set('pack-team', 1);
  await expect(page.getByTestId('pack-coop')).toBeChecked();
  await expect(page.getByTestId('pack-layout').locator('[role=radio]', { hasText: /^Straightforward$/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('pack-more').locator('summary').click();
  await page.getByTestId('pack-seed').fill('E2EPACK');
  await page.screenshot({ path: `${SHOTS}/pack-1-choices.png` });

  // Make it: progress while it works, then the summary; it is in the project (all checks passed).
  await page.getByTestId('pack-generate').click();
  await expect(page.getByTestId('pack-progress')).toBeVisible();
  console.log('progress:', await page.getByTestId('pack-progress').textContent());
  await expect(page.getByTestId('pack-summary')).toBeVisible({ timeout: 240_000 });
  const summary = (await page.getByTestId('pack-summary').textContent()) ?? '';
  console.log('summary:', summary);
  expect(summary).toContain('2 campaign maps, 1 horde map, 2 arena maps (1 deathmatch, 1 team), all checked and finishable.');
  expect(summary).toContain('It is in the project now');
  await expect(page.getByTestId('pack-map')).toHaveCount(5);
  await page.screenshot({ path: `${SHOTS}/pack-2-made.png` });
  await page.getByTestId('pack-close').click();
  await expect(page.getByTestId('pack-dialog')).toHaveCount(0);

  const info = await page.evaluate(() => {
    const r = window.sfm.packs()![0];
    const p = window.sfm.getProject()!;
    const name = (id: string) => p.levels.find((l) => l.id === id)?.name ?? '';
    return { ...r, names: p.levels.map((l) => l.name), arenas: [...r.hordeMapIds, ...r.deathmatchMapIds, ...r.teamMapIds].map(name), maps: p.levels.length };
  });
  console.log('pack:', JSON.stringify({ names: info.names, presets: info.presets, modes: info.modes }));
  expect(info.ok).toBe(true);
  expect(info.maps).toBe(5);
  expect(info.names).not.toContain('Map 1');
  expect(info.campaignMapIds).toHaveLength(2);
  for (const n of info.arenas) expect(n).toMatch(/: /);
  expect(info.presets.map((p) => p.name)).toEqual(['Dead Harbour: full game', 'Dead Harbour: demo']);
  // One undo takes it all away; redo brings it back.
  const undone = await page.evaluate(() => {
    window.sfm.undo();
    const a = { maps: window.sfm.getProject()!.levels.map((l) => l.name), packs: window.sfm.getProject()!.packs?.length ?? 0 };
    window.sfm.redo();
    return { ...a, again: window.sfm.getProject()!.levels.length };
  });
  expect(undone).toEqual({ maps: ['Map 1'], packs: 0, again: 5 });

  // Save, close, reopen: the pack is still there and still passes.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const before = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.packs));
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  // The home screen, or the editor straight away when "reopen last" is on.
  await expect(page.locator('[data-testid="home"],[data-testid="editor"]').first()).toBeVisible();
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.packs))).toBe(before);
  const again = await page.evaluate((pk) => window.sfm.checkPack(pk), info.packId);
  expect(again?.problems).toEqual([]);
  expect(again?.ok).toBe(true);

  // Campaign: map 1 to its exit.
  expect(await page.evaluate((c) => window.sfm.play.startGame('campaign:' + c), info.campaignId)).toBe(true);
  await toPlay(page);
  const exit = await page.evaluate(() => {
    const at = window.sfm.shell.position()!;
    const l = window.sfm.getProject()!.levels.find((x) => x.id === at.levelId);
    const t = l?.floors.flatMap((f, k) => f.things.map((x) => ({ ...x, floor: k }))).find((x) => x.type === 'exit');
    return t ? { x: t.x, y: t.y, floor: t.floor, level: at.levelId } : null;
  });
  expect(exit?.level).toBe(info.campaignMapIds[0]);
  await page.evaluate((e) => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(e!.x, e!.y, e!.floor);
    p.simulate({}, 0.2);
    for (let k = 0; k < 60 && !p.state()?.finished; k++) {
      const d = p.dialogue();
      if (d) {
        if (d.choices.length) p.choose(0);
        else p.dialogueNext();
      }
      p.simulate({}, 0.3);
    }
  }, exit);
  await expect
    .poll(() => page.evaluate(() => !!window.sfm.play.state()?.finished || !!document.querySelector('[data-testid="play-next"],[data-testid="episode-done"]')))
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/pack-3-campaign-done.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // The title screen offers every mode the pack has; Horde from there.
  expect(await page.evaluate(() => window.sfm.play.fromTitle())).toBe(true);
  expect(await titleButtons(page)).toEqual([...TITLE]);
  await expect(page.getByTestId('title-name')).toHaveText('Dead Harbour');
  await page.getByTestId('title-horde').click();
  await page.getByTestId('mp-solo-menu').click();
  await expect(page.getByTestId('mp-map').getByRole('radio')).toHaveCount(1);
  await matchRuns(page, 'horde');
  await page.screenshot({ path: `${SHOTS}/pack-4-horde.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Co-op on a campaign map, deathmatch and team on theirs.
  for (const [mode, mapId] of [
    ['coop', info.campaignMapIds[0]],
    ['deathmatch', info.deathmatchMapIds[0]],
    ['team', info.teamMapIds[0]],
  ] as const) {
    expect(await page.evaluate((o) => window.sfm.play.testMultiplayer({ mapId: o.mapId, mode: o.mode, bots: 1 }), { mode, mapId })).toBe(true);
    await matchRuns(page, mode);
    await page.screenshot({ path: `${SHOTS}/pack-5-${mode}.png` });
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }

  // Export: one page; offline, its title screen has every mode, the campaign starts and a deathmatch runs.
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  console.log('export bytes:', out!.bytes);
  const file = join(OUT, 'game-pack.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const { game, errors: gameErrors, requests, close } = await openGame(browser, file);
  expect(await titleButtons(game)).toEqual([...TITLE]);
  await expect(game.getByTestId('title-name')).toHaveText('Dead Harbour');
  await toPlay(game);
  expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(info.campaignMapIds[0]);
  await game.screenshot({ path: `${SHOTS}/pack-6-offline-campaign.png` });
  await game.reload();
  await game.getByTestId('title-multiplayer').click();
  await game.getByTestId('mp-bots-menu').click();
  await game.getByTestId('mp-mode-deathmatch').click();
  await matchRuns(game, 'deathmatch');
  await game.screenshot({ path: `${SHOTS}/pack-7-offline-deathmatch.png` });
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();

  // DQA-19: export checks every map it ships. Wall in campaign map 1's exit by hand: the pack's preset refuses it,
  // naming the map; an ordinary export still ships with one click and lists it (window and API).
  const first = await page.evaluate((e) => {
    window.sfm.switchMap(e!.level!);
    const cells: { x: number; y: number }[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) cells.push({ x: Math.floor(e!.x) + dx, y: Math.floor(e!.y) + dy });
    window.sfm.paint(cells, 'wall');
    return window.sfm.getProject()!.levels.find((l) => l.id === e!.level)!.name;
  }, exit);
  const api = await page.evaluate(async (preset) => {
    const pack = !!(await window.sfm.exportGame({ preset }));
    const packErr = window.sfm.lastError();
    const plain = await window.sfm.exportGame({});
    return { pack, packErr, plain: plain ? plain.stuck : null, plainErr: plain ? null : window.sfm.lastError(), summary: window.sfm.exportSummary()!.stuck };
  }, 'Dead Harbour: full game');
  console.log('stuck:', JSON.stringify(api.plain), api.plainErr?.message ?? '', '| pack:', api.packErr?.message);
  expect(api.pack).toBe(false);
  expect(api.packErr?.message).toContain(`"${first}" cannot be finished`);
  expect(api.plain?.map((x) => x.map)).toEqual([first]);
  expect(api.summary.map((x) => x.map)).toEqual([first]);

  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await expect(page.getByTestId('export-stuck-map')).toHaveCount(1);
  await expect(page.getByTestId('export-stuck-map')).toContainText(first);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  expect(download.suggestedFilename()).toMatch(/\.html$/);
  await page.screenshot({ path: `${SHOTS}/pack-8-export-stuck.png` });
  // The pack's own preset: refused in the window too, with the map named.
  await page.getByTestId('export-include-choice').selectOption({ label: 'Preset: Dead Harbour: full game' });
  await expect(page.getByTestId('export-problems')).toContainText(`"${first}" cannot be finished`);
  await expect(page.getByTestId('export-go')).toBeDisabled();
  await expect(page.getByTestId('export-stuck')).toHaveCount(0);
  expect(errors).toEqual([]);
});
