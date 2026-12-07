/**
 * THE SIGNAL BELOW, phase B, Parts 9, 10, 11 and 14 for MISSION 03: play it on its own from the editor's Play button
 * (map M03 selected) with the real controls (keys and mouse, play.ts), from the start to all three endings: a quick
 * save before the control platform, then each choice in turn, F9 from the end screen to go back. Opens the backup of
 * 08c. Read-only: sfm.play.state(), sfm.getLevel(), sfm.props() to steer and check. Writes
 * .agents/acceptance/playtest-m03.json.
 *
 * Floors (index): 0 = F3 The source, 1 = F2 Deep facility, 2 = F1 Lower access.
 */
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BACKUPS, collectErrors, importBackup, note, openTab, shot } from './helpers';
import { MAPS } from './names';
import { Pilot, readGrid, type S } from './play';
import { Run, watchOpening } from './playkit';

const F3 = 0;
const F2 = 1;
const F1 = 2;

const AMMO: Record<string, string> = { pistol: 'bullets', rifle: 'bullets', minigun: 'bullets', shotgun: 'shells', rocket: 'rockets' };
const SLOT: Record<string, string> = { pistol: 'Digit2', shotgun: 'Digit3', rifle: 'Digit4', minigun: 'Digit5', rocket: 'Digit6' };

