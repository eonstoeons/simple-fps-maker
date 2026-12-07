/** Critic 7 probe: on Medium (the spare enemy there too), killing the two enemies with the shotgun: is a friend hurt, and by what? */
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const DIR = resolve('.agents/critic7-story');

test('probe: who hurts a friend while the player kills the enemies (Playtest, Medium)', async ({ page }) => {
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
  for (let round = 0; round < 3; round++) {
    await page.getByTestId('play-button').click();
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const log = await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      // Wander time first, as in the held-out test.
      for (let i = 0; i < 40; i++) p.simulate({}, 1);
      const out: string[] = [];
      const friends = () => Object.fromEntries(p.state()!.enemies.filter((e) => !e.counts).map((e) => [e.id, e]));
      let before = friends();
      p.give('shotgun');
      const foes = p.state()!.enemies.filter((e) => e.counts).map((e) => e.id);
      for (const id of foes)
        for (let i = 0; i < 30; i++) {
          const e = p.state()!.enemies.find((q) => q.id === id)!;
          if (e.health <= 0) break;
          p.teleport(e.x - 2, e.y);
          p.face(0);
          const shotsBefore = p.state()!.shots;
          p.fire(0.05);
          const s = p.simulate({}, 0.4);
          const now = friends();
          for (const [fid, f] of Object.entries(now))
            if (f.health < before[fid].health)
              out.push(
                `${f.type}@${f.x.toFixed(1)},${f.y.toFixed(1)} ${before[fid].health}→${f.health} (player@${s.x.toFixed(1)},${s.y.toFixed(1)} aiming at ${e.type}@${e.x.toFixed(1)},${e.y.toFixed(1)} shots ${shotsBefore}→${s.shots}; foe mode ${e.mode})`,
              );
          before = now;
        }
      // Then 10 s with the foes dead.
      for (let i = 0; i < 10; i++) {
        p.simulate({}, 1);
        const now = friends();
        for (const [fid, f] of Object.entries(now)) if (f.health < before[fid].health) out.push(`later: ${f.type} ${before[fid].health}→${f.health}`);
        before = now;
      }
      return out;
    });
    console.log(`ROUND ${round}: ${log.length ? log.join('\n   ') : 'no friend hurt'}`);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
});
