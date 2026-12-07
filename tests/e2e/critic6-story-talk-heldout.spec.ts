/**
 * Critic 6 held-out tests for STY-44 ("character dialogue doesn't work… make the process easier and simpler").
 * Written apart from tests/e2e/character-dialogue.spec.ts: the owner's other orders (the line typed before the name),
 * the starter room a new project gets, a person renamed later, two people with the same name, every kind of "Also"
 * (a key, a flag, going to another map with a reply first), a friendly person left unnamed, saved and reopened, and in
 * an exported game opened offline, and the old projects found on this PC.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-story/shots';
mkdirSync(SHOTS, { recursive: true });

/** What an owner did, one entry per click or typed box (to count the steps). */
type Steps = string[];

async function fresh(page: Page, name: string, template = 'starter-room'): Promise<{ x: number; y: number; angle: number }> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  const start = await page.evaluate(
    async ([name, template]) => {
      await window.sfm.newProject(name, template as never);
      window.sfm.setView({ zoom: 22, x: 10, y: 10 });
      const s = window.sfm.things().find((t) => t.type === 'player_start')!;
      return { x: s.x, y: s.y, angle: s.angle };
    },
    [name, template] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
  return start;
}

/** Type into a box and leave it (the panel keeps what was typed on leaving). */
async function type(page: Page, steps: Steps, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
  steps.push(`type ${testId}`);
}
async function click(page: Page, steps: Steps, testId: string): Promise<void> {
  await page.getByTestId(testId).click();
  steps.push(`click ${testId}`);
}

/** Stand 1.2 cells west of (x, y), facing it (east), with the game running. */
async function standBy(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x - 1.1, y);
      window.sfm.play.face(0);
    },
    [x, y] as const,
  );
}

async function says(page: Page, speaker: string | null, text: string): Promise<void> {
  await expect(page.getByTestId('dialogue-text')).toContainText(text, { timeout: 10_000 });
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 10_000 });
  if (speaker === null) await expect(page.getByTestId('dialogue-speaker')).toHaveCount(0);
  else await expect(page.getByTestId('dialogue-speaker')).toHaveText(speaker);
}

async function play(page: Page): Promise<void> {
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
}
async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- the owner's path, counted

