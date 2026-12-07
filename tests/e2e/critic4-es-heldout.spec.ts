/**
 * Critic 4 (enemies and story): held-out tests for STY-7, STY-24, STY-25, ENM-2, ENM-23, ENM-26, ENM-27 and ENM-28.
 * Written without the builders' tests in mind: real inputs (the Skip button, keys, a controller), other shapes of map and
 * other creatures (the library's giants, snipers, a turret), and the map check's words.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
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

/** A fake standard controller: window.__pad.buttons[i] to press. */
declare global {
  interface Window {
    __pad: { buttons: { pressed: boolean; touched: boolean; value: number }[]; timestamp: number };
  }
}
async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = { id: 'Fake pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: [] as { pressed: boolean; touched: boolean; value: number }[] };
    for (let i = 0; i < 17; i++) pad.buttons.push({ pressed: false, touched: false, value: 0 });
    window.__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad, null, null, null];
  });
}
async function pressPad(page: Page, button: number): Promise<void> {
  await page.evaluate((i) => {
    window.__pad.buttons[i] = { pressed: true, touched: true, value: 1 };
    window.__pad.timestamp++;
  }, button);
  await page.waitForTimeout(150);
  await page.evaluate((i) => {
    window.__pad.buttons[i] = { pressed: false, touched: false, value: 0 };
    window.__pad.timestamp++;
  }, button);
  await page.waitForTimeout(150);
}

/**
 * A gate map: a wall at x 16 with a red door at (16, 7), the exit behind it, a zombie. "Meeting" (played at the start):
 * a caption, a walk, the question "Will you help us?", a second walk, then "Reward", which gives the red key on either
 * answer (one line for yes, another for no). The key must be given exactly once, whatever is skipped when.
 */
async function gateMap(page: Page): Promise<{ zombie: string; cut: string }> {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Gate', 'empty');
    sfm.createRoom(2, 2, 22, 12, { roomHeight: 16 });
    const w: { x: number; y: number }[] = [];
    for (let y = 3; y <= 12; y++) if (y !== 7) w.push({ x: 16, y });
    sfm.paint(w, 'wall');
    sfm.placeDoor(16, 7, { key: 'red' });
    sfm.placeThing(20, 7, 'exit');
    sfm.placePlayerStart(5, 7, 0);
    const zombie = sfm.placeThing(12, 4, 'enemy_zombie', { angle: 180 })!;
    const ask = sfm.addDialogue('Ask');
    sfm.addLine(ask, 'Listen to me.', { voiced: false });
    const q = sfm.addLine(ask, 'Will you help us?', { voiced: false });
    sfm.addChoice(ask, q, 'Yes', { set: { helps: true } });
    sfm.addChoice(ask, q, 'No', { set: { refused: true } });
    const reward = sfm.addDialogue('Reward');
    sfm.addLine(reward, 'Take the key.', { voiced: false, when: { if: 'flag', flag: 'helps' }, actions: [{ do: 'give', item: 'key_red' }], set: { got_key: true } });
    sfm.addLine(reward, 'Fine. Take it anyway.', {
      voiced: false,
      when: { if: 'no_flag', flag: 'helps' },
      actions: [{ do: 'give', item: 'key_red' }],
      set: { got_key: true },
    });
    sfm.addLine(reward, 'Go now.', { voiced: false });
    const cut = sfm.story.addCutscene('Meeting', [
      { do: 'text', text: 'Later, at the gate.', seconds: 2 },
      { do: 'walk', thing: zombie, x: 12.5, y: 10.5 },
      { do: 'dialogue', id: ask },
      { do: 'walk', thing: zombie, x: 8.5, y: 10.5 },
      { do: 'dialogue', id: reward },
      { do: 'fade', out: true, seconds: 1 },
      { do: 'fade', out: false, seconds: 1 },
    ]);
    sfm.story.addEvent('Start', { kind: 'start' }, [{ do: 'cutscene', id: cut }]);
    return { zombie, cut };
  });
}

/** Through the red door to the exit: true if the map is finished. */
async function throughTheGate(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(14.5, 7.5);
    p.face(0);
    for (let i = 0; i < 40; i++) {
      p.use(0.05);
      if (p.simulate({ forward: 1 }, 0.25).finished) return true;
    }
    return false;
  });
}

