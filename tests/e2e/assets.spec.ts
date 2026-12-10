/**
 * Phase 4: skies, the built-in library, importing pictures, sounds and sprite
 * sheets, texture adjustments, and managing a project's own assets.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

/** A courtyard open to the sky (inside x 5…22, y 5…12) with a roofed room on its east side. Start at (7, 8) facing east. */
async function courtyard(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { ceiling: 'sky' });
    sfm.placePlayerStart(7, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- skies

test('four skies: each looks and lights the open courtyard differently', async ({ page }) => {
  const errors = collectErrors(page);
  await courtyard(page, 'Skies');
  // Old and new maps start with the night sky.
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.sky)).toBe('night');
  const seen: Record<string, { up: number; ground: number }> = {};
  for (const sky of ['sunny', 'cloudy', 'dusk', 'night'] as const) {
    await page.keyboard.press('Escape');
    await page.getByTestId(`prop-sky-${sky}`).click();
    await expect(page.getByTestId(`prop-sky-${sky}`)).toHaveAttribute('aria-checked', 'true');
    if (sky === 'sunny') await page.getByTestId('prop-sky').screenshot({ path: `${SHOTS}/a-sky-picker.png` });
    const env = await page.evaluate(() => window.sfm.getLevel()!.environment);
    expect(env.sky).toBe(sky);
    await play(page);
    // Look up at the sky, then down at the courtyard floor.
    const up = await page.evaluate(() => {
      window.sfm.play.face(0, 1.2);
      window.sfm.play.simulate({}, 0.05);
      return window.sfm.play.sample().brightness;
    });
    await page.evaluate(() => {
      window.sfm.play.face(0, 0.25);
      window.sfm.play.simulate({}, 0.05);
    });
    await page.screenshot({ path: `${SHOTS}/a-sky-${sky}.png` });
    const ground = await page.evaluate(() => {
      window.sfm.play.face(0, -0.9);
      window.sfm.play.simulate({}, 0.05);
      return window.sfm.play.sample().brightness;
    });
    seen[sky] = { up, ground };
    await stop(page);
  }
  // Brightest to darkest, both the sky itself and the ground it lights.
  expect(seen.sunny.up).toBeGreaterThan(seen.cloudy.up);
  expect(seen.cloudy.up).toBeGreaterThan(seen.dusk.up);
  expect(seen.dusk.up).toBeGreaterThan(seen.night.up);
  expect(seen.sunny.ground).toBeGreaterThan(seen.cloudy.ground);
  expect(seen.cloudy.ground).toBeGreaterThan(seen.night.ground);
  expect(seen.dusk.ground).toBeGreaterThan(seen.night.ground);
  // Night is dark.
  expect(seen.night.up).toBeLessThan(0.08);
  // Choosing a sky is one undo step, and the fog colour follows it.
  const before = await page.evaluate(() => window.sfm.getLevel()!.environment.fogColor);
  await page.keyboard.press('Control+z');
  const env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env.sky).toBe('dusk');
  expect(env.fogColor).not.toBe(before);
  // Rain still works under any sky.
  await page.evaluate(() => window.sfm.setEnvironment({ rain: true }));
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.face(0, 0.25);
    window.sfm.play.simulate({}, 0.1);
  });
  await page.screenshot({ path: `${SHOTS}/a-sky-dusk-rain.png` });
  await stop(page);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- helpers for files

/** A short WAV file: a tone, `seconds` long. */
function wav(seconds: number, freq = 440): Buffer {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return b;
}

/** A sprite sheet: one row of 32 × 32 frames filled with these colours. */
async function sheetPng(page: Page, colors: string[]): Promise<Buffer> {
  const url = await page.evaluate((colors) => {
    const c = document.createElement('canvas');
    c.width = 32 * colors.length;
    c.height = 32;
    const g = c.getContext('2d')!;
    colors.forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(i * 32 + 2, 2, 28, 30);
    });
    return c.toDataURL('image/png');
  }, colors);
  return Buffer.from(url.split(',')[1], 'base64');
}

/** Press a button that opens a file chooser, and give it these files. */
async function chooseFiles(page: Page, testId: string, files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId(testId).click();
  await (await chooser).setFiles(files);
}

