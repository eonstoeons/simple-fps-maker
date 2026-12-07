/**
 * Critic 6 probes for STY-34/35/43/45 (B4). Each writes what it sees to .agents/critic6-story/probe-maps-<n>.json and
 * a screenshot; they assert little, the findings are read from the JSON.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { collectErrors, openTab } from './helpers';

const OUT = '.agents/critic6-story';
const SHOTS = `${OUT}/shots`;
mkdirSync(SHOTS, { recursive: true });
const save = (n: string, v: unknown) => writeFileSync(`${OUT}/probe-maps-${n}.json`, JSON.stringify(v, null, 2));

async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) => ((await page.getByTestId(id).first().textContent({ timeout: 500 }).catch(() => '')) ?? '').trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode-done: ${await text('episode-done-next')}`;
  return String(sc);
}
async function through(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).not.toBeNull();
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play' || now === 'the-end' || now === 'title') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode-done')) await page.getByTestId('episode-done-go').click();
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return seen;
}
async function toExit(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
}

/** Gate, Yard (Episode One), Tower (Episode Two), campaign Saga; each map a room with a start and an exit. */
async function world(page: Page, name: string) {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  const ids = await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    const room = () => {
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 8, 'exit');
      return sfm.getLevel()!.id;
    };
    const gate = room();
    sfm.addMap('empty', 'Yard');
    const yard = room();
    sfm.addMap('empty', 'Tower');
    const tower = room();
    const intro = sfm.story.addSequence('Saga intro', [{ title: 'Saga intro', text: 'Long ago.' }]);
    const e1 = sfm.story.addEpisode('Episode One', [gate, yard]);
    const e2 = sfm.story.addEpisode('Episode Two', [tower]);
    const camp = sfm.story.addCampaign('Saga', [e1, e2], { intro });
    sfm.switchMap(gate);
    return { gate, yard, tower, e1, e2, camp, intro };
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

test('P1: a "go to Episode Two, Tower" answer, then Episode Two deleted by clicking: what is left, the checker, Playtest', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Delete with map goto');
  await page.evaluate(
    ([e2, tower]) => window.sfm.story.addEvent('Down', 'start', [{ do: 'goto', episode: e2, level: tower }]),
    [ids.e2, ids.tower] as const,
  );
  const before = await page.evaluate(() => window.sfm.problems().filter((p) => /goto|episode/.test(p.id)).map((p) => p.message));
  await openTab(page, 'campaigns');
  await page.getByRole('button', { name: 'Delete Episode Two', exact: true }).click();
  const asked = (await page.getByTestId('confirm-dialog').textContent({ timeout: 3000 }).catch(() => null)) ?? null;
  await page.screenshot({ path: `${SHOTS}/pm1-delete-asks.png` });
  if (asked) await page.getByTestId('confirm-ok').click();
  const after = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return {
      gotos: p.levels.flatMap((l) => l.story.events.flatMap((e) => e.actions)).filter((a) => a.do === 'goto'),
      problems: window.sfm.problems().filter((q) => /goto|episode|map/.test(q.id)).map((q) => `${q.id}: ${q.message}`),
    };
  });
  // What the event editor shows for it.
  await openTab(page, 'story');
  const ev = await page.evaluate((g) => window.sfm.getProject()!.levels.find((l) => l.id === g)!.story.events[0].id, ids.gate);
  await page.getByTestId(`story-events-open-${ev}`).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/pm1-goto-after-delete.png` });
  const editorText = ((await page.getByTestId('story-event-dialog').textContent().catch(() => '')) ?? '').slice(0, 600);
  await page.getByTestId('story-event-done').click();
  // Playtest from Gate.
  await page.getByTestId('play-button').click();
  const way = await through(page);
  await page.waitForTimeout(800);
  const state = {
    screen: await page.evaluate(() => window.sfm.shell.screen()),
    done: (await page.getByTestId('play-done').textContent().catch(() => null)) ?? null,
    next: (await page.getByTestId('play-next').textContent().catch(() => null)) ?? null,
  };
  await page.screenshot({ path: `${SHOTS}/pm1-playtest.png` });
  save('1', { before, asked, after, editorText, way, state, errors });
});

test('P2: a flag set only in Episode One, an event on Tower waiting for "a flag is turned on" with that name: does it run in Episode Two?', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const ids = await world(page, 'Flag from before');
  const tw = await page.evaluate(
    ([gate, tower]) => {
      const sfm = window.sfm;
      sfm.switchMap(gate);
      sfm.story.addEvent('Met', 'start', [{ do: 'flag', flag: 'met_iris', on: true }]);
      sfm.switchMap(tower);
      const ev = sfm.story.addEvent('Iris remembered', { flag: 'met_iris' }, [{ do: 'message', text: 'Iris waves.' }]);
      sfm.switchMap(gate);
      return ev;
    },
    [ids.gate, ids.tower] as const,
  );
  const problems = await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`));
  await page.getByTestId('play-button').click();
  await through(page);
  await toExit(page);
  await page.getByTestId('play-next').click();
  await through(page);
  await toExit(page);
  await page.getByTestId('play-next').click();
  await through(page);
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 2));
  save('2', { flags: s.story.flags, ran: s.story.fired.includes(tw), problems });
  await page.screenshot({ path: `${SHOTS}/pm2-tower.png` });
});