const redKeysGiven = (page: Page) => page.evaluate(() => window.sfm.play.state()!.pickups.filter((k) => k.type === 'key_red').length);

test.describe('story', () => {
  test('STY-25: the Skip button pressed while the question is on screen: nothing after it runs before the answer, the key is given once, and the gate opens', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await home(page);
    const ids = await gateMap(page);
    await play(page);
    // On to the question.
    for (let i = 0; i < 40; i++) {
      const s = await page.evaluate(() => window.sfm.play.simulate({}, 0.25));
      if (s.story.dialogue?.choices.length) break;
      if (s.story.dialogue) await page.evaluate(() => window.sfm.play.dialogueNext());
    }
    await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
    await page.getByTestId('cutscene-skip').click();
    let s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
    expect(s.story.cutscene).toBeNull();
    expect(s.story.dialogue?.line.text).toBe('Will you help us?');
    expect(await redKeysGiven(page), 'nothing given before the answer').toBe(0);
    // The walk before the question is over; the one after it has not started.
    const z = s.enemies.find((e) => e.id === ids.zombie)!;
    expect(Math.hypot(z.x - 12.5, z.y - 10.5), `the zombie at (${z.x.toFixed(2)}, ${z.y.toFixed(2)})`).toBeLessThan(0.3);
    // No quick save while the answer is awaited.
    expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(false);
    // "No", with the keys.
    await page.keyboard.press('Digit2');
    await expect(page.getByTestId('dialogue')).toBeHidden();
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
    expect(s.story.dialogue).toBeNull();
    expect(s.story.cutscene).toBeNull();
    expect([...s.story.flags].sort()).toEqual(['got_key', 'refused']);
    expect(s.keys).toContain('red');
    expect(await redKeysGiven(page), 'the red key is given exactly once').toBe(1);
    const z2 = s.enemies.find((e) => e.id === ids.zombie)!;
    expect(Math.hypot(z2.x - 8.5, z2.y - 10.5), `then the zombie at (${z2.x.toFixed(2)}, ${z2.y.toFixed(2)})`).toBeLessThan(0.3);
    expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
    expect(await throughTheGate(page), 'through the red door to the exit').toBe(true);
    expect(errors).toEqual([]);
  });

  test('STY-25, by mouse: after the Skip button at the question, the mouse is free and a click on an answer answers it', async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    await gateMap(page);
    await play(page);
    for (let i = 0; i < 40; i++) {
      const s = await page.evaluate(() => window.sfm.play.simulate({}, 0.25));
      if (s.story.dialogue?.choices.length) break;
      if (s.story.dialogue) await page.evaluate(() => window.sfm.play.dialogueNext());
    }
    await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
    await page.waitForTimeout(300);
    await page.getByTestId('cutscene-skip').click();
    await page.waitForTimeout(300);
    let s = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(s.story.dialogue?.line.text).toBe('Will you help us?');
    // A question waits for a click: the mouse must not be taken for looking round.
    expect(await page.evaluate(() => document.pointerLockElement === null), 'the mouse is not locked to the game while a question waits').toBe(true);
    const box = (await page.getByTestId('dialogue-choice-0').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(s.story.flags, 'the click answered "Yes"').toContain('helps');
    expect(errors).toEqual([]);
  });

  test("STY-25 / STY-7: a controller's B skips the cutscene during its caption; the question is still asked and answered with the D-pad and A; walks end where they lead", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await fakePad(page);
    await home(page);
    const ids = await gateMap(page);
    await play(page);
    await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
    await expect(page.getByTestId('cutscene-caption')).toBeVisible();
    await pressPad(page, 1); // B
    let s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
    expect(s.story.cutscene, 'B skips the cutscene').toBeNull();
    expect(s.story.dialogue?.line.text).toBe('Will you help us?');
    expect(await redKeysGiven(page)).toBe(0);
    await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
    // B again: a question is never skipped.
    await pressPad(page, 1);
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
    expect(s.story.dialogue?.line.text).toBe('Will you help us?');
    await pressPad(page, 13); // D-pad down: "No"
    await pressPad(page, 12); // D-pad up: "Yes"
    await pressPad(page, 0); // A
    await expect(page.getByTestId('dialogue')).toBeHidden();
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
    expect([...s.story.flags].sort()).toEqual(['got_key', 'helps']);
    expect(await redKeysGiven(page), 'the red key is given exactly once').toBe(1);
    const z = s.enemies.find((e) => e.id === ids.zombie)!;
    expect(Math.hypot(z.x - 8.5, z.y - 10.5), `the zombie at (${z.x.toFixed(2)}, ${z.y.toFixed(2)})`).toBeLessThan(0.3);
    expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual(['Will you help us?']);
    expect(await throughTheGate(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('STY-25: an answer that plays a second cutscene with a gift: skipped at the question, the second plays once, after the answer; skipped with Esc, it gives once', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await home(page);
    const cut = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Chained cutscenes', 'empty');
      sfm.createRoom(2, 2, 22, 12);
      sfm.placePlayerStart(5, 7, 0);
      const ask = sfm.addDialogue('Ask');
      const q = sfm.addLine(ask, 'Shall I open the armoury?', { voiced: false });
      sfm.addChoice(ask, q, 'Yes', { set: { armoury: true } });
      sfm.addChoice(ask, q, 'No');
      const second = sfm.story.addCutscene('Armoury', [
        { do: 'text', text: 'The armoury opens.', seconds: 3 },
        { do: 'give', item: 'key_blue' },
        { do: 'wait', seconds: 2 },
      ]);
      sfm.story.addEvent('Armoury', { kind: 'flag', flag: 'armoury' }, [{ do: 'cutscene', id: second }]);
      return sfm.story.addCutscene('Talk', [{ do: 'dialogue', id: ask }, { do: 'flag', flag: 'talked', on: true }, { do: 'wait', seconds: 2 }]);
    });
    await play(page);
    let s = await page.evaluate((cut) => {
      const p = window.sfm.play;
      p.playCutscene(cut);
      p.simulate({}, 0.2);
      p.skipCutscene();
      return p.simulate({}, 0.2);
    }, cut);
    expect(s.story.dialogue?.line.text).toBe('Shall I open the armoury?');
    expect(s.story.flags).toEqual([]);
    await page.getByTestId('dialogue-choice-0').click();
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
    expect(s.story.cutscene, 'the armoury cutscene plays after the answer').toBe('Armoury');
    expect([...s.story.flags].sort()).toEqual(['armoury', 'talked']);
    await page.keyboard.press('Escape');
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
    expect(s.story.cutscene).toBeNull();
    const blue = await page.evaluate(() => window.sfm.play.state()!.pickups.filter((k) => k.type === 'key_blue').length);
    expect(blue, 'the blue key is given exactly once').toBe(1);
    expect(s.keys).toContain('blue');
    expect(errors).toEqual([]);
  });

  for (const view of [
    { width: 1280, height: 720, touch: false },
    { width: 390, height: 844, touch: true },
  ])
    test(`STY-24: a long caption and an over-the-action question with six choices (${view.width} x ${view.height}): the caption is wholly on screen and apart from the box`, async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.setViewportSize({ width: view.width, height: view.height });
      await page.addInitScript((touch) => {
        localStorage.setItem('sfm.play.touch', touch ? 'on' : 'off');
        localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size: 'large', speed: 'fast' }));
      }, view.touch);
      await home(page);
      const ids = await page.evaluate(async () => {
        const sfm = window.sfm;
        await sfm.newProject('Long caption', 'empty');
        sfm.createRoom(4, 4, 20, 10);
        sfm.placePlayerStart(6, 8, 0);
        const words = 'The river rose in the night and took the bridge, the mill and half the road with it. ';
        const cut = sfm.story.addCutscene('Later', [{ do: 'text', text: words.repeat(5).trim(), seconds: 60 }]);
        const d = sfm.addDialogue('Radio', { pause: false });
        const q = sfm.addLine(d, 'Control here. Which way now? Pick one, quickly, before the water reaches the lower road.', { voiced: false });
        for (const c of ['North over the hill', 'East by the old rail line', 'Back to the mill', 'Wait for the boat', 'Swim for it', 'Call for help on the radio'])
          sfm.addChoice(d, q, c, { set: { [c.split(' ')[0].toLowerCase()]: true } });
        return { cut, d };
      });
      await play(page);
      await page.evaluate(({ cut, d }) => {
        window.sfm.play.playCutscene(cut);
        window.sfm.play.talk(d);
        window.sfm.play.simulate({}, 0.1);
      }, ids);
      await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 20_000 });
      await expect(page.getByTestId('dialogue-choice-5')).toBeAttached();
      await page.waitForTimeout(600);
      const cap = (await page.getByTestId('cutscene-caption').boundingBox())!;
      const box = (await page.getByTestId('dialogue').boundingBox())!;
      await page.screenshot({ path: `.agents/critic4-es/shots/heldout-sty24-${view.width}x${view.height}.png` });
      const apart = cap.y + cap.height <= box.y || box.y + box.height <= cap.y;
      expect(apart, `caption ${JSON.stringify(cap)} box ${JSON.stringify(box)}`).toBe(true);
      expect(cap.y, 'the caption top is on screen').toBeGreaterThanOrEqual(0);
      expect(cap.x).toBeGreaterThanOrEqual(0);
      expect(cap.x + cap.width).toBeLessThanOrEqual(view.width);
      expect(box.y + box.height).toBeLessThanOrEqual(view.height);
      // The last choice can be picked.
      await page.getByTestId('dialogue-choice-5').click();
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.story.flags)).toEqual(['call']);
      expect(errors).toEqual([]);
    });
});

