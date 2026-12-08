/**
 * CKQA: an exported game (one HTML file, opened offline) with a two-map campaign, a Horde map and an Arena map, each
 * with checkpoint pads on it, and Persistent World Respawn as the game's setting.
 * - Campaign: the setting carries from map 1 to map 2, map 2 counts its own checkpoints from 1, a death on map 2 keeps
 *   the world, and Continue after a reload comes back on map 2 at its checkpoint in the same mode. Switched to Normal
 *   on map 1 in the pause menu, map 2 plays Normal too, and Continue keeps Normal.
 * - Horde and Deathmatch: the pads are inert (nothing reached, lit or said; no "back to checkpoint" on dying).
 * And in the editor, the generator's checkpoint controls (density and behavior) for every mode, a cancelled choice
 * written nowhere, Off giving no checkpoints, and the pause menu's one pair of behavior buttons.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const OUT = resolve('.agents/ckqa/exports');
const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}
/** Click through title, episode cards, story slides and "next map" until a map is being played. */
async function toPlay(page: Page, first = 'title-new'): Promise<void> {
  for (let k = 0; k < 80; k++) {
    const running = await page.evaluate(() => {
      const s = window.sfm.play.state();
      return (
        !!s &&
        s.frames > 2 &&
        !s.finished &&
        !document.querySelector('[data-testid="story-sequence"],[data-testid="episode-card"],[data-testid="title-screen"],[data-testid="play-next"],[data-testid="episode-done"]')
      );
    });
    if (running) return;
    for (const id of [first, 'episode-card-go', 'episode-done-go', 'story-next', 'play-next']) {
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
const stand = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.teleport(x, y);
      return p.simulate({}, 0.1);
    },
    [x, y] as const,
  );
/** Which map is played, by its checkpoints' places (map 1: one at x 10; map 2: x 12 and 18). */
const whichMap = (page: Page) =>
  page.evaluate(() => {
    const xs = (window.sfm.play.state()?.checkpoints ?? []).map((c) => Math.floor(c.x)).sort((a, b) => a - b);
    return xs.join(',') === '10' ? 1 : xs.join(',') === '12,18' ? 2 : `unknown (${xs.join(',')})`;
  });
async function menuMode(page: Page): Promise<string> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  // One pair of buttons, with the two names (SW-01: no duplicate controls).
  await expect(page.locator('[data-testid^="play-respawn-"][aria-pressed]')).toHaveText(['Normal Checkpoints', 'Persistent World Respawn']);
  const on = await page.locator('[data-testid^="play-respawn-"][aria-pressed="true"]').getAttribute('data-testid');
  return (on ?? '').replace('play-respawn-', '');
}
async function resume(page: Page): Promise<void> {
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
}
async function dieAndComeBack(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.damage(1000));
  const back = page.getByTestId('play-dead-checkpoint');
  await expect(back).toBeEnabled();
  await back.click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
}
async function finishMap(page: Page): Promise<void> {
  await stand(page, 26.5, 12.5);
  await expect
    .poll(() => page.evaluate(() => !!window.sfm.play.state()?.finished || !!document.querySelector('[data-testid="play-next"],[data-testid="episode-done"]')), {
      timeout: 20_000,
    })
    .toBe(true);
}

/** The project: two campaign maps in an episode, a Horde map and an Arena map with a pad each; Persistent. */
async function build(page: Page): Promise<{ horde: { x: number; y: number }; arena: { x: number; y: number } }> {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('CKQA modes export', 'empty');
    const room = (cps: number[], more: () => void) => {
      sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
      sfm.selectRoom(10, 8);
      sfm.setLight(85);
      sfm.select([]);
      sfm.placePlayerStart(6, 8, 0);
      for (const x of cps) sfm.placeThing(x, 8, 'checkpoint');
      more();
      sfm.placeThing(26, 12, 'exit');
    };
    const m1 = sfm.getLevel()!.id;
    room([10], () => sfm.placeThing(16, 8, 'weapon_shotgun'));
    const m2 = sfm.newMap({ type: 'campaign', name: 'CKQA Map 2', template: 'empty' }).id;
    room([12, 18], () => sfm.placeThing(20, 8, 'key_blue'));
    sfm.story.addEpisode('CKQA Episode', [m1, m2]);
    /** A pad on a versus map: placed while it is a campaign map if the editor will not place it on a versus one. */
    const pad = (type: 'horde' | 'arena', name: string) => {
      const m = sfm.newMap({ type, name });
      // The starter room is inside x 18..29, y 19..27; the start and markers are near its edges.
      const spots = [
        { x: 24, y: 23 },
        { x: 25, y: 21 },
        { x: 22, y: 25 },
        { x: 26, y: 24 },
      ];
      const tryAll = () => spots.find((c) => !!sfm.placeThing(c.x, c.y, 'checkpoint'));
      let at = tryAll();
      if (!at) {
        sfm.setMapTypes(m.id, { campaign: true });
        at = tryAll();
        sfm.setMapTypes(m.id, { campaign: false, coop: false });
      }
      const n = sfm
        .getLevel()!
        .floors[0].things.filter((t) => t.type === 'checkpoint').length;
      if (!at || n !== 1) throw new Error(`no pad on the ${type} map: ${JSON.stringify(sfm.lastError())}`);
      return { x: at.x + 0.5, y: at.y + 0.5 };
    };
    const horde = pad('horde', 'CKQA Waves');
    const arena = pad('arena', 'CKQA Pit');
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    sfm.switchMap(m1);
    return { horde, arena };
  });
}

