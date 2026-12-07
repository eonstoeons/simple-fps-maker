import { expect, test } from '@playwright/test';

for (const first of [[], [{ do: 'give', item: 'weapon_rifle' }], [{ do: 'sound', sound: 'game:switch' }], [{ do: 'door', floor: '', x: 28, y: 21, open: true }]]) {
  test(`probe ${JSON.stringify(first)}`, async ({ page }) => {
    await page.goto('/');
    await page.evaluate(async (first) => {
      const sfm = window.sfm;
      await sfm.newProject('Probe', 'two-rooms');
      const fl = sfm.getLevel()!.floors[0].id;
      const acts = (first as { do: string; floor?: string }[]).map((a) => (a.do === 'door' ? { ...a, floor: fl } : a));
      sfm.addEvent('World', { kind: 'start' }, [...acts, { do: 'flag', flag: 'lit', on: true }] as never);
      sfm.addEvent('Lit', { kind: 'flag', flag: 'lit' }, [{ do: 'message', text: 'Lit.' }] as never);
    }, first);
    await page.getByTestId('play-button').click();
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const t0 = Date.now();
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      const m = await page.getByTestId('play-message').textContent({ timeout: 100 }).catch(() => null);
      seen.push(`${Date.now() - t0}:${m}`);
      await page.waitForTimeout(100);
    }
    const st = await page.evaluate(() => window.sfm.play.state()!.story);
    console.log(JSON.stringify(first), 'fired', st.fired.length, st.flags, seen.filter((x, i) => i % 5 === 0).join(' | '));
  });
}
