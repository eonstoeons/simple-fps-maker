/**
 * The player's options: their own keys (never Ctrl), both layouts as presets,
 * mouse speed and invert, key turning speed, press-to-aim and press-to-run,
 * brightness, HUD size, colours for colour blindness, high contrast, a calm
 * screen, their own crosshair, subtitles; all kept in the browser.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/accessibility-shots';
mkdirSync(SHOTS, { recursive: true });

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.setAllowJump(true);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page, held = true) {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  if (held) await page.evaluate(() => window.sfm.play.holdTime(true));
}

/** A switch in the options: click its row (the box itself is hidden under the switch). */
async function setSwitch(page: Page, id: string, on: boolean) {
  const box = page.getByTestId(id);
  if ((await box.isChecked()) !== on) await box.locator('xpath=..').click();
  await expect(box).toBeChecked({ checked: on });
}

async function menu(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
}

test('keys: change one, Ctrl is refused, a layout puts its keys back; the hint shows the new keys', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Keys');
  await play(page);
  await menu(page);
  await page.getByTestId('play-keys-open').click();
  await expect(page.getByTestId('play-keys-list')).toBeVisible();
  await expect(page.getByTestId('play-key-jump')).toHaveText('Space · V');
  await expect(page.getByTestId('play-key-aim')).toHaveText('Q');

  // Ctrl cannot be a game key: Ctrl+W would close the tab.
  await page.getByTestId('play-key-jump').click();
  await expect(page.getByTestId('play-key-jump')).toHaveText('Press a key…');
  await page.keyboard.press('ControlLeft');
  await expect(page.getByTestId('play-keys-note')).toContainText('Ctrl cannot be a game key');
  await expect(page.getByTestId('play-key-jump')).toHaveText('Press a key…');
  // K is fine; it was not used, so nothing else changes.
  await page.keyboard.press('KeyK');
  await expect(page.getByTestId('play-key-jump')).toHaveText('K');
  await expect(page.getByTestId('play-keys-note')).toContainText('K: Jump');
  // Giving E (use) to reload takes it from "use", which says so.
  await page.getByTestId('play-key-reload').click();
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('play-key-reload')).toHaveText('E');
  await expect(page.getByTestId('play-key-use')).toHaveText('—');
  await expect(page.getByTestId('play-keys-note')).toContainText('no key now');
  await page.screenshot({ path: `${SHOTS}/01-keys.png` });
  // Esc while choosing keeps the old key (and does not close the menu).
  await page.getByTestId('play-key-use').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByTestId('play-key-use')).toHaveText('—');
  await page.getByTestId('play-key-use').click();
  await page.keyboard.press('KeyG');
  await expect(page.getByTestId('play-key-use')).toHaveText('G');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.keys') ?? 'null'));
  expect(saved.jump).toEqual(['KeyK']);
  expect(saved.use).toEqual(['KeyG']);

  // In the game: K jumps, Space does not; the hint says so.
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-hint')).toContainText('K jump');
  await expect(page.getByTestId('play-hint')).toContainText('G use');
  await page.keyboard.press('KeyK');
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  expect(s.z).toBeGreaterThan(0.5);
  await page.evaluate(() => window.sfm.play.simulate({}, 1));
  await page.keyboard.press('Space');
  expect((await page.evaluate(() => window.sfm.play.simulate({}, 0.2))).z).toBe(0);

  // A layout puts its own keys back.
  await menu(page);
  await page.getByTestId('play-controls-alternative').click();
  await expect(page.getByTestId('play-controls-note')).toContainText('V to jump');
  await page.getByTestId('play-keys-open').click();
  await expect(page.getByTestId('play-key-jump')).toHaveText('V');
  await expect(page.getByTestId('play-key-fire')).toHaveText('Space');
  await expect(page.getByTestId('play-key-lookUp')).toHaveText('↑');
  expect(await page.evaluate(() => localStorage.getItem('sfm.play.keys'))).toBeNull();
  await page.getByTestId('play-controls-standard').click();
  expect(errors).toEqual([]);
});

