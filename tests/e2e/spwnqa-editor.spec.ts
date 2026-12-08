/**
 * SPWNQA (independent spawn tester): spawn safety where the owner works, in the built app in a real browser. The Problems
 * list and the "Check spawn points" / "Fix spawn points" / "Undo spawn fix" buttons (SPWN-ED), then Play: where the
 * player really appears, judged by the game itself (sfm.play.state, and walking with sfm.play.simulate).
 *   E1 a start in a red-key doorway (SPW-1a): an error in plain words; the buttons move it and put it back; Play after
 *      the fix starts the player where they can walk.
 *   E2 a start under a solid rock (SPW-3): an error; Fix moves it; Play starts clear of the rock.
 *   E3 a start ringed by lava (SPW-4): Play starts the player off the lava (not hurt in 2 s).
 *   E4 a teleporter whose landing is in a lava pool, the only way on (SPW-14, ruling of 11:35): it is never refused, and
 *      the player can walk off the lava.
 * Room: inside x 3..30, y 3..12; a wall across at x 12 (y 3..12) with a red-key door at (12, 7).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** Words a non-coder should never read in a problem. */
const JARGON = /\b(span|probe|mover|NaN|undefined|null|bodies|cellSpan|spawnSafety|validate)\b/i;

type Case = 'door' | 'rock' | 'lava' | 'tele';
async function build(page: Page, kase: Case): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (kase) => {
    const sfm = window.sfm;
    await sfm.newProject('SPWNQA spawns', 'empty');
    sfm.createRoom(2, 2, 30, 12);
    const wall = [];
    for (let y = 3; y <= 12; y++) if (y !== 7) wall.push({ x: 12, y });
    sfm.paint(wall, 'wall');
    // The start goes in the gap first, then the door (an author adding a door where the start already is).
    if (kase === 'door') sfm.placePlayerStart(12, 7, 0);
    sfm.placeDoor(12, 7, { key: 'red' });
    sfm.placeThing(29, 7, 'exit');
    const ring = (cx: number, cy: number) => {
      const c = [];
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) c.push({ x, y });
      return c;
    };
    if (kase === 'rock') {
      sfm.placePlayerStart(6, 7, 0);
      sfm.placeThing(6, 7, 'decoration', {
        props: { art: 'deco_rock', solid: true },
      });
    }
    if (kase === 'lava') {
      sfm.setHazard(ring(6, 7), 'lava');
      sfm.placePlayerStart(6, 7, 0);
    }
    if (kase === 'tele') {
      sfm.placePlayerStart(4, 7, 0);
      sfm.setHazard(ring(20, 7), 'lava');
      sfm.placeTeleporter(8, 7, 20, 7, { angle: 0 });
    }
  }, kase);
  await expect(page.getByTestId('editor')).toBeVisible();
  const tab = page.getByTestId('bottom-tab-problems');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

const startAt = (page: Page) =>
  page.evaluate(() => {
    const t = window.sfm.getProject()!.levels[0].floors[0].things.find((q) => q.type === 'player_start')!;
    return [t.x, t.y];
  });
const spawnProblems = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.id.startsWith('spawn-unsafe:') || p.id.startsWith('start-'))
      .map((p) => ({ id: p.id, severity: p.severity, message: p.message })),
  );

/** In play: where the player is, and whether walking forward in each of 4 headings gets them anywhere. */
async function playJudge(page: Page): Promise<{
  x: number;
  y: number;
  health: number;
  walks: boolean;
  healthAfter: number;
  dead: boolean;
}> {
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const s0 = p.state()!;
    let walks = false;
    for (const a of [0, 90, 180, 270]) {
      p.teleport(s0.x, s0.y, s0.floor);
      p.face(a, 0);
      p.simulate({ forward: 1 }, 0.3);
      const s = p.state()!;
      if (Math.hypot(s.x - s0.x, s.y - s0.y) >= 0.25) walks = true;
    }
    p.teleport(s0.x, s0.y, s0.floor);
    p.simulate({}, 2);
    const s2 = p.state()!;
    return {
      x: s0.x,
      y: s0.y,
      health: s0.health,
      walks,
      healthAfter: s2.health,
      dead: !!s2.dead,
    };
  });
}

