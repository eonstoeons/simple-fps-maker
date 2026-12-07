/** critic5-rcw probe: WLD-18 with a boss that moves, and WLD-20 arrows, bolts and javelins over a lift. */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = '.agents/critic5-rcw/shots';
mkdirSync(SHOTS, { recursive: true });

/** Inside x 3..14, y 3..10, 24 high. A lift at (14, 6) against the east wall, 0 → 8. A button at (3, 6) calls it. */
async function liftRoom(page: Page, opts: { wait: number; touch: boolean; boss: boolean }): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (o) => {
    const sfm = window.sfm;
    await sfm.newProject('Lift probe', 'empty');
    sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
    sfm.setLift([{ x: 14, y: 6 }], { to: 8, wait: o.wait, touch: o.touch });
    const button = sfm.placeThing(3, 6, 'button', { angle: 180 })!;
    if (!sfm.linkSwitch(button, 14, 6)) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.placePlayerStart(5, 6, 0);
    if (o.boss) sfm.placeThing(10, 9, 'enemy_boss', { props: { damage: 0, health: 10000 } } as never);
    sfm.setGameSettings({
      player: { startAmmo: { arrows: 60, bolts: 40 } },
      weapons: { crossbow: { start: true, archery: { recover: 100 } }, longbow: { start: true, archery: { recover: 100 } }, flint_javelin: { archery: { recover: 100 } } },
    } as never);
  }, opts);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('WLD-18 probe: a boss that walks about at the edge of a lift the player rides (wait 0 and 1): sounds against real starts', async ({ page }) => {
  test.setTimeout(240_000);
  const res: unknown[] = [];
  for (const wait of [0, 1]) {
    await liftRoom(page, { wait, touch: true, boss: true });
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(200, 100);
      p.wakeAll();
      let played = p.state()!.audio.played;
      let sounds = 0;
      let starts = 0;
      let turns = 0;
      let lastPos = p.state()!.lifts[0].pos;
      let lastDir = 0;
      const trace: string[] = [];
      for (let t = 0; t < 20 * 60; t++) {
        // The player stands on the lift; when it is up, they step back onto it (it carries them).
        const st = p.state()!;
        if (Math.floor(st.x) !== 14 || Math.floor(st.y) !== 6) p.teleport(14.5, 6.5, 0);
        const s = p.simulate({}, 1 / 60);
        const n = s.audio.played - played;
        played = s.audio.played;
        if (n > 0) sounds += s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).filter((id) => id === 'lift').length;
        const pos = s.lifts[0].pos;
        const dir = Math.sign(pos - lastPos);
        if (dir !== 0 && lastDir === 0) starts++;
        else if (dir !== 0 && lastDir !== 0 && dir !== lastDir) turns++;
        if (dir !== lastDir && trace.length < 40) trace.push(`${(t / 60).toFixed(2)}:${pos.toFixed(2)}${dir > 0 ? '^' : dir < 0 ? 'v' : '-'}`);
        lastDir = dir;
        lastPos = pos;
      }
      const boss = p.state()!.enemies[0];
      return { sounds, starts, turns, boss: { x: +boss.x.toFixed(2), y: +boss.y.toFixed(2), mode: boss.mode }, trace: trace.join(' ') };
    });
    res.push({ wait, ...r });
  }
  console.log('WLD18', JSON.stringify(res));
});

