/**
 * PACKQA (for DEVQA): game packs (owner spec Part 12, 6.4 fail-closed, 8/9 arenas) tested the owner's way.
 *  1. A mixed pack made in the Generate game pack window: one undo step, every map checked, types match menus, save →
 *     reload identical, the same seed makes the same pack, exported and every mode started offline from the title.
 *  2. Packs of one kind (campaign only, horde only, multiplayer only): the exported title screen offers only those.
 *  3. Hostile: wrong inputs, zero maps, odd titles and seeds, the same pack twice, the largest count, Esc mid-build,
 *     a pack map deleted in the editor (checkPack, export fail-closed, after reload).
 *  4. ARENA's place arenas from the Generate window and MPH's hill / points / flag goals played with bots.
 * Every test records console errors and failed requests.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const ROOT = resolve('.agents/devqa/packqa');
const SHOTS = join(ROOT, 'shots');
const FILES = join(ROOT, 'files');
const TITLE_IDS = ['title-new', 'title-continue', 'title-coop', 'title-horde', 'title-multiplayer', 'title-join', 'title-endless', 'title-random-map'] as const;
const log = (...a: unknown[]) => console.log('[PACKQA]', ...a);

/** Console errors, page errors and failed requests of a page. */
function watch(page: Page) {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    // DQA-39: a closed title screen's music (a paused <audio> playing a blob: WAV) is let go when the element is collected
    // or the page moves on, and the browser then cancels its stream (net::ERR_ABORTED), the same on 0ea2d07. Not a
    // missing or broken file: those fail otherwise and are still counted.
    if (r.resourceType() === 'media' && r.url().startsWith('blob:') && r.failure()?.errorText === 'net::ERR_ABORTED') return;
    failed.push(`${r.url().slice(0, 120)} ${r.failure()?.errorText ?? ''} (${r.resourceType()})`);
    console.log(`[PACKQA] request failed here: ${r.url().slice(0, 80)} ${r.failure()?.errorText ?? ''} (${r.resourceType()})`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url().slice(0, 120)}`);
  });
  return { errors, failed };
}

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  // The editor reopens the last project on its own (Settings: reopen last); either screen is a start.
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (n) => window.sfm.newProject(n, 'empty'), name);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()?.name)).toBe(name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Reload the page and make sure project `id` is open again, read back from storage. */
async function reopen(page: Page, id: string): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible();
  if ((await page.evaluate(() => window.sfm.getProject()?.id ?? null)) !== id) await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()?.id)).toBe(id);
}

/** Where two values differ (paths, at most 12), key order ignored. */
function diffPaths(a: unknown, b: unknown, path = '', out: string[] = []): string[] {
  if (out.length >= 12) return out;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    if (JSON.stringify(a) !== JSON.stringify(b))
      out.push(`${path || '.'}: ${String(JSON.stringify(a)).slice(0, 90)} -> ${String(JSON.stringify(b)).slice(0, 90)}`);
    return out;
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diffPaths(x[k], y[k], `${path}.${k}`, out);
  return out;
}

async function setToggle(page: Page, id: string, on: boolean): Promise<void> {
  const box = page.getByTestId(id);
  if ((await box.isChecked()) !== on) await box.locator('xpath=..').click();
  if (on) await expect(box).toBeChecked();
  else await expect(box).not.toBeChecked();
}

async function stepper(page: Page, id: string, v: number): Promise<string> {
  const box = page.getByTestId(id).locator('input');
  await box.fill(String(v));
  await box.press('Enter');
  return box.inputValue();
}

interface WindowChoice {
  title?: string;
  theme?: string;
  campaign: number | false;
  coop?: boolean;
  horde: number;
  dm: number;
  team: number;
  seed?: string;
}

/** Maps panel → Generate game pack, the choices set the owner's way (the window remembers the rest). */
async function packWindow(page: Page, o: WindowChoice): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-dialog')).toBeVisible();
  if (o.title !== undefined) await page.getByTestId('pack-title').fill(o.title);
  if (o.theme) await page.getByTestId('pack-theme').selectOption(o.theme);
  await setToggle(page, 'pack-campaign', o.campaign !== false);
  if (o.campaign !== false) {
    await stepper(page, 'pack-campaign-count', o.campaign);
    if (o.coop !== undefined) await setToggle(page, 'pack-coop', o.coop);
  }
  await stepper(page, 'pack-horde', o.horde);
  await stepper(page, 'pack-deathmatch', o.dm);
  await stepper(page, 'pack-team', o.team);
  if (o.seed !== undefined) {
    if ((await page.getByTestId('pack-more').getAttribute('open')) === null) await page.getByTestId('pack-more').locator('summary').click();
    await page.getByTestId('pack-seed').fill(o.seed);
  }
}

/** Generate in the open window; resolves with the summary text and the time it took. */
async function generateInWindow(page: Page): Promise<{ summary: string; ms: number }> {
  const t0 = Date.now();
  await page.getByTestId('pack-generate').click();
  await expect(page.getByTestId('pack-summary')).toBeVisible({ timeout: 360_000 });
  return { summary: ((await page.getByTestId('pack-summary').textContent()) ?? '').trim(), ms: Date.now() - t0 };
}

type Report = NonNullable<ReturnType<typeof window.sfm.packs>>[number];
const lastPack = (page: Page) => page.evaluate(() => window.sfm.packs()!.at(-1)!) as Promise<Report>;
const allIds = (r: Report) => [...r.campaignMapIds, ...r.hordeMapIds, ...r.deathmatchMapIds, ...r.teamMapIds];

/** A comparable picture of maps (names, sizes, cells and what stands where, music by name): ids left out. */
const shapes = (page: Page, ids: string[]) =>
  page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    const h = (s: string) => {
      let x = 2166136261;
      for (let i = 0; i < s.length; i++) {
        x ^= s.charCodeAt(i);
        x = Math.imul(x, 16777619);
      }
      return (x >>> 0).toString(16);
    };
    return ids.map((id) => {
      const l = p.levels.find((x) => x.id === id);
      if (!l) return null;
      const music = p.assets.find((a) => a.id === l.environment.music)?.name ?? null;
      const floors = l.floors.map((f) => ({ cells: f.cells, things: f.things.map((t) => `${t.type}@${t.x},${t.y}`).sort() }));
      return { name: l.name, w: l.width, h: l.height, music, shape: h(JSON.stringify(floors)) };
    });
  }, ids);

/** Click through title, cards and story screens until the map is running. */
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
    for (const id of ['title-new', 'campaign-select-go', 'episode-card-go', 'episode-done-go', 'story-next', 'play-next']) {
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

/** The game is running: the play view is up and frames go on. */
async function advancing(page: Page): Promise<number> {
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  const a = await page.evaluate(() => window.sfm.play.state()?.frames ?? 0);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 20_000 }).toBeGreaterThan(a + 5);
  return page.evaluate(() => window.sfm.play.state()?.frames ?? 0);
}

async function startBots(page: Page, mode: string): Promise<void> {
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.mode ?? null, { timeout: 30_000 }).toBe(mode);
  await advancing(page);
}

async function titleShown(page: Page): Promise<string[]> {
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  const out: string[] = [];
  for (const id of TITLE_IDS)
    if (
      await page
        .getByTestId(id)
        .isVisible()
        .catch(() => false)
    )
      out.push(id);
  return out;
}

async function exportPreset(page: Page, preset: string | undefined, file: string): Promise<string> {
  const out = await page.evaluate(async (preset) => {
    const r = await window.sfm.exportGame(preset === undefined ? {} : { preset });
    return r ? { base64: r.base64, bytes: r.bytes } : { error: window.sfm.lastError() };
  }, preset);
  if (!out.base64) throw new Error(`export failed: ${JSON.stringify(out.error)}`);
  const path = join(FILES, file);
  writeFileSync(path, Buffer.from(out.base64, 'base64'));
  log('exported', file, out.bytes, 'bytes');
  return path;
}

async function openOffline(browser: Browser, file: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const w = watch(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  return { game, ...w, requests, close: () => ctx.close() };
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
  mkdirSync(FILES, { recursive: true });
});

test('PACKQA 1: a mixed pack from the window: one undo step, every map checked, saved and reopened identical, the same seed again, exported and every mode started offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(900_000);
  const w = watch(page);
  await fresh(page, 'PACKQA mixed');
  const choice: WindowChoice = { title: 'Dust Creek', theme: 'western', campaign: 3, horde: 1, dm: 1, team: 1, seed: 'PACKQA-MIX-1' };
  await packWindow(page, choice);
  await expect(page.getByTestId('pack-generate')).toHaveText(/Generate 6 maps/);
  const made = await generateInWindow(page);
  log('mixed pack made in', made.ms, 'ms:', made.summary);
  await page.screenshot({ path: join(SHOTS, '1-made.png') });
  expect(made.summary).toContain('3 campaign maps, 1 horde map, 2 arena maps (1 deathmatch, 1 team), all checked and finishable.');
  expect(made.summary).toContain('It is in the project now');
  await expect(page.getByTestId('pack-map')).toHaveCount(6);
  for (const t of await page.getByTestId('pack-map').allTextContents()) expect(t, `map line "${t}"`).toContain('✓');
  await page.getByTestId('pack-close').click();
  await expect(page.getByTestId('pack-dialog')).toHaveCount(0);

  const r = await lastPack(page);
  log('pack', JSON.stringify({ id: r.packId, modes: r.modes, presets: r.presets, leftOut: r.leftOut, theme: r.theme }));
  expect(r.ok).toBe(true);
  expect(r.leftOut).toEqual([]);
  expect([r.campaignMapIds.length, r.hordeMapIds.length, r.deathmatchMapIds.length, r.teamMapIds.length]).toEqual([3, 1, 1, 1]);
  expect(r.modes).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: true });

  // Every map exists, is listed in the Maps panel, has the types of its menu and passes the shared check (sfm.checkMap).
  const per = await page.evaluate((r) => {
    const s = window.sfm;
    const p = s.getProject()!;
    const want: [string, string][] = [
      ...r.campaignMapIds.map((id) => [id, 'campaign'] as [string, string]),
      ...r.hordeMapIds.map((id) => [id, 'horde'] as [string, string]),
      ...r.deathmatchMapIds.map((id) => [id, 'deathmatch'] as [string, string]),
      ...r.teamMapIds.map((id) => [id, 'team'] as [string, string]),
    ];
    return want.map(([id, menu]) => {
      const c = s.checkMap(id);
      return {
        id,
        menu,
        exists: p.levels.some((l) => l.id === id),
        types: s.mapTypes(id),
        inEpisode: p.episodes.some((e) => e.levels.includes(id)),
        check: c ? { ok: c.ok, fails: c.modes.flatMap((m) => m.failures.map((f) => `${m.mode}: ${f.message}`)) } : null,
      };
    });
  }, r);
  for (const m of per) {
    expect(m.exists, `${m.menu} map ${m.id} exists`).toBe(true);
    await expect(page.locator(`[data-testid="map-row"][data-map="${m.id}"]`)).toHaveCount(1);
    expect(m.check?.fails ?? ['no answer'], `${m.menu} map ${m.id}: shared check`).toEqual([]);
    const t = m.types as Record<string, boolean>;
    expect(t[m.menu], `${m.menu} map typed for its menu`).toBe(true);
    if (m.menu === 'campaign') {
      expect(m.inEpisode).toBe(true);
      expect(t.coop).toBe(true);
    } else {
      expect(m.inEpisode, `${m.menu} map is standalone`).toBe(false);
      expect(
        Object.entries(t).filter(([k, v]) => v && k !== m.menu),
        `${m.menu} map: no other types`,
      ).toEqual([]);
    }
  }
  const check = await page.evaluate((id) => window.sfm.checkPack(id), r.packId);
  expect(check?.ok).toBe(true);
  expect(check?.problems).toEqual([]);
  expect(check?.maps.filter((m) => !m.ok)).toEqual([]);
  expect(check?.maps.map((m) => m.levelId).sort()).toEqual(allIds(r).sort());

  // One undo step takes it all away (maps, campaign, presets, pack); redo brings it back.
  const undo = await page.evaluate(() => {
    const s = window.sfm;
    const pic = () => {
      const p = s.getProject()!;
      return { maps: p.levels.map((l) => l.name), packs: p.packs?.length ?? 0, campaigns: p.campaigns.length, presets: p.settings.export.presets?.length ?? 0 };
    };
    const last = s.history().undo.at(-1);
    s.undo();
    const after = pic();
    s.redo();
    return { last, after, again: pic() };
  });
  log('undo', JSON.stringify(undo));
  expect(undo.last).toBe('Generate game pack');
  expect(undo.after).toEqual({ maps: ['Map 1'], packs: 0, campaigns: 0, presets: 0 });
  expect(undo.again.maps).toHaveLength(6);
  expect(undo.again.packs).toBe(1);

  // Save, reload, reopen: the pack and its maps identical, still passing.
  const before = await page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    return { packs: JSON.stringify(p.packs), maps: JSON.stringify(p.levels.filter((l) => ids.includes(l.id))), id: p.id };
  }, allIds(r));
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page, before.id);
  const after = await page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    return { packs: JSON.stringify(p.packs), maps: JSON.stringify(p.levels.filter((l) => ids.includes(l.id))) };
  }, allIds(r));
  const packDiff = diffPaths(JSON.parse(before.packs), JSON.parse(after.packs));
  const mapDiff = diffPaths(JSON.parse(before.maps), JSON.parse(after.maps));
  log(
    'reload differences: pack',
    JSON.stringify(packDiff),
    'maps',
    JSON.stringify(mapDiff),
    'same text:',
    after.packs === before.packs,
    after.maps === before.maps,
  );
  expect.soft(packDiff, 'pack record identical after reload').toEqual([]);
  expect.soft(mapDiff, 'pack maps identical after reload').toEqual([]);
  expect((await page.evaluate((id) => window.sfm.checkPack(id), r.packId))?.ok).toBe(true);
  const first = await shapes(page, allIds(r));

  // Export the pack's full-game preset.
  const full = r.presets.find((p) => /full game/.test(p.name));
  expect(full, 'a full-game preset').toBeTruthy();
  const file = await exportPreset(page, full!.id, 'pack-mixed.html');

  // The same seed again, in a new project, through the window (it remembers the choices): the same pack.
  await fresh(page, 'PACKQA mixed again');
  await openTab(page, 'maps');
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-title')).toHaveValue('Dust Creek');
  if ((await page.getByTestId('pack-more').getAttribute('open')) === null) await page.getByTestId('pack-more').locator('summary').click();
  await expect(page.getByTestId('pack-seed')).toHaveValue('PACKQA-MIX-1');
  const again = await generateInWindow(page);
  expect(again.summary).toContain('all checked and finishable');
  await page.getByTestId('pack-close').click();
  const r2 = await lastPack(page);
  const second = await shapes(page, allIds(r2));
  log('same seed: names', JSON.stringify(first.map((x) => x?.name)), 'vs', JSON.stringify(second.map((x) => x?.name)));
  expect(second).toEqual(first);
  expect(w.errors, 'editor console errors').toEqual([]);
  expect(w.failed, 'editor failed requests').toEqual([]);

  // Offline: every mode the pack has, started from the exported title screen.
  const g = await openOffline(browser, file);
  const shown = await titleShown(g.game);
  log('mixed title buttons', JSON.stringify(shown));
  for (const id of ['title-new', 'title-coop', 'title-horde', 'title-multiplayer']) expect(shown, `title offers ${id}`).toContain(id);
  await expect(g.game.getByTestId('title-name')).toHaveText('Dust Creek');
  await g.game.getByTestId('title-new').click();
  await toPlay(g.game);
  expect(await g.game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(r.campaignMapIds[0]);
  await advancing(g.game);
  await g.game.screenshot({ path: join(SHOTS, '1-offline-campaign.png') });

  const nameOf = new Map(allIds(r).map((id, i) => [id, first[i]?.name ?? id]));
  const mp = async (title: string, menu: string, mode: string, maps: string[]) => {
    await g.game.reload();
    await expect(g.game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    await g.game.getByTestId(title).click();
    await g.game.getByTestId(menu).click();
    if (title === 'title-multiplayer') await g.game.getByTestId(`mp-mode-${mode}`).click();
    // Only this mode's pack maps are offered (by name).
    const want = maps.map((id) => nameOf.get(id) ?? id);
    let offered: string[] = [];
    if (await g.game.getByTestId('mp-map').count()) {
      offered = await g.game.getByTestId('mp-map').getByRole('radio').allTextContents();
      expect(offered.length, `${mode}: maps offered ${offered.join(' | ')}`).toBe(maps.length);
      for (const n of want) expect(offered.join(' | '), `${mode}: offers ${n}`).toContain(n);
    }
    await startBots(g.game, mode);
    const m = await g.game.evaluate(() => window.sfm.play.match());
    log(mode, 'offline match: offered', JSON.stringify(offered), 'fighters', m?.fighters?.length);
    await g.game.screenshot({ path: join(SHOTS, `1-offline-${mode}.png`) });
  };
  await mp('title-horde', 'mp-solo-menu', 'horde', r.hordeMapIds);
  await mp('title-coop', 'mp-bots-menu', 'coop', r.campaignMapIds);
  await mp('title-multiplayer', 'mp-bots-menu', 'deathmatch', r.deathmatchMapIds);
  await mp('title-multiplayer', 'mp-bots-menu', 'team', r.teamMapIds);
  expect(g.errors, 'exported game console errors').toEqual([]);
  expect(g.requests, 'exported game network requests').toEqual([]);
  await g.close();
});

test('PACKQA 2: packs of one kind: campaign only, horde only, multiplayer only: the exported title offers only what is in them', async ({ page, browser }) => {
  test.setTimeout(900_000);
  const w = watch(page);
  const kinds: { name: string; choice: WindowChoice; want: string[]; not: string[]; play: string }[] = [
    {
      name: 'campaign',
      choice: { title: 'Only Story', theme: 'horror', campaign: 2, coop: false, horde: 0, dm: 0, team: 0, seed: 'PACKQA-C' },
      want: ['title-new'],
      not: ['title-coop', 'title-horde', 'title-multiplayer'],
      play: 'campaign',
    },
    {
      name: 'horde',
      choice: { title: 'Only Waves', theme: 'zombie', campaign: false, horde: 2, dm: 0, team: 0, seed: 'PACKQA-H' },
      want: ['title-horde'],
      not: ['title-new', 'title-coop', 'title-multiplayer'],
      play: 'horde',
    },
    {
      name: 'multiplayer',
      choice: { title: 'Only Versus', theme: 'military', campaign: false, horde: 0, dm: 1, team: 1, seed: 'PACKQA-M' },
      want: ['title-multiplayer'],
      not: ['title-new', 'title-coop', 'title-horde'],
      play: 'deathmatch',
    },
  ];
  const results: string[] = [];
  for (const k of kinds) {
    await fresh(page, `PACKQA ${k.name} only`);
    await packWindow(page, k.choice);
    const made = await generateInWindow(page);
    log(k.name, 'only:', made.ms, 'ms', made.summary);
    await page.screenshot({ path: join(SHOTS, `2-${k.name}-made.png`) });
    expect(made.summary, `${k.name} pack added`).toContain('It is in the project now');
    await page.getByTestId('pack-close').click();
    const r = await lastPack(page);
    expect(r.ok).toBe(true);
    const levels = await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.id));
    expect(levels.sort(), `${k.name}: the project holds only the pack's maps`).toEqual(allIds(r).sort());
    const full = r.presets.find((p) => /full game/.test(p.name))!;
    const file = await exportPreset(page, full.id, `pack-${k.name}.html`);

    const g = await openOffline(browser, file);
    const shown = await titleShown(g.game);
    results.push(`${k.name}: ${shown.join(',')}`);
    log(k.name, 'only title buttons:', JSON.stringify(shown));
    await g.game.screenshot({ path: join(SHOTS, `2-${k.name}-title.png`) });
    for (const id of k.want) expect(shown, `${k.name} only: title offers ${id}`).toContain(id);
    for (const id of k.not) expect(shown, `${k.name} only: title must not offer ${id}`).not.toContain(id);
    if (k.play === 'campaign') {
      await g.game.getByTestId('title-new').click();
      await toPlay(g.game);
      expect(r.campaignMapIds).toContain(await g.game.evaluate(() => window.sfm.shell.position()?.levelId));
      await advancing(g.game);
    } else if (k.play === 'horde') {
      await g.game.getByTestId('title-horde').click();
      await g.game.getByTestId('mp-solo-menu').click();
      await expect(g.game.getByTestId('mp-map').getByRole('radio')).toHaveCount(2);
      await startBots(g.game, 'horde');
    } else {
      await g.game.getByTestId('title-multiplayer').click();
      await g.game.getByTestId('mp-bots-menu').click();
      // Only the modes with maps can be picked.
      for (const m of ['coop', 'horde']) {
        const b = g.game.getByTestId(`mp-mode-${m}`);
        if (await b.count()) await expect(b, `multiplayer only: ${m} not pickable`).toBeDisabled();
      }
      await g.game.getByTestId('mp-mode-team').click();
      await startBots(g.game, 'team');
    }
    await g.game.screenshot({ path: join(SHOTS, `2-${k.name}-play.png`) });
    expect(g.errors, `${k.name}: exported game errors`).toEqual([]);
    expect(g.requests, `${k.name}: exported game requests`).toEqual([]);
    await g.close();
  }
  log('title menus', JSON.stringify(results));
  expect(w.errors).toEqual([]);
  expect(w.failed).toEqual([]);
});