async function exportHtml(page: Page): Promise<string> {
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Modes export.html');
  await download.saveAs(file);
  return file;
}
async function offline(browser: Browser, file: string) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, requests, close: () => ctx.close() };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('exported, offline: the campaign setting carries to map 2, Continue on map 2; Horde and Deathmatch pads inert', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const editorErrors = collectErrors(page);
  const pads = await build(page);
  await expect(page.getByTestId('editor')).toBeVisible();
  const file = await exportHtml(page);
  expect(editorErrors).toEqual([]);

  // 1. Persistent, the game's setting: map 1 to its exit, then map 2.
  {
    const { game, errors, requests, close } = await offline(browser, file);
    await toPlay(game);
    await game.evaluate(() => window.sfm.play.holdTime(true));
    expect(await whichMap(game)).toBe(1);
    expect(await menuMode(game)).toBe('persistent');
    await resume(game);
    expect((await stand(game, 10.5, 8.5)).checkpoint).toBe(1);
    expect((await stand(game, 16.5, 8.5)).owned).toContain('shotgun');
    await finishMap(game);
    await toPlay(game);
    await game.evaluate(() => window.sfm.play.holdTime(true));
    expect(await whichMap(game)).toBe(2);
    // Map 2 counts its own checkpoints (none reached yet), in the same mode.
    expect((await game.evaluate(() => window.sfm.play.state()!)).checkpoint).toBe(0);
    expect(await menuMode(game)).toBe('persistent');
    await resume(game);
    expect((await stand(game, 12.5, 8.5)).checkpoint).toBe(1);
    expect((await stand(game, 20.5, 8.5)).keys).toEqual(['blue']);
    await dieAndComeBack(game);
    let s = await game.evaluate(() => window.sfm.play.state()!);
    expect({ map: await whichMap(game), checkpoint: s.checkpoint, keys: s.keys, shotgun: s.owned.includes('shotgun') }).toEqual({
      map: 2,
      checkpoint: 1,
      keys: ['blue'],
      shotgun: true,
    });
    // Leave and come back: Continue is on map 2, at its checkpoint 1, still Persistent.
    await game.reload();
    await expect(game.getByTestId('title-continue')).toBeVisible();
    await game.getByTestId('title-continue').click();
    await playing(game);
    await game.evaluate(() => window.sfm.play.holdTime(true));
    s = await game.evaluate(() => window.sfm.play.state()!);
    expect({ map: await whichMap(game), checkpoint: s.checkpoint, shotgun: s.owned.includes('shotgun'), near: Math.hypot(s.x - 12.5, s.y - 8.5) < 1 }).toEqual({
      map: 2,
      checkpoint: 1,
      shotgun: true,
      near: true,
    });
    expect(await menuMode(game)).toBe('persistent');
    await resume(game);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
    await close();
  }

  // 2. Switched to Normal on map 1 (pause menu): map 2 plays Normal; a death there rewinds; Continue keeps Normal.
  {
    const { game, errors, close } = await offline(browser, file);
    await toPlay(game);
    await game.evaluate(() => window.sfm.play.holdTime(true));
    expect(await menuMode(game)).toBe('persistent');
    await game.getByTestId('play-respawn-normal').click();
    await expect(game.getByTestId('play-respawn-normal')).toHaveAttribute('aria-pressed', 'true');
    await resume(game);
    await finishMap(game);
    await toPlay(game);
    await game.evaluate(() => window.sfm.play.holdTime(true));
    expect(await whichMap(game)).toBe(2);
    expect(await menuMode(game)).toBe('normal');
    await resume(game);
    expect((await stand(game, 12.5, 8.5)).checkpoint).toBe(1);
    expect((await stand(game, 20.5, 8.5)).keys).toEqual(['blue']);
    await dieAndComeBack(game);
    expect((await game.evaluate(() => window.sfm.play.state()!)).keys, 'Normal: the key taken after the checkpoint is back on the floor').toEqual([]);
    await game.reload();
    await game.getByTestId('title-continue').click();
    await playing(game);
    expect(await whichMap(game)).toBe(2);
    expect(await menuMode(game)).toBe('normal');
    expect(errors).toEqual([]);
    await close();
  }

  // 3. Horde alone, then Deathmatch with bots: walking onto the pad does nothing.
  for (const mode of ['horde', 'deathmatch'] as const) {
    const { game, errors, requests, close } = await offline(browser, file);
    if (mode === 'horde') {
      await game.getByTestId('title-horde').click();
      await game.getByTestId('mp-solo-menu').click();
    } else {
      await game.getByTestId('title-multiplayer').click();
      await game.getByTestId('mp-bots-menu').click();
    }
    await game.getByTestId('mp-start-bots').click();
    await expect.poll(async () => (await game.evaluate(() => window.sfm.play.match()))?.mode ?? null, { timeout: 30_000 }).toBe(mode);
    await playing(game);
    const at = mode === 'horde' ? pads.horde : pads.arena;
    const seen = await game.evaluate(
      async ([x, y]) => {
        const p = window.sfm.play;
        const out: { checkpoint: number; lit: number; pads: number }[] = [];
        for (let i = 0; i < 5; i++) {
          p.teleport(x, y);
          const s = p.simulate({}, 0.2);
          out.push({ checkpoint: s.checkpoint, lit: s.checkpoints.filter((c) => c.lit).length, pads: s.checkpoints.length });
        }
        return out;
      },
      [at.x, at.y] as const,
    );
    expect(seen.every((s) => s.checkpoint === 0 && s.lit === 0), `${mode}: ${JSON.stringify(seen)}`).toBe(true);
    const said = (await game.getByTestId('play-message').allTextContents().catch(() => [])).join(' ');
    expect(said, `${mode}: what the game said`).not.toMatch(/checkpoint/i);
    // Dying: the match's own way back, never "back to the checkpoint".
    await game.evaluate(() => window.sfm.play.damage(1000));
    await game.waitForTimeout(1500);
    await expect(game.getByTestId('play-dead-checkpoint')).toHaveCount(0);
    expect((await game.evaluate(() => window.sfm.play.state()))?.checkpoint ?? 0).toBe(0);
    expect(await game.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sfm.save.')))).toEqual([]);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
    await close();
  }
});