/** A plain lit room (5…16 × 5…12), start at (7, 8) facing east. */
async function room(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 14, 10);
    sfm.placePlayerStart(7, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- sounds

test('sounds: import, listen, map music and replacing game sounds', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'Sounds');
  await openTab(page, 'library');
  // A file that is not a sound is refused with the reason.
  await chooseFiles(page, 'lib-import-sound', [{ name: 'notes.wav', mimeType: 'audio/wav', buffer: Buffer.from('not really a sound') }]);
  await expect(page.getByTestId('notice-dialog')).toContainText('could not be read as sound');
  await page.keyboard.press('Escape');
  // Two real ones at once.
  await chooseFiles(page, 'lib-import-sound', [
    { name: 'Bang.wav', mimeType: 'audio/wav', buffer: wav(0.5, 220) },
    { name: 'Theme.wav', mimeType: 'audio/wav', buffer: wav(2, 330) },
  ]);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound').length)).toBe(2);
  const sounds = await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound'));
  const bang = sounds.find((a) => a.name === 'Bang')!;
  const theme = sounds.find((a) => a.name === 'Theme')!;
  expect(bang.duration).toBeCloseTo(0.5, 1);
  expect(theme.duration).toBeCloseTo(2, 1);
  await expect(page.getByTestId(`sound-${bang.id}`)).toContainText('0.5 s');
  await expect(page.getByTestId(`sound-${bang.id}`)).toContainText('not used yet');
  // Listen: the button shows it playing.
  await page.getByTestId(`sound-play-${theme.id}`).click();
  await expect(page.getByTestId(`sound-play-${theme.id}`)).toHaveClass(/\bon\b/);
  await page.getByTestId(`sound-play-${theme.id}`).click();
  await expect(page.getByTestId(`sound-play-${theme.id}`)).not.toHaveClass(/\bon\b/);
  // Search finds by name.
  await page.getByTestId('lib-search').fill('ban');
  await expect(page.getByTestId(`sound-${bang.id}`)).toBeVisible();
  await expect(page.getByTestId(`sound-${theme.id}`)).toBeHidden();
  await page.getByTestId('lib-search').fill('');
  await page.getByTestId('library').screenshot({ path: `${SHOTS}/a-library-sounds.png` });

  // The map's music.
  await page.keyboard.press('Escape');
  await page.getByTestId('prop-music').selectOption(theme.id);
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.music)).toBe(theme.id);
  await expect(page.getByTestId('prop-music-play')).toBeVisible();
  // Game settings, Sounds: Bang instead of the pistol.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Sounds').click();
  await page.getByTestId('gs-sound-pistol').selectOption(bang.id);
  await page.getByTestId('gs-sounds').screenshot({ path: `${SHOTS}/a-gs-sounds.png` });
  expect(await page.evaluate(() => window.sfm.gameSettings().sounds)).toEqual({ pistol: bang.id });
  await page.getByTestId('game-settings-done').click();
  await openTab(page, 'library');
  await expect(page.getByTestId(`sound-${bang.id}`)).toContainText('used 1×');
  await expect(page.getByTestId(`sound-${theme.id}`)).toContainText('used 1×');

  // In the game: the music plays, and the pistol makes the new sound.
  await play(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.music)).toBe('playing');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.custom)).toEqual(['pistol']);
  const s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.audio.last).toEqual({ id: 'pistol', custom: true });
  // Other sounds are still the game's own.
  const s2 = await page.evaluate(() => {
    window.sfm.play.give('shotgun');
    window.sfm.play.simulate({ weapon: 'shotgun' }, 1.5);
    return window.sfm.play.fire(0.05);
  });
  expect(s2.audio.last).toEqual({ id: 'shotgun', custom: false });
  // The pause menu has a Music switch, remembered for next time.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-menu').getByText('Music', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.play.state()!.audio.musicOn)).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('sfm.play.music'))).toBe('off');
  await page.getByTestId('play-menu').getByText('Music', { exact: true }).click();
  await stop(page);

  // Saved with the project, and in its backup file.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  await page.getByTestId(`sound-play-${bang.id}`).click();
  await expect(page.getByTestId(`sound-play-${bang.id}`)).toHaveClass(/\bon\b/);
  // Deleting a used sound asks first; the game falls back to its own sound.
  await page.getByTestId(`sound-delete-${bang.id}`).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('used in 1 place');
  await page.getByTestId('confirm-ok').click();
  await play(page);
  const s3 = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s3.audio.last).toEqual({ id: 'pistol', custom: false });
  await stop(page);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- sprite sheets

