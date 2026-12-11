/**
 * STR, then GAMEPLAY (owner, 2026-12-11: "generate the gameplay first, let users create the story"): a campaign from
 * the Generate campaign window is gameplay only (no dialogue, notes or people); the creator's own story, added to
 * map 1 afterwards (a speaker, a dialogue when the map starts, a note placed by the start), plays in the real window:
 * in Playtest and then in the co-op test (Test Multiplayer, Co-op, 1 bot) the lines are heard and the note opens in
 * the reader with its text.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(420_000);
const SHOTS = '.agents/story/shots';

/** Click through intro cards and story screens until the map runs. */
async function toPlay(page: Page): Promise<string[]> {
  const slides: string[] = [];
  for (let k = 0; k < 80; k++) {
    const running = await page.evaluate(() => {
      const s = window.sfm.play.state();
      return !!s && s.frames > 2 && !document.querySelector('[data-testid="story-sequence"],[data-testid="episode-card"],[data-testid="title-screen"]');
    });
    if (running) return slides;
    const title = page.getByTestId('story-slide-title');
    if (await title.isVisible().catch(() => false)) slides.push((await title.textContent()) ?? '');
    for (const id of ['episode-card-go', 'story-next']) {
      const b = page.getByTestId(id);
      if (await b.isVisible().catch(() => false)) {
        await b.click().catch(() => undefined);
        break;
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('the map never started');
}

/** Let the map run (time held) and talk through what is said: the lines heard. */
async function listen(page: Page, seconds: number): Promise<string[]> {
  return page.evaluate((secs) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const heard: string[] = [];
    for (let t = 0; t < secs; t += 0.5) {
      for (let k = 0; k < 20; k++) {
        const d = p.dialogue();
        if (!d) break;
        if (heard[heard.length - 1] !== d.line.text) heard.push(d.line.text);
        if (d.choices.length) p.choose(0);
        else p.dialogueNext();
        p.simulate({}, 0.1);
      }
      p.simulate({}, 0.5);
    }
    return heard;
  }, seconds);
}

/** Stand by a placed document, face it and use it: its text in the reader, or null. */
async function readNote(page: Page, levelId: string): Promise<{ doc: string; shown: string } | null> {
  const notes = await page.evaluate((lid) => {
    const p = window.sfm.getProject()!;
    const l = p.levels.find((x) => x.id === lid)!;
    return l.floors.flatMap((f, k) =>
      f.things.filter((t) => typeof t.props?.doc === 'string').map((t) => ({ x: t.x, y: t.y, floor: k, doc: String(t.props.doc) })),
    );
  }, levelId);
  for (const n of notes)
    for (const [dx, dy] of [
      [-0.9, 0],
      [0.9, 0],
      [0, -0.9],
      [0, 0.9],
    ]) {
      await page.evaluate(
        ({ n, dx, dy }) => {
          const p = window.sfm.play;
          p.teleport(n.x + dx, n.y + dy, n.floor);
          p.face((Math.atan2(-dy, -dx) * 180) / Math.PI);
          p.use(0.1);
        },
        { n, dx, dy },
      );
      if (
        await page
          .getByTestId('doc-reader')
          .isVisible()
          .catch(() => false)
      ) {
        const shown = (await page.getByTestId('doc-page-text').innerText()).trim();
        await page.getByTestId('doc-close').click();
        await expect(page.getByTestId('doc-reader')).toHaveCount(0);
        return { doc: n.doc, shown };
      }
    }
  return null;
}

test('map 1 of a generated campaign: no story of its own; a story added afterwards plays in Playtest and in the co-op test', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('STR campaign', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');

  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await page.getByTestId('cg-preset').selectOption('classic-zombie');
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('3');
  await len.press('Enter');
  await page.getByTestId('cg-seed').fill('STORYDIRECTOR3');
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('cg-build').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0, { timeout: 240_000 });

  // Generated: gameplay only, nothing to hear or read.
  const made = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const r = p.campaignPlans![0];
    return {
      lid: r.built[0].levelId,
      gameplayOnly: !!r.bible.settings.gameplayOnly,
      story: p.story.dialogues.length + p.story.documents.length + p.story.speakers.length + p.story.sequences.length,
    };
  });
  expect(made).toEqual({ lid: made.lid, gameplayOnly: true, story: 0 });
  // The creator's own story, added afterwards with the story tools: a voice on the radio when the map starts, and a
  // note left by the start.
  const info = await page.evaluate((lid) => {
    const sfm = window.sfm;
    sfm.switchMap(lid);
    const control = sfm.addSpeaker('Control', { style: 'radio', radio: true });
    const d = sfm.addDialogue('Radio check');
    sfm.addLine(d, 'Control here. You are on your own down there.', { speaker: control });
    sfm.addLine(d, 'Find the way out and do not stop for anyone.', { speaker: control });
    sfm.triggerDialogue(d, 'start');
    const doc = sfm.story.addDocument('Left behind', { kind: 'note', text: 'If you are reading this, the east stairs are still clear.' });
    const start = sfm.things().find((t) => t.type === 'player_start')!;
    const taken = new Set(sfm.things().map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
    let placed: string | null = null;
    for (let r = 1; r <= 4 && !placed; r++)
      for (const [dx, dy] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ]) {
        const x = Math.floor(start.x) + dx;
        const y = Math.floor(start.y) + dy;
        if (taken.has(`${x},${y}`)) continue;
        placed = sfm.placeThing(x, y, 'document', { props: { doc } });
        if (placed) break;
      }
    const p = sfm.getProject()!;
    return {
      lid,
      placed,
      said: p.story.dialogues.flatMap((x) => x.lines.map((l) => l.text)),
      docs: Object.fromEntries(p.story.documents.map((x) => [x.id, x.pages.map((pg) => pg.text).join('\n')])),
    };
  }, made.lid);
  console.log('added:', JSON.stringify(info).slice(0, 400));
  expect(info.placed).toBeTruthy();
  expect(info.said.length).toBe(2);

  for (const mode of ['playtest', 'coop'] as const) {
    await page.evaluate((lid) => window.sfm.switchMap(lid), info.lid);
    if (mode === 'playtest') await page.getByTestId('play-button').click();
    else {
      // Test Multiplayer opens its setup (Co-op, 1 bot); Start begins the match.
      expect(await page.evaluate((lid) => window.sfm.play.testMultiplayer({ mapId: lid, mode: 'coop', bots: 1 }, 30_000), info.lid)).toBe(true);
      await page.getByTestId('mp-start-bots').click();
    }
    const slides = await toPlay(page);
    if (mode === 'coop') expect(await page.evaluate(() => window.sfm.play.match()?.mode)).toBe('coop');
    const heard = await listen(page, 8);
    await page.screenshot({ path: `${SHOTS}/${mode}-map1.png` });
    console.log(`${mode}: slides ${JSON.stringify(slides)}`);
    console.log(`${mode}: heard ${heard.length} line(s): ${JSON.stringify(heard).slice(0, 700)}`);
    expect(heard.length, `${mode}: the creator's words play`).toBeGreaterThan(0);
    for (const h of heard) expect(info.said, `${mode}: "${h}" is a written line`).toContain(h);
    const read = await readNote(page, info.lid);
    console.log(`${mode}: read ${read?.doc}: ${read?.shown.slice(0, 300).replace(/\s+/g, ' ')}`);
    expect(read, `${mode}: a placed document opens`).not.toBeNull();
    const plain = (t: string) => t.replace(/[#*_]/g, '').replace(/\s+/g, ' ').trim();
    const first = info.docs[read!.doc]
      .split('\n')
      .map(plain)
      .find((l) => l.length > 12)!;
    expect(plain(read!.shown)).toContain(first.slice(0, 40));
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
  expect(errors).toEqual([]);
});
