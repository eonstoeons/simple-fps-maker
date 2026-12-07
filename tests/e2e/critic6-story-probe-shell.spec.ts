/**
 * Critic 6 probe: can headless Chrome take pointer lock here (so "the mouse is free" checks mean something)? And the
 * mouse after a cutscene's slides, an artifact, and after a plain Skip.
 */
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { collectErrors } from './helpers';

test('S1: pointer lock works headless; Skip on a plain cutscene gives mouse-look back; slides in a cutscene leave it free', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Lock', 'empty');
    sfm.createRoom(4, 4, 30, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const plain = sfm.story.addCutscene('Plain', [{ do: 'wait', seconds: 30 }], true);
    sfm.story.addEvent('Plain', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: plain }]);
    const seq = sfm.story.addSequence('Slides', [{ title: 'Slide one', text: 'one' }]);
    const slides = sfm.story.addCutscene('Slides', [{ do: 'sequence', id: seq } as never, { do: 'wait', seconds: 30 }], true);
    sfm.story.addEvent('Slides', { enter: { x: 14, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: slides }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const locked = () => page.evaluate(() => document.pointerLockElement !== null);
  const out: Record<string, unknown> = {};
  await page.mouse.click(800, 400);
  await page.waitForTimeout(300);
  out.afterCanvasClick = await locked();
  const walkTo = (x: number) =>
    page.evaluate((x) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, 8.5);
      p.simulate({}, 0.2);
      p.holdTime(false);
    }, x);
  await walkTo(10.5);
  await expect(page.getByTestId('cutscene-skip')).toBeVisible();
  out.inCutscene = await locked();
  await page.getByTestId('cutscene-skip').click();
  await page.waitForTimeout(400);
  out.afterPlainSkip = await locked();
  await walkTo(14.5);
  await expect(page.getByTestId('story-next')).toBeVisible({ timeout: 10_000 });
  out.slidesShown = await locked();
  await page.getByTestId('story-next').click();
  await page.waitForTimeout(400);
  out.afterSlidesClosed = { locked: await locked(), cutscene: await page.getByTestId('cutscene').isVisible() };
  // Can the Skip button be clicked with the real mouse?
  const b = (await page.getByTestId('cutscene-skip').boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(400);
  out.skippedByMouse = (await page.getByTestId('cutscene').count()) === 0;
  out.errors = errors;
  writeFileSync('.agents/critic6-story/probe-shell.json', JSON.stringify(out, null, 2));
});

for (const vp of [
  { name: '640x360', width: 640, height: 360 },
  { name: '568x320', width: 568, height: 320 },
  { name: '844x390', width: 844, height: 390 },
]) {
  test.describe(`S2 ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true });
    test(`S2: a cutscene question in large text, six answers (${vp.name}): can the question itself be read?`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript(() => {
        localStorage.setItem('sfm.play.touch', 'on');
        localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size: 'large' }));
      });
      await page.goto('/');
      await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
      await page.evaluate(async () => {
        const sfm = window.sfm;
        await sfm.newProject('Six answers', 'empty');
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
        sfm.placePlayerStart(6, 8, 0);
        const talk = sfm.addDialogue('Council', { skippable: false });
        const q = sfm.addLine(talk, 'The council asks you to choose the road for the caravan before the sun goes down over the hills.', { voiced: false, speaker: undefined } as never);
        for (const [i, t] of ['The northern pass, through the snow', 'The river road, past the mills', 'The old forest track', 'Back to the city walls', 'Wait for the scouts to return', 'Ask the elder for advice'].entries())
          sfm.addChoice(talk, q, t, { set: { [`road_${i}`]: true } });
        const cut = sfm.story.addCutscene('Council', [{ do: 'text', text: 'In the hall.', seconds: 1 }, { do: 'dialogue', id: talk }, { do: 'wait', seconds: 30 }], true);
        sfm.story.addEvent('Start', 'start', [{ do: 'cutscene', id: cut }]);
        // The same question outside a cutscene, for comparison.
        const plain = sfm.addDialogue('Plain', { skippable: false });
        const q2 = sfm.addLine(plain, 'The council asks you to choose the road for the caravan before the sun goes down over the hills.', { voiced: false });
        for (const t of ['The northern pass, through the snow', 'The river road, past the mills', 'The old forest track', 'Back to the city walls', 'Wait for the scouts to return', 'Ask the elder for advice'])
          sfm.addChoice(plain, q2, t, {});
        sfm.triggerDialogue(plain, { enter: { x: 14, y: 4, w: 1, h: 10 } });
      });
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect(page.getByTestId('dialogue-choice-5')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(500);
      const measure = () =>
        page.evaluate(() => {
          const box = document.querySelector('.dlg') as HTMLElement;
          const text = document.querySelector('[data-testid="dialogue-text"]') as HTMLElement;
          const r = box.getBoundingClientRect();
          const t = text.getBoundingClientRect();
          // The scrollable part (if any) that holds the text.
          let sc: HTMLElement | null = text;
          while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
          const top = document.elementFromPoint(t.left + 20, Math.max(1, t.top + 8));
          return {
            box: [Math.round(r.top), Math.round(r.bottom)],
            text: [Math.round(t.top), Math.round(t.bottom)],
            textTopVisible: t.top >= 0 && t.top >= r.top - 1 && !!top && text.contains(top),
            scroller: sc && sc !== document.body ? { cls: sc.className, scrollTop: sc.scrollTop, scrollHeight: sc.scrollHeight, clientHeight: sc.clientHeight } : null,
            overflow: getComputedStyle(box).overflowY,
          };
        });
      const out: Record<string, unknown> = { inCutscene: await measure() };
      await page.screenshot({ path: `.agents/critic6-story/shots/s2-${vp.name}-cutscene.png` });
      // Scroll the scroller to the top by touch drag, if there is one.
      await page.evaluate(() => {
        const text = document.querySelector('[data-testid="dialogue-text"]') as HTMLElement;
        let sc: HTMLElement | null = text;
        while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 1)) sc = sc.parentElement;
        if (sc && sc !== document.body) sc.scrollTop = 0;
      });
      await page.waitForTimeout(200);
      out.afterScrollTop = await measure();
      await page.screenshot({ path: `.agents/critic6-story/shots/s2-${vp.name}-cutscene-scrolled.png` });
      await page.getByTestId('dialogue-choice-0').tap();
      await page.getByTestId('cutscene-skip').tap();
      await expect(page.getByTestId('cutscene')).toHaveCount(0);
      await page.evaluate(() => {
        const p = window.sfm.play;
        p.holdTime(true);
        p.teleport(14.5, 8.5);
        p.simulate({}, 0.2);
        p.holdTime(false);
      });
      await expect(page.getByTestId('dialogue-choice-5')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(500);
      out.plain = await measure();
      await page.screenshot({ path: `.agents/critic6-story/shots/s2-${vp.name}-plain.png` });
      writeFileSync(`.agents/critic6-story/probe-s2-${vp.name}.json`, JSON.stringify(out, null, 2));
    });
  });
}
