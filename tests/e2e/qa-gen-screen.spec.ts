/**
 * QA (QGN): the Generate screen as the owner uses it, with the real mouse and keyboard: every choice changes the map
 * the way it says (theme looks, mode markers, size, complexity, weapons, music), the same code makes the same map,
 * Regenerate makes another, Keep puts it in the right Maps section, Keep and play plays it, one undo takes it away,
 * Surprise me keeps its locks, Generate a run makes an episode in order, and the choices are remembered.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const SHOTS = process.env.SFM_SHOTS ?? '.agents/qgn/shots';

async function fresh(page: Page, name = 'QGN screen'): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Wait until the screen is not generating. */
async function idle(page: Page): Promise<void> {
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-summary')).toBeVisible();
}

async function open(page: Page, button = 'generate-map'): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId(button).click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await idle(page);
}

async function more(page: Page): Promise<void> {
  const t = page.getByTestId('gen-more');
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  await expect(page.getByTestId('gen-code')).toBeVisible();
}

/** Type a map code into More options the way a person does. */
async function typeCode(page: Page, code: string): Promise<void> {
  await more(page);
  const box = page.getByTestId('gen-code');
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(code);
  await page.keyboard.press('Tab');
  await expect(box).toHaveValue(code);
}

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

async function generate(page: Page): Promise<{ line: string; code: string; top: string }> {
  await page.getByTestId('gen-generate').click();
  await idle(page);
  return {
    line: (await page.getByTestId('gen-summary').textContent())!,
    code: (await page.getByTestId('gen-result-code').textContent())!,
    top: (await page.getByTestId('gen-top').getAttribute('src'))!,
  };
}

async function keep(page: Page): Promise<void> {
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
}

/** What the open map holds. */
const info = (page: Page) =>
  page.evaluate(() => {
    const sfm = window.sfm;
    const l = sfm.getLevel()!;
    const p = sfm.getProject()!;
    const count: Record<string, number> = {};
    const walls: Record<string, number> = {};
    const floors = new Set<string>();
    const heights = new Set<number>();
    let keyDoors = 0;
    for (const f of l.floors) {
      for (const t of f.things) count[t.type] = (count[t.type] ?? 0) + 1;
      for (const c of f.cells) {
        if (c.kind === 'wall') walls[c.wall] = (walls[c.wall] ?? 0) + 1;
        else {
          floors.add(c.floor);
          heights.add(c.floorHeight);
          if (c.door?.key) keyDoors++;
        }
      }
    }
    const things = l.floors.flatMap((f) => f.things.map((t) => ({ type: t.type, x: t.x, y: t.y })));
    return {
      id: l.id,
      name: l.name,
      w: l.width,
      h: l.height,
      count,
      walls,
      topWalls: Object.entries(walls)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map((e) => e[0]),
      floorTex: [...floors],
      heights: [...heights].sort((a, b) => a - b),
      keyDoors,
      music: l.environment.music,
      musicAsset: p.assets.some((a) => a.id === l.environment.music && a.kind === 'music'),
      types: sfm.mapTypes(l.id),
      maps: p.levels.length,
      errors: sfm
        .problems()
        .filter((x) => x.severity === 'error')
        .map((x) => x.message),
      cells: JSON.stringify(l.floors.map((f) => f.cells)),
      thingSig: JSON.stringify(things),
      weapons: things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)),
    };
  });