test('E1 start in a red-key doorway: a plain error; Check, Fix (confirmed) and Undo spawn fix; Play after the fix starts where the player can walk', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await build(page, 'door');
  expect(await startAt(page)).toEqual([12.5, 7.5]);
  const probs = await spawnProblems(page);
  expect(probs.length).toBeGreaterThan(0);
  expect(probs.some((p) => p.severity === 'error')).toBe(true);
  for (const p of probs) expect(p.message).not.toMatch(JARGON);

  await page.getByTestId('check-spawns').click();
  expect(await startAt(page)).toEqual([12.5, 7.5]);
  const check = await page.evaluate(() => window.sfm.checkSpawns()!);
  const start = check.spawns.find((s) => s.kind === 'start')!;
  expect({ ok: check.ok, startOk: start.ok, hasSafe: !!start.safe }).toEqual({
    ok: false,
    startOk: false,
    hasSafe: true,
  });
  expect(start.why).not.toMatch(JARGON);

  await page.getByTestId('fix-spawns').click();
  await page.getByRole('button', { name: /^Move (it|them)$/ }).click();
  const moved = await startAt(page);
  expect(moved).not.toEqual([12.5, 7.5]);
  expect(Math.floor(moved[0])).not.toBe(12);
  expect(await page.evaluate(() => window.sfm.checkSpawns()!.spawns.find((s) => s.kind === 'start')!.ok)).toBe(true);

  await page.getByTestId('undo-spawn-fix').click();
  expect(await startAt(page)).toEqual([12.5, 7.5]);

  await page.evaluate(() => window.sfm.fixSpawns());
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const j = await playJudge(page);
  expect({
    inDoorway: Math.floor(j.x) === 12,
    walks: j.walks,
    hurt: j.healthAfter < j.health,
    dead: j.dead,
  }).toEqual({
    inDoorway: false,
    walks: true,
    hurt: false,
    dead: false,
  });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('E2 start under a solid rock: an error; Fix moves it; Play starts clear of the rock', async ({ page }) => {
  const errors = collectErrors(page);
  await build(page, 'rock');
  const things = await page.evaluate(() => window.sfm.getProject()!.levels[0].floors[0].things.map((t) => t.type));
  // (If the editor refuses a rock on the start's cell, the case cannot happen by hand: recorded, then nothing to fix.)
  test.skip(!things.includes('decoration'), 'the editor does not allow a rock on the start cell');
  const probs = await spawnProblems(page);
  expect(probs.some((p) => p.severity === 'error')).toBe(true);
  for (const p of probs) expect(p.message).not.toMatch(JARGON);
  const r = await page.evaluate(() => window.sfm.fixSpawns());
  expect(r?.moved.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const j = await playJudge(page);
  expect({
    clear: Math.hypot(j.x - 6.5, j.y - 7.5) > 0.6,
    walks: j.walks,
    dead: j.dead,
  }).toEqual({ clear: true, walks: true, dead: false });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('E3 start ringed by lava (SPW-4): Play starts the player off the lava, not hurt', async ({ page }) => {
  const errors = collectErrors(page);
  await build(page, 'lava');
  const probs = await spawnProblems(page);
  expect(probs.length).toBeGreaterThan(0);
  for (const p of probs) expect(p.message).not.toMatch(JARGON);
  const started = await page.evaluate(() => window.sfm.play.start());
  expect(started).toBe(true);
  const j = await playJudge(page);
  const onLava = j.x >= 5 && j.x < 8 && j.y >= 6 && j.y < 9;
  expect({ onLava, hurt: j.healthAfter < j.health, walks: j.walks }).toEqual({
    onLava: false,
    hurt: false,
    walks: true,
  });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('E4 a teleporter landing in a lava pool, the only way on (SPW-14): it is never refused and the player can walk off the lava', async ({ page }) => {
  const errors = collectErrors(page);
  // The red door is the only other way: no red key on the map, so the teleporter is the way on.
  await build(page, 'tele');
  const probs = await page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.id.startsWith('spawn-unsafe:'))
      .map((p) => ({ severity: p.severity, message: p.message })),
  );
  for (const p of probs) {
    expect(p.severity).not.toBe('error');
    expect(p.message).not.toMatch(JARGON);
  }
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 7.5);
    p.simulate({}, 0.3);
    const s = p.state()!;
    const across = s.x > 12;
    // Off the lava: walking straight on in one of four headings for 1.5 s reaches floor that does not hurt.
    let off = false;
    for (const a of [0, 90, 180, 270]) {
      p.teleport(s.x, s.y, s.floor);
      p.face(a, 0);
      for (let t = 0; t < 15 && !off; t++) {
        p.setCondition(100);
        p.simulate({ forward: 1 }, 0.1);
        const q = p.state()!;
        off = !(q.x >= 19 && q.x < 22 && q.y >= 6 && q.y < 9) && q.x > 12;
      }
      if (off) break;
    }
    return { across, off, at: [s.x, s.y] };
  });
  expect({ across: r.across, off: r.off }).toEqual({ across: true, off: true });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