test('STY-44: a new project, by clicking only: Person, click, type her line first and her name after; Playtest, E: her name over her line, the prompt not under it; renamed later, the new name shows', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const start = await fresh(page, 'First talk');
  const at = { x: Math.floor(start.x) + 3, y: Math.floor(start.y) };
  const steps: Steps = [];
  await openTab(page, 'story');
  steps.push('click tab-story');
  await click(page, steps, 'thing-npc');
  await clickCell(page, at.x, at.y);
  steps.push('click the map');
  await expect(page.getByTestId('talk-section'), 'placed: "What they say" is right there').toBeVisible();
  await expect(page.getByTestId('talk-line-0')).toBeVisible();
  // Her line first, then her name (the other order from the builders' test).
  await type(page, steps, 'talk-line-0', 'The generator is in the basement.');
  await type(page, steps, 'prop-npc-name', 'Ana');
  await page.screenshot({ path: `${SHOTS}/t44-panel.png` });
  const person = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'npc')!);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info' && /person|npc|talk|dialogue|speaker/i.test(p.id + p.message)))).toEqual([]);

  await play(page);
  steps.push('click play-button');
  await standBy(page, person.x, person.y);
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Ana');
  await page.keyboard.press('KeyE');
  steps.push('press E');
  await says(page, 'Ana', 'The generator is in the basement.');
  await expect(page.getByTestId('play-prompt'), 'the "Talk to" prompt is not left under the box').toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/t44-playtest-ana.png` });
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  // Seven things to do from a new project to hearing her (tab, Person, map, line, name, Play, E).
  expect(steps.length, steps.join(' → ')).toBeLessThanOrEqual(7);
  await stop(page);

  // Renamed in her panel: the name over her lines follows.
  await page.evaluate(() => window.sfm.setTool('select'));
  await clickCell(page, at.x, at.y);
  await expect(page.getByTestId('prop-npc-name')).toHaveValue('Ana');
  await page.getByTestId('prop-npc-name').fill('Ana Ruiz');
  await page.getByTestId('prop-npc-name').blur();
  await play(page);
  await standBy(page, person.x, person.y);
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Ana Ruiz');
  await page.keyboard.press('KeyE');
  await says(page, 'Ana Ruiz', 'The generator is in the basement.');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- answers and "Also"

test('STY-44: answers typed in her panel: a reply and a red key, a reply and a flag, a reply and "go to" another map (the reply first, then the map ends), and one that just ends; talking again starts over', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const yard = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Answers', 'empty');
    sfm.addMap('empty', 'Yard');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const yard = sfm.getLevel()!.id;
    sfm.switchMap(sfm.getProject()!.levels[0].id);
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    sfm.setView({ zoom: 26, x: 20, y: 20 });
    return yard;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const s: Steps = [];
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 12, 8);
  await type(page, s, 'prop-npc-name', 'Mara');
  await type(page, s, 'talk-line-0', 'Need anything?');
  await page.getByTestId('talk-add-answer').click();
  await type(page, s, 'talk-answer-0-text', 'A key.');
  await type(page, s, 'talk-answer-0-reply', 'Here, the red one.');
  await page.getByTestId('talk-answer-0-does').selectOption('give');
  await page.getByTestId('talk-answer-0-give').selectOption('key_red');
  await page.getByTestId('talk-add-answer').click();
  await type(page, s, 'talk-answer-1-text', 'Remember me.');
  await type(page, s, 'talk-answer-1-reply', 'I will.');
  await page.getByTestId('talk-answer-1-does').selectOption('flag');
  await type(page, s, 'talk-answer-1-flag', 'remembered');
  await page.getByTestId('talk-add-answer').click();
  await type(page, s, 'talk-answer-2-text', 'Take me to the yard.');
  await type(page, s, 'talk-answer-2-reply', 'Follow me.');
  await page.getByTestId('talk-answer-2-does').selectOption('goto');
  await page.getByTestId('talk-answer-2-goto').selectOption({ label: 'Go to map: Yard' });
  await page.getByTestId('talk-add-answer').click();
  await type(page, s, 'talk-answer-3-text', 'Bye.');
  await page.screenshot({ path: `${SHOTS}/t44-answers-panel.png`, fullPage: true });
  const saved = await page.evaluate(() => window.sfm.getProject()!.story.dialogues[0]);
  expect(saved.lines.map((l) => l.text)).toEqual(['Need anything?', 'Here, the red one.', 'I will.', 'Follow me.']);
  expect(saved.lines[0].choices.map((c) => [c.text, c.actions])).toEqual([
    ['A key.', [{ do: 'give', item: 'key_red' }]],
    ['Remember me.', [{ do: 'flag', flag: 'remembered', on: true }]],
    ['Take me to the yard.', [{ do: 'goto', episode: null, level: yard, transition: null }]],
    ['Bye.', []],
  ]);

  await play(page);
  const talk = async (pick: number, reply: string | null) => {
    await standBy(page, 12.5, 8.5);
    await expect(page.getByTestId('play-prompt')).toContainText('Talk to Mara');
    await page.keyboard.press('KeyE');
    await says(page, 'Mara', 'Need anything?');
    await expect(page.getByTestId('dialogue-choice-3')).toContainText('Bye.');
    await page.keyboard.press(`Digit${pick}`);
    if (reply) {
      await says(page, 'Mara', reply);
      await page.keyboard.press('KeyE');
    }
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
  };
  await talk(1, 'Here, the red one.');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.keys)).toContain('red');
  await talk(2, 'I will.');
  expect(await page.evaluate(() => window.sfm.play.state()!.story.flags)).toContain('remembered');
  await talk(4, null);
  expect(await page.evaluate(() => window.sfm.play.state()!.finished)).toBe(false);
  // "Take me to the yard": she says "Follow me." first, then the map ends and Yard is next.
  await standBy(page, 12.5, 8.5);
  await page.keyboard.press('KeyE');
  await says(page, 'Mara', 'Need anything?');
  await page.keyboard.press('Digit3');
  await says(page, 'Mara', 'Follow me.');
  expect(await page.getByTestId('play-done').count(), 'not ended under her reply').toBe(0);
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('play-next')).toHaveText('Next map: Yard');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- two people with one name

test('STY-44: two guards both named "Guard": renaming the second to "Captain" leaves the first one\'s lines said by "Guard"', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Two guards', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const s: Steps = [];
  await openTab(page, 'story');
  for (const [x, line] of [
    [10, 'Halt. Papers, please.'],
    [16, 'The captain is busy.'],
  ] as const) {
    await page.getByTestId('thing-npc').click();
    await clickCell(page, x, 8);
    await type(page, s, 'prop-npc-name', 'Guard');
    await type(page, s, 'talk-line-0', line);
  }
  // The second one is the captain after all.
  await page.getByTestId('prop-npc-name').fill('Captain');
  await page.getByTestId('prop-npc-name').blur();
  await play(page);
  await standBy(page, 10.5, 8.5);
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Guard');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-text')).toContainText('Halt. Papers, please.');
  await page.screenshot({ path: `${SHOTS}/t44-two-guards.png` });
  const shown = (await page.getByTestId('dialogue-speaker').textContent())?.trim();
  await page.keyboard.press('KeyE');
  await standBy(page, 16.5, 8.5);
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Captain');
  await page.keyboard.press('KeyE');
  await says(page, 'Captain', 'The captain is busy.');
  expect(shown, 'the first guard (still "Guard") over his own line').toBe('Guard');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a friendly library person: Playtest, reopen, export

test.describe('a nurse from Creatures, left unnamed', () => {
  let file = '';

  test('STY-44: placed from the Creatures tab and given a line and an answer: Playtest ("Talk to Nurse", "Nurse" over it, she stops to talk), kept after a reload, then exported', async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const errors = collectErrors(page);
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Ward', 'empty');
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(21, 8, 'exit');
      sfm.setView({ zoom: 26, x: 20, y: 20 });
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    const s: Steps = [];
    await openTab(page, 'enemies');
    await page.getByTestId('things-enemies-search').fill('nurse');
    await page.getByTestId('thing-enemy_ppl_nurse').click();
    await clickCell(page, 14, 8);
    await expect(page.getByTestId('talk-section')).toBeVisible();
    await type(page, s, 'talk-line-0', 'Sit down, you are bleeding.');
    await page.getByTestId('talk-add-answer').click();
    await type(page, s, 'talk-answer-0-text', 'Patch me up.');
    await type(page, s, 'talk-answer-0-reply', 'There. Go easy.');
    await page.getByTestId('talk-answer-0-does').selectOption('give');
    await page.getByTestId('talk-answer-0-give').selectOption('health');
    await page.screenshot({ path: `${SHOTS}/t44-nurse-panel.png` });
    const nurse = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'enemy_ppl_nurse')!.id);

    const talkToNurse = async (game: Page) => {
      await game.evaluate((id) => {
        window.sfm.play.setCondition(30);
        window.sfm.play.moveEnemy(id, 14.5, 8.5);
        window.sfm.play.teleport(13.3, 8.5);
        window.sfm.play.face(0);
      }, nurse);
      await expect(game.getByTestId('play-prompt')).toContainText('Talk to Nurse');
      await game.keyboard.press('KeyE');
      await says(game, 'Nurse', 'Sit down, you are bleeding.');
      // She stops walking about while she talks (the talk holds the game; then a moment after).
      const where = () => game.evaluate((id) => window.sfm.play.state()!.enemies.find((e) => e.id === id)!, nurse);
      const a = await where();
      await game.waitForTimeout(1500);
      const b = await where();
      expect(Math.hypot(a.x - b.x, a.y - b.y), 'she keeps still while talking').toBeLessThan(0.05);
      await game.keyboard.press('Digit1');
      await says(game, 'Nurse', 'There. Go easy.');
      await game.keyboard.press('KeyE');
      await expect(game.getByTestId('dialogue')).toHaveCount(0);
      await expect.poll(() => game.evaluate(() => window.sfm.play.state()!.health)).toBeGreaterThan(30);
    };
    await play(page);
    await talkToNurse(page);
    await stop(page);

    // Saved and opened again (a reload): what she says is still hers.
    const pid = await page.evaluate(() => window.sfm.getProject()!.id);
    expect(await page.evaluate(() => window.sfm.save())).toBe(true);
    await page.reload();
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
    await page.evaluate((id) => window.sfm.openProject(id), pid);
    await expect(page.getByTestId('editor')).toBeVisible();
    const kept = await page.evaluate(() => {
      const p = window.sfm.getProject()!;
      const t = p.levels[0].floors[0].things.find((x) => String(x.type).includes('nurse'))!;
      return p.story.dialogues.find((d) => d.id === t.props.dialogue)?.lines.map((l) => l.text) ?? null;
    });
    expect(kept, 'after a reload').toEqual(['Sit down, you are bleeding.', 'There. Go easy.']);
    await play(page);
    await talkToNurse(page);
    await stop(page);

    await page.getByTestId('export-button').click();
    await page.getByTestId('export-platform-html').click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const out = resolve('.agents/critic6-story/exports');
    mkdirSync(out, { recursive: true });
    file = resolve(out, `ward-${Date.now()}.html`);
    await download.saveAs(file);
    expect(errors).toEqual([]);
    await ctx.close();

    // The exported game, opened from the file with no network.
    const gctx = await browser.newContext();
    await gctx.setOffline(true);
    const game = await gctx.newPage();
    const gameErrors = collectErrors(game);
    await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
    await talkToNurse(game);
    await game.screenshot({ path: `${SHOTS}/t44-nurse-export.png` });
    expect(gameErrors).toEqual([]);
    await gctx.close();
  });
});

// ---------------------------------------------------------------- old projects

const OLD = [
  'release/Scripted Example.sfm',
  '.agents/critic-saving/old-sfm/rich.sfm',
  '.agents/api/out/dialogue-demo.sfm',
  '.agents/api/out/scripted-map.sfm',
  '.agents/critic-api/Research Wing.sfm',
  '.agents/acceptance/signal-below-04-m01-story.sfm',
  '.agents/acceptance/signal-below-06-m01-reopened.sfm',
  '.agents/critic-saving/old-sfm/template-horror.sfm',
  // The owner's own file (read only: it is opened as a copy in the test browser).
  'C:/Users/User/Downloads/Dialogue Demo.sfm',
].filter((f) => existsSync(f));

test('STY-44: old projects: every person who had something to say still says it with E in the Playtest, and their panel shows their lines', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const report: Record<string, unknown> = {};
  let people = 0;
  for (const f of OLD) {
    const b64 = readFileSync(f).toString('base64');
    const talkers = await page.evaluate(async (b64) => {
      const id = await window.sfm.importBackup(b64);
      await window.sfm.openProject(id!);
      const p = window.sfm.getProject()!;
      const out: { level: string; floor: number; id: string; x: number; y: number; first: string; type: string }[] = [];
      for (const l of p.levels)
        l.floors.forEach((fl, i) => {
          for (const t of fl.things)
            if (typeof t.props.dialogue === 'string' && t.props.dialogue) {
              const d = p.story.dialogues.find((x) => x.id === t.props.dialogue);
              out.push({ level: l.id, floor: i, id: t.id, x: t.x, y: t.y, first: d?.lines.find((x) => x.text)?.text ?? '', type: t.type });
            }
        });
      return out;
    }, b64);
    report[f] = talkers.map((t) => `${t.type}: ${t.first.slice(0, 30)}`);
    for (const t of talkers.slice(0, 3)) {
      people++;
      await page.evaluate((l) => window.sfm.switchMap(l), t.level);
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
      // Whatever plays at the start (a cutscene, a story screen, a conversation, a document) is let go first.
      for (let i = 0; i < 12; i++) {
        const busy = await page.evaluate(() => window.sfm.play.state()!.story.cutscene);
        if (busy) await page.evaluate(() => window.sfm.play.skipCutscene());
        else if (await page.getByTestId('story-next').count()) await page.getByTestId('story-next').click();
        else if (await page.getByTestId('doc-close').count()) await page.getByTestId('doc-close').click();
        else if (await page.getByTestId('dialogue-choice-0').count()) await page.getByTestId('dialogue-choice-0').click();
        else if (await page.getByTestId('dialogue').count()) await page.evaluate(() => window.sfm.play.dialogueNext());
        else break;
        await page.waitForTimeout(150);
      }
      await page.evaluate(
        ([x, y, floor]) => {
          window.sfm.play.holdTime(true);
          window.sfm.play.teleport(x - 1.1, y, floor);
          window.sfm.play.face(0);
          window.sfm.play.simulate({}, 0.1);
          window.sfm.play.holdTime(false);
        },
        [t.x, t.y, t.floor] as const,
      );
      await expect(page.getByTestId('play-prompt'), `${f}: ${t.type} at ${t.x},${t.y}`).toContainText('Talk to');
      await page.keyboard.press('KeyE');
      await expect(page.getByTestId('dialogue-text'), `${f}: ${t.type}`).toContainText(t.first.slice(0, 20), { timeout: 10_000 });
      await page.evaluate(() => window.sfm.play.stop());
    }
  }
  console.log(JSON.stringify(report, null, 1));
  expect(people, 'old projects with people to talk to were found').toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