test('the generator: checkpoint controls hidden in every versus mode; a cancelled behavior choice is written nowhere; Off makes none', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('CKQA generator controls', 'empty');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const respawn = () => page.evaluate(() => window.sfm.getProject()!.settings.checkpointRespawn ?? 'normal');
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await page.getByTestId('gen-more').click();
  // Density: four choices, Normal first chosen, each with its plain hint.
  await seg(page, 'gen-mode', 'Campaign').click();
  await expect(page.getByTestId('gen-checkpoints').locator('button[role="radio"]')).toHaveText(['Off', 'Few', 'Normal', 'Many']);
  await expect(seg(page, 'gen-checkpoints', 'Normal')).toHaveAttribute('aria-checked', 'true');
  for (const mode of ['Co-op', /^Deathmatch$/, /^Team/, 'Horde', 'Campaign'] as const) {
    await seg(page, 'gen-mode', mode).click();
    const versus = !(mode === 'Co-op' || mode === 'Campaign');
    await expect(page.getByTestId('gen-checkpoints'), String(mode)).toHaveCount(versus ? 0 : 1);
    await expect(page.getByTestId('gen-checkpoint-respawn'), String(mode)).toHaveCount(versus ? 0 : 1);
  }
  // Plain words in what the controls say.
  const words = (await page.getByTestId('generate-dialog').innerText()).replace(/\s+/g, ' ');
  expect(words).not.toMatch(/\b(PWR|snapshot|respawnInWorld|CKP|persistentWorld)\b/);
  // Persistent chosen here, then the dialog closed without making a map: the game stays Normal.
  await seg(page, 'gen-checkpoint-respawn', 'Persistent World Respawn').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  expect(await respawn()).toBe('normal');
  // Off: the kept map has no checkpoints, and the game's behavior is what was chosen (Normal).
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await seg(page, 'gen-mode', 'Campaign').click();
  await seg(page, 'gen-size', 'Small').click();
  await seg(page, 'gen-checkpoints', 'Off').click();
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-keep')).toBeEnabled();
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  const n = await page.evaluate(
    () =>
      window.sfm
        .getLevel()!
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint').length,
  );
  expect(n, 'checkpoints on a map made with Off').toBe(0);
  expect(await respawn()).toBe('normal');
  expect(errors).toEqual([]);
});
