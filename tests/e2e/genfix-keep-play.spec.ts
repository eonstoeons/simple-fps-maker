/**
 * GF: "Keep and play" on the Generate screen starts the playtest at the difficulty chosen there (the owner played a
 * generated Easy map, took two hits and died: it ran on Medium). With the real mouse: generate on Easy (then Hard),
 * press Keep and play, and check the HUD, the enemies' health and what an enemy's hits take away, against the same
 * map switched to Medium with the in-game difficulty buttons. Plain Play still starts at the game's own difficulty.
 */
import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const SHOTS = process.env.SFM_SHOTS ?? '.agents/genfix/shots';

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

async function keepAndPlay(page: Page, difficulty: 'Easy' | 'Hard', first: boolean): Promise<void> {
  if (first) {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(() => {
      localStorage.setItem('sfm.play.touch', 'off');
      localStorage.removeItem('sfm.generate.last');
    });
    await page.evaluate(async () => window.sfm.newProject('GF keep and play', 'empty'));
  }
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await page.getByTestId('gen-theme-zombie').click();
  await seg(page, 'gen-mode', 'Campaign').click();
  await seg(page, 'gen-size', 'Small').click();
  await seg(page, 'gen-difficulty', difficulty).click();
  await expect(seg(page, 'gen-difficulty', difficulty)).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-keep-play')).toBeEnabled();
  await page.getByTestId('gen-keep-play').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

interface Hits {
  id: string;
  hp: number;
  hits: number[];
  difficulty: string;
}

/** Stand beside one enemy (the one with `id`, else the first that can hurt), let it attack, and note each hit. */
async function hitsFrom(page: Page, id: string | null, want: number): Promise<Hits> {
  return page.evaluate(
    ({ id, want }) => {
      const p = window.sfm.play;
      p.holdTime(true);
      let s = p.state()!;
      const list = [...s.enemies].filter((e) => e.health > 0 && e.counts).sort((a, b) => a.id.localeCompare(b.id));
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [0.7, 0.7],
        [-0.7, 0.7],
        [0.7, -0.7],
        [-0.7, -0.7],
      ];
      const spotBy = (e: (typeof list)[number]) => {
        const here = window.sfm.getCell(Math.floor(e.x), Math.floor(e.y));
        for (const [dx, dy] of dirs) {
          const x = e.x + dx * 1.3;
          const y = e.y + dy * 1.3;
          const c = window.sfm.getCell(Math.floor(x), Math.floor(y));
          if (here && c && c.kind === 'floor' && !c.door && !c.window && !c.lift && c.floorHeight === here.floorHeight) return { x, y };
        }
        return null;
      };
      // A zombie (one kind of hit only) far from the others, so its hits are the ones counted.
      const alone = (e: (typeof list)[number]) => Math.min(99, ...list.filter((o) => o !== e).map((o) => Math.hypot(o.x - e.x, o.y - e.y)));
      const zombies = list.filter((x) => x.type === 'zombie' && spotBy(x)).sort((a, b) => alone(b) - alone(a));
      const e = id ? list.find((x) => x.id === id) : (zombies[0] ?? list.find((x) => spotBy(x)));
      if (!e) throw new Error(`no enemy ${id ?? ''}`);
      const spot = spotBy(e)!;
      const hp = e.health;
      p.teleport(spot.x, spot.y);
      p.face((Math.atan2(e.y - spot.y, e.x - spot.x) * 180) / Math.PI, 0);
      s = p.setCondition(100, 0);
      let last = s.health;
      const hits: number[] = [];
      for (let t = 0; t < 1200 && hits.length < want; t++) {
        s = p.simulate({}, 0.05);
        if (s.health < last) hits.push(last - s.health);
        if (s.health < 45) s = p.setCondition(100, 0);
        last = s.health;
      }
      return { id: e.id, hp, hits, difficulty: s.difficulty };
    },
    { id, want },
  );
}

/** The same map at another difficulty, with the in-game buttons (Escape, then the difficulty), as a player does. */
async function switchTo(page: Page, d: 'medium'): Promise<void> {
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId(`play-difficulty-${d}`)).toBeVisible();
  await page.getByTestId(`play-difficulty-${d}`).click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.difficulty)).toBe(d);
  await expect(page.getByTestId('play-difficulty')).toHaveText('Medium');
}

/** The middle hit (two enemies hitting in the same moment count as one big hit: the middle one ignores those). */
const mean = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