test('PACKQA 3a: hostile script input: wrong counts and options refused plainly, no empty pack, odd titles and seeds, the same pack twice, the largest count', async ({
  page,
}) => {
  test.setTimeout(900_000);
  const w = watch(page);
  await fresh(page, 'PACKQA hostile');
  // Wrong input: each refused with a plain message, nothing added.
  const bads: Record<string, unknown>[] = [
    { campaign: { count: 0 } },
    { campaign: { count: 31 } },
    { campaign: { count: 2.5 } },
    { campaign: { count: '3' } },
    { campaign: { lenght: 3 } },
    { horde: 11 },
    { horde: -1 },
    { deathmatch: 11 },
    { team: 'x' },
    { arena: { count: 11 } },
    { theme: 'zombi' },
    { themeMode: 'all' },
    { title: 42 },
    { seed: { a: 1 } },
    { cover: 'nope' },
    { selected: [1, 2] },
  ];
  const answers = await page.evaluate((bads) => {
    const s = window.sfm;
    return bads.map((b) => {
      try {
        const r = s.generatePack(b as never);
        return { input: JSON.stringify(b), threw: false, result: r === null ? null : 'ADDED', err: s.lastError()?.message ?? null };
      } catch (e) {
        return { input: JSON.stringify(b), threw: true, result: null, err: (e as Error).message };
      }
    });
  }, bads);
  for (const a of answers) {
    log('bad input', a.input, '→', a.threw ? 'threw' : a.result, a.err);
    expect(a.result, `${a.input} must not add a pack`).toBeNull();
    expect(a.err ?? '', `${a.input}: a plain reason`).toMatch(/\w+ \w+/);
  }
  expect(await page.evaluate(() => [window.sfm.getProject()!.levels.length, window.sfm.getProject()!.packs?.length ?? 0])).toEqual([1, 0]);

  // Nothing to make: refused, not an empty pack.
  const zero = await page.evaluate(() => {
    const s = window.sfm;
    try {
      const r = s.generatePack({ campaign: false, horde: 0, deathmatch: 0, team: 0 });
      return { r: r ? { summary: r.summary, ok: r.ok } : null, err: s.lastError()?.message ?? null, packs: s.getProject()!.packs?.length ?? 0 };
    } catch (e) {
      return { r: null, err: (e as Error).message, packs: window.sfm.getProject()!.packs?.length ?? 0 };
    }
  });
  log('zero maps →', JSON.stringify(zero));
  expect.soft(zero.r, 'a pack with no maps must not be added').toBeNull();
  expect.soft(zero.packs, 'a pack with no maps must not be added').toBe(0);

  // An odd title and seed: kept as text (no markup run), shown on the title screen as typed.
  await fresh(page, 'PACKQA odd');
  const ODD = `<img src=x onerror="window.__pwn=1">Zed's "Harbour" & 🧟 ünï`;
  const odd = await page.evaluate((ODD) => {
    const s = window.sfm;
    const r = s.generatePack({
      title: ODD,
      seed: '  🌊 seed with spaces / and \\ slashes  ',
      campaign: { count: 1, story: false },
      horde: 0,
      deathmatch: 0,
      team: 0,
    });
    const p = s.getProject()!;
    return {
      r: r && { title: r.title, ok: r.ok, summary: r.summary },
      err: s.lastError()?.message ?? null,
      gameTitle: p.settings.title,
      seed: p.packs?.[0]?.seed,
    };
  }, ODD);
  log('odd title →', JSON.stringify(odd));
  expect(odd.r?.ok, `odd title pack: ${odd.err}`).toBe(true);
  expect(odd.r?.title).toBe(ODD);
  expect(odd.gameTitle).toBe(ODD);
  expect(await page.evaluate(() => window.sfm.play.fromTitle())).toBe(true);
  await expect(page.getByTestId('title-name')).toHaveText(ODD);
  expect(await page.evaluate(() => (window as unknown as { __pwn?: number }).__pwn ?? null)).toBeNull();
  await page.screenshot({ path: join(SHOTS, '3a-odd-title.png') });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  const blank = await page.evaluate(() => {
    const s = window.sfm;
    const r = s.generatePack({ title: '   ', seed: '', campaign: false, horde: 1, deathmatch: 0, team: 0 });
    return { title: r?.title ?? null, seed: s.getProject()!.packs?.at(-1)?.seed ?? null, err: s.lastError()?.message ?? null };
  });
  log('blank title and seed →', JSON.stringify(blank));
  expect(blank.title).toBe('My Game');

  // The same pack twice: new ids for everything, the first pack untouched.
  await fresh(page, 'PACKQA twice');
  const SMALL = { title: 'Twice', seed: 'PACKQA-TWICE', campaign: { count: 1, story: false }, horde: 1, deathmatch: 1, team: 0 };
  const twice = await page.evaluate((SMALL) => {
    const s = window.sfm;
    const a = s.generatePack(SMALL)!;
    const p1 = s.getProject()!;
    const ids1 = [...a.campaignMapIds, ...a.hordeMapIds, ...a.deathmatchMapIds];
    const snap = JSON.stringify({
      pack: p1.packs![0],
      maps: p1.levels.filter((l) => ids1.includes(l.id)),
      campaign: p1.campaigns.find((c) => c.id === a.campaignId),
    });
    const b = s.generatePack(SMALL);
    const p2 = s.getProject()!;
    const ids2 = b ? [...b.campaignMapIds, ...b.hordeMapIds, ...b.deathmatchMapIds] : [];
    const snap2 = JSON.stringify({
      pack: p2.packs![0],
      maps: p2.levels.filter((l) => ids1.includes(l.id)),
      campaign: p2.campaigns.find((c) => c.id === a.campaignId),
    });
    return {
      second: b ? { ok: b.ok, packId: b.packId, campaignId: b.campaignId } : s.lastError(),
      packIds: [a.packId, b?.packId],
      campaignIds: [a.campaignId, b?.campaignId],
      shared: ids1.filter((x) => ids2.includes(x)),
      presetIds: (p2.settings.export.presets ?? []).map((x) => x.id),
      presetNames: (p2.settings.export.presets ?? []).map((x) => x.name),
      mapNames: p2.levels.map((l) => l.name),
      levelIds: p2.levels.map((l) => l.id),
      firstUntouched: snap === snap2,
      check1: s.checkPack(a.packId)?.ok,
      check1problems: s.checkPack(a.packId)?.problems,
      firstMapsLeft: ids1.filter((id) => p2.levels.some((l) => l.id === id)).length + ' of ' + ids1.length,
      check2: b ? s.checkPack(b.packId)?.ok : null,
    };
  }, SMALL);
  log('twice →', JSON.stringify(twice));
  expect(twice.packIds[0]).not.toBe(twice.packIds[1]);
  expect.soft(twice.campaignIds[0], 'a second pack gets its own campaign').not.toBe(twice.campaignIds[1]);
  expect(twice.shared).toEqual([]);
  expect(new Set(twice.levelIds).size).toBe(twice.levelIds.length);
  expect(new Set(twice.presetIds).size).toBe(twice.presetIds.length);
  expect.soft(twice.firstUntouched, 'the first pack, its maps and campaign unchanged').toBe(true);
  expect.soft(twice.check1, 'the first pack still passes after the second').toBe(true);
  expect(twice.check2).toBe(true);
  expect.soft(new Set(twice.mapNames).size, `map names unique: ${twice.mapNames.join(' | ')}`).toBe(twice.mapNames.length);
  expect.soft(new Set(twice.presetNames).size, `export preset names unique: ${twice.presetNames.join(' | ')}`).toBe(twice.presetNames.length);

  // The largest count of one kind (10 deathmatch maps).
  await fresh(page, 'PACKQA largest');
  const big = await page.evaluate(() => {
    const s = window.sfm;
    const t0 = performance.now();
    const r = s.generatePack({ title: 'Ten Arenas', seed: 'PACKQA-BIG', campaign: false, horde: 0, deathmatch: 10, team: 0 });
    return {
      ms: Math.round(performance.now() - t0),
      r: r && { ok: r.ok, dm: r.deathmatchMapIds.length, leftOut: r.leftOut, summary: r.summary },
      err: s.lastError()?.message ?? null,
    };
  });
  log('largest (10 deathmatch) →', JSON.stringify(big));
  expect(big.r?.ok, `10 deathmatch maps: ${big.err}`).toBe(true);
  expect(big.r?.dm).toBe(10);
  expect(w.errors).toEqual([]);
  expect(w.failed).toEqual([]);
});

