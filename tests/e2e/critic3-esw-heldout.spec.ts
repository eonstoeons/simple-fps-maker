/**
 * Critic 3 (enemies, story, world): held-out tests the builders never saw. Each states the correct
 * behaviour (tests/BAR.md sections 3 and 5). Some fail on the build judged on 2026-12-06; the report says which.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

// STY-7: "watched or skipped, the same". A walk round a wall in three legs, with the waits between legs too short
// for each leg to finish: the watched cutscene and the skipped one must leave the enemy in the same place.
test('held-out STY-7: a walk in three legs with short waits ends in the same place watched or skipped', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Legs', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    const wall: { x: number; y: number }[] = [];
    for (let y = 5; y <= 10; y++) wall.push({ x: 14, y });
    sfm.paint(wall, 'wall');
    const zombie = sfm.placeThing(18, 6, 'enemy_zombie')!;
    const cut = sfm.story.addCutscene('Round the wall, hurried', [
      { do: 'walk', thing: zombie, x: 18.5, y: 11.5 },
      { do: 'wait', seconds: 0.5 },
      { do: 'walk', thing: zombie, x: 10.5, y: 11.5 },
      { do: 'wait', seconds: 0.5 },
      { do: 'walk', thing: zombie, x: 10.5, y: 6.5 },
      { do: 'wait', seconds: 6 },
    ]);
    return { zombie, cut };
  });
  const endOf = async (skip: boolean) => {
    await play(page);
    const z = await page.evaluate(
      ({ cut, zombie, skip }) => {
        const p = window.sfm.play;
        p.playCutscene(cut);
        p.simulate({}, 0.1);
        if (skip) p.skipCutscene();
        for (let i = 0; i < 30 * 30 && p.state()!.story.cutscene; i++) p.simulate({}, 1 / 30);
        return p.state()!.enemies.find((e) => e.id === zombie)!;
      },
      { ...ids, skip },
    );
    await stop(page);
    return z;
  };
  const watched = await endOf(false);
  const skipped = await endOf(true);
  expect(
    Math.hypot(skipped.x - watched.x, skipped.y - watched.y),
    `watched it ends at (${watched.x.toFixed(2)}, ${watched.y.toFixed(2)}), skipped at (${skipped.x.toFixed(2)}, ${skipped.y.toFixed(2)})`,
  ).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});

// STY-25 family: nothing in a skipped cutscene runs before the player answers its question, also when the question is in
// a dialogue that the cutscene's dialogue starts (a chained dialogue).
test('held-out STY-25: skipped, a cutscene whose dialogue starts a dialogue with a question: the next step waits for the answer', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const cut = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Chained question', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    const q = sfm.addDialogue('Question');
    const ask = sfm.addLine(q, 'Open the gate?', { voiced: false });
    sfm.addChoice(q, ask, 'Yes', { set: { yes: true } });
    sfm.addChoice(q, ask, 'No');
    const intro = sfm.addDialogue('Intro');
    sfm.addLine(intro, 'Listen.', { voiced: false, actions: [{ do: 'dialogue', id: q }] });
    return sfm.story.addCutscene('Meeting', [
      { do: 'dialogue', id: intro },
      { do: 'flag', flag: 'after_answer', on: true },
      { do: 'wait', seconds: 1 },
    ]);
  });
  const atQuestion = async (skip: boolean) => {
    await play(page);
    const r = await page.evaluate(
      ({ cut, skip }) => {
        const p = window.sfm.play;
        p.playCutscene(cut);
        let s = p.simulate({}, 0.1);
        if (skip) p.skipCutscene();
        for (let i = 0; i < 20; i++) {
          s = p.simulate({}, 0.1);
          if (s.story.dialogue?.choices.length) break;
          if (s.story.dialogue) p.dialogueNext();
        }
        return { line: s.story.dialogue?.line.text ?? null, flags: [...s.story.flags] };
      },
      { cut, skip },
    );
    await stop(page);
    return r;
  };
  const watched = await atQuestion(false);
  const skipped = await atQuestion(true);
  expect(watched.line).toBe('Open the gate?');
  expect(watched.flags, 'watched: the step after the dialogue waits for the answer').not.toContain('after_answer');
  expect(skipped.line).toBe('Open the gate?');
  expect(skipped.flags, 'skipped: the step after the dialogue must wait for the answer too').not.toContain('after_answer');
  expect(errors).toEqual([]);
});

// ENM-10 / ENM-18 / ENM-19: Easy with an enemy count of 0 keeps every enemy the story names anywhere (a choice's
// condition, a line a choice leads to, a cutscene walk, an objective), the map check warns about one the tick boxes
// leave out, and "every enemy is defeated" still happens on every difficulty once the ones there die.
test('held-out ENM-10/18/19: Easy at an enemy count of 0 keeps every enemy the story names, and "all killed" happens on every difficulty', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Easy story', 'empty');
    sfm.setGameSettings({ difficulty: { levels: { easy: { enemyCount: 0 }, medium: { enemyCount: 0 } } } });
    sfm.createRoom(2, 2, 30, 12, { roomHeight: 16 });
    sfm.placePlayerStart(4, 7, 0);
    // Zombies standing on lava that cannot walk off it: they die by themselves after a moment.
    const spot = (x: number, y: number) => {
      sfm.setHazard([{ x, y }], 'lava');
      const id = sfm.placeThing(x, y, 'enemy_zombie', { angle: 0 })!;
      sfm.setThingProps(id, { health: 20, speed: 0 });
      return id;
    };
    const inChoice = spot(10, 4);
    const inGotoLine = spot(12, 4);
    const inWalk = spot(14, 4);
    const inObjective = spot(16, 4);
    const plain = [spot(18, 4), spot(20, 4), spot(22, 4), spot(24, 4)];
    const hardOnly = spot(26, 4);
    sfm.setThingProps(hardOnly, { easy: false, medium: false });
    const d = sfm.addDialogue('Nested');
    const ask = sfm.addLine(d, 'Well?', { voiced: false });
    const later = sfm.addLine(d, 'That one is gone.', { voiced: false, when: { if: 'killed', thing: inGotoLine } });
    sfm.addChoice(d, ask, 'Is it dead?', { when: { if: 'killed', thing: inChoice }, goto: later });
    sfm.addChoice(d, ask, 'Never mind');
    sfm.addLine(d, 'And the last one?', { voiced: false, when: { if: 'killed', thing: hardOnly } });
    sfm.triggerDialogue(d, { time: 30 });
    const cut = sfm.story.addCutscene('Shuffle', [{ do: 'walk', thing: inWalk, x: 14.5, y: 4.5 }]);
    sfm.story.addEvent('Shuffle', { kind: 'time', seconds: 40 }, [{ do: 'cutscene', id: cut }]);
    sfm.story.addObjective('Get the fourth one', 'kill', { thing: inObjective });
    sfm.story.addEvent('All dead', { kind: 'all_killed' }, [{ do: 'flag', flag: 'cleared', on: true }]);
    const problems = sfm.problems().map((p) => `${p.severity} ${p.id}`);
    return { named: [inChoice, inGotoLine, inWalk, inObjective], plain, hardOnly, problems };
  });
  expect(ids.problems, 'the map check warns about the one its tick boxes leave out of Easy and Medium').toContain(`warning story-enemy-left-out:${ids.hardOnly}`);
  for (const d of ['easy', 'medium', 'hard'] as const) {
    await play(page);
    expect(await page.evaluate((d) => window.sfm.play.setDifficulty(d), d)).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      let s = p.simulate({}, 0.05);
      const inGame = s.enemies.map((e) => e.id);
      const clearedAtStart = s.story.flags.includes('cleared');
      for (let t = 0; t < 20 && !s.story.flags.includes('cleared'); t += 0.5) s = p.simulate({}, 0.5);
      return { inGame, clearedAtStart, cleared: s.story.flags.includes('cleared'), alive: s.enemies.filter((e) => e.mode !== 'dead').length };
    });
    expect(
      ids.named.filter((id) => !r.inGame.includes(id)),
      `on ${d}, every enemy the story names is in the game`,
    ).toEqual([]);
    if (d !== 'hard') expect(ids.plain.filter((id) => r.inGame.includes(id)), `on ${d} (count 0) the plain ones are left out`).toEqual([]);
    expect(r.clearedAtStart, `on ${d}, not cleared at the start`).toBe(false);
    expect(r.alive).toBe(0);
    expect(r.cleared, `on ${d}, "every enemy is defeated" happened once they died`).toBe(true);
    await stop(page);
  }
  expect(errors).toEqual([]);
});