test('sprite sheets: frames, animations, preview, animated decorations and enemy looks', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'Sheets');
  await openTab(page, 'library');
  const png = await sheetPng(page, ['#e02020', '#20d040', '#2050f0', '#f0d020']);
  await chooseFiles(page, 'lib-import-sheet', [{ name: 'Blob.png', mimeType: 'image/png', buffer: png }]);
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  // The frame size is guessed from the picture.
  await expect(page.getByTestId('sheet-frame-w').locator('input')).toHaveValue('32');
  await expect(page.getByTestId('sheet-frame-h').locator('input')).toHaveValue('32');
  await expect(page.getByTestId('sheet-name')).toHaveValue('Blob');
  // No frames yet: cannot save.
  await expect(page.getByTestId('sheet-problems')).toContainText('no frames yet');
  await expect(page.getByTestId('sheet-save')).toBeDisabled();
  // idle: click frames 0 and 1.
  const grid = page.getByTestId('sheet-grid');
  const box = (await grid.boundingBox())!;
  const at = (n: number) => ({ x: (box.width / 4) * (n + 0.5), y: box.height / 2 });
  await grid.click({ position: at(0) });
  await grid.click({ position: at(1) });
  await grid.click({ position: at(3) });
  // Shift-click takes one out again.
  await grid.click({ position: at(3), modifiers: ['Shift'] });
  await expect(page.getByTestId('sheet-frames')).toContainText('0');
  await expect(page.getByTestId('sheet-chip-1')).toBeVisible();
  await expect(page.getByTestId('sheet-chip-2')).toBeHidden();
  // walk: frames 2 and 3, faster.
  await page.getByTestId('sheet-add-anim').click();
  await expect(page.getByTestId('sheet-anim-name')).toHaveValue('walk');
  await grid.click({ position: at(2) });
  await grid.click({ position: at(3) });
  await page.getByTestId('sheet-fps').locator('input').fill('12');
  await page.getByTestId('sheet-fps').locator('input').press('Enter');
  // The preview plays the walk frames.
  await expect.poll(() => page.getByTestId('sheet-preview').getAttribute('data-frame')).toMatch(/^[23]$/);
  await page.screenshot({ path: `${SHOTS}/a-sheet-dialog.png` });
  // A wrong frame size is explained.
  await page.getByTestId('sheet-frame-w').locator('input').fill('48');
  await page.getByTestId('sheet-frame-w').locator('input').press('Enter');
  await expect(page.getByTestId('sheet-problems')).toContainText('not in the picture');
  await page.getByTestId('sheet-frame-w').locator('input').fill('32');
  await page.getByTestId('sheet-frame-w').locator('input').press('Enter');
  await expect(page.getByTestId('sheet-save')).toBeEnabled();
  await page.getByTestId('sheet-save').click();
  await expect(page.getByTestId('sprite-sheet')).toBeHidden();
  const sheet = await page.evaluate(() => window.sfm.art().find((a) => a.sheet)!);
  expect(sheet.sheet).toEqual({
    frameW: 32,
    frameH: 32,
    animations: [
      { name: 'idle', frames: [0, 1], fps: 8, loop: true },
      { name: 'walk', frames: [2, 3], fps: 12, loop: true },
    ],
  });
  await expect(page.getByTestId(`art-${sheet.id}`)).toContainText('sprite sheet · 2 animations, 4 frames');

  // As a decoration it plays its idle animation (red, green, red…).
  await page.evaluate((art) => window.sfm.placeThing(9, 8, 'decoration', { props: { art } }), sheet.id);
  // As the zombie's look it walks with the walk frames.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Looks').click();
  await page.getByTestId('gs-look-enemy_zombie').selectOption(sheet.id);
  await expect(page.getByTestId('gs-look-row-enemy_zombie')).toContainText('Uses walk, idle');
  await page.getByTestId('gs-looks').screenshot({ path: `${SHOTS}/a-gs-looks.png` });
  await page.getByTestId('game-settings-done').click();
  // Facing away, so it stands idle until woken.
  await page.evaluate(() => window.sfm.placeThing(14, 8, 'enemy_zombie', { angle: 0 }));

  await play(page);
  const colors: number[][] = [];
  for (let i = 0; i < 2; i++) {
    const c = await page.evaluate(() => {
      window.sfm.play.face(0, -0.15);
      window.sfm.play.simulate({}, 0.125);
      return window.sfm.play.sample().center;
    });
    colors.push(c);
  }
  await page.screenshot({ path: `${SHOTS}/a-sheet-play.png` });
  const red = (c: number[]) => c[0] > c[1] * 1.5 && c[0] > c[2] * 1.5;
  const green = (c: number[]) => c[1] > c[0] * 1.5 && c[1] > c[2] * 1.5;
  expect(colors.some(red) && colors.some(green)).toBe(true);
  // The zombie stands idle in its own frames, then walks in its walk frames.
  let z = (await page.evaluate(() => window.sfm.play.state()!.enemies[0])).frame;
  expect([`${sheet.id}#0`, `${sheet.id}#1`]).toContain(z);
  z = await page.evaluate(() => {
    window.sfm.play.wakeAll();
    window.sfm.play.simulate({}, 0.4);
    return window.sfm.play.state()!.enemies[0].frame;
  });
  expect([`${sheet.id}#2`, `${sheet.id}#3`]).toContain(z);
  await stop(page);

  // Editing the sheet again keeps the picture and changes the animations.
  await openTab(page, 'library');
  await page.getByTestId(`art-edit-${sheet.id}`).click();
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  await page.getByTestId('sheet-anim-1').click();
  await page.getByTestId('sheet-loop').uncheck({ force: true });
  await page.getByTestId('sheet-save').click();
  await expect(page.getByTestId('sprite-sheet')).toBeHidden();
  expect(await page.evaluate((id) => window.sfm.art().find((a) => a.id === id)!.sheet!.animations[1].loop, sheet.id)).toBe(false);
  expect(errors).toEqual([]);
});