test('PACKQA 3b: the window: counts kept in range, nothing to make cannot start, Esc while it works adds nothing, and it works again after', async ({
  page,
}) => {
  test.setTimeout(600_000);
  const w = watch(page);
  await fresh(page, 'PACKQA window');
  await openTab(page, 'maps');
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-dialog')).toBeVisible();
  const clamps = {
    horde99: await stepper(page, 'pack-horde', 99),
    dmMinus: await stepper(page, 'pack-deathmatch', -3),
    camp0: await stepper(page, 'pack-campaign-count', 0),
    camp31: await stepper(page, 'pack-campaign-count', 31),
  };
  log('clamps', JSON.stringify(clamps));
  expect(clamps).toEqual({ horde99: '10', dmMinus: '0', camp0: '1', camp31: '30' });
  await setToggle(page, 'pack-campaign', false);
  await stepper(page, 'pack-horde', 0);
  await stepper(page, 'pack-deathmatch', 0);
  await stepper(page, 'pack-team', 0);
  await expect(page.getByTestId('pack-generate')).toBeDisabled();
  await expect(page.getByTestId('pack-generate')).toHaveText(/Generate 0 maps/);
  // Long title in the box: kept to 80 letters.
  await page.getByTestId('pack-title').fill('x'.repeat(120));
  expect((await page.getByTestId('pack-title').inputValue()).length).toBeLessThanOrEqual(80);
  await page.getByTestId('pack-title').fill('Esc Test');

  // Esc while it is making the maps: the window closes and nothing is added, now or later.
  await setToggle(page, 'pack-campaign', true);
  // (GAMEPLAY, 2026-12-11: a gameplay-only campaign is made faster than one with a story, so a bigger pack keeps the
  // window working long enough to press Esc in the middle.)
  await stepper(page, 'pack-campaign-count', 10);
  await stepper(page, 'pack-horde', 2);
  const before = await page.evaluate(() => ({ p: JSON.stringify(window.sfm.getProject()!.levels), undo: window.sfm.history().undo.length }));
  await page.getByTestId('pack-generate').click();
  await expect(page.getByTestId('pack-progress')).toBeVisible();
  await expect(page.getByTestId('pack-progress')).toContainText(/Making campaign map|Planning/, { timeout: 60_000 });
  log('progress at Esc:', await page.getByTestId('pack-progress').textContent());
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pack-dialog')).toHaveCount(0);
  await page.waitForTimeout(8000);
  const later = await page.evaluate(() => ({
    p: JSON.stringify(window.sfm.getProject()!.levels),
    undo: window.sfm.history().undo.length,
    packs: window.sfm.getProject()!.packs?.length ?? 0,
  }));
  expect(later.packs, 'no pack after Esc').toBe(0);
  expect(later.p === before.p, 'maps unchanged after Esc').toBe(true);
  expect(later.undo).toBe(before.undo);

  // Open it again: the choices were kept, and it makes the pack.
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-title')).toHaveValue('Esc Test');
  await stepper(page, 'pack-campaign-count', 1);
  const made = await generateInWindow(page);
  log('after Esc, made:', made.summary);
  expect(made.summary).toContain('It is in the project now');
  await page.getByTestId('pack-close').click();
  expect(await page.evaluate(() => window.sfm.packs()!.length)).toBe(1);

  // The owner opens the window again and presses Generate (the same remembered choices and seed): a second pack,
  // and the first one keeps its maps and still passes.
  const one = await lastPack(page);
  await page.getByTestId('generate-pack').click();
  const again = await generateInWindow(page);
  log('second pack, same choices:', again.summary);
  await page.getByTestId('pack-close').click();
  const two = await page.evaluate((first) => {
    const s = window.sfm;
    const p = s.getProject()!;
    const ids = [...first.campaignMapIds, ...first.hordeMapIds, ...first.deathmatchMapIds, ...first.teamMapIds];
    const c = s.checkPack(first.packId);
    const last = s.packs()!.at(-1)!;
    return {
      packs: s.packs()!.length,
      firstMapsLeft: ids.filter((id) => p.levels.some((l) => l.id === id)).length,
      firstMaps: ids.length,
      firstOk: c?.ok,
      firstProblems: c?.problems,
      sameCampaign: last.campaignId === first.campaignId,
      maps: p.levels.map((l) => l.name),
    };
  }, one);
  log('after a second pack in the window:', JSON.stringify(two));
  await page.screenshot({ path: join(SHOTS, '3b-second-pack.png') });
  expect(two.packs).toBe(2);
  expect.soft(two.sameCampaign, 'the second pack gets its own campaign').toBe(false);
  expect.soft(two.firstMapsLeft, 'the first pack keeps all its maps').toBe(two.firstMaps);
  expect.soft(two.firstOk, 'the first pack still passes').toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.failed).toEqual([]);
});

