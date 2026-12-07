/**
 * THE SIGNAL BELOW, Part 14 / Part 10: play MISSION 01 from the start to the ending with the real player controls
 * (keys and mouse, see play.ts), from the editor's Play button. Opens the backup of 04. Read-only: sfm.play.state(),
 * sfm.getLevel() and sfm.props() to steer and to check what happened. Writes .agents/acceptance/playtest-m01.json.
 * Ends by leaving the game, saving and backing up: .agents/acceptance/signal-below-05-m01-played.sfm.
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BACKUPS, backup, collectErrors, importBackup, note, openTab, save, shot } from './helpers';
import { MAPS } from './names';
import { Pilot, readGrid, type S } from './play';

const out: Record<string, unknown> = {};
const results: { what: string; result: 'passed' | 'failed' | 'blocked' | 'not tested'; detail: string }[] = [];
function mark(what: string, ok: boolean | null, detail: string) {
  const result = ok === null ? 'not tested' : ok ? 'passed' : 'failed';
  results.push({ what, result, detail });
  note(`05: RESULT ${what}: ${result.toUpperCase()} (${detail})`);
}

async function text(page: Page, id: string): Promise<string> {
  const el = page.getByTestId(id);
  // Short: a caption or message can vanish between count() and the read.
  return (await el.count()) ? (await el.first().innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
}

/** Wait for a message at the top of the screen and return it (or ''). */
async function message(page: Page, ms = 4000): Promise<string> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const t = await text(page, 'play-message');
    if (t) return t;
    await page.waitForTimeout(100);
  }
  return '';
}

/** Quick save: F5 first (the documented key); when F5 shows no "Game saved", the pause menu's Quick save button. */
let f5Marked = false;
async function quickSave(page: Page, pilot: Pilot, why: string): Promise<boolean> {
  await page.keyboard.press('F5');
  const m = await message(page, 1200);
  const byKey = /saved/i.test(m);
  if (!f5Marked) {
    f5Marked = true;
    mark('Quick save with F5', byKey, `message after F5: "${m}"`);
  }
  if (byKey) {
    note(`05: quick save (F5) ${why}: "${m}"`);
    return true;
  }
  await page.keyboard.press('Escape');
  if (!(await page.getByTestId('play-menu').isVisible().catch(() => false))) {
    await page.waitForTimeout(300);
    if (!(await page.getByTestId('play-menu').isVisible().catch(() => false))) await page.keyboard.press('Escape');
  }
  await page.getByTestId('play-quicksave').click();
  await page.waitForTimeout(300);
  const ok = await page.getByTestId('play-quickload').isEnabled();
  note(`05: quick save ${why} through the pause menu's Quick save button: ${ok ? 'saved (its Load button is enabled)' : 'NOT saved'}; message "${await text(page, 'play-message')}"`);
  await page.getByTestId('play-resume').click();
  await page.waitForTimeout(300);
  await pilot.lock();
  return ok;
}