test('P3: "Used on" for the campaign intro and an episode event\'s dialogue; a document "only in Episode Two" read on Gate', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Used on');
  const more = await page.evaluate(
    ([e2]) => {
      const sfm = window.sfm;
      const note = sfm.story.addDocument('Tower note', { text: 'Climb.' });
      sfm.placeThing(9, 8, 'document', { props: { doc: note } });
      sfm.story.setScope(note, e2);
      return { note };
    },
    [ids.e2] as const,
  );
  await openTab(page, 'story');
  const used = {
    intro: (await page.getByTestId(`story-seqs-used-${ids.intro}`).textContent().catch(() => null)) ?? null,
    note: (await page.getByTestId(`story-docs-used-${more.note}`).textContent().catch(() => null)) ?? null,
  };
  await page.screenshot({ path: `${SHOTS}/pm3-used-on.png`, fullPage: true });
  const problems = await page.evaluate(() => window.sfm.problems().filter((p) => /other-episode/.test(p.id)).map((p) => p.message));
  await page.getByTestId('play-map-only').click();
  await through(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(8.3, 8.5);
    window.sfm.play.face(0);
    window.sfm.play.simulate({}, 0.1);
    window.sfm.play.holdTime(false);
  });
  const prompt = (await page.getByTestId('play-prompt').textContent({ timeout: 3000 }).catch(() => null)) ?? null;
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(700);
  const reading = await page.getByTestId('doc-reader').count().catch(() => -1);
  const message = (await page.getByTestId('play-message').textContent().catch(() => null)) ?? null;
  await page.screenshot({ path: `${SHOTS}/pm3-doc-on-gate.png` });
  save('3', { used, problems, prompt, reading, message, errors });
});

test('P4: an event on the 2nd floor of Gate moved to Yard (one floor) by its ⋯ menu; Escape on the card in a Playtest', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Floors');
  const ev = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.addFloor('top');
    const f = sfm.floors()[1].id;
    sfm.createRoom(4, 4, 10, 6, { roomHeight: 32 });
    return sfm.story.addEvent('Upstairs', { kind: 'enter', area: { floor: f, x: 6, y: 6, w: 2, h: 2 } }, [{ do: 'message', text: 'Upstairs.' }]);
  });
  await openTab(page, 'story');
  await page.getByTestId(`story-events-more-${ev}`).click();
  await page.getByRole('menuitem', { name: 'Move to map: Yard' }).click();
  const asked = (await page.getByTestId('confirm-dialog').textContent({ timeout: 2000 }).catch(() => null)) ?? null;
  await page.screenshot({ path: `${SHOTS}/pm4-move-floor2.png` });
  if (asked) await page.getByTestId('confirm-ok').click();
  const moved = await page.evaluate((y) => {
    const l = window.sfm.getProject()!.levels.find((x) => x.id === y)!;
    return { events: l.story.events.map((e) => ({ name: e.name, trigger: e.trigger })), floors: l.floors.map((f) => f.id) };
  }, ids.yard);
  const problems = await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`));
  // Escape on the campaign intro and on the card in a Playtest of Gate.
  await page.evaluate((g) => window.sfm.switchMap(g), ids.gate);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).toBe('sequence');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const afterEscIntro = await screenNow(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const afterEscCard = await screenNow(page);
  const editorBack = await page.getByTestId('editor').isVisible();
  await page.screenshot({ path: `${SHOTS}/pm4-escape-on-card.png` });
  save('4', { asked, moved, problems, afterEscIntro, afterEscCard, editorBack, errors });
});
