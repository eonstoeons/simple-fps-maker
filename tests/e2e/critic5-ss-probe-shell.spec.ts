/**
 * Critic 5 (player shell) probes for SH-26: every way into pause, inventory, journal and map while a conversation
 * holds the game, on a phone and on a computer, then pause working again after it. Prints what it saw (JSON) and
 * keeps screenshots in .agents/critic5-ss/shots.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';

const SHOTS = '.agents/critic5-ss/shots';

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Test Controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
  });
}
async function padTap(page: Page, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }), [
      button,
      on,
    ] as const);
  await set(true);
  await page.waitForTimeout(200);
  await set(false);
  await page.waitForTimeout(250);
}

type Kind = 'unskippable question' | 'skippable pause' | 'skippable question, no pause' | 'unskippable pause, two lines';

async function arena(page: Page): Promise<Record<Kind | 'over', string>> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Talks', 'empty');
    sfm.createRoom(4, 4, 30, 12, { roomHeight: 32 });
    sfm.placePlayerStart(6, 9, 0);
    sfm.placeThing(30, 9, 'exit');
    const doc = sfm.story.addDocument('Diary', { title: 'Diary', text: 'Day one.' });
    sfm.placeThing(7, 6, 'document', { props: { doc } });
    sfm.story.addObjective('Find the way out'); // so J has a journal to open
    const a = sfm.addDialogue('A', { skippable: false });
    const aq = sfm.addLine(a, 'Which way, soldier?', { voiced: false });
    sfm.addChoice(a, aq, 'Left', { set: { a_left: true } });
    sfm.addChoice(a, aq, 'Right', { set: { a_right: true } });
    const b = sfm.addDialogue('B', { skippable: true });
    sfm.addLine(b, 'Stay close and keep your head down.', { voiced: false });
    const c = sfm.addDialogue('C', { skippable: true, pause: false });
    const cq = sfm.addLine(c, 'Shall I open the door?', { voiced: false });
    sfm.addChoice(c, cq, 'Yes', { set: { c_yes: true } });
    sfm.addChoice(c, cq, 'No', { set: { c_no: true } });
    const d = sfm.addDialogue('D', { skippable: false });
    sfm.addLine(d, 'Listen.', { voiced: false });
    sfm.addLine(d, 'Now go.', { voiced: false });
    const o = sfm.addDialogue('Over', { pause: false });
    sfm.addLine(o, 'Radio chatter that goes on while you play, for a good few seconds at least.', { voiced: false });
    return { 'unskippable question': a, 'skippable pause': b, 'skippable question, no pause': c, 'unskippable pause, two lines': d, over: o };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids as Record<Kind | 'over', string>;
}

const opened = (page: Page) =>
  page.evaluate(() => ({
    menu: !!document.querySelector('[data-testid="play-menu"]'),
    inventory: !!document.querySelector('[data-testid="play-inventory"]'),
    journal: !!document.querySelector('[data-testid="journal"]'),
    map: !!document.querySelector('.automap'),
    paused: window.sfm.play.state()?.paused ?? null,
    talk: !!document.querySelector('[data-testid="dialogue"]'),
  }));

for (const vp of [
  { name: 'phone', width: 844, height: 390 },
  { name: 'desktop', width: 1600, height: 940 },
] as const)
  test.describe(`S1 ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === 'phone', isMobile: vp.name === 'phone' });
    test(`S1 (${vp.name}). every route into pause, inventory, journal and map, under each conversation that holds the game; then pause works again`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const errors = collectErrors(page);
      await fakePad(page);
      await page.addInitScript((touch) => localStorage.setItem('sfm.play.touch', touch ? 'on' : 'off'), vp.name === 'phone');
      const ids = await arena(page);
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
      const report: Record<string, unknown> = {};
      const routes: [string, () => Promise<unknown>][] = [
        ['P', () => page.keyboard.press('KeyP')],
        ['I', () => page.keyboard.press('KeyI')],
        ['J', () => page.keyboard.press('KeyJ')],
        ['M', () => page.keyboard.press('KeyM')],
        ['Tab', () => page.keyboard.press('Tab')],
        ['pause button (forced click)', () => page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="play-pause"]')?.click())],
        ['touch pause (forced pointerdown)', () => page.evaluate(() => document.querySelector('[data-testid="touch-pause"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))],
        ['touch map (forced pointerdown)', () => page.evaluate(() => document.querySelector('[data-testid="play-map-btn"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))],
        ['pad Start', () => padTap(page, 9)],
        ['pad Select', () => padTap(page, 8)],
        [
          'focus lost',
          () =>
            page.evaluate(() => {
              window.dispatchEvent(new Event('blur'));
              Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
              document.dispatchEvent(new Event('visibilitychange'));
              Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
              document.dispatchEvent(new Event('visibilitychange'));
              document.dispatchEvent(new Event('pointerlockchange'));
            }),
        ],
        [
          'Back at window',
          () =>
            page.evaluate(() => {
              const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
              window.dispatchEvent(new KeyboardEvent('keydown', o));
              window.dispatchEvent(new KeyboardEvent('keyup', o));
            }),
        ],
        ['Esc', () => page.keyboard.press('Escape')],
      ];
      for (const kind of ['unskippable question', 'skippable pause', 'skippable question, no pause', 'unskippable pause, two lines'] as Kind[]) {
        expect(await page.evaluate((id) => window.sfm.play.talk(id), ids[kind])).toBe(true);
        await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
        const holds = await page.evaluate(() => document.querySelector('[data-testid="dialogue"]')?.className ?? '');
        const visible = {
          pauseButton: await page.getByTestId('play-pause').isVisible(),
          touchPause: await page.getByTestId('touch-pause').isVisible(),
          touchMap: await page.getByTestId('play-map-btn').isVisible(),
        };
        const bad: string[] = [];
        let last = '';
        for (const [name, go] of routes) {
          // Adapted (FXC): Esc and Android's Back skip a conversation that can be skipped (DialogueBox, as ever: "Esc skips
          // (when allowed)"), so after 'Back at window' the skippable one has rightly ended. That is not a menu opened
          // under it: start it again, so the routes after it (Esc) are still tried on it. Any other ending stays a failure.
          if (!(await page.getByTestId('dialogue').count()) && kind.startsWith('skippable') && /^(Back at window|Esc)$/.test(last)) {
            expect(await page.evaluate((id) => window.sfm.play.talk(id), ids[kind])).toBe(true);
            await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
          }
          last = name;
          if (!(await page.getByTestId('dialogue').count())) {
            bad.push(`(the conversation ended before ${name})`);
            break;
          }
          await go();
          await page.waitForTimeout(250);
          const o = await opened(page);
          if (o.menu || o.inventory || o.journal || o.map || o.paused) {
            bad.push(`${name}: ${JSON.stringify(o)}`);
            await page.screenshot({ path: `${SHOTS}/s1-${vp.name}-${kind.replace(/[ ,]+/g, '-')}-${name.replace(/[ ()]+/g, '-')}.png` });
            // Back out of it so the next route is tried fairly.
            if (o.map) await page.keyboard.press('KeyM');
            if (o.menu || o.paused || o.inventory || o.journal) {
              if (await page.getByTestId('play-resume').count()) await page.getByTestId('play-resume').click({ force: true });
              else await page.keyboard.press('Escape');
            }
            await page.waitForTimeout(200);
          }
        }
        await page.screenshot({ path: `${SHOTS}/s1-${vp.name}-${kind.replace(/[ ,]+/g, '-')}-held.png` });
        // End the conversation as a player would.
        for (let i = 0; i < 6 && (await page.getByTestId('dialogue').count()); i++) {
          if (await page.getByTestId('dialogue-choice-1').count()) {
            if (vp.name === 'phone') await page.getByTestId('dialogue-choice-1').tap();
            else await page.getByTestId('dialogue-choice-1').click();
          } else if (vp.name === 'phone') await page.getByTestId('dialogue').tap();
          else await page.keyboard.press('Enter');
          await page.waitForTimeout(400);
        }
        const ended = !(await page.getByTestId('dialogue').count());
        // Pause works again: the button (or Esc), then Start, then I, J and M.
        const after: Record<string, boolean> = {};
        if (vp.name === 'phone') await page.getByTestId('touch-pause').dispatchEvent('pointerdown');
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        after.pauseOpens = (await opened(page)).menu;
        await page.screenshot({ path: `${SHOTS}/s1-${vp.name}-${kind.replace(/[ ,]+/g, '-')}-after-pause.png` });
        if (after.pauseOpens) await page.getByTestId('play-resume').click();
        await page.waitForTimeout(300);
        await padTap(page, 9);
        after.startOpens = (await opened(page)).menu;
        if (after.startOpens) await padTap(page, 9);
        await page.waitForTimeout(300);
        after.startCloses = !(await opened(page)).menu;
        await page.keyboard.press('KeyI');
        await page.waitForTimeout(250);
        after.inventoryOpens = (await opened(page)).inventory;
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
        if ((await opened(page)).menu) await page.keyboard.press('Escape');
        await page.keyboard.press('KeyM');
        await page.waitForTimeout(250);
        after.mapOpens = (await opened(page)).map;
        await page.keyboard.press('KeyM');
        await page.waitForTimeout(250);
        after.playing = !(await opened(page)).paused;
        report[kind] = { holds, visible, bad, ended, after };
      }
      console.log(JSON.stringify({ vp: vp.name, report }, null, 1));
      for (const [k, r] of Object.entries(report) as [string, { bad: string[]; ended: boolean; after: Record<string, boolean> }][]) {
        expect.soft(r.bad, `${k}: opened under the conversation`).toEqual([]);
        expect.soft(r.ended, `${k}: the conversation could be ended`).toBe(true);
        expect.soft(r.after.pauseOpens, `${k}: pause works again after it`).toBe(true);
        expect.soft(r.after.startOpens && r.after.startCloses, `${k}: Start works again after it`).toBe(true);
      }
      expect(errors).toEqual([]);
    });

    test(`S2 (${vp.name}). the map is open when a conversation that holds the game starts (an event): the map is not left open under it`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.addInitScript((touch) => localStorage.setItem('sfm.play.touch', touch ? 'on' : 'off'), vp.name === 'phone');
      const ids = await arena(page);
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
      if (vp.name === 'phone') await page.getByTestId('play-map-btn').dispatchEvent('pointerdown');
      else await page.keyboard.press('KeyM');
      await expect(page.locator('.automap')).toBeVisible();
      expect(await page.evaluate((id) => window.sfm.play.talk(id), ids['unskippable question'])).toBe(true);
      await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
      const o = await opened(page);
      // Can the player close the map now?
      await page.keyboard.press('KeyM');
      await page.waitForTimeout(250);
      const afterM = await opened(page);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(250);
      const afterTab = await opened(page);
      await page.screenshot({ path: `${SHOTS}/s2-${vp.name}-map-under-talk.png` });
      console.log(JSON.stringify({ vp: vp.name, withTalk: o, afterM, afterTab }));
      expect.soft(o.map, 'the map left open under the conversation').toBe(false);
      expect(errors).toEqual([]);
    });
  });

test('S3. a story screen opened by an answer, then pause: works normally after both', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const t = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Talk then story', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const seq = sfm.story.addSequence('Memory', [{ title: 'A memory' }, { title: 'Another' }], { skippable: false });
    const t = sfm.addDialogue('Ask', { skippable: false });
    const q = sfm.addLine(t, 'Remember?', { voiced: false });
    sfm.addChoice(t, q, 'Yes', { set: { yes: true } });
    sfm.story.addEvent('Remembered', { kind: 'flag', flag: 'yes' } as never, [{ do: 'sequence', id: seq }]);
    return t;
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate((id) => window.sfm.play.talk(id), t);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
  await page.getByTestId('dialogue-choice-0').click();
  const story = await page.getByTestId('story-sequence').isVisible({ timeout: 3000 }).catch(() => false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const underStory = await opened(page);
  for (let i = 0; i < 4 && (await page.getByTestId('story-sequence').count()); i++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const after = await opened(page);
  console.log(JSON.stringify({ story, underStory, after }));
  expect(underStory.menu).toBe(false);
  expect(after.menu, 'pause opens after the story screen').toBe(true);
  expect(errors).toEqual([]);
});

async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop') {
  // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
  await markMapsFor(page, mode);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton(mode)).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

async function connectGuest(page: Page, browser: Browser) {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const guest = await ctx.newPage();
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, 'Guesty');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 30_000 });
  return { ctx, guest };
}

test('S4. online, one host and one guest: a question holds the host; nothing opens under it; afterwards both can open the menu', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Online talk', 'empty');
    sfm.createRoom(4, 4, 30, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 9, 0);
    sfm.placeThing(30, 9, 'exit');
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    const q = sfm.addDialogue('Ask', { skippable: false });
    const l = sfm.addLine(q, 'Do we split up?', { voiced: false });
    sfm.addChoice(q, l, 'Yes', { set: { split: true } });
    sfm.addChoice(q, l, 'No', { set: { stay: true } });
    const p = sfm.addDialogue('Pause', { skippable: false });
    sfm.addLine(p, 'A line that would pause a game alone.', { voiced: false });
    return { q, p };
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const out: Record<string, unknown> = {};
  out.talk = await page.evaluate((id) => window.sfm.play.talk(id), ids.q);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
  out.hostClass = await page.getByTestId('dialogue').getAttribute('class');
  out.hostPauseButton = await page.getByTestId('play-pause').isVisible();
  for (const k of ['Escape', 'KeyI', 'KeyJ', 'KeyM']) {
    await page.keyboard.press(k);
    await page.waitForTimeout(250);
    out[`host ${k}`] = await opened(page);
  }
  await page.screenshot({ path: `${SHOTS}/s4-host-question.png` });
  await guest.screenshot({ path: `${SHOTS}/s4-guest-during-host-question.png` });
  // The guest is not held: their menu opens (the game goes on online), and closes.
  await guest.keyboard.press('Escape');
  await guest.waitForTimeout(300);
  out.guestMenu = await opened(guest);
  await guest.screenshot({ path: `${SHOTS}/s4-guest-menu.png` });
  await guest.keyboard.press('Escape');
  await guest.waitForTimeout(300);
  out.guestMenuClosed = !(await opened(guest)).menu;
  await page.getByTestId('dialogue-choice-0').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  out.hostMenuAfter = await opened(page);
  await page.screenshot({ path: `${SHOTS}/s4-host-menu-after.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // A conversation with no question does not hold online: Esc opens the menu over it, and it is hidden while the menu shows.
  out.talk2 = await page.evaluate((id) => window.sfm.play.talk(id), ids.p);
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  out.hostMenuOverLine = await opened(page);
  out.boxHiddenWhilePaused = await page.getByTestId('dialogue').isHidden();
  await page.screenshot({ path: `${SHOTS}/s4-host-menu-over-line.png` });
  console.log(JSON.stringify(out, null, 1));
  const host = out['host Escape'] as { menu: boolean };
  expect.soft(host.menu, 'host menu under the question').toBe(false);
  for (const k of ['KeyI', 'KeyJ', 'KeyM'])
    expect.soft(out[`host ${k}`] as Record<string, boolean>, k).toMatchObject({ menu: false, inventory: false, journal: false, map: false });
  expect.soft((out.guestMenu as { menu: boolean }).menu, 'guest menu').toBe(true);
  expect.soft((out.hostMenuAfter as { menu: boolean }).menu, 'host menu after the answer').toBe(true);
  await ctx.close();
  expect(errors.filter((e) => !/WebRTC|ICE|Failed to load resource/i.test(e))).toEqual([]);
  expect(guestErrors.filter((e) => !/WebRTC|ICE|Failed to load resource/i.test(e))).toEqual([]);
});

test('S5. quick save before a conversation that holds the game, then F5 and F9 during it: never stuck, and pause works after', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  const ids = await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.keyboard.press('F5');
  await page.waitForTimeout(300);
  await page.evaluate((id) => window.sfm.play.talk(id), ids['unskippable question']);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 8000 });
  await page.keyboard.press('F5');
  await page.waitForTimeout(300);
  const msgF5 = await page.evaluate(() => document.querySelector('[data-testid="play-message"]')?.textContent ?? null);
  await page.keyboard.press('F9');
  await page.waitForTimeout(600);
  const afterF9 = { ...(await opened(page)), dialogue: await page.evaluate(() => window.sfm.play.dialogue()), frames: await page.evaluate(() => window.sfm.play.state()!.frames) };
  await page.waitForTimeout(500);
  const moving = (await page.evaluate(() => window.sfm.play.state()!.frames)) > afterF9.frames;
  await page.screenshot({ path: `${SHOTS}/s5-after-F9-in-talk.png` });
  // Whatever is on screen, the player can go on: answer if asked, then Esc pauses.
  if (await page.getByTestId('dialogue-choice-0').count()) await page.getByTestId('dialogue-choice-0').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const end = await opened(page);
  console.log(JSON.stringify({ msgF5, afterF9, moving, end }, null, 1));
  expect(moving, 'the game runs after F9').toBe(true);
  expect(end.menu, 'Esc pauses after').toBe(true);
  expect(errors).toEqual([]);
});