test('sprite sheets: Find frames and directions reads the frame size and the sides, can be corrected and put back', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'Sheet directions');
  await openTab(page, 'library');
  // 4 rows of 4 frames on magenta: a front (symmetric), a figure facing left, the same facing right, a back (symmetric).
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ff00ff';
    g.fillRect(0, 0, 128, 128);
    for (let f = 0; f < 4; f++) {
      const x = f * 32;
      g.fillStyle = '#3060c0';
      g.fillRect(x + 10, 6 + f, 12, 24 - f);
      g.fillStyle = '#c03030';
      g.fillRect(x + 10, 32 + 6, 12, 22);
      g.fillRect(x + 2, 32 + 10, 10, 4);
      g.fillStyle = '#30a040';
      g.fillRect(x + 10, 64 + 6, 12, 22);
      g.fillRect(x + 20, 64 + 10, 10, 4);
      g.fillStyle = '#806020';
      g.fillRect(x + 8, 96 + 6, 16, 22);
    }
    // The right-facing row is the left-facing one mirrored, colours included.
    const left = g.getImageData(0, 32, 128, 32);
    const right = g.createImageData(128, 32);
    for (let f = 0; f < 4; f++)
      for (let y = 0; y < 32; y++)
        for (let xx = 0; xx < 32; xx++) {
          const s = (y * 128 + f * 32 + xx) * 4;
          const d = (y * 128 + f * 32 + 31 - xx) * 4;
          right.data.set(left.data.subarray(s, s + 4), d);
        }
    g.putImageData(right, 0, 64);
    return c.toDataURL('image/png');
  });
  await chooseFiles(page, 'lib-import-sheet', [{ name: 'Turning.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') }]);
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  // The first guess is as before; reading the picture finds 32 × 32 frames and the four sides.
  await expect(page.getByTestId('sheet-frame-w').locator('input')).toHaveValue('64');
  await page.getByTestId('sheet-find').click();
  await expect(page.getByTestId('sheet-frame-w').locator('input')).toHaveValue('32');
  await expect(page.getByTestId('sheet-frame-h').locator('input')).toHaveValue('32');
  await expect(page.getByTestId('sheet-reading-notes')).toContainText('mirror images');
  await expect(page.getByTestId('sheet-reading-role-0')).toHaveValue('front');
  await expect(page.getByTestId('sheet-reading-role-1')).toHaveValue('mirror');
  await expect(page.getByTestId('sheet-reading-role-2')).toHaveValue('side');
  await expect(page.getByTestId('sheet-reading-role-3')).toHaveValue('back');
  await expect(page.getByTestId('sheet-see-through')).toBeVisible();
  // Corrected by hand: row 2 is the side the game shows, row 3 left out.
  await page.getByTestId('sheet-reading-role-1').selectOption('side');
  await page.getByTestId('sheet-reading-role-2').selectOption('mirror');
  // Put back, then read again and save.
  await page.getByTestId('sheet-reading-undo').click();
  await expect(page.getByTestId('sheet-frame-w').locator('input')).toHaveValue('64');
  await expect(page.getByTestId('sheet-reading')).toBeHidden();
  await page.getByTestId('sheet-find').click();
  await page.getByTestId('sheet-reading-name-0').fill('walk');
  await page.getByTestId('sheet-save').click();
  await expect(page.getByTestId('sprite-sheet')).toBeHidden();
  const sheet = await page.evaluate(() => window.sfm.art().find((a) => a.name === 'Turning')!.sheet!);
  expect([sheet.frameW, sheet.frameH]).toEqual([32, 32]);
  expect(sheet.animations.map((a) => [a.name, a.frames])).toEqual([
    ['walk', [0, 1, 2, 3]],
    ['walk-side', [8, 9, 10, 11]],
    ['walk-back', [12, 13, 14, 15]],
  ]);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- texture adjustments