test.describe('enemies', () => {
  for (const type of ['enemy_alien', 'enemy_alien_sniper', 'enemy_ppl_rocket_soldier'] as const)
    test(`ENM-2: a ${type.slice(6)} cornered at the dead end of a one-cell corridor, the player a step away: it attacks or gets away within 10 s`, async ({ page }) => {
      const errors = collectErrors(page);
      await home(page);
      const id = await page.evaluate(async (type) => {
        const sfm = window.sfm;
        await sfm.newProject('Dead end', 'empty');
        sfm.createRoom(2, 2, 26, 14, { roomHeight: 24 }); // inside x 3..26
        // Walls fill x 14..26 but for row 8: a dead-end corridor, its last cell x 26.
        const w: { x: number; y: number }[] = [];
        for (let x = 14; x <= 26; x++) for (let y = 3; y <= 14; y++) if (y !== 8) w.push({ x, y });
        sfm.paint(w, 'wall');
        sfm.placePlayerStart(5, 8, 0);
        return sfm.placeThing(26, 8, type, { angle: 180 })!;
      }, type);
      await play(page);
      const r = await page.evaluate((id) => {
        const p = window.sfm.play;
        p.teleport(25.6, 8.5);
        p.face(0);
        p.moveEnemy(id, 26.5, 8.5);
        p.wakeAll();
        let s = p.simulate({}, 0.1);
        let hurt = false;
        let attacked = false;
        let saw = false;
        const x0 = s.enemies[0].x;
        let moved = 0;
        for (let t = 0; t < 10; t += 0.1) {
          p.setCondition(100);
          s = p.simulate({}, 0.1);
          hurt ||= s.health < 100;
          const e = s.enemies.find((q) => q.id === id)!;
          attacked ||= e.mode === 'attack';
          saw ||= e.sees;
          moved = Math.max(moved, Math.abs(e.x - x0));
        }
        return { hurt, attacked, saw, moved: +moved.toFixed(2) };
      }, id);
      expect(r.saw, 'it sees the player').toBe(true);
      expect(r.hurt || r.attacked || r.moved > 1, `it neither attacked nor got away (moved ${r.moved})`).toBe(true);
      expect(errors).toEqual([]);
    });

  test('ENM-2: a missile turret (it never moves) with the player one cell away still fights', async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const id = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Turret', 'empty');
      sfm.createRoom(2, 2, 20, 12, { roomHeight: 16 });
      sfm.placePlayerStart(5, 7, 0);
      return sfm.placeThing(12, 7, 'enemy_robot_missile_turret', { angle: 180 })!;
    });
    await play(page);
    const r = await page.evaluate((id) => {
      const p = window.sfm.play;
      p.teleport(11.5, 7.5);
      p.face(0);
      p.wakeAll();
      let hurt = false;
      let attacked = false;
      for (let t = 0; t < 10; t += 0.1) {
        p.setCondition(100);
        const s = p.simulate({}, 0.1);
        hurt ||= s.health < 100;
        attacked ||= s.enemies.find((q) => q.id === id)!.mode === 'attack';
      }
      return { hurt, attacked };
    }, id);
    expect(r.hurt || r.attacked, 'a turret a cell away neither attacked nor hurt the player in 10 s').toBe(true);
    expect(errors).toEqual([]);
  });

  test('ENM-28: a door put on a soldier in a two-cell sealed pocket: it steps into the pocket, never through the wall; on a double door it steps past both doors', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await home(page);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      const first = async () => {
        await sfm.play.start();
        sfm.play.holdTime(true);
        const e = sfm.play.simulate({}, 0.05).enemies[0];
        sfm.play.stop();
        return [Math.floor(e.x), Math.floor(e.y)];
      };
      // The player's room x 2..9; a sealed pocket of two cells (11, 11) and (11, 12) behind the wall x 10. The soldier faces
      // west, at the player's room, which is nearer than the pocket's other cell.
      await sfm.newProject('Pocket', 'empty');
      sfm.createRoom(1, 6, 10, 10);
      sfm.createRoom(10, 10, 3, 4);
      sfm.placePlayerStart(4, 8, 0);
      sfm.placeThing(11, 11, 'enemy_soldier', { angle: 180 });
      sfm.placeDoor(11, 11);
      const pocket = await first();
      // Two rooms joined by a corridor with doors on two cells in a row; the zombie on the first, facing the second.
      await sfm.newProject('Double door', 'empty');
      sfm.createRoom(0, 0, 8, 12);
      sfm.createRoom(13, 0, 10, 12);
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placePlayerStart(3, 3, 0);
      sfm.placeThing(9, 6, 'enemy_zombie', { angle: 0 });
      sfm.placeDoor(9, 6);
      sfm.placeDoor(10, 6);
      const double = await first();
      return { pocket, double };
    });
    expect(r.pocket, 'into the pocket, not into the room behind the wall').toEqual([11, 12]);
    expect(r.double[1]).toBe(6);
    expect([8, 11], `the zombie starts at ${r.double}: beside the doors, not in one`).toContain(r.double[0]);
    expect(errors).toEqual([]);
  });

  test('ENM-26: giant creatures and bosses (2 to 3 cells) crowding the player: none comes closer than it walks up alone', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await home(page);
    const kinds = ['enemy_boss_dragon', 'enemy_boss_titan_beetle', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_boss', 'enemy_trex'];
    const r = await page.evaluate(async (kinds) => {
      const sfm = window.sfm;
      const radius = Object.fromEntries(sfm.creatures().map((c) => [c.type, c.radius]));
      radius.enemy_boss = 0.62;
      radius.enemy_trex = 0.95;
      // Alone: how close each comes.
      const alone: Record<string, number> = {};
      for (const k of kinds) {
        sfm.play.stop();
        await sfm.newProject('Alone', 'empty');
        sfm.createRoom(2, 2, 32, 32, { roomHeight: 48 });
        sfm.placePlayerStart(18, 18, 0);
        sfm.placeThing(25, 18, k, { angle: 180 });
        await sfm.play.start();
        const p = sfm.play;
        p.holdTime(true);
        p.wakeAll();
        let min = Infinity;
        for (let t = 0; t < 12; t += 0.05) {
          p.setCondition(100000);
          const s = p.simulate({}, 0.05);
          min = Math.min(min, Math.hypot(s.enemies[0].x - s.x, s.enemies[0].y - s.y));
        }
        alone[k] = min;
      }
      sfm.play.stop();
      await sfm.newProject('Crowd', 'empty');
      sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 });
      sfm.placePlayerStart(18, 18, 0);
      const n = 18;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const d = 7 + (i % 3) * 3;
        sfm.placeThing(Math.round(18 + Math.cos(a) * d), Math.round(18 + Math.sin(a) * d), kinds[i % kinds.length], { angle: ((a * 180) / Math.PI + 180) % 360 });
      }
      await sfm.play.start();
      const p = sfm.play;
      p.holdTime(true);
      p.wakeAll();
      const worst: Record<string, string> = {};
      for (let t = 0; t < 20; t += 0.05) {
        p.setCondition(100000);
        const s = p.simulate({}, 0.05);
        for (const e of s.enemies) {
          if (e.mode === 'dead') continue;
          const d = Math.hypot(e.x - s.x, e.y - s.y);
          // The game state names kinds without "enemy_". Alone, a walker stops where its body meets the player's (its radius and
          // the player's 0.24); one that keeps its distance alone may come in closer in a crowd, but no nearer than that.
          const k = 'enemy_' + e.type;
          const line = Math.min(alone[k], radius[k] + 0.24);
          if (d < line - 0.05 && !worst[k]) worst[k] = `${d.toFixed(2)} away (alone ${alone[k].toFixed(2)}, body ${radius[k]}) at ${t.toFixed(2)} s`;
        }
      }
      return worst;
    }, kinds);
    expect(r, 'kinds that came closer in the crowd than alone').toEqual({});
    expect(errors).toEqual([]);
  });

  test('ENM-27: Warlords and giant bosses queued at one-cell gaps wait their turn rather than shuffle to and fro', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Maze of giants', 'empty');
      sfm.createRoom(1, 1, 36, 22, { roomHeight: 32 });
      const walls: { x: number; y: number }[] = [];
      for (const [x, gap] of [
        [10, 5],
        [16, 16],
        [22, 9],
      ] as const)
        for (let y = 2; y <= 21; y++) if (y !== gap) walls.push({ x, y });
      sfm.paint(walls, 'wall');
      sfm.placePlayerStart(4, 11, 0);
      const kinds = ['enemy_boss', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_trex'];
      let n = 0;
      for (let y = 3; y <= 20 && n < 16; y += 3) for (let x = 24; x <= 34 && n < 16; x += 3) if (sfm.placeThing(x, y, kinds[n % kinds.length] as 'enemy_boss')) n++;
    });
    await play(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.wakeAll();
      const seen = new Map<string, { x: number; y: number; vx: number; vy: number; turns: number; at: string }>();
      for (let t = 0; t < 30; t += 0.1) {
        p.setCondition(100000);
        const s = p.simulate({}, 0.1);
        for (const e of s.enemies) {
          const l = seen.get(e.id) ?? { x: e.x, y: e.y, vx: 0, vy: 0, turns: 0, at: '' };
          seen.set(e.id, l);
          const vx = e.x - l.x;
          const vy = e.y - l.y;
          const moving = Math.hypot(vx, vy) > 0.02;
          if (t >= 15 && moving && Math.hypot(l.vx, l.vy) > 0.02 && vx * l.vx + vy * l.vy < 0 && Math.hypot(e.x - s.x, e.y - s.y) > 3) {
            l.turns++;
            l.at = `a ${e.type} at ${e.x.toFixed(1)}, ${e.y.toFixed(1)}`;
          }
          if (moving) {
            l.vx = vx;
            l.vy = vy;
          }
          l.x = e.x;
          l.y = e.y;
        }
      }
      return [...seen.values()].sort((a, b) => b.turns - a.turns).slice(0, 3);
    });
    expect(r[0].turns, `turned back on itself most in 15 s: ${r[0].at} (then ${r[1].turns}, ${r[2].turns})`).toBeLessThanOrEqual(5);
    expect(errors).toEqual([]);
  });

  test('ENM-23: the map check on a creature a little taller than its room says a height above the room', async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Low room', 'empty');
      sfm.createRoom(2, 2, 20, 12); // 8 steps high
      sfm.placePlayerStart(5, 7, 0);
      const troll = sfm.placeThing(12, 7, 'enemy_fantasy_troll')!;
      const boss = sfm.placeThing(15, 7, 'enemy_boss')!;
      const all = sfm.problems();
      const of = (id: string) => all.find((p) => p.id === `enemy-too-tall:${id}`);
      return { troll: of(troll), boss: of(boss) };
    });
    expect(r.boss?.message).toMatch(/13 steps tall.*only 8 steps high/);
    expect(r.troll, 'the troll (8.4 steps) gets the warning').toBeTruthy();
    const said = /is (\d+(?:\.\d+)?) steps tall, but its room is only (\d+) steps high/.exec(r.troll!.message)!;
    expect(Number(said[1]), `"${r.troll!.message}"`).toBeGreaterThan(Number(said[2]));
    expect(errors).toEqual([]);
  });
});
