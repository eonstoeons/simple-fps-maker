/**
 * Critic 3: critic 2's STY-24 phone test, run here with the screenshot in .agents/critic3-esw (the original writes
 * into critic 2's folder). Plus a second case: the caption and a question (choices make the box taller).
 */
import { expect, test, type Page } from '@playwright/test';

async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  await page.evaluate(async (name) => window.sfm.newProject(name, 'empty'), name);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

for (const kind of ['line', 'question'] as const)
  test(`STY-24 (copy): a phone (640 x 360, touch, large text): the cutscene caption and an over-the-action ${kind} do not cover each other`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 640, height: 360 });
    await page.addInitScript(() => {
      localStorage.setItem('sfm.play.touch', 'on');
      localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size: 'large', speed: 'fast' }));
    });
    await arena(page, 'Phone caption');
    const ids = await page.evaluate((kind) => {
      const sfm = window.sfm;
      const cut = sfm.story.addCutscene('Later', [{ do: 'text', text: 'Three days later, at the old mill, in the rain that never stops.', seconds: 60 }]);
      const d = sfm.addDialogue('Radio', { pause: false });
      const l = sfm.addLine(d, 'Control here. Do you read me? Answer when you can, we are waiting for your report on the mill, the valley and the bridge.', { voiced: false });
      if (kind === 'question') {
        sfm.addChoice(d, l, 'Loud and clear, Control.', { goto: null });
        sfm.addChoice(d, l, 'Say again, you are breaking up.', { goto: null });
        sfm.addChoice(d, l, 'Not now.', { goto: null });
      }
      return { cut, d };
    }, kind);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(({ cut, d }) => {
      window.sfm.play.holdTime(true);
      window.sfm.play.playCutscene(cut);
      window.sfm.play.talk(d);
      window.sfm.play.simulate({}, 0.1);
    }, ids);
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 15_000 });
    await page.waitForTimeout(400);
    const cap = (await page.getByTestId('cutscene-caption').boundingBox())!;
    const box = (await page.getByTestId('dialogue').boundingBox())!;
    await page.screenshot({ path: `.agents/critic4-es/shots/c3copy-phone-caption-${kind}.png` });
    const apart = cap.y + cap.height <= box.y || box.y + box.height <= cap.y || cap.x + cap.width <= box.x || box.x + box.width <= cap.x;
    expect(apart, `caption ${JSON.stringify(cap)} box ${JSON.stringify(box)}`).toBe(true);
  });