test('each choice on the Generate screen changes the map as it says', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await fresh(page);
  await open(page);
  // The preview: a picture from above, one from the start, the score and the music.
  await expect(page.getByTestId('gen-top')).toBeVisible();
  await expect(page.getByTestId('gen-shot')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('gen-score')).toContainText('/10');
  await expect(page.getByTestId('gen-music-row')).toBeVisible();

  // Theme: horror, sci-fi, western and fantasy look different (their walls), same code and choices otherwise.
  const looks: Record<string, string[]> = {};
  for (const theme of ['horror', 'scifi', 'western', 'fantasy']) {
    if (!(await page.getByTestId('generate-dialog').isVisible())) await open(page);
    await page.getByTestId(`gen-theme-${theme}`).click();
    await expect(page.getByTestId(`gen-theme-${theme}`)).toHaveAttribute('aria-checked', 'true');
    await seg(page, 'gen-size', 'Small').click();
    await typeCode(page, 'QGNT-0001');
    const g = await generate(page);
    expect(g.code).toBe('QGNT-0001');
    await page.screenshot({ path: `${SHOTS}/screen-theme-${theme}.png` });
    await keep(page);
    const i = await info(page);
    looks[theme] = i.topWalls;
    expect(i.errors, `${theme} problems`).toEqual([]);
  }
  console.log('theme walls', JSON.stringify(looks));
  const ids = Object.keys(looks);
  for (let a = 0; a < ids.length; a++)
    for (let b = a + 1; b < ids.length; b++) expect(looks[ids[a]][0], `${ids[a]} vs ${ids[b]} main wall`).not.toBe(looks[ids[b]][0]);

  // Mode: the markers each mode needs, and the Maps section it lands in.
  const marks: Record<string, Record<string, number>> = {};
  for (const [label, mode] of [
    ['Campaign', 'campaign'],
    ['Co-op', 'coop'],
    ['Horde', 'horde'],
    ['Deathmatch', 'deathmatch'],
    ['Team', 'team'],
  ] as const) {
    await open(page);
    await page.getByTestId('gen-theme-military').click();
    await seg(page, 'gen-mode', label).click();
    await seg(page, 'gen-size', 'Medium').click();
    await generate(page);
    await keep(page);
    const i = await info(page);
    marks[mode] = i.count;
    expect(i.types[mode], `${mode} map type`).toBe(true);
    expect(i.errors, `${mode} problems`).toEqual([]);
    const c = (t: string) => i.count[t] ?? 0;
    if (mode === 'campaign' || mode === 'coop') {
      expect(c('player_start'), mode).toBe(1);
      expect(c('exit'), mode).toBeGreaterThanOrEqual(1);
      await expect(page.getByTestId('map-group-campaign').getByText(i.name, { exact: true })).toBeVisible();
    }
    if (mode === 'coop') expect(c('start_coop')).toBeGreaterThanOrEqual(1);
    if (mode === 'horde') {
      expect(c('horde_spawn')).toBeGreaterThanOrEqual(2);
      expect(c('horde_spawn')).toBeLessThanOrEqual(6);
      expect(c('exit')).toBe(0);
      await expect(page.getByTestId('map-group-horde').getByText(i.name, { exact: true })).toBeVisible();
    }
    if (mode === 'deathmatch') {
      expect(c('start_dm')).toBeGreaterThanOrEqual(8);
      await expect(page.getByTestId('map-group-arena').getByText(i.name, { exact: true })).toBeVisible();
    }
    if (mode === 'team') {
      expect(c('start_red')).toBeGreaterThanOrEqual(2);
      expect(c('start_red')).toBe(c('start_blue'));
      await expect(page.getByTestId('map-group-arena').getByText(i.name, { exact: true })).toBeVisible();
    }
  }
  console.log('mode markers', JSON.stringify(marks));
  await page.screenshot({ path: `${SHOTS}/screen-maps-panel.png` });

  // Size: Small < Medium < Large < Huge.
  const sides: number[] = [];
  for (const s of ['Small', 'Medium', 'Large', 'Huge']) {
    await open(page);
    await seg(page, 'gen-mode', 'Campaign').click();
    await seg(page, 'gen-size', s).click();
    await seg(page, 'gen-complexity', /^2 /).click();
    await generate(page);
    await keep(page);
    const i = await info(page);
    sides.push(i.w * i.h);
    expect(i.errors, `${s} problems`).toEqual([]);
  }
  console.log('size areas', sides);
  for (let k = 1; k < sides.length; k++) expect(sides[k]).toBeGreaterThan(sides[k - 1]);

  // Complexity: 1 has no keys and few heights; 5 has three keys (locked doors) and three or more heights.
  // (Keys are the complexity's, capped by the Layout: Straightforward allows one on Medium, so Complex is ticked here.)
  const cx: Record<number, { keys: number; doors: number; heights: number[]; line: string }> = {};
  for (const n of [1, 3, 5]) {
    await open(page);
    await page.getByTestId('gen-theme-industrial').click();
    if (!(await page.getByTestId('gen-route-complex').isChecked())) await page.getByTestId('gen-route-complex').check({ force: true });
    await seg(page, 'gen-size', 'Medium').click();
    await seg(page, 'gen-complexity', new RegExp(`^${n} `)).click();
    await expect(page.getByTestId('gen-complexity-hint')).not.toBeEmpty();
    await typeCode(page, 'QGNC-0005');
    const g = await generate(page);
    await keep(page);
    const i = await info(page);
    const keys = Object.entries(i.count)
      .filter(([t]) => t.startsWith('key_'))
      .reduce((s, [, v]) => s + v, 0);
    cx[n] = { keys, doors: i.keyDoors, heights: i.heights, line: g.line };
  }
  console.log('complexity', JSON.stringify(cx));
  expect(cx[1].keys).toBe(0);
  expect(cx[3].keys).toBe(2);
  expect(cx[5].keys).toBeGreaterThanOrEqual(3);
  expect(cx[5].doors).toBeGreaterThanOrEqual(3);
  expect(cx[5].heights.length).toBeGreaterThan(cx[1].heights.length);
  expect(errors).toEqual([]);
});

