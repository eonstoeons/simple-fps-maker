/**
 * THE SIGNAL BELOW, phase B, Parts 9, 10, 11 and 14 for MISSION 02: play it on its own from the editor's Play button
 * (map M02 selected) with the real controls (keys and mouse, play.ts), start to the exit and its ending, then follow the
 * end screen into MISSION 03. Opens the backup of 08c (both missions built). Read-only: sfm.play.state(),
 * sfm.getLevel(), sfm.props() to steer and check. Writes .agents/acceptance/playtest-m02.json.
 *
 * Floors (index): 0 = B2 Lower maintenance, 1 = B1 Containment, 2 = G Research labs.
 */
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BACKUPS, collectErrors, commit, importBackup, note, openGameSettings, openTab, shot } from './helpers';
import { MAPS } from './names';
import { Pilot, readGrid, type S } from './play';
import { Run, watchOpening } from './playkit';

const G = 2;
const B1 = 1;
const B2 = 0;

test('MISSION 02 played with the real controls, start to the exit, then on into MISSION 03', async ({ page }) => {
  test.setTimeout(40 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-08-m03-story.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[1] }).click();

  const lvl = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return {
      events: Object.fromEntries(l.story.events.map((e) => [e.id, e.name])),
      things: Object.fromEntries(l.floors.flatMap((f, fi) => f.things.filter((t) => t.type !== 'decoration').map((t) => [t.id, `${t.type}@${fi}:${Math.floor(t.x)},${Math.floor(t.y)}`]))),
    };
  });
  const fired = (s: S) => s.story.fired.map((id) => lvl.events[id] ?? id);
  const pilot = new Pilot(page, await readGrid(page));
  pilot.tagName = '09';
  pilot.shotPrefix = 'b09';
  const run = new Run(page, pilot, '09');
  const door = (s: S, x: number, y: number, f: number) => s.doors.find((d) => d.x === x && d.y === y && d.floor === f);
  // Alive on the player's floor (the same creature can stand on another floor too).
  const alive = (s: S, type: string) => s.enemies.filter((e) => e.type === type && e.health > 0 && Math.abs(e.z - s.z) < 5).length;

  // ---------------------------------------------------------------- start: the arrival cutscene and the radio
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  let s = await pilot.state();
  run.out.start = { x: s.x, y: s.y, floor: s.floor, owned: s.owned, weapon: s.weapon, flags: s.story.flags, darkness: await page.evaluate(() => window.sfm.play.state()?.story.darkness) };
  run.say(`game started: ${JSON.stringify(run.out.start)}`);
  {
    const o = await watchOpening(page, pilot, 'b09');
    run.out.opening = o;
    run.mark(
      'Opening: the arrival cutscene (fade in, MISSION 02 — CONTAINMENT, the place) and the radio',
      o.captions.includes('MISSION 02 — CONTAINMENT') && o.captions.includes('FACILITY 09 · RESEARCH LEVEL') && o.lines.some((l) => l.includes('Find a Level 2')),
      `captions ${JSON.stringify(o.captions)}; lines ${JSON.stringify(o.lines)}`,
    );
    run.mark(
      'Radio line "only if SIGNAL_DISCOVERED": not said when Mission 02 is played on its own (the flag is off)',
      !o.lines.some((l) => l.includes('You read that journal')),
      `flags at the start ${JSON.stringify(s.story.flags)}; lines ${o.lines.length}`,
    );
    s = await pilot.state();
    run.mark('Starts as the project says (Mission 01 set the knife only)', JSON.stringify(s.owned) === '["knife"]', `owned ${JSON.stringify(s.owned)}, in hand ${s.weapon}`);
    run.say(`objectives on screen: ${await run.text('play-objectives')}`);
    await shot(page, 'b09-01-after-opening');
  }
  await pilot.calibrate();
  if (!(await pilot.lock())) {
    await page.keyboard.press('Escape');
    await page.getByTestId('play-controls-alternative').click();
    await page.getByTestId('play-resume').click();
    pilot.fireBy = 'space';
    run.say('the pointer did not lock: Space shoots (alternative layout)');
  }

  // ---------------------------------------------------------------- G: pistol, the corridor (event 1), the security station
  await pilot.goTo(24, 28, 'the pistol by the body');
  await pilot.goTo(25, 29, 'the bullets');
  s = await pilot.state();
  run.mark('Weapon pickup: pistol (elevator arrival)', s.owned.includes('pistol'), `owned ${JSON.stringify(s.owned)}, spare ${JSON.stringify(s.reserve)}`);
  await pilot.goTo(27, 16, 'through the elevator door into the main research corridor');
  {
    const msg = await run.message(3000, /OBJECTIVE/);
    s = await pilot.state();
    await shot(page, 'b09-02-corridor');
    run.mark('Event 1, the research corridor: a sound, the music, the objective', fired(s).includes('E1 Main research corridor') && s.audio.music !== 'none', `message "${msg}", music ${s.audio.music}, sounds ${JSON.stringify(s.audio.recent.slice(-3))}`);
  }
  await run.survive('the security station', async () => {
    await pilot.goTo(17, 21, 'into the security station');
    if (pilot.threat(await pilot.state())) await pilot.fight();
    await pilot.goTo(17, 22, 'the spare SECURITY KEYCARD — LEVEL 1 (red key)');
  });
  s = await pilot.state();
  run.mark('Keycard: the red key (Level 1) is collected and shows on the HUD', s.keys.includes('red') && (await page.getByTestId('play-key-red').count()) > 0, `keys ${JSON.stringify(s.keys)}; HUD key icons ${await page.locator('[data-testid^="play-key-"]').count()}`);
  await pilot.goTo(15, 28, 'the assault rifle');
  await pilot.goTo(20, 31, 'the bullets');
  {
    const a0 = (await pilot.state()).armor;
    await pilot.goTo(14, 31, 'the helmet');
    s = await pilot.state();
    run.mark('Pickup: helmet raises armour', s.armor > a0, `armour ${a0} → ${s.armor}`);
  }
  s = await pilot.state();
  run.mark('Weapon pickup: assault rifle (security station)', s.owned.includes('rifle'), `owned ${JSON.stringify(s.owned)}`);
  await page.keyboard.press('Digit4');
  await page.waitForTimeout(700);
  {
    const a = await pilot.state();
    await pilot.turnTo(0);
    await pilot.lock();
    for (let i = 0; i < 3; i++) await pilot.trigger();
    await page.waitForTimeout(500);
    const b = await pilot.state();
    run.mark('Assault rifle: 4 selects it, shooting uses its bullets', b.weapon === 'rifle' && b.shots > a.shots && (b.ammo ?? 0) < (a.ammo ?? 0), `weapon ${b.weapon}, shots ${a.shots} → ${b.shots}, magazine ${a.ammo} → ${b.ammo}`);
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(2000);
    const c = await pilot.state();
    run.mark('Assault rifle: R reloads', (c.ammo ?? 0) > (b.ammo ?? 0), `magazine ${b.ammo} → ${c.ammo}`);
  }

  // ---------------------------------------------------------------- the research office: the director, the terminal (event 3, the revelation)
  await pilot.goTo(6, 16, 'back in the corridor, by the research office');
  await run.read(9, 21, [9, 22], "DIRECTOR'S MESSAGE", 'b09-03-director');
  {
    await pilot.use(6, 30, [6, 29], 'the research terminal');
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await run.text('doc-title') : '';
    if (open) await shot(page, 'b09-04-terminal');
    run.mark('Computer console: RESEARCH TERMINAL 4: SIGNAL ANALYSIS opens with E', open && title === 'RESEARCH TERMINAL 4: SIGNAL ANALYSIS', open ? `title "${title}"` : 'no reader opened');
    const during = await pilot.state();
    if (open) await page.getByTestId('doc-close').click();
    // The revelation: its lights (0 % / 60 % / 0 % "dark" in the editor) and its two captions.
    const lumas: string[] = [];
    const t0 = Date.now();
    let last: number | null = null;
    while (Date.now() - t0 < 6000) {
      const g = await page.evaluate(() => {
        const x = window.sfm.play.state();
        return x ? { cut: x.story.cutscene, dark: x.story.darkness } : null;
      });
      if (!g?.cut) break;
      const cap = await run.text('cutscene-caption');
      if (cap && !pilot.captions.includes(cap)) pilot.captions.push(cap);
      if (g.dark !== last) {
        last = g.dark;
        lumas.push(`${((Date.now() - t0) / 1000).toFixed(2)}s darkness ${g.dark} brightness ${(await run.brightness(`b09-04b-revelation-dark-${g.dark}`)).toFixed(1)}`);
      }
      await page.waitForTimeout(80);
    }
    await pilot.story();
    s = await pilot.state();
    run.out.revelation = { cutsceneWhileReading: during.story.cutscene, lumas, captions: pilot.captions };
    run.say(`revelation: brightness samples ${JSON.stringify(lumas)}`);
    run.mark(
      'Event 3, the research terminal: SIGNAL_DISCOVERED set, the revelation cutscene ("THE SIGNAL IS NOT COMING FROM THE FACILITY." / "THE FACILITY IS TRANSMITTING IT.")',
      s.story.flags.includes('signal_discovered') && pilot.captions.includes('THE SIGNAL IS NOT COMING FROM THE FACILITY.') && pilot.captions.includes('THE FACILITY IS TRANSMITTING IT.'),
      `flags ${JSON.stringify(s.story.flags)}, captions ${JSON.stringify(pilot.captions)}`,
    );
    const objs = await run.text('play-objectives');
    run.say(`objectives on screen after the terminal: ${objs}`);
    run.out.objectiveAfterFlag = objs;
  }

  // ---------------------------------------------------------------- Lab A (journal, shotgun), Lab B (event 2), medical, specimen storage
  await run.survive('Lab A', async () => {
    await pilot.goTo(6, 16, 'the corridor');
    await pilot.goTo(6, 10, 'into Lab A');
    if (pilot.threat(await pilot.state())) await pilot.fight();
  });
  s = await pilot.state();
  run.mark('Combat: the zombie scientist in Lab A (a library creature)', alive(s, 'undead_scientist') === 0 && !s.dead, `left ${alive(s, 'undead_scientist')}, health ${s.health}, kills ${s.kills}`);
  await run.read(9, 3, [9, 4], 'RESEARCH JOURNAL', 'b09-05-journal');
  {
    const msg = await run.message(2000, /torn out/);
    s = await pilot.state();
    run.mark('Event 3b, the journal: read_research_journal set, its message', s.story.flags.includes('read_research_journal') && /torn out/.test(msg), `flags ${JSON.stringify(s.story.flags)}, message "${msg}"`);
  }
  await pilot.goTo(3, 9, 'the shotgun');
  s = await pilot.state();
  run.mark('Weapon pickup: shotgun (Lab A)', s.owned.includes('shotgun'), `owned ${JSON.stringify(s.owned)}`);
  await run.survive('Lab B', async () => {
    await pilot.goTo(14, 6, 'through the side door into Lab B');
    await pilot.story();
    if (pilot.threat(await pilot.state())) await pilot.fight();
    await pilot.goTo(18, 6, 'across Lab B');
    if (pilot.threat(await pilot.state())) await pilot.fight();
  });
  s = await pilot.state();
  {
    const spider = Object.entries(lvl.things).find(([, v]) => v === 'enemy_bug_spiderling@2:17,5')?.[0];
    run.mark(
      'Event 2, Lab B: the breach cutscene (camera, sound, caption) and the hidden spider let out',
      fired(s).includes('E2 Lab B') && pilot.captions.includes('SPECIMEN TANK 3 — BREACHED') && !!spider && !s.story.hidden.includes(spider),
      `captions ${JSON.stringify(pilot.captions)}, still hidden ${JSON.stringify(s.story.hidden.map((id) => lvl.things[id] ?? id))}`,
    );
    run.mark('Combat: the spider and the zombie in Lab B', alive(s, 'bug_spiderling') === 0 && alive(s, 'zombie') === 0 && !s.dead, `spiders left ${alive(s, 'bug_spiderling')}, health ${s.health}, kills ${s.kills}`);
  }
  await pilot.goTo(18, 13, 'back to the corridor');
  await pilot.goTo(29, 10, 'into the medical examination room');
  await run.read(26, 3, [26, 4], 'PATIENT EXAMINATION REPORT', 'b09-06-patient');
  await pilot.goTo(32, 9, 'the health pack');
  await run.survive('specimen storage', async () => {
    await pilot.goTo(29, 13, 'the corridor');
    await pilot.goTo(37, 10, 'into specimen storage');
    if (pilot.threat(await pilot.state())) await pilot.fight();
    await pilot.goTo(45, 9, 'the shells');
  });
  s = await pilot.state();
  run.mark('Combat: the zombie patient in specimen storage', alive(s, 'undead_patient') === 0 && !s.dead, `left ${alive(s, 'undead_patient')}, health ${s.health}`);

  // ---------------------------------------------------------------- the maintenance corridor ambush (event 4), the stairs down
  await pilot.goTo(6, 20, 'through the research office');
  await pilot.goTo(6, 36, 'into the maintenance corridor');
  await run.quickSave('before the maintenance corridor');
  let ambush: Record<string, unknown> = {};
  await run.survive('the maintenance ambush', async () => {
    await pilot.goTo(28, 37, 'along the maintenance corridor (the ambush)');
    s = await pilot.state();
    ambush = { fired: fired(s).includes('E4 Maintenance ambush'), shown: ['enemy_zombie@2:30,37', 'enemy_undead_runner@2:33,36', 'enemy_zombie@2:36,38'].filter((v) => !s.story.hidden.some((id) => lvl.things[id] === v)), sounds: s.audio.recent.slice(-3) };
    await shot(page, 'b09-07-ambush');
    await pilot.fight(60);
  });
  s = await pilot.state();
  run.mark('Event 4, the scripted ambush: three hidden undead appear in the maintenance corridor', ambush.fired === true && (ambush.shown as string[]).length === 3, JSON.stringify(ambush));
  run.mark('Combat: the ambush is fought off', alive(s, 'undead_runner') === 0 && !s.dead, `health ${s.health}, armour ${s.armor}, kills ${s.kills}, deaths so far ${run.deaths}`);
  await pilot.goTo(41, 37, 'through the door into the stairwell');
  await pilot.goTo(41, 45, 'down the stairwell, beside the stair opening');
  await pilot.goTo(43, 45, 'below the top step');
  {
    const a = await pilot.state();
    await pilot.follow(
      [
        [44, 44.4],
        [44, 43.5],
        [44, 42.0],
        [44, 40.5],
        [44, 39.0],
        [44, 36.5],
      ],
      G,
      { fight: false },
    );
    const b = await pilot.state();
    await shot(page, 'b09-08-stairs-down');
    run.out.stairsG = { from: { floor: a.floor, z: a.z }, to: { floor: b.floor, z: b.z, x: b.x, y: b.y } };
    run.mark('Stairs: walked down from the research labs (G) to Containment (B1)', a.floor === G && b.floor === B1, `floor ${a.floor} (z ${a.z.toFixed(1)}) → ${b.floor} (z ${b.z.toFixed(1)}) at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- B1: the containment alarm (event 5), the red door, the blue door without its card
  await run.quickSave('at the foot of the stairs (B1)');
  let alarm: Record<string, unknown> = {};
  await run.survive('the containment alarm', async () => {
    await pilot.goTo(44, 22, 'through decontamination into the containment corridor');
    await page.waitForTimeout(600);
    s = await pilot.state();
    alarm = { fired: fired(s).includes('E5 Containment alarm'), decon: door(s, 44, 24, B1)?.open, music: s.audio.music, message: await run.message(1500, /ALARM/), skitters: s.enemies.filter((e) => e.type === 'skitter').length };
    await shot(page, 'b09-09-alarm');
    await pilot.fight(45);
  });
  run.mark('Event 5, containment: the decontamination door shuts behind, alarm music and message, skitters out of the chambers', alarm.fired === true && (alarm.decon as number) < 0.5 && /ALARM/.test(String(alarm.message)), JSON.stringify(alarm));
  s = await pilot.state();
  run.mark('Combat: the skitters', alive(s, 'skitter') === 0 && !s.dead, `left ${alive(s, 'skitter')}, health ${s.health}`);
  await pilot.goTo(34, 23, 'in front of the SECURITY CHECKPOINT door (red)');
  {
    const opened = await pilot.open(34, 24);
    await shot(page, 'b09-10-red-door');
    run.mark('Keycard: the Level 1 card (red) opens the security checkpoint (right card)', opened, `message "${await run.text('play-message')}", keys ${JSON.stringify((await pilot.state()).keys)}`);
  }
  await pilot.goTo(31, 30, 'the armour in the checkpoint');
  await pilot.goTo(37, 27, 'the shells');
  await pilot.goTo(37, 33, 'the bullets');
  await pilot.goTo(34, 35, 'in front of the LEVEL 2 ACCESS REQUIRED door (blue)');
  {
    await pilot.face(34.5, 36.5);
    await page.keyboard.press('KeyE');
    const msg = await run.message(1500);
    await page.waitForTimeout(700);
    s = await pilot.state();
    await shot(page, 'b09-11-blue-door-denied');
    run.mark('Keycard: the Level 1 card does NOT open the Level 2 door (wrong card)', (door(s, 34, 36, B1)?.open ?? 0) < 0.1, `door open ${door(s, 34, 36, B1)?.open}, message "${msg}", keys ${JSON.stringify(s.keys)}`);
  }

  // ---------------------------------------------------------------- the specimen chambers, the researcher, the audio log, the control room (blue card, breach report)
  await run.survive('the specimen chambers', async () => {
    await pilot.goTo(34, 23, 'back to the corridor');
    await pilot.goTo(35, 16, 'into the specimen chambers');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
    await pilot.goTo(32, 10, 'among the tanks');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
  });
  s = await pilot.state();
  run.mark('Combat: the failed experiment and the zombie in the specimen chambers', alive(s, 'mutant_experiment') === 0 && !s.dead, `experiments left ${alive(s, 'mutant_experiment')}, health ${s.health}`);
  await pilot.goTo(35, 19, 'out of the chambers');
  await pilot.goTo(18, 16, 'into the observation room');
  {
    const said = await run.talk('ppl_researcher', [3]);
    run.out.talk1 = said;
    const choices = said.find((l) => l.includes('choices')) ?? '';
    run.mark(
      '"What they say": the researcher, "You shouldn\'t have come down here.", and four answers (the 4th only because the journal was read)',
      said.some((l) => l.includes("You shouldn't have come down here.")) && choices.includes('I read your research journal.') && choices.includes('What is the signal?'),
      said.join(' | '),
    );
    run.mark('The conditional answer: "I read your research journal." gets its own reply', said.some((l) => l.includes('learned our names')), said.slice(-2).join(' | '));
  }
  {
    const h0 = (await pilot.state()).health;
    const p0 = (await pilot.state()).pickups;
    const said = await run.talk('ppl_researcher', [0]);
    await page.waitForTimeout(800);
    s = await pilot.state();
    run.out.talk2 = said;
    run.mark('Answer A, "What happened?": its reply, and the health pack it gives', said.some((l) => l.includes('woke up all at once')), `${said.slice(-2).join(' | ')}; health ${h0} → ${s.health}, pickups taken ${p0} → ${s.pickups}`);
  }
  {
    const said = await run.talk('ppl_researcher', [2]);
    s = await pilot.state();
    run.out.talk3 = said;
    run.mark('Answer C, "What is the signal?": its reply, and it sets asked_about_signal (used by Mission 03)', said.some((l) => l.includes("It isn't coming from outside")) && s.story.flags.includes('asked_about_signal'), `${said.slice(-2).join(' | ')}; flags ${JSON.stringify(s.story.flags)}`);
  }
  await run.read(21, 15, [21, 14], 'AUDIO TRANSMISSION', 'b09-12-audio');
  await pilot.goTo(10, 9, 'through the side door into the control room');
  await run.read(0, 9, [1, 9], 'CONTAINMENT BREACH REPORT', 'b09-13-breach');
  await pilot.goTo(6, 4, 'the RESEARCH KEYCARD — LEVEL 2 (blue key)');
  s = await pilot.state();
  run.mark('Keycard: the blue key (Level 2) is collected and shows', s.keys.includes('blue') && (await page.getByTestId('play-key-blue').count()) > 0, `keys ${JSON.stringify(s.keys)}`);

  // ---------------------------------------------------------------- the generator room: the fire demon, the switch (event 6: power, light, a door on B2)
  await pilot.goTo(6, 20, 'the corridor');
  await run.quickSave('before the generator room');
  await run.survive('the generator room', async () => {
    await pilot.goTo(20, 26, 'into the generator room');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
    await pilot.goTo(16, 32, 'the fire demon');
    if (pilot.threat(await pilot.state())) await pilot.fight(60);
  });
  s = await pilot.state();
  run.mark('Combat: the fire demon guarding the generator room (the stronger encounter)', alive(s, 'demon') === 0 && !s.dead, `left ${alive(s, 'demon')}, health ${s.health}, armour ${s.armor}`);
  {
    // The switch hangs on the west wall of cell 13,30: stand in that cell (E reaches 1.4 cells) and face the wall.
    await pilot.goTo(13, 30, 'in front of the generator switch');
    await pilot.face(12.5, 30.5, 3);
    const dark0 = await page.evaluate(() => window.sfm.play.state()?.story.darkness ?? null);
    const before = await run.brightness('b09-14-switch-before');
    await page.keyboard.press('KeyE');
    // Every message shown in the next 4 seconds, in order.
    const shown: string[] = [];
    for (let t0 = Date.now(); Date.now() - t0 < 4000; ) {
      const m = await run.text('play-message');
      if (m && shown.at(-1) !== m) shown.push(m);
      await page.waitForTimeout(50);
    }
    const msg = shown.find((m) => /POWER/.test(m)) ?? '';
    const after = await run.brightness('b09-15-switch-after');
    const dark1 = await page.evaluate(() => window.sfm.play.state()?.story.darkness ?? null);
    s = await pilot.state();
    run.out.generator = { before, after, darknessSetting: [dark0, dark1], messagesShown: shown, door: door(s, 20, 18, B2), sounds: s.audio.recent.slice(-3) };
    run.mark('Event 6, the generator: the lever, and the elevator control door on B2 opens', fired(s).includes('E6 Generator restores power') && (door(s, 20, 18, B2)?.open ?? 0) >= 0.9, JSON.stringify(run.out.generator));
    run.mark('Event 6: its message "POWER RESTORED. ELEVATOR CONTROL ONLINE ON LEVEL B2." is shown', /POWER RESTORED/.test(msg), `messages shown after E: ${JSON.stringify(shown)}`);
    run.say(`"Change the darkness" to "15% dark": the game's darkness value ${dark0} → ${dark1}; brightness of the same view ${before.toFixed(1)} → ${after.toFixed(1)}`);
    run.mark(
      '"Change the darkness" does what the editor says: from "0% dark" (the last step of the revelation) to "15% dark" the room should get darker',
      dark0 === dark1 ? null : after < before - 3,
      `the game's darkness value ${dark0} → ${dark1}; mean brightness of the same view ${before.toFixed(1)} → ${after.toFixed(1)} (screenshots b09-14 / b09-15)`,
    );
  }

  // ---------------------------------------------------------------- the blue door, the stairs down to B2
  await pilot.goTo(34, 23, 'back to the security checkpoint');
  await pilot.goTo(34, 35, 'the Level 2 door again');
  {
    const opened = await pilot.open(34, 36);
    await shot(page, 'b09-16-blue-door-open');
    run.mark('Keycard: the Level 2 card (blue) opens the LEVEL 2 ACCESS REQUIRED door (right card)', opened, `message "${await run.text('play-message')}", keys ${JSON.stringify((await pilot.state()).keys)}`);
  }
  await pilot.goTo(38, 45, 'the health vial in the restricted stairwell');
  await pilot.goTo(33, 46, 'below the top step');
  {
    const a = await pilot.state();
    await pilot.follow(
      [
        [34, 45.4],
        [34, 44.5],
        [34, 43.0],
        [34, 41.5],
        [34, 40.0],
        [34, 37.5],
      ],
      B1,
      { fight: false },
    );
    const b = await pilot.state();
    await shot(page, 'b09-17-stairs-b2');
    run.mark('Stairs: walked down from Containment (B1) to Lower maintenance (B2)', a.floor === B1 && b.floor === B2, `floor ${a.floor} (z ${a.z.toFixed(1)}) → ${b.floor} (z ${b.z.toFixed(1)}) at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- B2: the tunnel, storage, the mini-boss (events 7 and 8)
  await run.survive('the service tunnel', async () => {
    await pilot.goTo(24, 31, 'through the electrical room door into the service tunnel');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
    await pilot.goTo(7, 36, 'into storage');
    if (pilot.threat(await pilot.state())) await pilot.fight(40);
  });
  for (const [x, y, what] of [
    [4, 40, 'shells'],
    [10, 40, 'bullets'],
    [7, 44, 'the health pack'],
    [11, 44, 'the battery'],
  ] as const)
    await pilot.goTo(x, y, what);
  s = await pilot.state();
  run.mark('Combat: the zombie worker and the spider in the tunnel', alive(s, 'undead_worker') === 0 && !s.dead, `workers left ${alive(s, 'undead_worker')}, health ${s.health}`);
  await pilot.goTo(10, 30, 'in front of the generator chamber');
  {
    const own = (await pilot.state()).owned;
    await page.keyboard.press(own.includes('rifle') ? 'Digit4' : own.includes('shotgun') ? 'Digit3' : 'Digit2');
    await page.waitForTimeout(600);
  }
  await run.quickSave('before SPECIMEN 09-B');
  let bossInfo: Record<string, unknown> = {};
  await run.survive('SPECIMEN 09-B', async () => {
    await pilot.goTo(10, 26, 'into the generator chamber (not shooting yet: first its health bar)', { fight: false });
    let bossBar = '';
    for (let t = 0; t < 30 && !bossBar; t++) {
      bossBar = await run.text('play-boss');
      if (!bossBar) await page.waitForTimeout(100);
    }
    s = await pilot.state();
    const b0 = s.enemies.find((e) => e.type === 'mutant_brute');
    bossInfo = { e7: fired(s).includes('E7 Generator chamber'), message: await run.message(1500, /SPECIMEN/), bar: bossBar, health: b0?.health };
    await shot(page, 'b09-18-boss');
    await pilot.fight(120);
  });
  s = await pilot.state();
  {
    const brute = s.enemies.find((e) => e.type === 'mutant_brute');
    const msg = await run.message(3000, /TERMINATED/);
    // The door takes a moment to slide open (run 09#4 read it at 0.11).
    for (let t = 0; t < 20 && (door(await pilot.state(), 40, 20, B2)?.open ?? 0) < 0.9; t++) await page.waitForTimeout(250);
    s = await pilot.state();
    await shot(page, 'b09-19-boss-dead');
    run.mark('Mini-boss SPECIMEN 09-B: health bar with its name, 600 health (set in Properties), it fights back', /SPECIMEN 09-B/.test(String(bossInfo.bar)) && bossInfo.health === 600, JSON.stringify(bossInfo));
    run.mark('Mini-boss defeated', !!brute && brute.health <= 0 && !s.dead, `brute health ${brute?.health}, player health ${s.health}, deaths so far ${run.deaths}`);
    run.mark('Event 8, the mini-boss defeated: message, and the deepest elevator door opens', fired(s).includes('E8 Specimen 09-B defeated') && (door(s, 40, 20, B2)?.open ?? 0) >= 0.9, `message "${msg}", door ${JSON.stringify(door(s, 40, 20, B2))}`);
    run.mark('Event 7, the generator chamber: alarm music and "CONTAINMENT FAILED"', bossInfo.e7 === true, `message "${bossInfo.message}", music ${s.audio.music}`);
  }

  // ---------------------------------------------------------------- elevator control (opened by the generator), the deepest elevator, the exit and the ending
  await pilot.goTo(19, 18, 'to the elevator control door (opened from B1 by the generator)');
  await pilot.goTo(24, 12, 'the medkit in elevator control');
  await pilot.goTo(28, 25, 'the bullets');
  await pilot.goTo(33, 24, 'into the restricted access corridor');
  await pilot.goTo(40, 18, 'into the deepest elevator');
  s = await pilot.state();
  run.out.beforeExit = { health: s.health, armor: s.armor, kills: s.kills, owned: s.owned, keys: s.keys, flags: s.story.flags, fired: fired(s), objectives: await run.text('play-objectives') };
  run.say(`before the exit: ${JSON.stringify(run.out.beforeExit)}`);
  await pilot.goTo(40, 12, 'the Level Exit', { fight: false });
  {
    const end = await run.endScreen(90_000);
    run.out.ending = end;
    await shot(page, 'b09-20-end-screen');
    run.mark(
      'Event 9 at the exit: MISSION 02 COMPLETE, the ending cutscene (lights, the radio "…don\'t let it hear you.", fade, caption)',
      end.messages.some((m) => m.includes('MISSION 02 COMPLETE')) && end.captions.includes('MISSION 02 COMPLETE') && pilot.log.some((l) => l.includes("don't let it hear you")),
      `captions ${JSON.stringify(end.captions)}; done "${end.done}"`,
    );
    run.mark(
      'End screen after the ending: offers MISSION 03 (or the "Go to episode" step moves straight on)',
      end.done ? /MISSION 03|M03/.test(end.next) && !end.problem : null,
      end.done ? `end screen "${end.done.slice(0, 120)}", next "${end.next}", problem "${end.problem}"` : 'no end screen: see the transition results',
    );
  }
  // On into Mission 03 the way a player would: the end screen's buttons (if any), the story in between, the new map.
  {
    const seen: string[] = [];
    const t0 = Date.now();
    const clicked = new Set<string>();
    while (Date.now() - t0 < 90_000) {
      for (const id of ['play-done', 'episode-done', 'story-slide-title', 'episode-card-title', 'cutscene-caption']) {
        const t = await run.text(id);
        if (t && !seen.includes(`${id}: ${t.slice(0, 160)}`)) {
          seen.push(`${id}: ${t.slice(0, 160)}`);
          await shot(page, `b09-21-after-${seen.length}`);
        }
      }
      for (const id of ['play-next', 'episode-done-go', 'episode-card-go']) {
        const b = page.getByTestId(id);
        if ((await b.isVisible().catch(() => false)) && (await b.isEnabled().catch(() => false)) && !clicked.has(`${id}:${seen.length}`)) {
          clicked.add(`${id}:${seen.length}`);
          seen.push(`clicked ${id}`);
          await b.click().catch(() => {});
          break;
        }
      }
      const st = await page.evaluate(() => {
        const g = window.sfm.play.state();
        return g ? { floorName: g.floorName, x: g.x, y: g.y, frames: g.frames, owned: g.owned, flags: g.story.flags, cutscene: g.story.cutscene, health: g.health } : null;
      });
      if (st && st.floorName === 'Lower access') {
        seen.push(`playing MISSION 03 (floor "${st.floorName}") at ${st.x.toFixed(1)},${st.y.toFixed(1)}, health ${st.health}, owned ${JSON.stringify(st.owned)}, flags ${JSON.stringify(st.flags)}, cutscene ${st.cutscene}`);
        run.out.m03Start = st;
        break;
      }
      await page.waitForTimeout(250);
    }
    run.out.toMission03 = seen;
    run.say(`after the exit: ${JSON.stringify(seen)}`);
    await shot(page, 'b09-22-mission-03');
    const m03 = run.out.m03Start as { owned: string[]; flags: string[] } | undefined;
    run.mark('Transition: THE DESCENT (the story in between) shows after the ending', seen.some((x) => /THE DESCENT|story-slide-title/.test(x)), seen.join(' | '));
    run.mark('Transition: MISSION 03 starts after Mission 02 (the "Go to episode" step / the campaign)', !!m03, seen.join(' | '));
    run.mark('Carried into MISSION 03: the weapons and the story flags (signal_discovered, asked_about_signal)', !!m03 && m03.owned.length > 1 && m03.flags.includes('signal_discovered') && m03.flags.includes('asked_about_signal'), m03 ? `owned ${JSON.stringify(m03.owned)}, flags ${JSON.stringify(m03.flags)}` : 'Mission 03 did not start');
  }

  writeFileSync(resolve(BACKUPS, 'playtest-m02.json'), JSON.stringify({ results: run.results, out: run.out, log: pilot.log }, null, 2));
  note(`09: console errors: ${JSON.stringify(errors)}`);
  const failed = run.results.filter((r) => r.result === 'failed');
  note(`09: ${run.results.length} results, ${failed.length} failed: ${failed.map((r) => r.what).join('; ')}`);
  expect(errors).toEqual([]);
});

/**
 * Part 6 asks for an objective on the flag "SIGNAL_DISCOVERED". Typed like that in Game settings → HUD and played
 * straight away (no save and reopen in between), does reading the terminal complete it?
 */
test('MISSION 02: the "SIGNAL_DISCOVERED" objective, typed in capitals and played at once', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-08-m03-story.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[1] }).click();
  await openGameSettings(page, 'HUD');
  const shown0 = await page.getByTestId('gs-objective-flag-0').inputValue();
  await commit(page, 'gs-objective-flag-0', 'SIGNAL_DISCOVERED');
  const stored = await page.evaluate(() => window.sfm.getLevel()!.story.objectives![0].flag);
  note(`09b: objective 1's flag box showed "${shown0}" after opening the backup; typed "SIGNAL_DISCOVERED"; stored (read-only) as "${stored}"`);
  await shot(page.getByTestId('game-settings'), 'b09b-01-objective-flag');
  await page.getByTestId('game-settings-done').click();
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const pilot = new Pilot(page, await readGrid(page));
  pilot.tagName = '09b';
  pilot.shotPrefix = 'b09b';
  await watchOpening(page, pilot, 'b09b');
  await pilot.calibrate();
  await pilot.lock();
  const objText = async () => ((await page.getByTestId('play-objectives').count()) ? (await page.getByTestId('play-objectives').innerText()).replace(/\s+/g, ' ').trim() : '');
  const before = await objText();
  await pilot.goTo(27, 16, 'into the main research corridor');
  await pilot.goTo(6, 16, 'to the research office door');
  await pilot.use(6, 30, [6, 29], 'the research terminal');
  if (await page.getByTestId('doc-reader').isVisible().catch(() => false)) await page.getByTestId('doc-close').click();
  await page.waitForTimeout(400);
  await pilot.story();
  await page.waitForTimeout(1500);
  const s = await pilot.state();
  const after = await objText();
  await shot(page, 'b09b-02-after-terminal');
  const ok = s.story.flags.includes('signal_discovered') && !/Find out where the signal comes from/.test(after);
  note(`09b: RESULT Objective on the flag "SIGNAL_DISCOVERED" completes when the flag is set (typed in capitals, played at once): ${ok ? 'PASSED' : 'FAILED'} (flags ${JSON.stringify(s.story.flags)}; objectives before "${before}", after "${after}")`);
  writeFileSync(resolve(BACKUPS, 'playtest-m02-flag.json'), JSON.stringify({ shown0, stored, flags: s.story.flags, before, after, ok }, null, 2));
  expect(errors).toEqual([]);
});