test('adjusting a texture: colours, turn, scale, and it paints like any texture', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'Adjust');
  await openTab(page, 'walls');
  const from = await page.evaluate(() => window.sfm.getCell(4, 4)!.wall);
  await page.getByTestId(`tex-${from}`).click({ button: 'right' });
  await page.getByText('Make an adjusted copy…').click();
  await expect(page.getByTestId('adjust-texture')).toBeVisible();
  await expect(page.getByTestId('adjust-from')).toHaveValue(from);
  const before = await page.evaluate(() => Array.from(document.querySelector<HTMLCanvasElement>('[data-testid="adjust-after"]')!.getContext('2d')!.getImageData(0, 0, 128, 128).data));
  await page.getByTestId('adjust-brightness').fill('60');
  await page.getByTestId('adjust-tint-amount').fill('50');
  await page.getByTestId('adjust-rotate').getByText('90°').click();
  await page.getByTestId('adjust-scale').getByText('2 cells').click();
  await page.getByTestId('adjust-name').fill('Bright bricks');
  const after = await page.evaluate(() => Array.from(document.querySelector<HTMLCanvasElement>('[data-testid="adjust-after"]')!.getContext('2d')!.getImageData(0, 0, 128, 128).data));
  const mean = (a: number[]) => a.reduce((s, v, i) => (i % 4 === 3 ? s : s + v), 0) / (a.length * 0.75);
  expect(mean(after)).toBeGreaterThan(mean(before) + 20);
  await page.screenshot({ path: `${SHOTS}/a-adjust-dialog.png` });
  await page.getByTestId('adjust-save').click();
  await expect(page.getByTestId('adjust-texture')).toBeHidden();
  const tex = await page.evaluate(() => window.sfm.art().find((a) => a.adjust)!);
  expect(tex).toMatchObject({ name: 'Bright bricks', kind: 'texture', category: 'wall', scale: 2 });
  expect(tex.adjust).toMatchObject({ from, brightness: 60, tintAmount: 50, rotate: 90 });
  // It is ready to paint with, and listed with the wall textures, and with the doors.
  await expect(page.getByTestId(`tex-${tex.id}`)).toBeVisible();
  await page.getByTestId(`door-tex-${tex.id}`).click();
  await expect(page.getByTestId(`door-tex-${tex.id}`)).toHaveClass(/\bon\b/);
  await page.evaluate((id) => window.sfm.paint([{ x: 4, y: 7 }, { x: 4, y: 8 }, { x: 4, y: 9 }, { x: 17, y: 7 }, { x: 17, y: 8 }, { x: 17, y: 9 }], 'wall', id), tex.id);
  expect(await page.evaluate(() => window.sfm.getCell(4, 8)!.wall)).toBe(tex.id);
  // Changing it later opens the same window with the same settings.
  await page.getByTestId(`tex-${tex.id}`).dblclick();
  await expect(page.getByTestId('adjust-texture')).toBeVisible();
  await expect(page.getByTestId('adjust-brightness')).toHaveValue('60');
  await page.getByTestId('adjust-scale').getByText('4 cells').click();
  await page.getByTestId('adjust-save').click();
  await expect(page.getByTestId('adjust-texture')).toBeHidden();
  expect(await page.evaluate((id) => window.sfm.art().find((a) => a.id === id)!.scale, tex.id)).toBe(4);
  // In the game.
  await play(page);
  await page.evaluate(() => window.sfm.play.face(0, 0));
  await page.screenshot({ path: `${SHOTS}/a-adjust-play.png` });
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.6);
  await stop(page);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- library: built-in props, search, favourites, reuse