test('MISSION 03 played with the real controls, start to all three endings', async ({ page }) => {
  test.setTimeout(45 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-08-m03-story.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[2] }).click();

  const lvl = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return {
      events: Object.fromEntries(l.story.events.map((e) => [e.id, e.name])),
      things: Object.fromEntries(l.floors.flatMap((f, fi) => f.things.filter((t) => t.type !== 'decoration').map((t) => [t.id, `${t.type}@${fi}:${Math.floor(t.x)},${Math.floor(t.y)}`]))),
    };
  });
  const fired = (s: S) => s.story.fired.map((id) => lvl.events[id] ?? id);
  const pilot = new Pilot(page, await readGrid(page));
  pilot.tagName = '10';
  pilot.strafe = true; // dodge while shooting (runs 10#1-3 stood still and lost to the corridor and the hell knight)
  pilot.shotPrefix = 'b10';
  const run = new Run(page, pilot, '10');
  const door = (s: S, x: number, y: number, f: number) => s.doors.find((d) => d.x === x && d.y === y && d.floor === f);
  // Alive on the player's floor (the same creature can stand on another floor too).
  const alive = (s: S, type: string) => s.enemies.filter((e) => e.type === type && e.health > 0 && Math.abs(e.z - s.z) < 5).length;

  /** The best weapon that still has something to shoot, from a list (number keys, R to reload). */
  const arm = async (order: string[]) => {
    for (const w of order) {
      const s0 = await pilot.state();
      if (!(s0.owned as string[]).includes(w)) continue;
      const spare = (s0.reserve as Record<string, number>)[AMMO[w]] ?? 0;
      if (s0.weapon === w && ((s0.ammo ?? 0) > 0 || spare > 0)) return w;
      if (spare <= 0 && !(s0.weapon === w && (s0.ammo ?? 0) > 0)) continue;
      await page.keyboard.press(SLOT[w]);
      await page.waitForTimeout(700);
      const s1 = await pilot.state();
      if (s1.weapon === w) {
        if ((s1.ammo ?? 0) === 0) {
          await page.keyboard.press('KeyR');
          await page.waitForTimeout(1600);
        }
        return w;
      }
    }
    return (await pilot.state()).weapon;
  };

  /** After an ending: its cutscene, the map's ending story (AFTERMATH), the end screen. */
  // capsFrom: where the ending's captions start in pilot.captions (taken before the answer: the ending cutscene starts
  // right away, while pilot.story() is still on the decision; run 10#4 missed them by counting from here).
  const finish = async (label: string, capsFrom?: number) => {
    const captions: string[] = [];
    const slides: string[] = [];
    const t0 = Date.now();
    const caps0 = capsFrom ?? pilot.captions.length;
    while (Date.now() - t0 < 90_000) {
      const g = await page.evaluate(() => {
        const x = window.sfm.play.state();
        return x ? { cutscene: x.story.cutscene, dialogue: !!x.story.dialogue } : null;
      });
      if (g?.cutscene || g?.dialogue) await pilot.story().catch((e) => run.say(`story stopped: ${String(e).slice(0, 120)}`));
      const cap = await run.text('cutscene-caption');
      if (cap && !captions.includes(cap)) {
        captions.push(cap);
        await shot(page, `b10-${label}-caption-${captions.length}`);
      }
      const slide = (await run.text('story-slide-title')) + ((await run.text('story-sequence')) ? ` — ${(await run.text('story-sequence')).slice(0, 140)}` : '');
      if (slide.trim() && !slides.includes(slide)) {
        slides.push(slide);
        await shot(page, `b10-${label}-story-${slides.length}`);
      }
      if (await page.getByTestId('play-done').isVisible().catch(() => false)) break;
      await page.waitForTimeout(150);
    }
    for (const c of pilot.captions.slice(caps0)) if (!captions.includes(c)) captions.push(c);
    const done = await run.text('play-done');
    await shot(page, `b10-${label}-end-screen`);
    const out = { captions, slides, done: done.slice(0, 300), next: await run.text('play-next'), fromStart: await run.text('play-from-start') };
    run.say(`${label}: ${JSON.stringify(out)}`);
    return out;
  };

  // ---------------------------------------------------------------- start: "Into the deep" and the static on the radio
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  let s = await pilot.state();
  run.out.start = { x: s.x, y: s.y, floor: s.floor, owned: s.owned, weapon: s.weapon, flags: s.story.flags };
  run.say(`game started: ${JSON.stringify(run.out.start)}`);
  {
    const o = await watchOpening(page, pilot, 'b10');
    run.out.opening = o;
    run.mark(
      'Opening: "Into the deep" (MISSION 03 — THE SOURCE, FACILITY 09 · LOWER ACCESS) and the static on the radio',
      o.captions.includes('MISSION 03 — THE SOURCE') && o.captions.includes('FACILITY 09 · LOWER ACCESS') && o.lines.some((l) => l.includes('If it talks to you')),
      `captions ${JSON.stringify(o.captions)}; lines ${JSON.stringify(o.lines)}`,
    );
    s = await pilot.state();
    run.mark('Starts on Lower access (F1) at the elevator, knife only (played on its own)', s.floor === F1 && JSON.stringify(s.owned) === '["knife"]', `floor ${s.floor}, owned ${JSON.stringify(s.owned)}, flags ${JSON.stringify(s.story.flags)}`);
    await shot(page, 'b10-01-after-opening');
  }
  await pilot.calibrate();
  if (!(await pilot.lock())) {
    await page.keyboard.press('Escape');
    await page.getByTestId('play-controls-alternative').click();
    await page.getByTestId('play-resume').click();
    pilot.fireBy = 'space';
    run.say('the pointer did not lock: Space shoots (alternative layout)');
  }

  // ---------------------------------------------------------------- F1: pistol, the security corridor (event 1), the Level 2 door without a card
  await pilot.goTo(37, 42, 'the pistol');
  await pilot.goTo(38, 45, 'the bullets');
  s = await pilot.state();
  run.mark('Weapon pickup: pistol (elevator arrival)', s.owned.includes('pistol'), `owned ${JSON.stringify(s.owned)}`);
  await run.survive('the security corridor', async () => {
    await pilot.goTo(40, 36, 'through the elevator door into the security corridor');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
  });
  {
    const msg = await run.message(2500, /OBJECTIVE/);
    s = await pilot.state();
    await shot(page, 'b10-02-corridor');
    run.mark('Event 1, the security corridor: music and the objective message', fired(s).includes('E1 Security corridor') && /restricted access door/.test(msg), `message "${msg}", music ${s.audio.music}`);
  }
  await pilot.goTo(30, 35, 'the shotgun');
  await pilot.goTo(32, 36, 'the shells');
  await run.survive('the zombies in the corridor', async () => {
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
  });
  s = await pilot.state();
  run.mark('Weapon pickup: shotgun (security corridor)', s.owned.includes('shotgun'), `owned ${JSON.stringify(s.owned)}`);
  await pilot.goTo(28, 37, 'in front of the RESTRICTED ACCESS door (Level 2)');
  {
    await pilot.face(28.5, 38.5);
    await page.keyboard.press('KeyE');
    const msg = await run.message(1500);
    await page.waitForTimeout(700);
    s = await pilot.state();
    await shot(page, 'b10-03-blue-door-no-card');
    run.mark('Keycard: the Level 2 door stays shut with no card', (door(s, 28, 38, F1)?.open ?? 0) < 0.1, `door open ${door(s, 28, 38, F1)?.open}, message "${msg}", keys ${JSON.stringify(s.keys)}`);
  }

  // ---------------------------------------------------------------- storage, maintenance (blue card, the researcher's note), medical preparation
  await run.survive('storage', async () => {
    await pilot.goTo(27, 30, 'into storage');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
    for (const [x, y, what] of [
      [24, 30, 'bullets'],
      [27, 22, 'the battery'],
      [30, 22, 'shells'],
    ] as const)
      await pilot.goTo(x, y, what);
  });
  s = await pilot.state();
  run.mark('Combat: the skitters in storage', alive(s, 'skitter') === 0 && !s.dead, `left ${alive(s, 'skitter')}, health ${s.health}`);
  await run.quickSave('before maintenance');
  await run.survive('maintenance', async () => {
    await pilot.goTo(27, 34, 'back to the corridor');
    await pilot.goTo(36, 30, 'into maintenance');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
    await pilot.goTo(38, 22, 'the RESEARCH KEYCARD — LEVEL 2 (blue key)');
  });
  s = await pilot.state();
  run.mark('Combat: the failed experiment in maintenance', alive(s, 'mutant_experiment') === 0 && !s.dead, `left ${alive(s, 'mutant_experiment')}, health ${s.health}`);
  run.mark('Keycard: the blue key (Level 2) is collected and shows', s.keys.includes('blue') && (await page.getByTestId('play-key-blue').count()) > 0, `keys ${JSON.stringify(s.keys)}`);
  await run.read(34, 22, [34, 23], "RESEARCHER'S NOTE", 'b10-04-note');
  await pilot.goTo(36, 34, 'back to the corridor');
  await pilot.goTo(43, 30, 'into medical preparation');
  {
    const h0 = (await pilot.state()).health;
    const a0 = (await pilot.state()).armor;
    for (const [x, y, what] of [
      [44, 24, 'the medkit'],
      [45, 28, 'the armour'],
      [42, 22, 'the health pack'],
    ] as const)
      await pilot.goTo(x, y, what);
    s = await pilot.state();
    run.mark('Pickups: medkit, armour, health pack (medical preparation)', s.armor > a0 || s.health > h0, `health ${h0} → ${s.health}, armour ${a0} → ${s.armor}, pickups taken ${s.pickups}`);
  }
  await pilot.goTo(43, 34, 'back to the corridor');
  await pilot.goTo(28, 37, 'the Level 2 door again');
  {
    const opened = await pilot.open(28, 38);
    await shot(page, 'b10-05-blue-door-open');
    run.mark('Keycard: the Level 2 card opens the RESTRICTED ACCESS door', opened, `message "${await run.text('play-message')}"`);
  }
  await pilot.goTo(28, 46, 'into the stairwell, below the top step');
  {
    const a = await pilot.state();
    await pilot.follow(
      [
        [28, 45.4],
        [28, 44.5],
        [28, 43.0],
        [28, 41.5],
        [28, 40.2],
        [28, 39.5],
      ],
      F1,
      { fight: false },
    );
    const b = await pilot.state();
    await shot(page, 'b10-06-stairs-f2');
    run.mark('Stairs: walked down from Lower access (F1) to Deep facility (F2)', a.floor === F1 && b.floor === F2, `floor ${a.floor} (z ${a.z.toFixed(1)}) → ${b.floor} (z ${b.z.toFixed(1)}) at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- F2: the corridor, signal monitoring (events 2 and 3), the archive
  await pilot.goTo(24, 45, 'the health vial');
  await run.quickSave('at the foot of the stairs (F2)');
  await run.survive('the underground corridor', async () => {
    await arm(['shotgun', 'pistol']);
    await pilot.goTo(31, 36, 'through the door into the underground corridor');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
    await pilot.goTo(42, 35, 'along the corridor');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
  });
  s = await pilot.state();
  run.mark('Combat: the spiders in the underground corridor', alive(s, 'bug_spiderling') === 0 && !s.dead, `left ${alive(s, 'bug_spiderling')}, health ${s.health}`);
  await pilot.goTo(43, 30, 'into signal monitoring');
  {
    const msg = await run.message(2500, /SIGNAL IS EVERYWHERE/);
    s = await pilot.state();
    run.mark('Event 2, signal monitoring: a sound and "THE SIGNAL IS EVERYWHERE NOW."', fired(s).includes('E2 Signal monitoring room') && /EVERYWHERE/.test(msg), `message "${msg}", sounds ${JSON.stringify(s.audio.recent.slice(-3))}`);
  }
  await pilot.goTo(45, 30, 'the health pack');
  {
    await pilot.use(44, 25, [44, 26], 'the FINAL TERMINAL MESSAGE console');
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await run.text('doc-title') : '';
    if (open) await shot(page, 'b10-07-final-terminal');
    if (open) await page.getByTestId('doc-close').click();
    const msg = await run.message(2500, /repeating/);
    s = await pilot.state();
    run.mark('Computer console: FINAL TERMINAL MESSAGE opens with E', open && title === 'FINAL TERMINAL MESSAGE', open ? `title "${title}"` : 'no reader opened');
    run.mark('Event 3, the final terminal: final_terminal_read set, its message', s.story.flags.includes('final_terminal_read') && /repeating/.test(msg), `flags ${JSON.stringify(s.story.flags)}, message "${msg}"`);
  }
  await run.survive('the research archive', async () => {
    await pilot.goTo(43, 34, 'back to the corridor');
    await pilot.goTo(36, 30, 'into the research archive');
    if (pilot.threat(await pilot.state())) await pilot.fight(50);
    await pilot.goTo(38, 30, 'the bullets');
  });
  s = await pilot.state();
  run.mark('Combat: the possessed scientist in the archive', s.enemies.filter((e) => e.health > 0 && Math.floor(e.x) >= 32 && Math.floor(e.x) <= 40 && Math.floor(e.y) >= 18 && Math.floor(e.y) <= 32 && pilot.foe(e)).length === 0 && !s.dead, `health ${s.health}`);
  await run.read(34, 20, [34, 21], "DIRECTOR'S FINAL JOURNAL", 'b10-08-director');

  // ---------------------------------------------------------------- the security room: the hell knight, the minigun, the FINAL ACCESS card
  await pilot.goTo(37, 20, 'in front of the security room door');
  await run.quickSave('before the security room');
  await run.survive('the security room', async () => {
    await pilot.goTo(37, 16, 'into the security room');
    await page.keyboard.press(SLOT.shotgun);
    if (pilot.threat(await pilot.state())) await pilot.fight(90);
    await pilot.goTo(40, 12, 'across the security room');
    if (pilot.threat(await pilot.state())) await pilot.fight(90);
  });
  s = await pilot.state();
  run.mark('Combat: the hell knight in the security room', alive(s, 'demon_knight') === 0 && !s.dead, `left ${alive(s, 'demon_knight')}, health ${s.health}, kills ${s.kills}`);
  for (const [x, y, what] of [
    [40, 8, 'the FINAL ACCESS card (yellow key)'],
    [44, 14, 'the minigun'],
    [45, 6, 'the bullets'],
    [36, 6, 'the armour'],
  ] as const)
    await pilot.goTo(x, y, what);
  s = await pilot.state();
  run.mark('Keycard: the FINAL ACCESS card (yellow) is collected and shows', s.keys.includes('yellow') && (await page.getByTestId('play-key-yellow').count()) > 0, `keys ${JSON.stringify(s.keys)}`);
  run.mark('Weapon pickup: minigun (security room)', s.owned.includes('minigun'), `owned ${JSON.stringify(s.owned)}`);
  {
    await page.keyboard.press(SLOT.minigun);
    await page.waitForTimeout(800);
    const a = await pilot.state();
    await pilot.turnTo(90);
    // The minigun spins up before it fires: hold the button for 1.5 s.
    await pilot.trigger(1500);
    await page.waitForTimeout(400);
    const b = await pilot.state();
    run.mark('Minigun: 5 selects it, it shoots', b.weapon === 'minigun' && b.shots > a.shots, `weapon ${b.weapon}, shots ${a.shots} → ${b.shots}, magazine ${a.ammo} → ${b.ammo}`);
  }
  await run.read(38, 15, [38, 16], 'FINAL SECURITY REPORT', 'b10-09-security');

  // ---------------------------------------------------------------- the abandoned lab, the generator chamber (abomination), the stairs down
  await run.survive('the abandoned lab', async () => {
    await pilot.goTo(37, 20, 'back into the archive');
    await pilot.goTo(36, 34, 'the corridor');
    await pilot.goTo(27, 30, 'into the abandoned lab');
    if (pilot.threat(await pilot.state())) await pilot.fight(50);
    await pilot.goTo(24, 22, 'the assault rifle');
  });
  s = await pilot.state();
  run.mark('Weapon pickup: assault rifle (abandoned lab)', s.owned.includes('rifle'), `owned ${JSON.stringify(s.owned)}`);
  run.mark('Combat: the zombie patient in the abandoned lab', alive(s, 'undead_patient') === 0 && !s.dead, `left ${alive(s, 'undead_patient')}, health ${s.health}`);
  await run.read(30, 20, [30, 21], 'SIGNAL RESEARCH RECORD', 'b10-10-record');
  await pilot.goTo(27, 20, 'in front of the generator chamber');
  await run.quickSave('before the generator chamber');
  await run.survive('the generator chamber', async () => {
    await arm(['minigun', 'rifle', 'shotgun', 'pistol']);
    await pilot.goTo(27, 16, 'into the generator chamber');
    if (pilot.threat(await pilot.state())) await pilot.fight(90);
    await pilot.goTo(32, 16, 'the shells');
    if (pilot.threat(await pilot.state())) await pilot.fight(90);
  });
  s = await pilot.state();
  {
    const abom = s.enemies.filter((e) => pilot.foe(e) && e.health > 0 && e.x > 22 && e.x < 34 && e.y > 4 && e.y < 18);
    run.mark('Combat: the abomination in the generator chamber', abom.length === 0 && !s.dead, `left ${JSON.stringify(abom.map((e) => e.type))}, health ${s.health}, kills ${s.kills}`);
  }
  await pilot.goTo(21, 11, 'through the door into the lower stairwell');
  await pilot.goTo(6, 6, 'the health pack');
  await pilot.goTo(13, 15, 'below the top step');
  {
    const a = await pilot.state();
    await pilot.follow(
      [
        [13, 14.4],
        [13, 13.5],
        [13, 12.0],
        [13, 10.5],
        [13, 9.0],
        [13, 6.5],
      ],
      F2,
      { fight: false },
    );
    const b = await pilot.state();
    await shot(page, 'b10-11-stairs-f3');
    run.mark('Stairs: walked down from Deep facility (F2) to The source (F3)', a.floor === F2 && b.floor === F3, `floor ${a.floor} (z ${a.z.toFixed(1)}) → ${b.floor} (z ${b.z.toFixed(1)}) at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- F3: the final access corridor, the FINAL ACCESS door, the preparation room
  await run.quickSave('at the foot of the last stairs (F3)');
  await run.survive('the final access corridor', async () => {
    await arm(['minigun', 'rifle', 'shotgun', 'pistol']);
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
    await pilot.goTo(8, 12, 'down the final access corridor');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
    await pilot.goTo(10, 16, 'towards the FINAL ACCESS door');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
  });
  s = await pilot.state();
  run.mark('Combat: the skitters and the fire demon in the final access corridor', alive(s, 'demon') === 0 && alive(s, 'skitter') === 0 && !s.dead, `demons left ${alive(s, 'demon')}, skitters left ${alive(s, 'skitter')}, health ${s.health}`);
  await pilot.goTo(13, 17, 'in front of the FINAL ACCESS door (yellow)');
  {
    const opened = await pilot.open(14, 17);
    await shot(page, 'b10-12-yellow-door');
    run.mark('Keycard: the FINAL ACCESS card (yellow) opens the FINAL ACCESS door', opened, `message "${await run.text('play-message')}", keys ${JSON.stringify((await pilot.state()).keys)}`);
  }
  for (const [x, y, what] of [
    [16, 15, 'the medkit'],
    [21, 15, 'the armour'],
    [19, 12, 'the bullets'],
    [19, 8, 'the rocket launcher'],
    [22, 6, 'rockets'],
    [22, 10, 'rockets'],
    [16, 6, 'the medkit'],
  ] as const)
    await pilot.goTo(x, y, what);
  s = await pilot.state();
  run.mark('Weapon pickup: rocket launcher (preparation room)', s.owned.includes('rocket'), `owned ${JSON.stringify(s.owned)}, spare ${JSON.stringify(s.reserve)}`);

  // ---------------------------------------------------------------- the source chamber: the cutscene (event 4), THE SOURCE (event 5)
  await pilot.goTo(18, 18, 'in front of the source chamber');
  await run.quickSave('before THE SOURCE');
  let bossInfo: Record<string, unknown> = {};
  const caps0 = pilot.captions.length;
  await run.survive('THE SOURCE', async () => {
    await pilot.goTo(18, 22, 'into the source chamber', { fight: false });
    await pilot.story();
    s = await pilot.state();
    const reactor = s.enemies.find((e) => e.type === 'boss_reactor');
    bossInfo = { e4: fired(s).includes('E4 The source chamber'), captions: pilot.captions.slice(caps0), shown: !!reactor && !s.story.hidden.includes(reactor.id), health: reactor?.health, bar: await run.text('play-boss'), music: s.audio.music };
    await shot(page, 'b10-13-the-source');
    await pilot.goTo(14, 26, 'closer to THE SOURCE', { fight: false });
    for (let round = 0; round < 6; round++) {
      const n = await pilot.state();
      const r = n.enemies.find((e) => e.type === 'boss_reactor');
      if (!r || r.health <= 0 || n.dead) break;
      const w = await arm(['rocket', 'minigun', 'rifle', 'shotgun', 'pistol']);
      run.say(`THE SOURCE round ${round + 1}: its health ${r.health}, the player's ${n.health}, weapon ${w}`);
      if (!bossInfo.bar) bossInfo.bar = await run.text('play-boss');
      await pilot.face(r.x, r.y, 3);
      await pilot.fight(40);
      const m = await pilot.state();
      const r2 = m.enemies.find((e) => e.type === 'boss_reactor');
      // Not after the player (it does not see them): shoot it anyway for a few seconds.
      if (r2 && r2.health > 0 && !m.dead && r2.health === r.health) {
        await pilot.face(r2.x, r2.y, 3);
        for (let i = 0; i < 6; i++) await pilot.trigger();
      }
    }
  });
  s = await pilot.state();
  {
    const r = s.enemies.find((e) => e.type === 'boss_reactor');
    await pilot.story();
    const msg = await run.message(3000, /reactor chamber is open/);
    // The door takes a moment to slide open (run 10#4 read it at 0.16).
    for (let t = 0; t < 20 && (door(await pilot.state(), 22, 31, F3)?.open ?? 0) < 0.9; t++) await page.waitForTimeout(250);
    s = await pilot.state();
    await shot(page, 'b10-14-source-dead');
    run.mark(
      'Event 4, the source chamber: the cutscene ("YOU WERE NEVER SUPPOSED TO FIND THIS PLACE.") shows THE SOURCE',
      bossInfo.e4 === true && JSON.stringify(bossInfo.captions).includes('NEVER SUPPOSED') && bossInfo.shown === true,
      JSON.stringify(bossInfo),
    );
    run.mark('Final boss THE SOURCE: health bar with its name, 1500 health (set in Properties)', /THE SOURCE/.test(String(bossInfo.bar)) && bossInfo.health === 1500, `bar "${bossInfo.bar}", health ${bossInfo.health}`);
    run.mark('Final boss defeated', !!r && r.health <= 0 && !s.dead, `its health ${r?.health}, the player's ${s.health}, deaths so far ${run.deaths}`);
    run.mark(
      'Event 5, THE SOURCE defeated: "THE SOURCE — SILENCED.", the message, the reactor chamber door opens',
      fired(s).includes('E5 THE SOURCE defeated') && pilot.captions.includes('THE SOURCE — SILENCED.') && (door(s, 22, 31, F3)?.open ?? 0) >= 0.9,
      `message "${msg}", door ${JSON.stringify(door(s, 22, 31, F3))}`,
    );
  }

  // ---------------------------------------------------------------- the reactor chamber, then the decision: quick save, A, F9, B, F9, C
  await pilot.goTo(20, 44, 'the health pack');
  await pilot.goTo(4, 44, 'the rockets');
  await run.survive('the reactor chamber', async () => {
    await pilot.goTo(23, 31, 'through the door into the reactor chamber');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
    await pilot.goTo(28, 30, 'across the reactor chamber');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
  });
  await pilot.goTo(33, 29, 'in front of the control platform');
  s = await pilot.state();
  run.out.beforeDecision = { health: s.health, armor: s.armor, kills: s.kills, owned: s.owned, keys: s.keys, flags: s.story.flags, fired: fired(s), objectives: await run.text('play-objectives') };
  run.say(`before the decision: ${JSON.stringify(run.out.beforeDecision)}`);
  const saved = await run.quickSave('before the final decision');
  const endings: Record<string, unknown> = {};
  for (const [label, pick] of [
    ['A', 0],
    ['B', 1],
    ['C', 2],
  ] as const) {
    const logFrom = pilot.log.length;
    const capsFrom = pilot.captions.length;
    pilot.answers = [pick];
    await pilot.goTo(36, 29, 'onto the control platform', { fight: false });
    await pilot.story();
    s = await pilot.state();
    const said = pilot.log.slice(logFrom).filter((l) => l.startsWith('dialogue') || l.startsWith('answer'));
    if (label === 'A') {
      run.out.decision = said;
      run.mark(
        'FINAL DECISION: the three choices on the control platform',
        said.some((l) => l.includes('DESTROY THE SOURCE') && l.includes('CONTAIN THE SOURCE') && l.includes('LEAVE IT ALONE')),
        said.join(' | '),
      );
      run.mark(
        'FINAL DECISION: the lines "only if SIGNAL_DISCOVERED / asked_about_signal" are left out when Mission 03 is played on its own',
        !said.some((l) => l.includes('You heard me on the floors above') || l.includes('Hale told you the truth')) && said.some((l) => l.includes('You came all this way to listen.')),
        `flags ${JSON.stringify(s.story.flags)}`,
      );
    }
    if (label === 'C') {
      const msg = await run.message(3000, /final elevator/);
      await page.waitForTimeout(1200);
      s = await pilot.state();
      run.mark('Ending C, leave it alone: the message, and the exit route opens', /final elevator/.test(msg) && (door(s, 40, 34, F3)?.open ?? 0) >= 0.9, `message "${msg}", door ${JSON.stringify(door(s, 40, 34, F3))}`);
      await pilot.goTo(40, 37, 'through the exit route', { fight: false });
      await pilot.goTo(41, 42, 'into the final elevator', { fight: false });
      await pilot.story();
      await pilot.goTo(41, 45, 'the Level Exit', { fight: false });
    }
    const end = await finish(`ending-${label}`, capsFrom);
    endings[label] = { said: said.slice(-2), flags: s.story.flags, ...end };
    const want = { A: ['OVERLOAD SEQUENCE INITIATED.', 'CONNECTION TERMINATED.'], B: ['CHAMBER SEALED.', 'FACILITY 09 — STATUS: SILENT.'], C: ['YOU ESCAPED.', 'OTHER SIGNALS DETECTED.'] }[label];
    const names = { A: 'Ending A, destroy', B: 'Ending B, contain', C: 'Ending C, leave it alone' }[label];
    run.mark(`${names}: its own cutscene (${want.join(' / ')}) and the end of the game`, want.every((c) => end.captions.includes(c)) && !!end.done, `captions ${JSON.stringify(end.captions)}; end screen "${end.done.slice(0, 100)}"`);
    run.mark(`${names}: the map's ending story AFTERMATH ("FACILITY 09") before the end screen`, end.slides.some((x) => x.includes('FACILITY 09')), `slides ${JSON.stringify(end.slides)}`);
    if (label !== 'C') {
      if (!saved) {
        run.mark(`F9 from the end screen back to the quick save (for ending ${label === 'A' ? 'B' : 'C'})`, null, 'no quick save was made');
        break;
      }
      await page.keyboard.press('F9');
      await page.waitForTimeout(1500);
      const back = await page.evaluate(() => {
        const g = window.sfm.play.state();
        return g ? { x: g.x, y: g.y, floor: g.floor, finished: g.finished, flags: g.story.flags } : null;
      });
      const shown = await page.getByTestId('play-done').isVisible().catch(() => false);
      run.mark(`F9 on the end screen loads the quick save (to try the next ending)`, !!back && !back.finished && !shown, JSON.stringify(back));
      if (!back || back.finished || shown) break;
      await pilot.lock();
    }
  }
  run.out.endings = endings;

  writeFileSync(resolve(BACKUPS, 'playtest-m03.json'), JSON.stringify({ results: run.results, out: run.out, log: pilot.log }, null, 2));
  note(`10: console errors: ${JSON.stringify(errors)}`);
  const failed = run.results.filter((r) => r.result === 'failed');
  note(`10: ${run.results.length} results, ${failed.length} failed: ${failed.map((r) => r.what).join('; ')}`);
  expect(errors).toEqual([]);
});
