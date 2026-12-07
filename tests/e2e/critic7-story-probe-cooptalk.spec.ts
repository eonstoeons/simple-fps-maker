/** Critic 7 probe: talking to friends one after another in co-op with bots (does a line close?). */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { markMapsFor, titleButton } from './helpers';

const DIR = resolve('.agents/critic7-story');
mkdirSync(resolve(DIR, 'shots'), { recursive: true });

test('probe: co-op talk to the zombie, soldier and warlord in turn, with Space and E as a player does', async ({ page }) => {
  test.setTimeout(200_000);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(resolve(DIR, 'heldout-camp.sfm'));
  const ask = page.getByTestId('confirm-dialog');
  await expect(page.getByTestId('editor').or(ask).first()).toBeVisible({ timeout: 60_000 });
  if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: /replace/i }).click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });

  for (const mode of ['alone', 'coop']) {
    if (mode === 'alone') await page.getByTestId('play-button').click();
    else {
      // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
      await markMapsFor(page, 'coop');
      expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
      await page.getByTestId(titleButton('coop')).click();
      await page.getByTestId('mp-name').fill('Tester');
      await page.getByTestId('mp-bots-menu').click();
      await page.getByTestId('mp-mode-coop').click();
      await page.getByTestId('mp-start-bots').click();
    }
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const log: string[] = [];
    // As the held-out test does: 12 s by each friend first (time held between calls).
    await page.evaluate(() => window.sfm.play.holdTime(true));
    for (const [x, y] of [[21, 20], [21, 26], [27, 20], [27, 26], [24, 20], [24, 26]]) {
      await page.evaluate(([cx, cy]) => {
        const p = window.sfm.play;
        const e = p.state()!.enemies.reduce((a, b) => (Math.hypot(b.x - cx - 0.5, b.y - cy - 0.5) < Math.hypot(a.x - cx - 0.5, a.y - cy - 0.5) ? b : a));
        p.teleport(e.x - 1.2, e.y);
        p.face(180);
        for (let i = 0; i < 12; i++) p.simulate({}, 1);
      }, [x, y] as const);
    }
    const where = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => `${e.type}@${e.x.toFixed(1)},${e.y.toFixed(1)}:${e.mode}`).join(' '));
    log.push('after stand: ' + where);
    for (const [x, y] of [
      [21, 20],
      [21, 26],
      [27, 20],
      [27, 26],
      [24, 20],
      [24, 26],
    ]) {
      const r = await page.evaluate(
        ([cx, cy]) => {
          const p = window.sfm.play;
          const s = p.state()!;
          const e = s.enemies.filter((q) => !q.counts).reduce((a, b) => (Math.hypot(b.x - cx - 0.5, b.y - cy - 0.5) < Math.hypot(a.x - cx - 0.5, a.y - cy - 0.5) ? b : a));
          p.teleport(e.x - 1.1, e.y);
          p.face(0);
          p.use(0.1);
          const first = p.dialogue()?.line.text ?? null;
          p.dialogueNext();
          const afterNext = p.dialogue()?.line.text ?? null;
          const near = p.state()!.enemies.filter((q) => q.id !== e.id && Math.hypot(q.x - e.x, q.y - e.y) < 2.5).map((q) => `${q.type}@${q.x.toFixed(1)},${q.y.toFixed(1)}`);
          return `${e.type}@${e.x.toFixed(1)},${e.y.toFixed(1)} me@${p.state()!.x.toFixed(1)},${p.state()!.y.toFixed(1)} near[${near.join(' ')}]: use→${first} next→${afterNext}`;
        },
        [x, y] as const,
      );
      // A player: Space, then E, then wait a second.
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      const afterSpace = await page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
      await page.waitForTimeout(1500);
      const later = await page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
      log.push(`${r} space→${afterSpace} 1.8s→${later}`);
    }
    await page.screenshot({ path: `${DIR}/shots/probe-cooptalk-${mode}.png` });
    console.log(`TALK ${mode}\n  ${log.join('\n  ')}`);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  }
});