test('library: built-in decorations, search, favourites and copying between projects', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'First');
  // Built-in decorations: placed solid when they usually are.
  await openTab(page, 'decorations');
  await expect(page.getByTestId('deco-deco_barrel')).toBeVisible();
  await page.getByTestId('deco-search').fill('bon');
  await expect(page.getByTestId('deco-deco_bones')).toBeVisible();
  await expect(page.getByTestId('deco-deco_barrel')).toBeHidden();
  await page.getByTestId('deco-search').fill('');
  await page.getByTestId('deco-deco_barrel').click();
  await clickCell(page, 10, 8);
  await page.getByTestId('deco-deco_bones').click();
  await clickCell(page, 12, 10);
  const things = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'decoration').map((t) => t.props));
  expect(things).toEqual([{ art: 'deco_barrel', solid: true }, { art: 'deco_bones' }]);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error'))).toEqual([]);
  await page.getByTestId('editor').screenshot({ path: `${SHOTS}/a-deco-editor.png` });
  await play(page);
  await page.evaluate(() => window.sfm.play.face(0, -0.1));
  await page.screenshot({ path: `${SHOTS}/a-deco-play.png` });
  // The barrel blocks the way.
  const s = await page.evaluate(() => {
    window.sfm.play.teleport(8.5, 8.5);
    window.sfm.play.face(0, 0);
    return window.sfm.play.simulate({ forward: 1 }, 1.5);
  });
  expect(s.x).toBeLessThan(10);
  await stop(page);

  // Favourites: a built-in wall texture goes first, in every project.
  await openTab(page, 'walls');
  const cards = page.getByTestId('tex-grid-wall').locator('.tex-card');
  const last = await cards.last().getAttribute('data-testid');
  await cards.last().click({ button: 'right' });
  await page.getByText('Add to favourites').click();
  await expect(cards.first()).toHaveAttribute('data-testid', last!);
  await expect(page.getByTestId(`fav-${last!.slice(4)}`)).toBeVisible();
  // Search.
  await page.getByTestId('tex-search').fill('zzzz');
  await expect(page.getByText('No built-in textures with that name.')).toBeVisible();
  await page.getByTestId('tex-search').fill('');
  // Collections: a named group, here a hospital set with a wall texture and a gurney.
  await page.getByTestId('tex-wall_hospital').click({ button: 'right' });
  await page.getByText('Add to a collection…').click();
  await page.getByTestId('prompt-dialog').locator('input').fill('Hospital');
  await page.getByTestId('prompt-ok').click();
  await page.getByTestId('tex-show').selectOption('Hospital');
  await expect(page.getByTestId('tex-grid-wall').locator('.tex-card')).toHaveCount(1);
  await expect(page.getByTestId('tex-wall_hospital')).toBeVisible();
  await page.getByTestId('editor').screenshot({ path: `${SHOTS}/a-collection.png` });
  await openTab(page, 'decorations');
  await page.getByTestId('deco-deco_gurney').click({ button: 'right' });
  await page.getByText('Add to a collection…').click();
  await expect(page.getByTestId('prompt-dialog').locator('input')).toHaveValue('Hospital');
  await page.getByTestId('prompt-ok').click();
  await page.getByTestId('deco-show').selectOption('Hospital');
  await expect(page.getByTestId('deco-builtin-grid').locator('.tex-card')).toHaveCount(1);
  // Favourites only.
  await page.getByTestId('deco-show').selectOption('*');
  await expect(page.getByTestId('deco-builtin-grid')).toBeHidden();
  await page.getByTestId('deco-show').selectOption('');
  await openTab(page, 'walls');

  // Something of this project's own to copy later: a sound and a sprite.
  await openTab(page, 'library');
  await chooseFiles(page, 'lib-import-sound', [{ name: 'Door creak.wav', mimeType: 'audio/wav', buffer: wav(0.3) }]);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.length)).toBe(1);
  await page.evaluate(() => window.sfm.addArt('Tiny lamp', 'sprite', Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#ffcc44'))));
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);

  await page.evaluate(() => window.sfm.newProject('Second', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'walls');
  await expect(page.getByTestId('tex-grid-wall').locator('.tex-card').first()).toHaveAttribute('data-testid', last!);
  // Collections are kept across projects too, and can be deleted (what was in them stays).
  await page.getByTestId('tex-show').selectOption('Hospital');
  await expect(page.getByTestId('tex-grid-wall').locator('.tex-card')).toHaveCount(1);
  await page.getByTestId('tex-delete-collection').click();
  await expect(page.getByTestId('tex-show')).toHaveValue('');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.collections')!))).toEqual([]);
  await openTab(page, 'library');
  await page.getByTestId('lib-copy-from').click();
  await expect(page.getByTestId('copy-assets')).toBeVisible();
  await expect(page.getByTestId('copy-assets-from')).toContainText('First');
  await page.getByTestId('copy-assets').getByText('Choose all').click();
  await page.screenshot({ path: `${SHOTS}/a-copy-assets.png` });
  await page.getByTestId('copy-assets-go').click();
  await expect(page.getByTestId('copy-assets')).toBeHidden();
  const copied = await page.evaluate(() => window.sfm.getProject()!.assets.map((a) => `${a.kind}:${a.name}`).sort());
  expect(copied).toEqual(['sound:Door creak', 'sprite:Tiny lamp']);
  const snd = await page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.kind === 'sound')!.id);
  await page.getByTestId(`sound-play-${snd}`).click();
  await expect(page.getByTestId(`sound-play-${snd}`)).toHaveClass(/\bon\b/);
  // Undo takes the copies out again.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getProject()!.assets.length)).toBe(0);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- looks for weapons in hand and objects, dropping files

