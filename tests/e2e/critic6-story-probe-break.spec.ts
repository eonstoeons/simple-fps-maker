/**
 * Critic 6 (story phase 1) probes: trying to break "go to" (deleted places, loops, skipped cutscenes, items, double
 * answers, F5/F9, an episode outside the campaign) and old projects. Records; the held-out file asserts.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-story/shots';
mkdirSync(SHOTS, { recursive: true });
const LOG = '.agents/critic6-story/probe-break.json';
const log: Record<string, unknown> = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : {};
const note = (k: string, v: unknown) => {
  log[k] = v;
  writeFileSync(LOG, JSON.stringify(log, null, 2));
};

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

interface Saga {
  gate: string;
  yard: string;
  tower: string;
  attic: string;
  e1: string;
  e2: string;
  e3: string;
  camp: string;
  talk: string;
  line: string;
  choices: string[];
}

/**
 * Gate and Yard in Episode One, Tower in Episode Two, campaign "Saga" (One, Two). Attic in Episode Three, which is NOT
 * in the campaign. On Gate a dialogue "Where now?" asks; `trigger`: when it starts.
 */
async function saga(page: Page, name: string, trigger: unknown = 'start'): Promise<Saga> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(
    async ({ name, trigger }) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      const room = (x: number, y: number) => {
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
        sfm.placePlayerStart(x, y, 90);
        sfm.placeThing(20, 8, 'exit');
        return sfm.getLevel()!.id;
      };
      const gate = room(6, 8);
      sfm.addMap('empty', 'Yard');
      const yard = room(12, 6);
      sfm.addMap('empty', 'Tower');
      const tower = room(16, 10);
      sfm.addMap('empty', 'Attic');
      const attic = room(10, 10);
      const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
      const e1 = sfm.story.addEpisode('Episode One', [gate, yard], { ending: seq('One ending') });
      const e2 = sfm.story.addEpisode('Episode Two', [tower], { intro: seq('Two intro') });
      const e3 = sfm.story.addEpisode('Episode Three', [attic], { intro: seq('Three intro') });
      const camp = sfm.story.addCampaign('Saga', [e1, e2]);
      sfm.switchMap(gate);
      const talk = sfm.addDialogue('Crossroads');
      const line = sfm.addLine(talk, 'Where now?', { voiced: false });
      const c0 = sfm.addChoice(talk, line, 'Up the tower', { actions: [{ do: 'goto', episode: e2 }] });
      const c1 = sfm.addChoice(talk, line, 'Into the yard', { actions: [{ do: 'goto', level: yard }] });
      const c2 = sfm.addChoice(talk, line, 'To the attic', { actions: [{ do: 'goto', episode: e3 }] });
      sfm.triggerDialogue(talk, trigger as never);
      return { gate, yard, tower, attic, e1, e2, e3, camp, talk, line, choices: [c0, c1, c2] };
    },
    { name, trigger },
  );
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

const doneInfo = async (page: Page) => {
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  return {
    title: await page.getByTestId('play-done').locator('h2').textContent(),
    next: await page.getByTestId('play-next').textContent({ timeout: 1000 }).catch(() => null),
    problem: await page.getByTestId('play-next-problem').textContent({ timeout: 300 }).catch(() => null),
  };
};

