/**
 * Critic 6 (story phase 1) probe: an owner builds a 3-episode campaign by clicking and presses Play.
 * Records what happens; the held-out file asserts the findings.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-story/shots';
mkdirSync(SHOTS, { recursive: true });
const log: Record<string, unknown> = {};
const note = (k: string, v: unknown) => {
  log[k] = v;
  writeFileSync('.agents/critic6-story/probe-owner.json', JSON.stringify(log, null, 2));
};

async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) => ((await page.getByTestId(id).first().textContent({ timeout: 500 }).catch(() => '')) ?? '').trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode-done: ${await text('episode-done-next')}`;
  if (sc === 'the-end') return 'the-end';
  return String(sc);
}

async function through(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play' || now === 'the-end' || now === 'title') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode-done')) await page.getByTestId('episode-done-go').click();
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  return seen;
}

/** Add a map through the Add map dialog (starter room), then an exit in it. */
async function addMapByUi(page: Page, name: string): Promise<string> {
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await expect(page.getByTestId('new-map-dialog')).toBeVisible();
  await page.getByTestId('new-map-dialog').locator('input.text-input').fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  return page.evaluate(() => {
    window.sfm.placeThing(29, 23, 'exit');
    return window.sfm.getLevel()!.id;
  });
}

test('P1: owner clicks a 3-map, 2-episode campaign together and plays it with Play', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const m1 = await page.evaluate(async () => {
    await window.sfm.newProject('Owner campaign', 'starter-room');
    window.sfm.placeThing(29, 23, 'exit');
    window.sfm.story.addSequence('One ends', [{ title: 'One ends', text: 'Episode one is over.' }]);
    window.sfm.story.addSequence('Two begins', [{ title: 'Two begins', text: 'Episode two starts.' }]);
    return window.sfm.getLevel()!.id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const m2 = await addMapByUi(page, 'Yard');
  const m3 = await addMapByUi(page, 'Tower');
  note('maps', { m1, m2, m3 });

  // Episodes & campaigns tab.
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  await expect(page.getByTestId('episode-dialog')).toBeVisible();
  const ep1Maps = await page.getByTestId('episode-maps').locator('li').allTextContents();
  note('first new episode maps', ep1Maps);
  await page.getByTestId('episode-name').fill('Episode One');
  await page.getByTestId('episode-name').blur();
  await page.getByTestId('episode-ending').selectOption({ label: 'One ends' });
  await page.getByTestId('episode-done').click();

  await page.getByTestId('episode-new').click();
  await page.getByTestId('episode-name').fill('Episode Two');
  await page.getByTestId('episode-name').blur();
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Tower' });
  await page.getByTestId('episode-maps-add').click();
  await page.getByTestId('episode-intro').selectOption({ label: 'Two begins' });
  await page.getByTestId('episode-done').click();

  await page.getByTestId('campaign-new').click();
  await expect(page.getByTestId('campaign-dialog')).toBeVisible();
  await page.getByTestId('campaign-done').click();

  // Tower is in both episodes now (the first New episode took every map): what does the checker say?
  const twice = await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('map-in-two')));
  note('STY-38 problems with Tower in both', twice);
  await page.screenshot({ path: `${SHOTS}/p1-tower-in-two-episodes.png` });
  // Problems panel text as the owner sees it.
  const panel = await page.getByTestId('problem-list').textContent().catch(() => null);
  note('problems panel text', panel);

  // The owner fixes it: take Tower out of Episode One.
  const ep1 = await page.evaluate(() => window.sfm.getProject()!.episodes[0].id);
  await page.getByTestId(`episode-${ep1}-open`).click();
  await page.getByRole('button', { name: 'Take out Tower' }).click();
  await page.getByTestId('episode-done').click();
  const after = await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('map-in-two')).length);
  note('STY-38 after fix', after);

  // Play on Gate (the first map).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().click();
  const tip = await page.getByTestId('play-button').getAttribute('data-tip');
  const onlyTip = await page.getByTestId('play-map-only').getAttribute('data-tip').catch(() => null);
  note('play tips', { tip, onlyTip });
  await page.getByTestId('play-button').click();
  // Adapted (FXC): since STY-45 (critic approved, story critic 6) the editor's Play on an episode's first map shows its card and intro first, as players see them: go through them.
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const steps: unknown[] = [];
  for (let i = 0; i < 4; i++) {
    note('play steps', steps);
    const pos = await page.evaluate(() => window.sfm.shell.position());
    const sim = await page.evaluate(() => {
      window.sfm.play.holdTime(true);
      const lvl = window.sfm.play.state();
      const ex = window.sfm.getProject()!.levels.find((l) => l.id === window.sfm.shell.position()?.levelId)?.floors[0].things.find((t) => t.type === 'exit');
      window.sfm.play.teleport(ex ? ex.x : 29.5, ex ? ex.y : 23.5);
      const s = window.sfm.play.simulate({}, 0.3);
      return { finished: s.finished, x: s.x, y: s.y, ex, frames: lvl?.frames };
    });
    steps.push({ sim });
    const done = await page.getByTestId('play-done').isVisible().catch(() => false);
    const next = await page.getByTestId('play-next').textContent({ timeout: 3000 }).catch(() => null);
    const title = await page.getByTestId('play-done').locator('h2').textContent({ timeout: 3000 }).catch(() => null);
    await page.screenshot({ path: `${SHOTS}/p1-done-${i}.png` });
    steps.push({ pos, done, next, title });
    if (!next) break;
    await page.getByTestId('play-next').click();
    steps.push({ way: await through(page) });
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  }
  note('play steps', steps);
  note('errors', errors);
});
