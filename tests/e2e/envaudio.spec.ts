/**
 * Environmental audio in the browser (owner's spatial audio spec, 2026-12-10, section 16): each place sounds like
 * itself (a small room, a big hall, the open air), footsteps follow the floor, doors sound and muffle what is behind
 * them until they open, another floor is heard through the floor (never silenced), the creator's and the player's
 * settings take effect, the editor has its controls, and an exported game opened from a file has all of it.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = resolve('test-results/envaudio');

/** A small room, a tall hall (half its floor metal), a walled yard open to the sky, two rooms with a door, and a room upstairs. */
async function build(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ok = await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    const r = [
      sfm.createRoom(2, 2, 6, 6),
      sfm.createRoom(2, 12, 30, 22, { roomHeight: 32 }),
      sfm.createRoom(34, 2, 13, 13, { ceiling: 'sky', wall: 'wall_brick' }),
      sfm.createRoom(34, 36, 7, 8),
      sfm.createRoom(40, 36, 7, 8),
      sfm.placeDoor(40, 39),
      sfm.placePlayerStart(4, 4, 0),
    ];
    const metal: { x: number; y: number }[] = [];
    for (let x = 17; x <= 30; x++) for (let y = 20; y <= 25; y++) metal.push({ x, y });
    r.push(sfm.paint(metal, 'floor', 'floor_metal_rusted'));
    // Upstairs, right over the small room.
    const up = sfm.addFloor('top');
    r.push(!!up, sfm.createRoom(2, 2, 6, 6));
    sfm.switchFloor(0);
    return r;
  }, name);
  expect(ok.every((x) => x !== false)).toBe(true);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await expect.poll(() => page.evaluate(() => window.sfm.play.acoustics() !== null), { timeout: 20_000 }).toBe(true);
}

const at = (page: Page, x: number, y: number, floor = 0) =>
  page.evaluate(
    ([x, y, floor]) => {
      window.sfm.play.teleport(x, y, floor);
      window.sfm.play.simulate({}, 0.3);
      return window.sfm.play.acoustics()!;
    },
    [x, y, floor] as const,
  );