test('weapons, music, same code, regenerate, keep and play, undo, remembered', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN screen 2');
  await open(page);

  // My game's weapons: only weapons the game already has (its settings and maps); Theme for Ancient: old weapons only.
  // What this game uses: the weapons the player starts with and those placed on its maps; when that is only the start
  // weapons (a new game), the game's original six.
  const allowed = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const ws = p.settings.weapons as Record<string, { start?: boolean }>;
    const start = Object.keys(ws).filter((id) => ws[id]?.start);
    const placed = p.levels.flatMap((l) => l.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7))));
    const used = [...new Set([...start, ...placed])];
    return used.length >= 3 ? used : [...new Set([...used, 'knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'])];
  });
  await page.getByTestId('gen-theme-ancient').click();
  await seg(page, 'gen-weapons', "My game's").click();
  await typeCode(page, 'QGNW-0001');
  await generate(page);
  await keep(page);
  const mine = await info(page);
  console.log('my game weapons', mine.weapons, 'allowed', allowed);
  for (const w of mine.weapons) expect(allowed, `weapon ${w}`).toContain(w);

  await open(page);
  await seg(page, 'gen-weapons', 'Theme').click();
  await generate(page);
  await keep(page);
  const themed = await info(page);
  const kinds = await page.evaluate((ids) => {
    const all = window.sfm.weapons() as unknown as { id: string; type: string; name: string; kind: string }[];
    return ids.map((id) => all.find((w) => w.id === id || w.type === `weapon_${id}`) ?? { id, type: '', name: '?', kind: '?' });
  }, themed.weapons);
  console.log('ancient theme weapons', JSON.stringify(kinds));
  expect(themed.weapons.length).toBeGreaterThan(0);
  // Library weapons by their kind; the game's own by name (its guns have no place in an ancient map).
  for (const k of kinds)
    if (k.kind === '?')
      expect(['pistol', 'shotgun', 'rifle', 'minigun', 'rocket', 'magnum', 'double', 'smg', 'sniper', 'plasma', 'grenade']).not.toContain(k.id);
    else expect(['melee', 'bow', 'crossbow', 'thrown', 'magic'], `ancient: ${k.id} ${k.name}`).toContain(k.kind);

  await open(page);
  await seg(page, 'gen-weapons', 'Anything').click();
  await generate(page);
  await keep(page);
  const any = await info(page);
  expect(any.weapons.length).toBeGreaterThan(0);

  // Music off: no music on the map and none added; on again: a tune.
  await open(page);
  await page.getByTestId('gen-theme-horror').click();
  const assetsBefore = await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'music').length);
  await page.getByTestId('gen-music').uncheck({ force: true });
  await generate(page);
  await expect(page.getByTestId('gen-music-name')).toHaveText(/No music/);
  await keep(page);
  const quiet = await info(page);
  expect(quiet.music ?? null).toBeNull();
  expect(await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'music').length)).toBe(assetsBefore);
  await open(page);
  await expect(page.getByTestId('gen-music')).not.toBeChecked();
  await page.getByTestId('gen-music').check({ force: true });
  await generate(page);
  await expect(page.getByTestId('gen-music-row')).toBeVisible();
  // The same code and choices: the same map, twice in a row.
  await typeCode(page, 'ZB2P-CVB2');
  const a = await generate(page);
  const b = await generate(page);
  expect(b.code).toBe('ZB2P-CVB2');
  expect(b.line).toBe(a.line);
  expect(b.top).toBe(a.top);
  await keep(page);
  const k1 = await info(page);
  expect(k1.musicAsset).toBe(true);
  await open(page);
  await typeCode(page, 'ZB2P-CVB2');
  await generate(page);
  await keep(page);
  const k2 = await info(page);
  expect(k2.cells).toBe(k1.cells);
  expect(k2.thingSig).toBe(k1.thingSig);
  // The music is reused, not added again.
  expect(k2.music).toBe(k1.music);

  // Regenerate: a new code and another map.
  await open(page);
  const r0 = await generate(page);
  await page.getByTestId('gen-regenerate').click();
  await idle(page);
  const r1 = (await page.getByTestId('gen-result-code').textContent())!;
  expect(r1).not.toBe(r0.code);
  expect(await page.getByTestId('gen-top').getAttribute('src')).not.toBe(r0.top);

  // Keep and play: the map plays; Undo (Ctrl+Z) takes the whole map away in one step.
  const before = (await info(page)).maps;
  await page.getByTestId('gen-keep-play').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await page.screenshot({ path: `${SHOTS}/screen-keep-play.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await info(page)).maps).toBe(before + 1);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(before);

  // Remembered: after closing, and after a reload.
  await open(page);
  await page.getByTestId('gen-theme-prehistoric').click();
  await seg(page, 'gen-mode', 'Horde').click();
  await seg(page, 'gen-size', 'Large').click();
  await seg(page, 'gen-complexity', /^4 /).click();
  await seg(page, 'gen-difficulty', 'Hard').click();
  await seg(page, 'gen-weapons', 'Anything').click();
  await page.getByTestId('gen-music').uncheck({ force: true });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('generate-dialog')).toBeHidden();
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  await open(page);
  await expect(page.getByTestId('gen-theme-prehistoric')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-mode', 'Horde')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-size', 'Large')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-complexity', /^4 /)).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-difficulty', 'Hard')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-weapons', 'Anything')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-music')).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('section buttons, Surprise me with locks, Generate a run, undo of a run', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN screen 3');
  // "+ Generate" in the Horde section: pre-set to Horde; in Arena: Deathmatch.
  await open(page, 'generate-map-horde');
  await expect(seg(page, 'gen-mode', 'Horde')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await open(page, 'generate-map-arena');
  await expect(seg(page, 'gen-mode', 'Deathmatch')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await open(page, 'generate-map-campaign');
  await expect(seg(page, 'gen-mode', 'Campaign')).toHaveAttribute('aria-checked', 'true');

  // Surprise me with Mode (Horde) and Theme (Zombie) locked: those stay, the rest changes, and the map is a horde map.
  await page.getByTestId('gen-theme-zombie').click();
  await seg(page, 'gen-mode', 'Horde').click();
  await more(page);
  await page.getByTestId('gen-lock-mode').check();
  await page.getByTestId('gen-lock-theme').check();
  const seen = new Set<string>();
  for (let k = 0; k < 3; k++) {
    await page.getByTestId('gen-surprise').click();
    await idle(page);
    await expect(page.getByTestId('gen-theme-zombie')).toHaveAttribute('aria-checked', 'true');
    await expect(seg(page, 'gen-mode', 'Horde')).toHaveAttribute('aria-checked', 'true');
    seen.add((await page.getByTestId('gen-summary').textContent())!);
  }
  expect(seen.size).toBeGreaterThan(1);
  await page.screenshot({ path: `${SHOTS}/screen-surprise.png` });
  await keep(page);
  const h = await info(page);
  expect(h.types.horde).toBe(true);
  expect(h.count.horde_spawn ?? 0).toBeGreaterThanOrEqual(2);
  expect(h.errors).toEqual([]);

  // Generate a run: 3 maps, a different theme on each, as a new episode in order; one undo removes it all.
  await open(page);
  await seg(page, 'gen-mode', 'Campaign').click();
  await seg(page, 'gen-size', 'Small').click();
  await page.getByTestId('gen-run').click();
  const count = page.getByTestId('gen-run-count');
  await count.scrollIntoViewIfNeeded();
  const box = count.locator('input');
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.getByTestId('gen-run-vary').check({ force: true });
  const before = await page.evaluate(() => ({ maps: window.sfm.getProject()!.levels.length, eps: window.sfm.getProject()!.episodes.length }));
  await page.getByTestId('gen-run-create').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 120_000 });
  const run = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const ep = p.episodes.at(-1)!;
    const lv = ep.levels.map((id) => p.levels.find((l) => l.id === id)!);
    return {
      name: ep.name,
      names: lv.map((l) => l.name),
      types: lv.map((l) => window.sfm.mapTypes(l.id).campaign),
      enemies: lv.map(
        (l) =>
          l.floors
            .flatMap((f) => f.things)
            .filter((t) => /^(?!start_|player_|key_|weapon_|ammo_|pickup_|power_|exit|decoration|document|switch|horde|light|sound|barrel)/.test(t.type))
            .length,
      ),
      music: lv.map((l) => l.environment.music),
    };
  });
  console.log('run', JSON.stringify(run));
  expect(run.names.length).toBe(3);
  run.names.forEach((n, k) => expect(n).toContain(`${k + 1}:`));
  expect(new Set(run.names.map((n) => n.split(': ')[1])).size).toBe(3);
  expect(run.types.every(Boolean)).toBe(true);
  await expect(page.getByTestId('map-group-campaign')).toContainText(run.name);
  await page.screenshot({ path: `${SHOTS}/screen-run.png` });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+z');
  await expect
    .poll(() => page.evaluate(() => ({ maps: window.sfm.getProject()!.levels.length, eps: window.sfm.getProject()!.episodes.length })))
    .toEqual(before);
  expect(errors).toEqual([]);
});