test('mouse speed, invert, key turning speed and press-to-aim, kept for next time', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Look');
  await page.evaluate(() => window.sfm.setGameSettings({ aim: { mode: 'hold' } }));
  await play(page, false);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('pistol');
    p.slot(2);
  });
  await menu(page);
  await page.getByTestId('play-mouse').fill('180');
  await setSwitch(page, 'play-invert', true);
  await setSwitch(page, 'play-toggle-aim', true);
  await setSwitch(page, 'play-toggle-run', true);
  await page.screenshot({ path: `${SHOTS}/02-look-options.png` });
  const access = await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}'));
  expect(access).toMatchObject({ mouse: 180, invertY: true, toggleAim: true, toggleRun: true });

  // Turning with the keys: three times as fast turns about three times as far.
  // Turning per frame drawn, so a slow, busy computer measures the same.
  const turn = async () => {
    await expect(page.getByTestId('play-menu')).toBeHidden();
    const f0 = (await state(page)).frames;
    await expect.poll(async () => (await state(page)).frames).toBeGreaterThan(f0 + 3);
    const a = await state(page);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowRight');
    const b = await state(page);
    expect(b.frames - a.frames).toBeGreaterThan(3);
    return ((((b.yaw - a.yaw) % 360) + 360) % 360) / (b.frames - a.frames);
  };
  await page.getByTestId('play-resume').click();
  const slow = await turn();
  await menu(page);
  await page.getByTestId('play-turn-speed').fill('300');
  await page.getByTestId('play-resume').click();
  const fast = await turn();
  expect(slow).toBeGreaterThan(0.1);
  expect(fast).toBeGreaterThan(slow * 1.8);

  // Press to aim: Q once raises the sights, Q again lowers them.
  await page.keyboard.press('KeyQ');
  await expect.poll(async () => (await state(page)).aim?.t ?? 0).toBeGreaterThan(0.5);
  await page.keyboard.press('KeyQ');
  await expect.poll(async () => (await state(page)).aim?.t ?? 0).toBe(0);

  // Kept for next time.
  await page.reload();
  const again = await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}'));
  expect(again).toMatchObject({ mouse: 180, invertY: true, turnSpeed: 300, toggleAim: true });
  expect(errors).toEqual([]);
});