test('B1: goto to a deleted episode: the drop-down, the checker, the Playtest and a normalized copy', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Deleted target');
  await openTab(page, 'campaigns');
  await page.getByRole('button', { name: 'Delete Episode Two' }).click();
  const confirm = await page.getByRole('dialog').textContent({ timeout: 1500 }).catch(() => null);
  note('B1 delete confirm', confirm);
  // Adapted (FXC): deleting an episode used by a campaign or a "go to" asks first now (STY-31 round, on purpose): say yes.
  if (await page.getByRole('button', { name: 'Delete episode' }).count()) await page.getByRole('button', { name: 'Delete episode' }).click();
  note('B1 episodes after', await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => e.name)));
  note('B1 choice actions after delete', await page.evaluate((t) => window.sfm.dialogues().find((d) => d.id === t)!.lines[0].choices[0].actions, ids.talk));
  note('B1 problems', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  await openTab(page, 'story');
  await page.getByTestId(`story-dialogues-open-${ids.talk}`).click();
  const sel = page.getByTestId('dlg-line-0-choice-0-goto');
  note('B1 drop-down shows', {
    value: await sel.inputValue(),
    shown: await sel.evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex]?.text ?? '(none)'),
  });
  await page.getByTestId('dlg-line-0').screenshot({ path: `${SHOTS}/b1-deleted-episode-dropdown.png` });
  await page.getByTestId('story-dialogue-done').click();
  await page.getByTestId('play-button').click();
  // Adapted (FXC): since STY-45 (critic approved, story critic 6) the editor's Play on an episode's first map shows its card and intro first, as players see them: go through them.
  await through(page);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('dialogue-choice-0').click();
  await page.waitForTimeout(800);
  const playtest = {
    finished: await page.evaluate(() => window.sfm.play.state()?.finished ?? null),
    done: await page.getByTestId('play-done').isVisible(),
    next: await page.getByTestId('play-next').textContent({ timeout: 500 }).catch(() => null),
  };
  note('B1 playtest', playtest);
  await page.screenshot({ path: `${SHOTS}/b1-playtest-after-answer.png` });
  await page.evaluate(() => window.sfm.play.stop());
  // The same project through a backup (what an export does: normalizeProject).
  const copy = await page.evaluate(async () => {
    const b = await window.sfm.backupFile();
    const id = await window.sfm.importBackup(b.base64);
    if (id) await window.sfm.openProject(id);
    return id;
  });
  note('B1 copy', copy);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate((gate) => window.sfm.switchMap(gate), ids.gate);
  note('B1 copy choice actions', await page.evaluate(() => window.sfm.dialogues().find((d) => d.name === 'Crossroads')!.lines[0].choices[0].actions));
  await page.getByTestId('play-button').click();
  await through(page);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('dialogue-choice-0').click();
  await page.waitForTimeout(800);
  note('B1 normalized copy', {
    finished: await page.evaluate(() => window.sfm.play.state()?.finished ?? null),
    done: await page.getByTestId('play-done').isVisible(),
    next: await page.getByTestId('play-next').textContent({ timeout: 500 }).catch(() => null),
  });
  note('B1 errors', errors);
});