test('PACKQA 3c: pack maps deleted in the editor: checkPack says so plainly, the pack export refuses, and after save and reload', async ({ page }) => {
  test.setTimeout(600_000);
  const w = watch(page);
  await fresh(page, 'PACKQA delete');
  const r = await page.evaluate(() =>
    window.sfm.generatePack({ title: 'Breakable', seed: 'PACKQA-BRK', campaign: { count: 2, story: false }, horde: 1, deathmatch: 1, team: 0 }),
  );
  expect(r?.ok).toBe(true);
  const full = r!.presets.find((p) => /full game/.test(p.name))!;
  const demo = r!.presets.find((p) => /demo/.test(p.name))!;
  const okExport = await page.evaluate(async (id) => !!(await window.sfm.exportGame({ preset: id })), full.id);
  expect(okExport, 'the whole pack exports before anything is broken').toBe(true);

  // A campaign map made unfinishable (its exit taken away): checkPack and the pack export; then undone.
  const exitGone = await page.evaluate(
    async ({ id, map, full }) => {
      const s = window.sfm;
      s.switchMap(map);
      const floors = s.getLevel()!.floors;
      const k = floors.findIndex((f) => f.things.some((t) => t.type === 'exit'));
      if (k < 0) return { removed: false };
      s.switchFloor(k);
      const ex = floors[k].things.find((t) => t.type === 'exit')!;
      s.removeThing(ex.id);
      const c = s.checkPack(id);
      const f = await s.exportGame({ preset: full });
      const all = await s.exportGame({});
      return {
        removed: true,
        ok: c?.ok,
        problems: c?.problems,
        export: f ? `EXPORTED ${f.bytes}` : `refused: ${s.lastError()?.message}`,
        exportAll: all ? `EXPORTED ${all.bytes}` : `refused: ${s.lastError()?.message}`,
      };
    },
    { id: r!.packId, map: r!.campaignMapIds[1], full: full.id },
  );
  log('exit removed', JSON.stringify(exitGone));
  expect(exitGone.removed).toBe(true);
  expect(exitGone.ok).toBe(false);
  expect(exitGone.problems?.join(' ') ?? '').toMatch(/exit/i);
  expect.soft(exitGone.export, 'the pack preset must not export a pack whose check fails (no exit)').toMatch(/^refused/);
  await page.evaluate(() => window.sfm.undo());
  expect((await page.evaluate((id) => window.sfm.checkPack(id), r!.packId))?.ok, 'exit back: the pack passes again').toBe(true);

  // Delete the deathmatch map and the second campaign map the owner's way: Maps panel → ⋯ → Delete map… → confirm.
  const names = await page.evaluate(
    (ids) => ids.map((id) => window.sfm.getProject()!.levels.find((l) => l.id === id)!.name),
    [r!.deathmatchMapIds[0], r!.campaignMapIds[1]],
  );
  await openTab(page, 'maps');
  for (const id of [r!.deathmatchMapIds[0], r!.campaignMapIds[1]]) {
    const row = page.locator(`[data-testid="map-row"][data-map="${id}"]`);
    await row.hover();
    await row.getByRole('button', { name: 'Map actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete map…' }).click();
    if (
      await page
        .getByTestId('confirm-ok')
        .isVisible()
        .catch(() => false)
    )
      await page.getByTestId('confirm-ok').click();
    await expect(row).toHaveCount(0);
  }
  await page.screenshot({ path: join(SHOTS, '3c-deleted.png') });

  const after = await page.evaluate(
    async ({ id, full, demo }) => {
      const s = window.sfm;
      const c = s.checkPack(id);
      const stored = s.packs()!.find((x) => x.packId === id)!;
      const ex = async (preset?: string) => {
        const f = await s.exportGame(preset === undefined ? {} : { preset });
        return f ? `EXPORTED ${f.bytes} bytes` : `refused: ${s.lastError()?.message}`;
      };
      return {
        check: c && { ok: c.ok, summary: c.summary, problems: c.problems },
        storedOk: stored.ok,
        exportFull: await ex(full),
        exportDemo: await ex(demo),
        exportAll: await ex(),
      };
    },
    { id: r!.packId, full: full.id, demo: demo.id },
  );
  log('after delete (deleted:', names.join(' + '), ')', JSON.stringify(after, null, 1));
  expect(after.check?.ok, 'checkPack after pack maps are deleted').toBe(false);
  expect(after.check?.problems.join(' ') ?? '', 'checkPack names the gone maps plainly').toMatch(/missing|gone|deleted|not in the project/i);
  expect.soft(after.check?.problems.join(' ') ?? '', 'the problems name the maps, not internal ids').not.toMatch(/lvl_/);
  expect(after.exportFull, 'the full-game preset must not export a broken pack').toMatch(/^refused/);
  expect.soft(after.storedOk, 'sfm.packs() should not still say ok after its maps were deleted').toBe(false);

  // Save, reload: the pack must still say maps are gone (not quietly become a smaller, "fine" pack).
  const pid = await page.evaluate(() => window.sfm.getProject()!.id);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page, pid);
  const reloaded = await page.evaluate(
    async ({ id, full }) => {
      const s = window.sfm;
      const c = s.checkPack(id);
      const st = s.packs()!.find((x) => x.packId === id)!;
      const f = await s.exportGame({ preset: full });
      return {
        ok: c?.ok,
        problems: c?.problems,
        summary: c?.summary,
        campaign: st.campaignMapIds.length,
        dm: st.deathmatchMapIds.length,
        export: f ? `EXPORTED ${f.bytes}` : `refused: ${s.lastError()?.message}`,
      };
    },
    { id: r!.packId, full: full.id },
  );
  log('after reload', JSON.stringify(reloaded));
  expect.soft(reloaded.ok, 'after reload checkPack still reports the deleted maps').toBe(false);
  const said = reloaded.problems?.join(' ') ?? '';
  expect
    .soft(said.includes(names[1]) || /missing|deleted|gone/i.test(said), `after reload a problem names the deleted campaign map "${names[1]}": ${said}`)
    .toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.failed).toEqual([]);
});

