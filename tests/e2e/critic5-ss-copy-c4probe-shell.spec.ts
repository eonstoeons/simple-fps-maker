/**
 * Critic 4 (shell) probes: other ways into a pause menu while a conversation holds the game. Prints what it saw.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function arenaTalk(page: Page, skippable: boolean, question: boolean): Promise<string> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const talk = await page.evaluate(
    async ({ skippable, question }) => {
      const sfm = window.sfm;
      await sfm.newProject('Probe talk', 'empty');
      sfm.createRoom(4, 4, 26, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(28, 8, 'exit');
      const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
      sfm.placeThing(8, 5, 'document', { props: { doc } });
      const t = sfm.addDialogue('Talk', { skippable });
      const ask = sfm.addLine(t, 'Which way, soldier? Think before you answer.', { voiced: false });
      if (question) {
        sfm.addChoice(t, ask, 'Left', { set: { went_left: true } });
        sfm.addChoice(t, ask, 'Right', { set: { went_right: true } });
      }
      return t;
    },
    { skippable, question },
  );
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return talk;
}

const covered = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>('[data-testid="play-menu"] button')) {
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !b.contains(hit)) out.push(`${b.textContent?.trim()} (under ${hit ? (hit as HTMLElement).className || hit.tagName : 'nothing'})`);
    }
    return out;
  });

for (const vp of [
  { name: 'phone', width: 844, height: 390 },
  { name: 'desktop', width: 1600, height: 940 },
])
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === 'phone', isMobile: vp.name === 'phone' });
    for (const how of ['pause button', 'I key', 'J key'] as const)
      test(`P1 ${vp.name}: ${how} during a conversation that can't be skipped, with a question`, async ({ page }) => {
        test.setTimeout(90_000);
        const errors = collectErrors(page);
        if (vp.name === 'phone') await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
        const talk = await arenaTalk(page, false, true);
        if (how === 'J key') {
          // Read the note first so the journal has something.
          await page.evaluate(() => {
            const p = window.sfm.play;
            p.holdTime(true);
            p.teleport(8.5, 6.5);
            p.face(270);
            p.use(0.1);
          });
          await expect(page.getByTestId('doc-reader')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('doc-reader')).toHaveCount(0);
          await page.evaluate(() => window.sfm.play.holdTime(false));
        }
        expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
        await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
        const pauseBtn = vp.name === 'phone' ? page.getByTestId('touch-pause') : page.getByTestId('play-pause');
        const pauseVisible = await pauseBtn.isVisible().catch(() => false);
        if (how === 'pause button') {
          if (pauseVisible) {
            if (vp.name === 'phone') await pauseBtn.tap();
            else await pauseBtn.click();
          }
        } else await page.keyboard.press(how === 'I key' ? 'KeyI' : 'KeyJ');
        await page.waitForTimeout(400);
        const st = await page.evaluate(() => window.sfm.play.state()!);
        const menu = await page.getByTestId('play-menu').count();
        const cov = menu ? await covered(page) : [];
        const dialogueVisible = await page.getByTestId('dialogue').isVisible();
        await page.screenshot({ path: `.agents/critic5-ss/c4copy-shots/p1-${vp.name}-${how.replace(/ /g, '-')}.png` });
        // Can an answer be tapped while paused?
        let answeredWhilePaused = false;
        if (menu && dialogueVisible) {
          await page.getByTestId('dialogue-choices').getByText('Right').click({ force: true });
          await page.waitForTimeout(300);
          answeredWhilePaused = (await page.evaluate(() => window.sfm.play.state()!.story.flags)).includes('went_right') && (await page.getByTestId('play-menu').count()) > 0;
        }
        console.log(JSON.stringify({ vp: vp.name, how, pauseVisible, paused: st.paused, menu, dialogueVisible, cov, answeredWhilePaused }));
        expect(cov, 'pause menu buttons under the conversation').toEqual([]);
        expect(answeredWhilePaused, 'an answer taken while the pause menu is open').toBe(false);
        expect(errors).toEqual([]);
      });
  });