test('Keep and play starts at the Generate screen difficulty: Easy, then Hard; plain Play is unchanged', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  const log: string[] = [];

  // Easy: the HUD says Easy, enemies have Easy health, and their hits are Easy hits (under a third of Medium's).
  await keepAndPlay(page, 'Easy', true);
  await expect(page.getByTestId('play-difficulty')).toHaveText('Easy');
  expect(await page.evaluate(() => window.sfm.play.state()!.difficulty)).toBe('easy');
  await page.screenshot({ path: `${SHOTS}/keep-play-easy.png` });
  const easy = await hitsFrom(page, null, 6);
  expect(easy.difficulty).toBe('easy');
  expect(easy.hits.length, JSON.stringify(easy)).toBeGreaterThanOrEqual(3);
  await switchTo(page, 'medium');
  const med = await hitsFrom(page, easy.id, 6);
  expect(med.hits.length, JSON.stringify(med)).toBeGreaterThanOrEqual(3);
  const easyRatio = mean(easy.hits) / mean(med.hits);
  log.push(`easy ${JSON.stringify(easy)} medium ${JSON.stringify(med)} ratio ${easyRatio.toFixed(2)}`);
  // (Easy health against Medium's, as the game's balance has them since BAL-1: 55% and 80% of the base, 68.75%; each
  // is rounded to a whole number, so one enemy's comes out 68-71%. The old Easy, 80%, and Medium's own are well outside.)
  const easyHp = (easy.hp / med.hp) * 100;
  expect(Math.abs(easyHp - (55 / 80) * 100), `Easy health ${easyHp.toFixed(1)}% of Medium's`).toBeLessThanOrEqual(3);
  expect(easyRatio).toBeGreaterThan(0.1);
  expect(easyRatio).toBeLessThan(0.55);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Plain Play of the same map: the game's own difficulty (Medium), as before.
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('play-difficulty')).toHaveText('Medium');
  expect(await page.evaluate(() => window.sfm.play.state()!.difficulty)).toBe('medium');
  await page.evaluate(() => window.sfm.play.stop());

  // Hard: the HUD says Hard, enemies have Hard health, and their hits are about a third harder than Medium's.
  await keepAndPlay(page, 'Hard', false);
  await expect(page.getByTestId('play-difficulty')).toHaveText('Hard');
  await page.screenshot({ path: `${SHOTS}/keep-play-hard.png` });
  const hard = await hitsFrom(page, null, 10);
  expect(hard.difficulty).toBe('hard');
  expect(hard.hits.length, JSON.stringify(hard)).toBeGreaterThanOrEqual(6);
  await switchTo(page, 'medium');
  const med2 = await hitsFrom(page, hard.id, 10);
  expect(med2.hits.length, JSON.stringify(med2)).toBeGreaterThanOrEqual(6);
  const hardRatio = mean(hard.hits) / mean(med2.hits);
  log.push(`hard ${JSON.stringify(hard)} medium ${JSON.stringify(med2)} ratio ${hardRatio.toFixed(2)}`);
  writeFileSync(`${SHOTS}/keep-play.txt`, log.join('\n'));
  // (Hard against Medium since BAL-1: 100% and 80% of the base, 125%, each rounded to a whole number.)
  const hardHp = (hard.hp / med2.hp) * 100;
  expect(Math.abs(hardHp - (100 / 80) * 100), `Hard health ${hardHp.toFixed(1)}% of Medium's`).toBeLessThanOrEqual(3);
  expect(hardRatio).toBeGreaterThan(1.12);
  expect(hardRatio).toBeLessThan(1.8);
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('Random theme and Surprise me mix the weapons from any theme; a theme picked on purpose keeps its own', async ({ page }) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.generate.last');
  });
  await page.evaluate(async () => window.sfm.newProject('GF mixed weapons', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  const tip = page.getByTestId('generate-dialog').locator('.field-label', { hasText: /^Weapons$/ });
  const idle = () => expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await idle();
  // A theme picked on purpose: its own weapons, no note.
  await page.getByTestId('gen-theme-ancient').click();
  await expect(tip).not.toHaveAttribute('data-tip', /random mix/);
  // Random: the note says the weapons are a random mix; the kept map starts with a melee weapon and one that shoots.
  await page.getByTestId('gen-theme-random').click();
  await seg(page, 'gen-size', 'Small').click();
  await expect(tip).toHaveAttribute('data-tip', /weapons are a random mix from any theme/);
  await page.getByTestId('gen-generate').click();
  await idle();
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden();
  const kept = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = p.levels[p.levels.length - 1];
    return { start: l.startWeapons ?? [], weapons: l.floors[0].things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type) };
  });
  expect(kept.start.length, JSON.stringify(kept)).toBe(2);
  expect(kept.weapons.length, JSON.stringify(kept)).toBeGreaterThan(0);
  // Surprise me with the theme not locked: the theme it picks is left to chance, so the note shows; picking a theme clears it.
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await idle();
  await seg(page, 'gen-weapons', 'Theme').click();
  await page.getByTestId('gen-more').click();
  await page.getByTestId('gen-lock-weapons').check();
  await page.getByTestId('gen-surprise').click();
  await idle();
  await expect(seg(page, 'gen-weapons', 'Theme')).toHaveAttribute('aria-checked', 'true');
  await expect(tip).toHaveAttribute('data-tip', /random mix/);
  await page.screenshot({ path: `${SHOTS}/surprise-mixed.png` });
  await page.getByTestId('gen-theme-western').click();
  await expect(tip).not.toHaveAttribute('data-tip', /random mix/);
  expect(errors).toEqual([]);
});
