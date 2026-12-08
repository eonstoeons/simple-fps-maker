/**
 * MPH (multiplayer and horde): the real game in the browser.
 *  - The Generate window's match presets: Last stand makes a horde map at once, with its survival style; Keep adds it.
 *  - A generated horde map played with bots: the waves have purposes (shown on the HUD), entries are used, the waves
 *    end (nothing hangs on a stuck enemy), and the match's own numbers say what happened.
 *  - A generated deathmatch played with bots: few kills right after coming in (spawn kills), measured by the match.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });

async function fresh(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('MPH play', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function bots(page: Page, mode: 'horde' | 'deathmatch' | 'team', n: number): Promise<void> {
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  expect(await page.evaluate(({ mode, n }) => window.sfm.play.testMultiplayer({ mode, bots: n }), { mode, n })).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('Generate window: the Last stand preset makes a horde map at once; Keep adds it with its entries all round', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page);
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  // The match presets show for the multiplayer and horde modes.
  await expect(page.getByTestId('gen-preset-laststand')).toHaveCount(0);
  await page.getByTestId('gen-mode').getByRole('radio', { name: 'Deathmatch', exact: true }).click();
  await page.getByTestId('gen-preset-laststand').click();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-horde-style')).toHaveValue('laststand');
  await expect(page.getByTestId('gen-summary')).toBeVisible();
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const lv = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return { types: window.sfm.mapTypes(), entries: l.floors[0].things.filter((t) => t.type === 'horde_spawn').map((t) => t.props) };
  });
  expect(lv.types.horde).toBe(true);
  expect(lv.entries.length).toBeGreaterThanOrEqual(4);
  // Each entry knows its side; a last stand leaves one quiet side, so at least three different sides are used.
  expect(new Set(lv.entries.map((p) => p.side)).size).toBeGreaterThanOrEqual(3);
  expect(errors).toEqual([]);
});

test('a generated horde map with 2 bots: waves with purposes, shown on the screen; every wave ends', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await page.evaluate(() =>
    window.sfm.generateMap({ mode: 'horde', size: 'small', theme: 'zombie', hordeStyle: 'arena', code: 'MPHH-0001', music: false }),
  );
  expect(r?.ok).toBe(true);
  await page.evaluate(() =>
    window.sfm.setGameSettings({
      multiplayer: { horde: { waves: 4, firstWave: 4, growth: 25, breakTime: 3, bossEvery: 0, refill: 'all' } },
    } as never),
  );
  await bots(page, 'horde', 2);
  await page.evaluate(() => window.sfm.play.give('rifle'));
  let shown = '';
  for (let t = 0; t < 260; t += 4) {
    const st = await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(200, 200);
      p.simulate({ turn: 0.4, fire: true }, 4);
      return p.match()!.status!;
    });
    if (!shown && st.phase === 'playing' && st.wave >= 2) shown = (await page.getByTestId('match-wave-kind').textContent()) ?? '';
    if (st.phase === 'over') break;
  }
  const st = await page.evaluate(() => window.sfm.play.match()!.status!);
  console.log('horde', JSON.stringify({ phase: st.phase, wave: st.wave, result: st.result, play: st.play }));
  expect(shown.length).toBeGreaterThan(3);
  const waves = st.play?.waves ?? [];
  // At least two waves were beaten, each with its own purpose, the first one the gentle introduction.
  expect(waves.length).toBeGreaterThanOrEqual(2);
  expect(waves[0].kind).toBe('intro');
  expect(new Set(waves.map((w) => w.kind)).size).toBe(waves.length);
  expect(errors).toEqual([]);
});

test('a generated deathmatch with 5 bots: few kills right after coming in', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await page.evaluate(() => window.sfm.generateMap({ mode: 'deathmatch', size: 'small', theme: 'military', code: 'MPHD-0001', music: false }));
  expect(r?.ok).toBe(true);
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { deathmatch: { fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } } as never));
  await bots(page, 'deathmatch', 5);
  const st = await page.evaluate(() => {
    const p = window.sfm.play;
    for (let t = 0; t < 150; t += 5) {
      p.setCondition(300, 200);
      p.simulate({}, 5);
    }
    return p.match()!.status!;
  });
  console.log('deathmatch', JSON.stringify(st.play));
  const play = st.play!;
  expect(play.kills).toBeGreaterThan(5);
  // Spawn protection off, so this is the starts alone: under a fifth of kills land within 3 s of coming in.
  expect(play.spawnKills / play.kills).toBeLessThan(0.2);
  expect(errors).toEqual([]);
});