test('PACKQA 4: arenas from places in the Generate window (deathmatch, team, horde) and the hill, points and flag goals, played with bots', async ({
  page,
}) => {
  test.setTimeout(900_000);
  const w = watch(page);
  await fresh(page, 'PACKQA arenas');
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  const idle = async () => {
    await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 120_000 });
    await expect(page.getByTestId('gen-summary')).toBeVisible();
  };
  const made: Record<string, string> = {};
  for (const [mode, label] of [
    ['deathmatch', 'Deathmatch'],
    ['team', 'Team'],
    ['horde', 'Horde'],
  ] as const) {
    await openTab(page, 'maps');
    await page.getByTestId('generate-map').click();
    await expect(page.getByTestId('generate-dialog')).toBeVisible();
    await idle();
    await page.getByTestId('gen-theme-military').click();
    await idle();
    await page.getByTestId('generate-dialog').getByRole('radio', { name: label, exact: true }).click();
    await idle();
    if ((await page.getByTestId('gen-more').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('gen-more').click();
    const place = page.getByTestId('gen-place');
    let picked = '(no place choice)';
    if (await place.count()) {
      const opts = await place.locator('option').evaluateAll((os) => os.map((o) => ({ v: (o as HTMLOptionElement).value, t: o.textContent ?? '' })));
      const p = opts.find((o) => o.v !== 'auto' && o.v !== 'none');
      if (p) {
        await place.selectOption(p.v);
        picked = p.t;
      }
      log(mode, 'places offered:', opts.map((o) => o.t).join(' | '));
    }
    // The choices take effect on Generate.
    await page.getByTestId('gen-generate').click();
    await idle();
    const summary = (await page.getByTestId('gen-summary').textContent())?.trim();
    log(mode, 'arena from', picked, '→', summary);
    await page.screenshot({ path: join(SHOTS, `4-gen-${mode}.png`) });
    await page.getByTestId('gen-keep').click();
    await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
    const info = await page.evaluate(() => {
      const l = window.sfm.getLevel()!;
      const c: Record<string, number> = {};
      for (const t of l.floors.flatMap((f) => f.things)) if (/^(start_|horde_spawn|mp_|flag_)/.test(t.type)) c[t.type] = (c[t.type] ?? 0) + 1;
      return { id: l.id, name: l.name, types: window.sfm.mapTypes(l.id), markers: c, check: window.sfm.checkMap(l.id) };
    });
    log(mode, 'kept:', JSON.stringify({ name: info.name, types: info.types, markers: info.markers, ok: info.check?.ok }));
    expect((info.types as Record<string, boolean>)[mode], `${mode} arena typed for ${mode}`).toBe(true);
    expect(info.check?.ok, `${mode} arena passes the shared check: ${JSON.stringify(info.check?.modes)}`).toBe(true);
    made[mode] = info.id;

    // Briefly with bots: the match runs and its numbers move.
    expect(await page.evaluate((o) => window.sfm.play.testMultiplayer({ mapId: o.id, mode: o.mode, bots: 3 }), { id: info.id, mode })).toBe(true);
    await startBots(page, mode);
    const st = await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      const a = p.state()!.frames;
      p.simulate({ turn: 0.2, fire: true }, 15);
      const m = p.match()!;
      return { a, b: p.state()!.frames, status: m.status, fighters: m.fighters?.length };
    });
    log(
      mode,
      'with bots 15 s:',
      JSON.stringify({ fighters: st.fighters, phase: st.status?.phase, scores: st.status?.scores?.length, team: st.status?.teamScores, wave: st.status?.wave }),
    );
    expect(st.status, `${mode}: a match status`).toBeTruthy();
    expect(st.status!.scores.length, `${mode}: a score line per player`).toBeGreaterThan(0);
    await page.screenshot({ path: join(SHOTS, `4-play-${mode}.png`) });
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }

  // MPH's team goals on the team arena, picked in Match rules on the bots setup.
  const goals: string[] = [];
  for (const goal of ['hill', 'points', 'flag']) {
    expect(await page.evaluate((id) => window.sfm.play.testMultiplayer({ mapId: id, mode: 'team', bots: 3 }), made.team)).toBe(true);
    const rules = page.getByTestId('mp-rules');
    if (!(await rules.count())) {
      goals.push(`${goal}: no Match rules on the setup`);
      await page.evaluate(() => window.sfm.play.stop());
      continue;
    }
    if ((await rules.getAttribute('open')) === null) await rules.locator('summary').click();
    const sel = page.getByTestId('mp-rule-goal');
    const offered = await sel.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    if (!offered.includes(goal)) {
      goals.push(`${goal}: not offered (${offered.join(',')})`);
      await page.evaluate(() => window.sfm.play.stop());
      continue;
    }
    await sel.selectOption(goal);
    await startBots(page, 'team');
    const st = await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      const s0 = JSON.stringify(p.match()!.status!.objectives);
      p.setCondition(300, 200);
      p.simulate({}, 40);
      const s = p.match()!.status!;
      return {
        goal: s.goal,
        zones: s.objectives?.zones.length ?? 0,
        flags: s.objectives?.flags.length ?? 0,
        score: s.objectives?.score,
        acc: s.objectives?.acc,
        moved: s0 !== JSON.stringify(s.objectives),
        phase: s.phase,
      };
    });
    log('goal', goal, JSON.stringify(st));
    goals.push(`${goal}: ${JSON.stringify(st)}`);
    expect(st.goal).toBe(goal);
    if (goal === 'flag') expect(st.flags).toBe(2);
    else expect(st.zones).toBeGreaterThan(0);
    expect.soft(st.moved, `${goal}: the objectives change in 40 s with bots`).toBe(true);
    await expect(page.locator('[data-testid^="match-objective-"]').first(), `${goal}: the HUD shows the objective`).toBeVisible();
    log(goal, 'HUD:', (await page.locator('[data-testid^="match-objective-"]').allTextContents()).join(' | '));
    await page.screenshot({ path: join(SHOTS, `4-goal-${goal}.png`) });
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
  log('goals', JSON.stringify(goals));
  expect(w.errors).toEqual([]);
  expect(w.failed).toEqual([]);
});