test('brightness, HUD size, colours for colour blindness, high contrast, a calm screen and their own crosshair', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Screen');
  await page.evaluate(() => {
    const z = window.sfm.placeThing(12, 8, 'enemy_zombie', { angle: 180 })!;
    window.sfm.setThingProps(z, { speed: 0, aggression: 0, damage: 0 });
  });
  await play(page);
  await page.evaluate(() => window.sfm.play.setCondition(20, 40));
  await menu(page);
  await page.getByTestId('play-brightness').fill('150');
  await page.getByTestId('play-hud-size-large').click();
  await page.getByTestId('play-hud-colors-redgreen').click();
  await page.getByTestId('play-crosshair-circle').click();
  await page.getByTestId('play-crosshair-color-cyan').click();
  await page.getByTestId('play-text-size-large').click();
  await setSwitch(page, 'play-subtitles', true);
  await page.screenshot({ path: `${SHOTS}/03-screen-options.png`, fullPage: true });
  await page.getByTestId('play-resume').click();

  const view = page.getByTestId('play-view');
  const canvas = page.getByTestId('play-canvas');
  await expect(canvas).toHaveAttribute('data-brightness', '150');
  expect(await canvas.evaluate((el) => (el as HTMLElement).style.filter)).toContain('sfm-brightness');
  await expect(view).toHaveClass(/hud-cb-redgreen/);
  expect(await view.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--hud-zoom'))).toBe('1.25');
  await expect(page.getByTestId('play-crosshair')).toHaveClass(/ch-circle/);
  expect(await page.getByTestId('play-crosshair').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--ch-color'))).toBe('#4df0ff');
  // The health warning uses the colour-blind-safe colour (orange, not red).
  const warn = await page.getByTestId('play-warning-health').evaluate((el) => getComputedStyle(el).color);
  expect(warn).toBe('rgb(230, 159, 0)');
  await page.screenshot({ path: `${SHOTS}/04-colour-blind-large.png` });

  // High contrast and a calm screen.
  await menu(page);
  await page.getByTestId('play-hud-colors-blueyellow').click();
  await setSwitch(page, 'play-contrast', true);
  await setSwitch(page, 'play-calm', true);
  await page.getByTestId('play-hud-size-normal').click();
  await page.getByTestId('play-resume').click();
  await expect(view).toHaveClass(/hud-contrast/);
  await expect(view).toHaveClass(/hud-calm/);
  await expect(view).toHaveClass(/hud-cb-blueyellow/);
  // Calm: the low-health edge does not pulse.
  expect(await page.getByTestId('play-lowhealth').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await page.screenshot({ path: `${SHOTS}/05-contrast-calm.png` });

  // Kept per player: in the browser, and back after a reload.
  await page.reload();
  const access = await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}'));
  expect(access).toMatchObject({ brightness: 150, hudColors: 'blueyellow', contrast: true, calm: true, crosshair: 'circle', crosshairColor: '#4df0ff' });
  // Back to normal for other tests in this browser.
  await page.evaluate(() => localStorage.removeItem('sfm.play.access'));
  expect(errors).toEqual([]);
});

test('head bob off, and a controller gets its own look speed and invert', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    const pad = {
      id: 'Test pad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      timestamp: 0,
    };
    // The "Controller detected" box (split-screen.spec.ts tests it) would pause the game here: off.
    localStorage.setItem('sfm.padPrompt', 'off');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.play.touch', 'off');
  });
  await arena(page, 'Pad options');
  await play(page, false);
  await menu(page);
  await setSwitch(page, 'play-bob', false);
  await expect(page.getByTestId('play-pad-look')).toBeVisible();
  await page.getByTestId('play-pad-look').fill('200');
  await setSwitch(page, 'play-pad-invert', true);
  await page.getByTestId('play-pad-look').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/06-controller-options.png` });
  await expect(page.getByTestId('play-bob')).not.toBeChecked();
  await expect(page.getByTestId('play-pad-invert')).toBeChecked();
  await expect(page.getByTestId('play-pad-look')).toHaveValue('200');
  await expect(page.getByTestId('play-pad-rumble')).toBeAttached();
  expect(errors).toEqual([]);
});

test('menus: the title options, volumes, the flashlight status, quick save and load, restart', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Menus');
  await page.evaluate(() => window.sfm.setGameSettings({ flashlight: { enabled: true } }));
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-options').click();
  const panel = page.getByTestId('title-options-panel');
  await expect(panel).toBeVisible();
  // The same options as the pause menu, before the game starts.
  for (const id of ['play-vol-music', 'play-vol-sfx', 'play-vol-voice', 'play-keys-open', 'play-mouse', 'play-brightness', 'play-hud-colors', 'play-calm'])
    await expect(panel.getByTestId(id)).toBeAttached();
  await page.getByTestId('play-vol-music').fill('0.4');
  await expect(page.getByTestId('play-vol-music')).toHaveValue('0.4');
  await page.screenshot({ path: `${SHOTS}/07-title-options.png` });
  await page.getByTestId('title-options-done').click();
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('play-status')).toBeVisible();
  await expect.poll(async () => (await state(page)).frames ?? 0).toBeGreaterThan(5);
  await page.keyboard.press('KeyF');
  await expect(page.getByTestId('play-torch')).toBeVisible();
  await menu(page);
  await expect(page.getByTestId('play-vol-music')).toHaveValue('0.4');
  await expect(page.getByTestId('play-quickload')).toBeDisabled();
  await page.getByTestId('play-quicksave').click();
  if (!(await page.getByTestId('play-menu').isVisible())) await menu(page);
  await expect(page.getByTestId('play-quickload')).toBeEnabled();
  await page.getByTestId('play-restart').click();
  await expect(page.getByTestId('play-menu')).toBeHidden();
  await expect(page.getByTestId('play-status')).toBeVisible();
  expect(errors).toEqual([]);
});

test('look sensitivity: a slider first in the title options (what an exported game opens with) and the pause menu, kept for next time', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Look sensitivity');
  const y = async (id: string) => (await page.getByTestId(id).first().boundingBox())!.y;
  // The title screen's Options.
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-options').click();
  const panel = page.getByTestId('title-options-panel');
  await expect(panel.getByTestId('play-mouse')).toHaveCount(1);
  await expect(panel.locator('label.play-option', { has: page.getByTestId('play-mouse') })).toContainText('Look sensitivity');
  expect(await y('play-mouse')).toBeLessThan(await y('play-vol-music'));
  await panel.getByTestId('play-mouse').fill('250');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}').mouse)).toBe(250);
  await page.getByTestId('title-options-done').click();
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('play-status')).toBeVisible();
  // The pause menu: the same slider, once, near the top, with the value chosen on the title screen.
  await menu(page);
  const slider = page.getByTestId('play-mouse');
  await expect(slider).toHaveCount(1);
  const row = page.locator('label.play-option', { has: slider });
  await expect(row).toContainText('Look sensitivity');
  await expect(row).toContainText('250%');
  expect(await y('play-mouse')).toBeLessThan(await y('play-vol-music'));
  expect(await y('play-mouse')).toBeLessThan(await y('play-keys-open'));
  await slider.fill('60');
  await expect(row).toContainText('60%');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}').mouse)).toBe(60);
  expect(errors).toEqual([]);
});