test('own looks for a weapon in hand and a pickup; files dropped on the library', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page, 'Looks');
  const ids = await page.evaluate(async () => {
    const fill = (c: string) => Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => c));
    const hand = await window.sfm.addArt('Ray gun', 'sprite', fill('#30e0ff'));
    const pack = await window.sfm.addArt('Yellow pack', 'sprite', fill('#ffd800'));
    window.sfm.placeThing(9, 8, 'pickup_health');
    return { hand: hand!, pack: pack! };
  });
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Looks').click();
  await page.getByTestId('gs-look-hand_pistol').selectOption(ids.hand);
  await page.getByTestId('gs-look-pickup_health').selectOption(ids.pack);
  await expect(page.getByTestId('gs-look-row-hand_pistol')).toContainText('One picture for everything');
  expect(await page.evaluate(() => window.sfm.gameSettings().looks)).toEqual({ hand_pistol: ids.hand, pickup_health: ids.pack });
  await page.getByTestId('game-settings-done').click();
  await play(page);
  const s = await page.evaluate(() => window.sfm.play.face(0, -0.17));
  expect(s.viewFrame).toBe(`own/${ids.hand}`);
  const c = (await page.evaluate(() => window.sfm.play.sample())).center;
  await page.screenshot({ path: `${SHOTS}/a-looks-play.png` });
  // The health pack in front is the yellow picture.
  expect(c[0]).toBeGreaterThan(c[2] * 1.6);
  expect(c[1]).toBeGreaterThan(c[2] * 1.4);
  // Firing still works with the own picture.
  const f = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(f.viewFrame).toBe(`own/${ids.hand}`);
  await stop(page);

  // Files dropped on the Asset Library: a sound is added at once.
  await openTab(page, 'library');
  const bytes = [...wav(0.25)];
  await page.evaluate((bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'Dropped.wav', { type: 'audio/wav' }));
    const el = document.querySelector('[data-testid="library"]')!;
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.kind === 'sound')?.name)).toBe('Dropped');
  expect(errors).toEqual([]);
});
