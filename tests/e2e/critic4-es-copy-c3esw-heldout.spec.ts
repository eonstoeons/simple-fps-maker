/**
 * Critic 3 (enemies, story, world): held-out tests the builders never saw. Each states the correct
 * behaviour (tests/BAR.md sections 3 and 5). Some fail on the build judged on 2026-12-06; the report says which.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// The app is one large bundle: on a busy machine the first load can take a while.
test.describe.configure({ timeout: 240_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 150_000 });
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 150_000 });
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

// ENM-2 family (windows): a tall enemy the player can see and shoot through a window must see the player and fight
// back, as it does in an open room. (It looks from its eyes to the player's eyes only: above a window's top.)
for (const type of ['enemy_boss', 'enemy_trex'] as const)
  test(`held-out ENM-2: a ${type.slice(6)} shot at through a large window sees the player and fights back`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    await page.evaluate(async (type) => {
      const sfm = window.sfm;
      await sfm.newProject('Window', 'empty');
      sfm.createRoom(4, 2, 9, 14, { roomHeight: 24 }); // inside x 5..11
      sfm.createRoom(12, 2, 12, 14, { roomHeight: 24 }); // inside x 13..22: a wall at x 12 between them
      sfm.placeWindow(12, 8, 'large');
      sfm.placePlayerStart(9, 8, 0);
      sfm.placeThing(17, 8, type, { angle: 180 });
    }, type);
    await play(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.give('minigun');
      p.setReserve('bullets', 400);
      let s = p.simulate({ weapon: 'minigun' }, 1);
      const h0 = s.enemies[0].health;
      let saw = false;
      let attacked = false;
      const modes = new Set<string>();
      for (let i = 0; i < 60 && s.enemies[0].mode !== 'dead'; i++) {
        const e = s.enemies[0];
        const d = Math.hypot(e.x - s.x, e.y - s.y);
        p.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI, Math.atan2((5 - s.eyeZ) / 8, d));
        p.setCondition(100);
        s = p.fire(0.25);
        saw ||= s.enemies[0].sees;
        attacked ||= s.enemies[0].mode === 'attack';
        modes.add(s.enemies[0].mode);
      }
      return { hurt: s.enemies[0].health < h0, saw, attacked, modes: [...modes] };
    });
    console.log('ENM-2 window', type, JSON.stringify(r));
    expect(r.hurt, 'the player can shoot it through the window').toBe(true);
    expect(r.saw, 'it sees the player shooting it through the window').toBe(true);
    // Adapted (FXC): the T-rex has only a bite (melee, reach 1.7) and this window has no way round, so it cannot fight
    // back here (failed on every build since this test was written; the builders' version covers "every creature with an
    // attack from afar"). What it must do is see the player and come for them, not stand idle. The Warlord still fights back.
    if (type === 'enemy_trex') expect(r.modes, 'and comes for the player').toContain('chase');
    else expect(r.attacked, 'and fights back').toBe(true);
    expect(errors).toEqual([]);
  });

// WLD-18 family: a lift that goes when stepped on, kept from rising by a big creature pinned at its edge against a wall,
// with the player standing on it: its start sound must not replay over and over (wait 0 and 1).
for (const wait of [0, 1])
  test(`held-out WLD-18: a stepped-on lift a boss keeps down plays its start sound at most twice in 10 s (wait ${wait})`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    await page.evaluate(async (wait) => {
      const sfm = window.sfm;
      await sfm.newProject('Touch lift', 'empty');
      sfm.createRoom(2, 2, 12, 10, { roomHeight: 24 }); // inside x 3..12, y 3..10
      sfm.setLift([{ x: 8, y: 6 }], { to: 8, wait, touch: true });
      sfm.paint([4, 5, 6, 7, 8].map((y) => ({ x: 10, y })), 'wall');
      sfm.placePlayerStart(4, 6, 0);
      sfm.placeThing(11, 9, 'exit');
      sfm.placeThing(5, 9, 'enemy_boss', { angle: 0, props: { ambush: true } });
    }, wait);
    await play(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      // The boss beside the lift, its body over the lift's edge, a wall behind it: the lift cannot rise.
      p.moveEnemy(p.state()!.enemies[0].id, 9.379, 6.5);
      p.teleport(8.5, 6.5);
      p.face(180);
      let played = p.state()!.audio.played;
      let sounds = 0;
      let top = 0;
      for (let i = 0; i < 100; i++) {
        p.setCondition(100);
        const s = p.simulate({}, 0.1);
        const n = s.audio.played - played;
        played = s.audio.played;
        if (n > 0) sounds += s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).filter((id) => id === 'lift').length;
        top = Math.max(top, s.lifts[0].pos);
      }
      return { sounds, top };
    });
    expect(r.top, 'the lift could not rise').toBe(0);
    expect(r.sounds, 'its start sound in 10 s').toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });

// STY-24 family: on a phone (640 x 360, touch), an over-the-action question (three choices) during a cutscene caption.
// Both must be on the screen and readable: the caption not under the box and not pushed off the top, and the question's
// first line not cut off.
for (const size of ['medium', 'large'] as const)
  test(`held-out STY-24: a phone, ${size} text: a cutscene caption and an over-the-action question are both on the screen`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await page.addInitScript((size) => {
      localStorage.setItem('sfm.play.touch', 'on');
      localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size, speed: 'fast' }));
    }, size);
    await home(page);
    const ids = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Phone question', 'empty');
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      const cut = sfm.story.addCutscene('Later', [{ do: 'text', text: 'Three days later, at the old mill, in the rain that never stops.', seconds: 60 }]);
      const d = sfm.addDialogue('Radio', { pause: false });
      const l = sfm.addLine(d, 'Control here. Do you read me? Answer when you can, we are waiting for your report on the mill, the valley and the bridge.', { voiced: false });
      sfm.addChoice(d, l, 'Loud and clear, Control.', { goto: null });
      sfm.addChoice(d, l, 'Say again, you are breaking up.', { goto: null });
      sfm.addChoice(d, l, 'Not now.', { goto: null });
      return { cut, d };
    });
    await play(page);
    await page.evaluate(({ cut, d }) => {
      window.sfm.play.playCutscene(cut);
      window.sfm.play.talk(d);
      window.sfm.play.simulate({}, 0.1);
    }, ids);
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 15_000 });
    await expect(page.getByTestId('dialogue-choice-2')).toBeVisible();
    await page.waitForTimeout(400);
    const cap = (await page.getByTestId('cutscene-caption').boundingBox())!;
    const box = (await page.getByTestId('dialogue').boundingBox())!;
    const text = (await page.getByTestId('dialogue-text').boundingBox())!;
    await page.screenshot({ path: `.agents/critic4-es/shots/c3copy-heldout-phone-question-${size}.png` });
    const apart = cap.y + cap.height <= box.y || box.y + box.height <= cap.y || cap.x + cap.width <= box.x || box.x + box.width <= cap.x;
    expect(apart, 'the caption is not under the box').toBe(true);
    expect(cap.y, 'the caption is not above the top of the screen').toBeGreaterThanOrEqual(0);
    expect(cap.y + cap.height, 'the caption is not below the bottom').toBeLessThanOrEqual(360);
    expect(text.y, "the question's first line is not cut off at the top").toBeGreaterThanOrEqual(0);
  });