test('B2: goto an episode that is not in the campaign; goto loop to the same map', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Outside campaign', { time: 600 });
  note('B2 problems', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  await page.getByTestId('play-button').click();
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate((t) => window.sfm.play.talk(t), ids.talk);
  await expect(page.getByTestId('dialogue-choice-2')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('dialogue-choice-2').click();
  const d = await doneInfo(page);
  await page.screenshot({ path: `${SHOTS}/b2-attic-not-in-campaign.png` });
  await page.getByTestId('play-next').click().catch(() => {});
  const way = await through(page);
  note('B2 attic', { d, way, pos: await page.evaluate(() => window.sfm.shell.position()), attic: ids.attic, yard: ids.yard });
  await page.evaluate(() => window.sfm.play.stop());
  // Export dialog: does it say anything about it?
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  note('B2 export dialog', (await page.getByTestId('export-dialog').textContent())?.slice(0, 1500));
  await page.keyboard.press('Escape');
  // Loop: Gate's start sends the player to Gate.
  await page.evaluate((gate) => {
    const sfm = window.sfm;
    sfm.story.addEvent('Loop', 'start', [{ do: 'goto', level: gate }]);
  }, ids.gate);
  note('B2 loop problems', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  await page.getByTestId('play-button').click();
  await through(page);
  const loops: unknown[] = [];
  for (let i = 0; i < 3; i++) {
    const dd = await doneInfo(page).catch((e) => ({ error: String(e).slice(0, 200) }));
    loops.push(dd);
    if ('error' in dd) break;
    await page.getByTestId('play-next').click();
  }
  await page.screenshot({ path: `${SHOTS}/b2-loop.png` });
  note('B2 loop', loops);
  note('B2 errors', errors);
});

test('B3: a skipped cutscene with a goto; a choice that gives an item and goes; rapid double answers', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Skip and give', { time: 60 });
  await page.evaluate(
    ({ tower, talk, choices, yard }) => {
      const sfm = window.sfm;
      const cut = sfm.story.addCutscene('Away', [
        { do: 'text', text: 'Long caption', seconds: 8 },
        { do: 'goto', level: tower },
        { do: 'message', text: 'after the goto' },
      ]);
      sfm.story.addEvent('Away', { enter: { x: 14, y: 4, w: 1, h: 10 } }, [{ do: 'cutscene', id: cut }]);
      sfm.story.setChoiceActions(talk, choices[1], [{ do: 'give', item: 'weapon_shotgun' }, { do: 'goto', level: yard }]);
    },
    { tower: ids.tower, talk: ids.talk, choices: ids.choices, yard: ids.yard },
  );
  await page.getByTestId('play-button').click();
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(14.5, 8.5);
    p.simulate({}, 0.2);
    p.holdTime(false);
  });
  await expect(page.getByTestId('cutscene-skip')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(300);
  await page.getByTestId('cutscene-skip').click();
  const d = await doneInfo(page).catch((e) => ({ error: String(e).slice(0, 200) }));
  note('B3 skipped cutscene goto', d);
  await page.screenshot({ path: `${SHOTS}/b3-skipped-goto.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await page.getByTestId('play-button').click();
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate((t) => window.sfm.play.talk(t), ids.talk);
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
  await page.waitForTimeout(200);
  // Two quick clicks: "Into the yard" then "Up the tower".
  const b1 = (await page.getByTestId('dialogue-choice-1').boundingBox())!;
  const b0 = (await page.getByTestId('dialogue-choice-0').boundingBox())!;
  await page.mouse.click(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.click(b0.x + b0.width / 2, b0.y + b0.height / 2);
  const dd = await doneInfo(page);
  note('B3 double answer', dd);
  await page.getByTestId('play-next').click();
  await through(page);
  const st = await page.evaluate(() => ({ pos: window.sfm.shell.position(), owned: window.sfm.play.state()!.owned }));
  note('B3 after give+goto', { ...st, yard: ids.yard });
  // Keyboard: 1 then 2 at once.
  await page.evaluate(() => window.sfm.play.stop());
  await page.getByTestId('play-button').click();
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate((t) => window.sfm.play.talk(t), ids.talk);
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 }).catch(() => {});
  await page.keyboard.press('Digit1');
  await page.keyboard.press('Digit2');
  const dk = await doneInfo(page);
  note('B3 keys 1 then 2', dk);
  note('B3 errors', errors);
});

test('B4: F5 before an area conversation, answer goto, F9 on the score screen, then the exit', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  const ids = await saga(page, 'Quick around goto', { enter: { x: 10, y: 4, w: 1, h: 10 } });
  await page.getByTestId('play-button').click();
  await through(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.keyboard.press('F5');
  const msg = await page.getByTestId('play-message').textContent({ timeout: 3000 }).catch(() => null);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.2);
    p.holdTime(false);
  });
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(200);
  await page.getByTestId('dialogue-choice-0').click();
  const d = await doneInfo(page);
  await page.keyboard.press('F9');
  await page.waitForTimeout(600);
  const afterF9 = {
    done: await page.getByTestId('play-done').isVisible(),
    finished: await page.evaluate(() => window.sfm.play.state()?.finished),
    x: await page.evaluate(() => window.sfm.play.state()?.x),
    message: await page.getByTestId('play-message').textContent({ timeout: 500 }).catch(() => null),
  };
  await page.screenshot({ path: `${SHOTS}/b4-after-f9.png` });
  // Then walk to the exit (avoid the area): which map is next?
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(20.5, 8.5);
    p.simulate({}, 0.3);
  });
  const d2 = await doneInfo(page).catch((e) => ({ error: String(e).slice(0, 200) }));
  note('B4', { msg, d, afterF9, exitAfter: d2, ids: { tower: ids.tower, yard: ids.yard } });
  note('B4 errors', errors);
});

test('B5: old projects open and play (Scripted Example, rich, dialogue demo, a template)', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const files = ['release/Scripted Example.sfm', '.agents/critic-saving/old-sfm/rich.sfm', '.agents/api/out/dialogue-demo.sfm', '.agents/critic-saving/old-sfm/template-horror.sfm'];
  const out: Record<string, unknown> = {};
  for (const f of files) {
    const b64 = readFileSync(f).toString('base64');
    const r = await page.evaluate(async (b64) => {
      const id = await window.sfm.importBackup(b64);
      if (!id) return { id: null };
      await window.sfm.openProject(id);
      const p = window.sfm.getProject()!;
      return {
        id,
        maps: p.levels.length,
        episodes: p.episodes.length,
        campaigns: p.campaigns.length,
        exportPlay: p.settings.export.play,
        choices: p.story.dialogues.flatMap((d) => d.lines.flatMap((l) => l.choices.map((c) => ({ goto: c.goto, actions: c.actions })))),
        problems: window.sfm.problems().map((q) => `${q.severity} ${q.id}: ${q.message}`),
      };
    }, b64);
    await expect(page.getByTestId('editor')).toBeVisible();
    const onlyBtn = await page.getByTestId('play-map-only').count();
    const ok = await page.evaluate(() => window.sfm.play.start(30_000)).catch((e) => String(e));
    const st = await page.evaluate(() => window.sfm.play.state()?.frames ?? null);
    await page.evaluate(() => window.sfm.play.stop());
    out[f] = { ...r, onlyBtn, play: ok, frames: st };
  }
  note('B5', out);
  note('B5 errors', errors);
});