test('rooms, footsteps, doors, walls and floors sound as they are built', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await build(page, 'Env audio');
  await play(page);

  // The probe is in the game state too.
  const st = await page.evaluate(() => window.sfm.play.state()!.audio.env);
  expect(st?.on).toBe(true);

  // Scenario 1/3/5: a small room, a tall hall and the open air.
  const small = await at(page, 4.5, 4.5);
  expect(['small-room', 'room', 'basement', 'container']).toContain(small.room);
  const hall = await at(page, 10.5, 22.5);
  expect(['hall', 'warehouse', 'hangar', 'industrial']).toContain(hall.room);
  expect(hall.rt60).toBeGreaterThan(small.rt60);
  const yard = await at(page, 40.5, 8.5);
  expect(yard.outdoor).toBe(true);
  expect(['outdoor', 'courtyard']).toContain(yard.room);
  expect(yard.rt60).toBeLessThan(hall.rt60);

  // Scenario 10: footsteps by the floor: concrete, then the metal half of the hall.
  const steps = (x: number) =>
    page.evaluate((x) => {
      window.sfm.play.teleport(x, 22.5);
      window.sfm.play.face(0);
      window.sfm.play.simulate({ forward: 1 }, 1.6);
      return window.sfm.play
        .acoustics()!
        .last.filter((p) => p.category === 'footstep')
        .map((p) => p.id);
    }, x);
  const onConcrete = await steps(5.5);
  expect(onConcrete.length).toBeGreaterThan(0);
  expect(onConcrete.at(-1)).toBe('step-concrete');
  const onMetal = await steps(19.5);
  expect(onMetal.at(-1)).toMatch(/^step-(metal|grate)$/);

  // Scenario 8: a closed door muffles the next room (never silent); open, it is clearer and comes through the doorway.
  await at(page, 37.5, 39.5);
  const shut = await page.evaluate(() => window.sfm.play.hear(43.5, 39.5));
  expect(shut).not.toBeNull();
  expect(shut!.occlusion).toBeGreaterThan(0.3);
  expect(shut!.vol).toBeGreaterThan(0);
  expect(['door', 'wall']).toContain(shut!.via);
  // Open it: the door's sound is placed, as a door.
  const doorSounds = await page.evaluate(() => {
    window.sfm.play.teleport(39.4, 39.5);
    window.sfm.play.face(0);
    window.sfm.play.use(1);
    return window.sfm.play
      .acoustics()!
      .last.filter((p) => p.category === 'door')
      .map((p) => p.id);
  });
  expect(doorSounds.some((id) => /^door-/.test(id))).toBe(true);
  const open = await page.evaluate(() => {
    window.sfm.play.teleport(37.5, 39.5);
    window.sfm.play.simulate({}, 0.2);
    return window.sfm.play.hear(43.5, 39.5);
  });
  expect(open!.vol).toBeGreaterThan(shut!.vol);
  expect(['opening', 'direct']).toContain(open!.via);

  // Scenario 9: the room upstairs through the floor: muffled, never silent.
  await at(page, 4.5, 4.5);
  const above = await page.evaluate(() => window.sfm.play.hear(4.5, 5.5, 13));
  expect(above!.via).toBe('floor');
  expect(above!.occlusion).toBeGreaterThan(0.5);
  expect(above!.vol).toBeGreaterThan(0);

  // The player's own choices: quality and reverb while playing.
  const q = await page.evaluate(() => {
    window.sfm.play.setAudioPrefs({ quality: 'low', reverb: 0.5 });
    return window.sfm.play.acoustics()!.quality;
  });
  expect(q).toBe('low');

  // The creator turns it all off: the game plays its sounds as it always did.
  await page.evaluate(() => window.sfm.play.stop());
  await page.evaluate(() => window.sfm.setAudio({ environment: false, occlusion: false, spatial: false }));
  expect(await page.evaluate(() => window.sfm.audioSettings().environment)).toBe(false);
  await play(page);
  const off = await at(page, 10.5, 22.5);
  expect(off.on).toBe(false);
  expect(off.convolvers).toBe(0);
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('the editor sets the environmental audio, a map sound and a weapon sound, with undo', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await build(page, 'Env audio editor');

  // Game settings → Sounds.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Sounds').click();
  await expect(page.getByTestId('gs-audio')).toBeVisible();
  await page.getByTestId('gs-audio-footsteps').uncheck({ force: true });
  expect(await page.evaluate(() => window.sfm.audioSettings().footsteps)).toBe(false);
  await page.getByTestId('gs-audio-cat').selectOption('explosion');
  await page.getByTestId('gs-audio-cat-tweak-reverb').fill('150');
  await page.getByTestId('gs-audio-cat-tweak-reverb').press('Enter');
  await expect.poll(() => page.evaluate(() => window.sfm.audioSettings().sounds['cat:explosion']?.reverb)).toBe(150);
  await page.getByTestId('gs-audio-cat-listen-play').click();
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('gs-audio').screenshot({ path: `${OUT}/gs-audio.png` });
  // Weapons → the pistol's Sound….
  await page.getByTestId('game-settings-tabs').getByText('Weapons').click();
  await page.getByTestId('gs-weapon-pistol-sound').click();
  await expect(page.getByTestId('gs-wsound-pistol')).toBeVisible();
  await page.getByTestId('gs-wsound-pistol-editor-volume').fill('80');
  await page.getByTestId('gs-wsound-pistol-editor-volume').press('Enter');
  await expect.poll(() => page.evaluate(() => window.sfm.gameSettings().weapons.pistol?.sound?.volume)).toBe(80);
  await page.getByTestId('gs-wsound-pistol').screenshot({ path: `${OUT}/gs-weapon-sound.png` });
  await page.getByTestId('game-settings-done').click();

  // Map properties → Sound of this map.
  await page.getByTestId('map-sound').scrollIntoViewIfNeeded();
  await page.getByTestId('prop-acoustic-room').selectOption('tunnel');
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.acoustics)).toEqual({ room: 'tunnel' });
  await page.getByTestId('prop-acoustic-materials').click();
  await page.getByTestId('prop-acoustic-material-floor_metal_rusted').selectOption('wood');
  await page.getByTestId('map-sound').screenshot({ path: `${OUT}/map-sound.png` });
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.acoustics)).toEqual({ room: 'tunnel', materials: { floor_metal_rusted: 'wood' } });
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.acoustics)).toEqual({ room: 'tunnel' });

  // In the game: the map is heard as a tunnel everywhere.
  await play(page);
  expect((await at(page, 4.5, 4.5)).room).toBe('tunnel');
  await page.evaluate(() => window.sfm.play.stop());

  // Back to automatic, and the script calls check what they are given.
  expect(await page.evaluate(() => window.sfm.setEnvironment({ acoustics: null } as never))).toBe(true);
  expect(await page.evaluate(() => 'acoustics' in window.sfm.getLevel()!.environment)).toBe(false);
  const errs = await page.evaluate(() => {
    const out: string[] = [];
    const tryIt = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        out.push(String(e));
      }
    };
    tryIt(() => window.sfm.setEnvironment({ acoustics: { room: 'cathedral' } } as never));
    tryIt(() => window.sfm.setAudio({ reverb: 500 }));
    tryIt(() => window.sfm.setSoundTweak('cat:nothing', { volume: 50 }));
    return out;
  });
  expect(errs).toHaveLength(3);
  expect(errs[0]).toMatch(/room/);
  expect(errs[1]).toMatch(/reverb/);
  expect(errs[2]).toMatch(/kind of sound/);
  expect(errors).toEqual([]);
});

test('an exported game opened from a file has the environmental audio', async ({ browser }) => {
  test.setTimeout(150_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await build(page, 'Env audio export');
  await page.evaluate(() => {
    window.sfm.setAudio({ reverb: 150 });
    window.sfm.setEnvironment({ acoustics: { decay: 140 } });
  });
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Env audio export.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');

  // Opened from the file, with no network at all.
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await game.getByTestId('title-new').click();
  for (
    let i = 0;
    i < 6 &&
    (await game
      .getByTestId('story-next')
      .isVisible()
      .catch(() => false));
    i++
  )
    await game.getByTestId('story-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.audio.env?.on ?? null), { timeout: 20_000 }).toBe(true);
  const probe = await at(game, 10.5, 22.5);
  expect(['hall', 'warehouse', 'hangar', 'industrial']).toContain(probe.room);
  const shut = await game.evaluate(() => {
    window.sfm.play.teleport(37.5, 39.5);
    window.sfm.play.simulate({}, 0.2);
    return window.sfm.play.hear(43.5, 39.5);
  });
  expect(shut!.occlusion).toBeGreaterThan(0.3);
  expect(errors).toEqual([]);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
