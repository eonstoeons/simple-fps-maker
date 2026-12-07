/**
 * Critic 2 (saving): the saved-elsewhere question (SAV-26) as the owner sees it, at several window sizes.
 * Screenshots go to .agents/critic4-ss/c2saving-.
 */
import { expect, test } from '@playwright/test';

test('the saved-elsewhere question: plain words, a red danger button, and no button text wrapping, from a big screen to a phone', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('My castle level', 'empty');
  });
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('editor')).toBeVisible();
  expect(
    await page.evaluate(async () => {
      window.sfm.createRoom(2, 2, 8, 8);
      return window.sfm.save();
    }),
  ).toBe(true);
  await other.evaluate(() => window.sfm.createRoom(20, 2, 8, 8));
  await other.keyboard.press('Control+s');
  const q = other.getByTestId('confirm-dialog');
  await expect(q).toBeVisible();
  const report: Record<string, unknown> = {};
  for (const [w, h] of [
    [1600, 940],
    [1024, 768],
    [800, 600],
    [390, 844],
  ] as const) {
    await other.setViewportSize({ width: w, height: h });
    await other.waitForTimeout(300);
    await other.screenshot({ path: `.agents/critic4-ss/c2saving-conflict-dialog-${w}.png` });
    report[w] = await q.evaluate((el) => {
      const btns = [...el.querySelectorAll<HTMLElement>('.modal-foot .btn')];
      return {
        text: el.querySelector('.modal-body')?.textContent,
        buttons: btns.map((b) => {
          const r = b.getBoundingClientRect();
          // Lines of text inside the button: distinct tops of the text's boxes.
          const range = document.createRange();
          range.selectNodeContents(b);
          const tops = new Set([...range.getClientRects()].map((x) => Math.round(x.top)));
          return { label: b.textContent, lines: tops.size, height: Math.round(r.height), bg: getComputedStyle(b).backgroundColor, inView: r.left >= 0 && r.right <= innerWidth };
        }),
      };
    });
  }
  console.log(JSON.stringify(report, null, 1));
  for (const r of Object.values(report) as { buttons: { label: string; lines: number; inView: boolean }[] }[]) {
    for (const b of r.buttons) {
      expect(b.lines, `"${b.label}" wraps`).toBe(1);
      expect(b.inView, `"${b.label}" is cut off`).toBe(true);
    }
  }
  await other.close();
});