test('WLD-20 probe: an arrow, a bolt and a javelin hitting the wall over a lift land on the lift and ride it', async ({ page }) => {
  test.setTimeout(240_000);
  const res: Record<string, unknown> = {};
  for (const w of ['crossbow', 'longbow', 'flint_javelin']) {
    for (const liftUp of [false, true]) {
      await liftRoom(page, { wait: 5, touch: true, boss: false });
      const r = await page.evaluate(
        ([w, liftUp]) => {
          const p = window.sfm.play;
          if (w === 'flint_javelin') p.give(w as never);
          p.simulate({ weapon: w as never }, 0.6);
          if (liftUp) {
            p.teleport(14.5, 6.5, 0);
            p.simulate({}, 2);
          }
          const liftAt = p.state()!.lifts[0].pos;
          p.teleport(6.5, 6.5, 0);
          p.face(0, 0.17);
          const pk0 = p.state()!.pickups.length;
          let last: { x: number; y: number; z: number } | null = null;
          if (w === 'crossbow') p.fire(1 / 60);
          else {
            p.simulate({ fire: true }, 1.2);
            p.simulate({ fire: false }, 1 / 60);
          }
          for (let i = 0; i < 60; i++) {
            const s = p.simulate({}, 1 / 60);
            if (s.shotsFlying[0]) last = { x: +s.shotsFlying[0].x.toFixed(2), y: +s.shotsFlying[0].y.toFixed(2), z: +s.shotsFlying[0].z.toFixed(2) };
          }
          const landed = p.state()!.pickups.slice(pk0).map((k) => ({ type: k.type, x: +k.x.toFixed(2), y: +k.y.toFixed(2), z: +k.z.toFixed(2) }));
          // The lift moves (down after its wait, or up when stepped on); where is it now?
          if (liftUp) p.simulate({}, 8);
          else {
            p.teleport(13.5, 6.5, 0);
            p.simulate({}, 0.1);
          }
          const lift2 = p.state()!.lifts[0].pos;
          const after = p.state()!.pickups.slice(pk0).map((k) => ({ z: +k.z.toFixed(2), taken: k.taken }));
          return { liftAt, last, landed, lift2, after };
        },
        [w, liftUp] as const,
      );
      res[`${w} lift ${liftUp ? 'up' : 'down'}`] = r;
      if (w === 'flint_javelin' && liftUp) {
        await page.evaluate(() => {
          window.sfm.play.teleport(9.5, 6.5, 0);
          window.sfm.play.face(0, 0.2);
          window.sfm.play.simulate({}, 0);
        });
        await page.screenshot({ path: `${SHOTS}/wld20-javelin-on-lowered-lift.png` });
      }
    }
  }
  console.log('WLD20', JSON.stringify(res));
});

test('WLD-18 probe 2: button pressed every 0.75 s, wait 1, the Warlord about: what is a sound with the lift still?', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  for (const boss of [true, false]) {
    await page.evaluate(async (boss) => {
      const sfm = window.sfm;
      await sfm.newProject('Lift probe 2', 'empty');
      sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
      sfm.setLift([{ x: 14, y: 6 }], { to: 8, wait: 1, touch: false });
      const button = sfm.placeThing(3, 6, 'button', { angle: 180 })!;
      if (!sfm.linkSwitch(button, 14, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placePlayerStart(5, 6, 0);
      if (boss) sfm.placeThing(10, 9, 'enemy_boss', { props: { damage: 0, health: 10000 } } as never);
    }, boss);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.setCondition(200, 100);
      let played = p.state()!.audio.played;
      const rows: { t: number; press: boolean; pos: number; target: number; snd: string[] }[] = [];
      for (let t = 0; t < 12 * 60; t++) {
        let s;
        const press = t % 45 === 0;
        if (press) {
          p.teleport(3.5, 6.5, 0);
          p.face(180, 0);
          s = p.use(1 / 60);
        } else s = p.simulate({}, 1 / 60);
        const n = s.audio.played - played;
        played = s.audio.played;
        const l = s.lifts[0] as unknown as { pos: number; target: number };
        rows.push({ t, press, pos: +l.pos.toFixed(3), target: l.target, snd: n > 0 ? s.audio.recent.slice(-Math.min(n, s.audio.recent.length)) : [] });
      }
      const still = rows.filter((r) => r.snd.includes('lift') && Math.abs((rows[Math.min(rows.length - 1, r.t + 3)]?.pos ?? 0) - (rows[Math.max(0, r.t - 1)]?.pos ?? 0)) < 1e-6);
      return { keys: Object.keys(p.state()!.lifts[0]), still: still.map((r) => rows.slice(Math.max(0, r.t - 3), r.t + 5)) };
    });
    console.log('WLD18b boss', boss, JSON.stringify(r).slice(0, 4000));
    await page.evaluate(() => window.sfm.play.stop());
  }
});