test('part 14: play MISSION 01 with the real controls, start to ending', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-04-m01-story.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();

  // Read-only: names of the events and things, to report by name.
  const lvl = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return {
      events: Object.fromEntries(l.story.events.map((e) => [e.id, e.name])),
      cutscenes: Object.fromEntries(l.story.cutscenes.map((c) => [c.id, c.name])),
      things: Object.fromEntries(l.floors.flatMap((f, fi) => f.things.filter((t) => t.type !== 'decoration').map((t) => [t.id, `${t.type}@${fi}:${Math.floor(t.x)},${Math.floor(t.y)}`]))),
    };
  });
  const fired = (s: S) => s.story.fired.map((id) => lvl.events[id] ?? id);
  const grid = await readGrid(page);
  const pilot = new Pilot(page, grid);

  // ---------------------------------------------------------------- start and the opening cutscene
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()?.frames ?? 0)), { timeout: 30_000 }).toBeGreaterThan(2);
  let s = await pilot.state();
  out.start = { x: s.x, y: s.y, floor: s.floor, weapon: s.weapon, owned: s.owned, health: s.health, cutscene: s.story.cutscene && lvl.cutscenes[s.story.cutscene] };
  note(`05: game started: ${JSON.stringify(out.start)}`);
  {
    const captions: string[] = [];
    const lines: string[] = [];
    let shotFade = false;
    const t0 = Date.now();
    for (;;) {
      s = await pilot.state();
      if (!s.story.cutscene && !s.story.dialogue && Date.now() - t0 > 1500) break;
      if (Date.now() - t0 > 90_000) break;
      if (!shotFade && Date.now() - t0 > 2600) {
        shotFade = true;
        await shot(page, 'p14-01-opening-camera');
      }
      const cap = await text(page, 'cutscene-caption');
      if (cap && !captions.includes(cap)) {
        captions.push(cap);
        await page.waitForTimeout(400);
        await shot(page, `p14-02-caption-${captions.length}`);
      }
      const d = s.story.dialogue;
      if (d) {
        const l = `${d.speaker?.name ?? 'narrator'}: ${d.line.text}`;
        if (!lines.includes(l)) {
          lines.push(l);
          await page.waitForTimeout(800);
          await shot(page, `p14-03-transmission-${lines.length}`);
        }
        if (d.holds) {
          await page.keyboard.press('Space');
          await page.waitForTimeout(150);
          const n = await pilot.state();
          if (n.story.dialogue?.n === d.n) await page.keyboard.press('Space');
        }
      }
      await page.waitForTimeout(200);
    }
    s = await pilot.state();
    out.opening = { captions, lines, seconds: (Date.now() - t0) / 1000, after: { x: s.x, y: s.y, yaw: s.yaw } };
    note(`05: opening: ${JSON.stringify(out.opening)}`);
    mark(
      'Opening cutscene (fade in, facility name, transmission with subtitles, mission title, fade into play)',
      captions.includes('RESEARCH FACILITY 09') && captions.includes('MISSION 01 — THE ARRIVAL') && lines.length === 3,
      `captions ${JSON.stringify(captions)}; ${lines.length} transmission lines`,
    );
    await shot(page, 'p14-04-after-opening');
    mark('Starts with the knife only', JSON.stringify(s.owned) === '["knife"]' && s.weapon === 'knife', `owned ${JSON.stringify(s.owned)}, in hand ${s.weapon}`);
    const obj = await text(page, 'play-objectives');
    note(`05: objectives on screen: ${obj}`);
  }

  // ---------------------------------------------------------------- controls
  await pilot.calibrate();
  {
    const locked = await pilot.lock();
    const a = await pilot.state();
    if (locked) {
      await page.mouse.move(800 + 120, 470, { steps: 6 });
      await page.waitForTimeout(200);
    }
    const b = await pilot.state();
    out.mouse = { locked, yawBefore: a.yaw, yawAfter: b.yaw };
    mark('Mouse look (pointer locked by a click on the view, then the mouse moved)', locked ? Math.abs(b.yaw - a.yaw) > 1 : null, locked ? `yaw ${a.yaw.toFixed(1)} → ${b.yaw.toFixed(1)}` : 'the browser did not lock the pointer: mouse look and click-to-shoot cannot be tested here');
    if (!locked) {
      // Shooting without the mouse: the alternative layout (Space shoots), chosen in the pause menu like a player would.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('play-menu')).toBeVisible();
      await page.getByTestId('play-controls-alternative').click();
      await shot(page, 'p14-05-controls-alternative');
      await page.getByTestId('play-resume').click();
      pilot.fireBy = 'space';
    }
    await pilot.turnTo(270, 4);
  }

  // ---------------------------------------------------------------- entrance and reception (event 1, the radio)
  pilot.answers = [0];
  await pilot.goTo(19, 39, 'the main entrance');
  await pilot.goTo(19, 36, 'into reception');
  {
    const msg = await message(page, 3000);
    s = await pilot.state();
    await shot(page, 'p14-06-reception');
    await pilot.story();
    s = await pilot.state();
    out.e1 = { message: msg, fired: fired(s), music: s.audio.music, flags: s.story.flags };
    mark(
      'Event 1, entering reception: ambient music, objective message, the radio',
      fired(s).includes('E1 Entering reception') && s.audio.music !== 'none',
      `message "${msg}", music ${s.audio.music}, fired ${JSON.stringify(fired(s))}`,
    );
    const said = pilot.log.filter((l) => l.startsWith('dialogue "Radio check-in"') || l.startsWith('answer'));
    mark(
      'Radio dialogue at reception: answer A, the reply, and the no-keycard line',
      said.some((l) => l.includes("Good. Find the security office")) && said.some((l) => l.includes('Find the SECURITY KEYCARD')),
      said.join(' | '),
    );
  }
  // The receptionist's note, by the desk.
  await pilot.use(13, 23, [12, 23], 'the receptionist note');
  {
    const reader = page.getByTestId('doc-reader');
    const open = await reader.isVisible().catch(() => false);
    const title = open ? await text(page, 'doc-title') : '';
    if (open) await shot(page, 'p14-07-receptionist-note');
    mark('Document: RECEPTIONIST NOTE opens with E', open && title === 'RECEPTIONIST NOTE', open ? `title "${title}"` : 'no reader opened');
    if (open) await page.getByTestId('doc-close').click();
    await page.waitForTimeout(300);
  }
  if (pilot.threat(await pilot.state())) await pilot.fight();

  // ---------------------------------------------------------------- security checkpoint and office: helmet, pistol, the incident report
  s = await pilot.state();
  const armor0 = s.armor;
  await pilot.goTo(4, 24, 'the helmet in the checkpoint');
  s = await pilot.state();
  mark('Pickup: helmet raises armour', s.armor > armor0, `armour ${armor0} → ${s.armor}`);
  await pilot.goTo(4, 9, 'into the security office');
  const bullets0 = (await pilot.state()).reserve;
  await pilot.goTo(4, 6, 'the pistol');
  s = await pilot.state();
  mark('Weapon pickup: pistol', s.owned.includes('pistol'), `owned ${JSON.stringify(s.owned)}, in hand ${s.weapon}`);
  await pilot.goTo(6, 7, 'the bullets');
  s = await pilot.state();
  out.bullets = { before: bullets0, after: s.reserve };
  await pilot.use(0, 7, [1, 7], 'the security computer');
  {
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await text(page, 'doc-title') : '';
    if (open) await shot(page, 'p14-08-incident-report');
    mark('Wall computer: SECURITY INCIDENT REPORT opens with E', open && title === 'SECURITY INCIDENT REPORT', open ? `title "${title}"` : 'no reader opened');
    if (open) await page.getByTestId('doc-close').click();
    await page.waitForTimeout(300);
  }
  // The pistol: 2, shoot, reload.
  await page.keyboard.press('Digit2');
  await page.waitForTimeout(700);
  s = await pilot.state();
  const shots0 = s.shots;
  const ammo0 = s.ammo;
  await pilot.turnTo(0);
  await pilot.lock();
  for (let i = 0; i < 3; i++) {
    await pilot.trigger();
    await page.waitForTimeout(350);
  }
  s = await pilot.state();
  mark('Pistol: 2 selects it, shooting uses its ammo', s.weapon === 'pistol' && s.shots > shots0 && (s.ammo ?? 0) < (ammo0 ?? 0), `weapon ${s.weapon}, shots ${shots0} → ${s.shots}, magazine ${ammo0} → ${s.ammo}`);
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(1600);
  const s2 = await pilot.state();
  mark('Pistol: R reloads from the spare bullets', (s2.ammo ?? 0) > (s.ammo ?? 0), `magazine ${s.ammo} → ${s2.ammo}, spare ${JSON.stringify(s.reserve)} → ${JSON.stringify(s2.reserve)}`);

  // ---------------------------------------------------------------- the corridor, the locked storage room (no key), maintenance (yellow key, hidden skitter)
  await pilot.goTo(12, 16, 'the employee corridor');
  await pilot.goTo(36, 15, 'in front of the storage room (E reaches 1.4 cells)');
  {
    await pilot.face(36.5, 14.5);
    s = await pilot.state();
    await page.keyboard.press('KeyE');
    const msg = await message(page, 1500);
    await page.waitForTimeout(800);
    const n = await pilot.state();
    const d = n.doors.find((d) => d.x === 36 && d.y === 14 && d.floor === 0);
    await shot(page, 'p14-09-storage-locked');
    mark('Keycard: the yellow (storage) door is denied without its key', (d?.open ?? 0) < 0.1, `door open ${d?.open}, message "${msg}", sounds ${JSON.stringify(n.audio.recent.slice(-3))}, keys ${JSON.stringify(n.keys)}`);
  }
  await pilot.goTo(43, 12, 'into maintenance');
  await page.waitForTimeout(500);
  s = await pilot.state();
  out.e6 = { fired: fired(s), hidden: s.story.hidden.map((id) => lvl.things[id] ?? id) };
  mark('Optional hidden encounter: the skitter appears in maintenance', fired(s).includes('E6 Maintenance (hidden encounter)'), JSON.stringify(out.e6));
  if (pilot.threat(s)) await pilot.fight();
  await pilot.goTo(44, 6, 'the yellow key');
  s = await pilot.state();
  mark('Keycard: the yellow key is collected and shows', s.keys.includes('yellow'), `keys ${JSON.stringify(s.keys)}; HUD keys "${await text(page, 'play-keys')}"`);
  await pilot.goTo(42, 10, 'the battery');
  await pilot.goTo(36, 15, 'back to the storage door');
  {
    const opened = await pilot.open(36, 14);
    await shot(page, 'p14-10-storage-open');
    mark('Keycard: the yellow key opens the storage door (right card)', opened, `keys ${JSON.stringify((await pilot.state()).keys)}`);
  }
  await pilot.goTo(36, 6, 'the shotgun');
  await pilot.goTo(37, 9, 'the shells');
  await pilot.goTo(35, 9, 'more bullets');
  s = await pilot.state();
  mark('Weapon pickup: shotgun (in the locked storage room)', s.owned.includes('shotgun'), `owned ${JSON.stringify(s.owned)}, spare ${JSON.stringify(s.reserve)}`);
  await page.keyboard.press('Digit3');
  await page.waitForTimeout(800);
  {
    const a = await pilot.state();
    await pilot.turnTo(270);
    await pilot.trigger();
    await page.waitForTimeout(1200);
    const b = await pilot.state();
    mark('Shotgun: 3 selects it, a shot uses one shell', b.weapon === 'shotgun' && b.shots > a.shots && (b.ammo ?? 0) < (a.ammo ?? 0), `weapon ${b.weapon}, magazine ${a.ammo} → ${b.ammo}`);
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(2500);
    const c = await pilot.state();
    mark('Shotgun: R reloads', (c.ammo ?? 0) > (b.ammo ?? 0), `magazine ${b.ammo} → ${c.ammo}`);
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(600);
    mark('Switching: 1 takes the knife again', (await pilot.state()).weapon === 'knife', `in hand ${(await pilot.state()).weapon}`);
    await page.keyboard.press('Digit3');
    await page.waitForTimeout(600);
  }
  s = await pilot.state();
  if (s.health < 100) {
    const h0 = s.health;
    await pilot.goTo(30, 9, 'the large medkit in the medical room');
    s = await pilot.state();
    if (s.health < 100) await pilot.goTo(28, 6, 'the health pack in the medical room');
    s = await pilot.state();
    mark('Pickup: health (medical room) raises health', s.health > h0, `health ${h0} → ${s.health}`);
  }

  // ---------------------------------------------------------------- the stairs to Floor 2
  await quickSave(page, pilot, 'before the stairs');
  await pilot.goTo(44, 21, 'the stairwell');
  {
    const a = await pilot.state();
    const ok = await pilot.follow(
      [
        [44, 22.6],
        [44, 26],
        [44, 28.6],
        [44, 30.5],
      ],
      0,
      { fight: false },
    );
    const b = await pilot.state();
    out.stairs = { ok, from: { floor: a.floor, z: a.z }, to: { floor: b.floor, z: b.z, x: b.x, y: b.y } };
    await shot(page, 'p14-11-top-of-stairs');
    mark('Stairs: walked up from the ground floor to Floor 2', b.floor === 1, `floor ${a.floor} (z ${a.z.toFixed(1)}) → ${b.floor} (z ${b.z.toFixed(1)}) at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }

  // ---------------------------------------------------------------- the research access door without the red key (wrong card: yellow)
  await pilot.goTo(43, 33, 'the research access door');
  {
    await pilot.face(43.5, 34.5);
    s = await pilot.state();
    await page.keyboard.press('KeyE');
    const msg = await message(page, 1500);
    await page.waitForTimeout(800);
    const n = await pilot.state();
    const d = n.doors.find((d) => d.x === 43 && d.y === 34 && d.floor === 1);
    await shot(page, 'p14-12-red-door-denied');
    mark('Keycard: the research access door (red) is denied with only the yellow key (wrong card)', (d?.open ?? 0) < 0.1, `door open ${d?.open}, message "${msg}", keys ${JSON.stringify(n.keys)}`);
  }

  // ---------------------------------------------------------------- upper security office: event 2, the keycard, event 3
  await pilot.goTo(37, 23, 'into the upper security office');
  {
    const msg = await message(page, 2000);
    s = await pilot.state();
    await shot(page, 'p14-13-upper-security');
    mark('Event 2, entering the security office: a sound and a message (the key cannot be revealed: ACC-3)', fired(s).includes('E2 Entering the upper security office'), `message "${msg}", last sounds ${JSON.stringify(s.audio.recent.slice(-3))}`);
  }
  await pilot.goTo(35, 23, 'the SECURITY KEYCARD — LEVEL 1 (red key)');
  {
    const msg = await message(page, 2000);
    s = await pilot.state();
    await shot(page, 'p14-14-keycard');
    out.e3 = { message: msg, keys: s.keys, flags: s.story.flags, objectives: await text(page, 'play-objectives') };
    mark('Event 3, the keycard: collected, a notice, the flag, the objective moves on', s.keys.includes('red') && fired(s).includes('E3 Collecting the keycard') && s.story.flags.includes('has_keycard'), JSON.stringify(out.e3));
  }

  // ---------------------------------------------------------------- records (missing persons), comms (journal, the radio again)
  await pilot.goTo(25, 23, 'the records room');
  await pilot.use(24, 23, [25, 23], 'the missing persons report');
  {
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await text(page, 'doc-title') : '';
    if (open) await shot(page, 'p14-15-missing-persons');
    mark('Document: MISSING PERSONS REPORT', open && title === 'MISSING PERSONS REPORT', open ? `title "${title}"` : 'no reader opened');
    if (open) await page.getByTestId('doc-close').click();
    await page.waitForTimeout(300);
  }
  pilot.answers = [2];
  await pilot.goTo(24, 16, 'into the communications room');
  await pilot.story();
  {
    const said = pilot.log.filter((l) => l.startsWith('dialogue "Radio check-in"') || l.startsWith('answer'));
    mark(
      'Radio dialogue in comms: answer C, the reply, and the keycard line (condition: has the red key)',
      said.some((l) => l.includes('Facility 09 emergency relay')) && said.some((l) => l.includes('You have the Level 1 card')),
      said.slice(-4).join(' | '),
    );
  }
  await pilot.use(24, 14, [24, 15], 'the personal journal');
  {
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await text(page, 'doc-title') : '';
    if (open) await shot(page, 'p14-16-journal');
    if (open) await page.getByTestId('doc-close').click();
    await page.waitForTimeout(500);
    s = await pilot.state();
    mark('Document: PERSONAL JOURNAL, and reading it sets signal_discovered (event 7)', open && title === 'PERSONAL JOURNAL' && s.story.flags.includes('signal_discovered'), `title "${title}", flags ${JSON.stringify(s.story.flags)}`);
  }

  // ---------------------------------------------------------------- observation (the soldier), the break room (armour), the landing (a vial)
  await pilot.goTo(43, 17, 'into the observation room (the soldier)');
  if (pilot.threat(await pilot.state())) await pilot.fight();
  s = await pilot.state();
  mark('Combat: the soldier (the more threatening type) in the observation room', s.enemies.filter((e) => e.type === 'soldier' && e.health > 0).length === 0 && !s.dead, `health ${s.health}, armour ${s.armor}, kills ${s.kills}`);
  {
    const a0 = (await pilot.state()).armor;
    await pilot.goTo(32, 11, 'the armour in the break room');
    s = await pilot.state();
    mark('Pickup: armour raises armour', s.armor > a0, `armour ${a0} → ${s.armor}`);
  }
  await pilot.goTo(46, 30, 'the health vial on the landing');

  // ---------------------------------------------------------------- the research access door with the key, the ambush (event 4)
  await pilot.goTo(43, 33, 'back to the research access door');
  const savedAtDoor = await quickSave(page, pilot, `before the research access door (health ${(await pilot.state()).health}, armour ${(await pilot.state()).armor})`);
  let deaths = 0;
  let ambush: { message: string; music: unknown; sounds: unknown[]; hounds: number; hidden: string[]; alarmSeen: boolean } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const opened = await pilot.open(43, 34);
    s = await pilot.state();
    if (attempt === 0) {
      const msg = await text(page, 'play-message');
      await shot(page, 'p14-17-red-door-open');
      mark('Keycard: the red key opens the research access door (right card)', opened, `message "${msg}", keys after ${JSON.stringify(s.keys)}`);
      mark('Keycard: kept or used up', null, s.keys.includes('red') ? 'the red key is still held after opening (kept; there is no setting for it)' : 'the red key is gone after opening (used up)');
      out.keyAfterUse = s.keys;
    }
    // One step through the door is inside event 4's area; from there the player fights as soon as the hounds come.
    await pilot.goTo(43, 35, 'into the restricted hallway');
    // No standing still here: the hounds are already running at the player. Read what is on screen, then fight.
    const msg = (await text(page, 'play-message')) || (pilot.seen.find((m) => /ALARM/.test(m)) ?? '');
    s = await pilot.state();
    const e4 = fired(s).includes('E4 Entering the restricted corridor');
    if (attempt === 0) {
      await shot(page, 'p14-18-ambush');
      const hounds = s.enemies.filter((e) => e.type === 'hound');
      ambush = { message: msg, music: s.audio.music, sounds: s.audio.recent.slice(-4), hounds: hounds.length, hidden: s.story.hidden.map((id) => lvl.things[id] ?? id), alarmSeen: false };
    }
    await pilot.fight(45);
    if (attempt === 0 && ambush) {
      ambush.alarmSeen = /ALARM/.test(ambush.message) || pilot.seen.some((m) => /ALARM/.test(m)) || /ALARM/.test(await text(page, 'play-message'));
      out.e4 = ambush;
      mark('Event 4, the restricted corridor: alarm music, an audio cue, the hound ambush', e4 && ambush.hounds === 2, JSON.stringify(ambush));
    }
    s = await pilot.state();
    if (!s.dead) break;
    deaths++;
    await shot(page, `p14-18-died-${deaths}`);
    note(`05: died in the ambush (attempt ${attempt + 1}); F9 loads the quick save`);
    await page.keyboard.press('F9');
    await page.waitForTimeout(1200);
    let back = await pilot.state();
    const desc = (b: typeof back) => (b.dead ? 'still dead' : `alive at ${b.x.toFixed(1)},${b.y.toFixed(1)}, health ${b.health}, keys ${JSON.stringify(b.keys)}, fired ${JSON.stringify(fired(b))}`);
    note(`05: after F9: ${desc(back)}`);
    if (deaths === 1) mark('Quick load with F9 after a death', !back.dead, `after F9: ${desc(back)}`);
    if (back.dead && (await page.getByTestId('play-dead-load').isVisible().catch(() => false))) {
      // The death screen's own button for the quick save. First as a player would: just click it.
      const lockedAtDeath = await page.evaluate(() => document.pointerLockElement !== null);
      const clicked = await page
        .getByTestId('play-dead-load')
        .click({ timeout: 4000 })
        .then(() => 'clicked')
        .catch((e: Error) => (/intercepts pointer events/.exec(e.message)?.[0] ? `the click did not reach it (${/<button[^>]*data-testid="([^"]+)"[^>]*>…<\/button> intercepts pointer events/.exec(e.message)?.[1] ?? 'another element'} got it)` : `no click (${e.message.split('\n')[0]})`));
      await page.waitForTimeout(1200);
      back = await pilot.state();
      note(`05: death screen: mouse still captured by the game: ${lockedAtDeath}; "Load your save": ${clicked}; then ${desc(back)}`);
      if (deaths === 1) {
        await shot(page, 'p14-18-died-load-click');
        mark(`The death screen's "Load your save" button, clicked straight away`, !back.dead, `mouse captured at death: ${lockedAtDeath}; ${clicked}; ${desc(back)}`);
      }
      if (back.dead) {
        // Esc frees the mouse; then the button (or the pause menu's Load, if Esc opened the menu).
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        const menu = await page.getByTestId('play-menu').isVisible().catch(() => false);
        if (menu) await page.getByTestId('play-quickload').click({ timeout: 4000 }).catch(() => {});
        else await page.getByTestId('play-dead-load').click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(1200);
        back = await pilot.state();
        note(`05: after Esc then ${menu ? "the pause menu's Load" : '"Load your save"'}: ${desc(back)}`);
        if (deaths === 1) mark('Loading the quick save after a death: Esc, then the Load button', !back.dead, `${menu ? "Esc opened the pause menu; its Load" : "Esc freed the mouse; the death screen's button"}: ${desc(back)}`);
        if (menu && !back.dead) await page.getByTestId('play-resume').click({ timeout: 2000 }).catch(() => {});
      }
      await pilot.lock();
    } else if (back.dead) note(`05: the death screen has no "Load your save" button (saved at the door: ${savedAtDoor})`);
    if (back.dead) break;
  }
  s = await pilot.state();
  out.deaths = deaths;
  mark('Combat: the ambush is fought off with the shotgun', s.enemies.filter((e) => e.type === 'hound' && e.health > 0).length === 0 && !s.dead, `health ${s.health}, armour ${s.armor}, kills ${s.kills}, deaths before winning ${deaths}`);
  mark('Coming back after a death (a quick save loaded)', deaths ? !s.dead : null, deaths ? `${deaths} death(s); alive now: ${!s.dead}` : 'no death, nothing to load');
  {
    // The door after use: it closes by itself; with the key it opens again from the hallway side.
    await page.waitForTimeout(500);
    const d = (await pilot.state()).doors.find((d) => d.x === 43 && d.y === 34 && d.floor === 1);
    await pilot.goTo(43, 35, 'back under the research access door');
    const again = await pilot.open(43, 34);
    out.redDoorAfter = { before: d, reopened: again };
    mark('Keycard: the door behaves afterwards (shuts by itself, opens again with the key)', again, JSON.stringify(out.redDoorAfter));
  }

  // ---------------------------------------------------------------- the research elevator: the console, the exit, the ending (event 5)
  await pilot.goTo(34, 41, 'into the research elevator');
  await pilot.use(36, 42, [35, 42], 'the containment status console');
  {
    const open = await page.getByTestId('doc-reader').isVisible().catch(() => false);
    const title = open ? await text(page, 'doc-title') : '';
    if (open) await shot(page, 'p14-19-console');
    mark('Computer console: CONTAINMENT STATUS', open && title === 'CONTAINMENT STATUS', open ? `title "${title}"` : 'no reader opened');
    if (open) await page.getByTestId('doc-close').click();
    await page.waitForTimeout(300);
  }
  s = await pilot.state();
  out.beforeExit = { health: s.health, armor: s.armor, kills: s.kills, owned: s.owned, keys: s.keys, flags: s.story.flags, fired: fired(s), objectives: await text(page, 'play-objectives') };
  note(`05: before the exit: ${JSON.stringify(out.beforeExit)}`);
  await pilot.goTo(34, 44, 'the exit (the research elevator)', { fight: false });
  {
    const captions: string[] = [];
    let msg = '';
    const t0 = Date.now();
    for (;;) {
      const m = await text(page, 'play-message');
      if (m && !msg) msg = m;
      const cap = await text(page, 'cutscene-caption');
      if (cap && !captions.includes(cap)) {
        captions.push(cap);
        await shot(page, `p14-20-ending-${captions.length}`);
      }
      if (await page.getByTestId('play-done').isVisible().catch(() => false)) break;
      if (Date.now() - t0 > 40_000) break;
      await page.waitForTimeout(200);
    }
    // The pilot watches a cutscene that starts while it walks (the ending starts at the exit): its captions and messages too.
    for (const c of pilot.captions) if (!captions.includes(c)) captions.push(c);
    if (!msg.includes('MISSION 01 COMPLETE')) msg = pilot.seen.find((m) => m.includes('MISSION 01 COMPLETE')) ?? msg;
    out.ending = { message: msg, captions, done: await text(page, 'play-done') };
    note(`05: ending: ${JSON.stringify(out.ending)}`);
    await shot(page, 'p14-21-done');
    mark(
      'Event 5, the elevator: MISSION 01 COMPLETE, the ending cutscene',
      msg.includes('MISSION 01 COMPLETE') && captions.includes('CONTAINMENT STATUS: CRITICAL'),
      `message "${msg}", captions ${JSON.stringify(captions)}`,
    );
    const next = await text(page, 'play-next');
    const problem = await text(page, 'play-next-problem');
    mark('Transition to MISSION 02 offered at the end', next.includes(MAPS[1]) ? true : null, `next "${next}", problem "${problem}" (Mission 02 is built in phase B)`);
  }

  writeFileSync(resolve(BACKUPS, 'playtest-m01.json'), JSON.stringify({ results, out, log: pilot.log }, null, 2));
  // Back to the editor, then save and back up (the playtest does not change the project).
  if (await page.getByTestId('play-done-exit').isVisible().catch(() => false)) await page.getByTestId('play-done-exit').click();
  else {
    await page.keyboard.press('Escape');
    await page.getByTestId('play-exit').first().click();
  }
  await expect(page.getByTestId('editor')).toBeVisible();
  await save(page);
  await backup(page, 'signal-below-05-m01-played.sfm');
  note(`05: console errors: ${JSON.stringify(errors)}`);
  const failed = results.filter((r) => r.result === 'failed');
  note(`05: ${results.length} results, ${failed.length} failed: ${failed.map((r) => r.what).join('; ')}`);
  expect(errors).toEqual([]);
});
