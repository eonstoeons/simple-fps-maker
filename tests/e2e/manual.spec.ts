/**
 * Takes the pictures for the user manual (docs/manual/images). Not part of the
 * normal test run: `npm run manual:shots` (SFM_MANUAL=1) runs it after a build.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { cellPoint, openTab, markMapsFor, titleButton } from './helpers';

const DIR = 'docs/manual/images';
test.skip(!process.env.SFM_MANUAL, 'Only when making the manual (npm run manual:shots).');
test.use({ viewport: { width: 1280, height: 800 } });

async function shot(page: Page, name: string, target?: Locator): Promise<void> {
  await page.waitForTimeout(350);
  const opts = { path: `${DIR}/${name}.jpg`, type: 'jpeg' as const, quality: 82, animations: 'disabled' as const };
  if (target) await target.screenshot(opts);
  else await page.screenshot(opts);
}

/** The demo project used all through the manual. */
async function demo(page: Page) {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Relay Station', 'empty');
    sfm.createRoom(2, 2, 14, 12);
    sfm.createRoom(15, 2, 14, 12);
    sfm.createRoom(32, 3, 12, 10);
    sfm.connect({ x: 28, y: 8 }, { x: 32, y: 8 }, { width: 1 });
    sfm.placeDoor(15, 10);
    sfm.placeWindow(15, 5, 'small');
    sfm.placeWindow(15, 7, 'large');
    sfm.placePlayerStart(5, 7, 0);
    sfm.placeThing(8, 10, 'weapon_shotgun');
    sfm.placeThing(11, 4, 'pickup_health');
    sfm.placeThing(22, 6, 'enemy_soldier');
    sfm.placeThing(25, 11, 'enemy_zombie');
    sfm.placeThing(38, 6, 'enemy_demon');
    sfm.placeThing(42, 8, 'exit');
    sfm.placeThing(3, 7, 'sign', { angle: 180, props: { template: 'exit', text: 'EXIT' } });
    const floor = sfm.floors()[0].id;
    const intro = sfm.story.addSequence(
      'Opening',
      [
        { title: 'Relay Station', subtext: 'Ridge 4 · 02:40', text: 'The relay went quiet at midnight. You were sent to find out why.' },
        { title: 'No answer', text: 'The radio only gives back static. The door is open.' },
      ],
      { speak: false },
    );
    sfm.story.setMapStory({ intro });
    const diary = sfm.story.addDocument('Technician’s diary', {
      kind: 'diary',
      title: 'Night log',
      author: 'J. Okafor',
      date: '14 March',
      pages: [
        { text: '# Night log\nThe signal came back at **02:10**, louder than before.\n\nI am going to look at the dish.', image: null },
        { text: 'If you find this, do not open the east door.', image: null },
      ],
    });
    const log = sfm.story.addDocument('Station log', {
      kind: 'computer',
      title: 'RELAY LOG',
      pages: [{ text: '02:10  Signal strength 340%\n02:14  Dish motor fault', image: null }],
    });
    const note = sfm.placeThing(6, 4, 'document', { props: { doc: diary } });
    sfm.placeThing(3, 11, 'terminal', { angle: 180, props: { doc: log } });
    const idol = sfm.placeThing(40, 5, 'artifact', { props: { name: 'Signal core', text: 'It hums in your hand.', art: 'artifact_device', key: 'blue' } });
    const cut = sfm.story.addCutscene('Something moves', [
      { do: 'camera', floor, x: 26.5, y: 7.5, angle: 180, pitch: 0, seconds: 1.5 },
      { do: 'text', text: 'Something moves in the next room.', seconds: 3 },
    ]);
    sfm.story.addEvent('Into the second room', { kind: 'enter', area: { floor, x: 16, y: 3, w: 3, h: 10 } }, [
      { do: 'message', text: 'You hear footsteps.' },
      { do: 'cutscene', id: cut },
    ]);
    const map = sfm.getProject()!.levels[0].id;
    sfm.addMap('starter-room', 'The Dish');
    sfm.switchMap(map);
    const levels = sfm.getProject()!.levels.map((l) => l.id);
    const ep = sfm.story.addEpisode('Episode 1: Static', levels, { description: 'Find out why the relay went quiet.' });
    const camp = sfm.story.addCampaign('Relay Station', [ep], { description: 'A short story in two maps.' });
    return { intro, diary, log, note, idol, cut, ep, camp, map };
  });
}

test('manual pictures', async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(DIR, { recursive: true });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.getByTestId('new-project').click();
  await shot(page, 'new-project');
  await page.keyboard.press('Escape');
  const ids = await demo(page);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.save());
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await shot(page, 'home');
  await page.evaluate(async () => {
    const p = window.sfm.listProjects()[0];
    await window.sfm.openProject(p.id);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 40, y: 40 }));

  // The editor.
  await page.evaluate(() => window.sfm.setTool('select'));
  await openTab(page, 'maps');
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await shot(page, 'editor');
  await shot(page, 'toolbar', page.getByTestId('toolbar'));
  await shot(page, 'tools', page.getByTestId('tool-strip'));
  // Moving around: the Grab tool and the scroll bars, zoomed in so there is more to scroll.
  await page.keyboard.press('m');
  await page.evaluate(() => window.sfm.setView({ zoom: 30, x: -120, y: 10 }));
  await page.getByTestId('map-scroll-x-thumb').hover();
  await shot(page, 'moving-around');
  await page.mouse.move(5, 400);
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 40, y: 40 }));
  await page.keyboard.press('r');
  await shot(page, 'room-tool');
  await openTab(page, 'walls');
  await shot(page, 'textures');
  await openTab(page, 'enemies');
  await shot(page, 'enemies');
  await openTab(page, 'objects');
  await shot(page, 'objects');
  // Doors and windows.
  await openTab(page, 'maps');
  await page.evaluate(() => window.sfm.setView({ zoom: 34, x: -160, y: 20 }));
  await page.keyboard.press('w');
  await shot(page, 'windows');
  await page.keyboard.press('d');
  await shot(page, 'doors');
  // Select an enemy to see its properties.
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 40, y: 40 }));
  await page.keyboard.press('v');
  const soldier = await cellPoint(page, 22, 6);
  await page.mouse.click(soldier.x, soldier.y);
  await shot(page, 'properties');
  await page.keyboard.press('Escape');
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'problems');
  await page.getByTestId('bottom-tab-problems').click();
  await page.getByTestId('open-game-settings').click();
  await shot(page, 'game-settings');
  await page.getByTestId('game-settings-tabs').getByText('Phone controls').click();
  await shot(page, 'phone-settings');
  await page.getByTestId('gs-touch-edit').click();
  await shot(page, 'phone-layout');
  await page.getByTestId('tle-done').click();
  await page.keyboard.press('Escape');

  // Story.
  await openTab(page, 'story');
  await shot(page, 'story-tab');
  await page.getByTestId('story-events').scrollIntoViewIfNeeded();
  await shot(page, 'story-lists');
  await page.getByTestId(`story-seqs-open-${ids.intro}`).click();
  await shot(page, 'story-sequence-editor');
  await page.getByTestId('story-seq-done').click();
  await page.getByTestId(`story-docs-open-${ids.diary}`).click();
  await shot(page, 'document-editor');
  await page.getByTestId('story-doc-preview').click();
  await shot(page, 'document-preview');
  await page.getByTestId('doc-close').click();
  await page.getByTestId('story-doc-done').click();
  const ev = await page.evaluate(() => window.sfm.getLevel()!.story.events[0].id);
  await page.getByTestId(`story-events-open-${ev}`).click();
  await shot(page, 'event-editor');
  await page.getByTestId('event-pick-area').click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await shot(page, 'pick-on-map');
  await page.getByTestId('pick-cancel').click();
  await page.getByTestId('story-event-done').click();
  await page.getByTestId(`story-cutscenes-open-${ids.cut}`).click();
  await shot(page, 'cutscene-editor');
  await page.getByTestId('story-cutscene-done').click();
  // A sign's properties.
  await page.keyboard.press('v');
  const sign = await cellPoint(page, 3, 7);
  await page.mouse.click(sign.x, sign.y);
  await shot(page, 'sign-properties');
  await page.keyboard.press('Escape');

  // Episodes and campaigns.
  await openTab(page, 'campaigns');
  await shot(page, 'campaigns-tab');
  await page.getByTestId(`episode-${ids.ep}-open`).click();
  await shot(page, 'episode-editor');
  await page.getByTestId('episode-done').click();
  await page.getByTestId(`campaign-${ids.camp}-open`).click();
  await shot(page, 'campaign-editor');
  await page.getByTestId('campaign-done').click();

  // Export window.
  await page.getByTestId('export-button').click();
  await shot(page, 'export');
  await page.getByTestId('export-platform-android').click();
  await shot(page, 'export-android');
  await page.getByTestId('export-platform-html').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('export-go').click();
  const game = test.info().outputPath('Relay Station.html');
  await (await download).saveAs(game);
  await page.keyboard.press('Escape');

  // Bringing in parts of another project (here, the game just exported).
  await openTab(page, 'maps');
  await page.getByTestId('import-maps-file').setInputFiles(game);
  await expect(page.getByTestId('import-parts-dialog')).toBeVisible();
  await page.getByTestId('import-parts-levels').locator('input[type=checkbox]').first().check();
  await page.getByTestId('import-parts-sequences').locator('input[type=checkbox]').first().check();
  // The export's "Saved … to your downloads" note goes first (it covered the window in the picture).
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await shot(page, 'import-parts');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('import-parts-dialog')).toBeHidden();
  await openTab(page, 'campaigns');

  // Playing: the title screen, the opening, the map.
  await page.getByTestId(`campaign-${ids.camp}-play`).click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await shot(page, 'title-screen');
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card')).toBeVisible();
  await shot(page, 'episode-card');
  await page.getByTestId('episode-card-go').click();
  await expect(page.getByTestId('story-sequence')).toBeVisible();
  await shot(page, 'game-slide');
  await page.getByTestId('story-skip').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const at = (x: number, y: number, a: number) =>
    page.evaluate(([x, y, a]) => (window.sfm.play.teleport(x, y), window.sfm.play.face(a), window.sfm.play.simulate({}, 0.05)), [x, y, a] as const);
  await at(10, 7.5, 0);
  await shot(page, 'game-window');
  await at(7, 7.5, 180);
  await shot(page, 'game-sign');
  await at(6.5, 5.6, 270);
  await shot(page, 'game-prompt');
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await shot(page, 'game-note');
  await page.getByTestId('doc-close').click();
  await at(3.6, 11.5, 180);
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await shot(page, 'game-computer');
  await page.keyboard.press('Escape');
  await at(17.5, 8.5, 0);
  await page.evaluate(() => window.sfm.play.simulate({}, 2.2));
  await expect(page.getByTestId('cutscene-caption')).toBeVisible();
  await shot(page, 'game-cutscene');
  await page.getByTestId('cutscene-skip').click();
  await at(39.2, 5.5, 0);
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('artifact-view')).toBeVisible();
  await shot(page, 'game-artifact');
  await page.getByTestId('artifact-take').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await shot(page, 'pause-menu');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  test('manual pictures: phone', async ({ page }) => {
    mkdirSync(DIR, { recursive: true });
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Phone', 'courtyard-house');
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'on'));
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await page.evaluate(() => window.sfm.play.give('shotgun'));
    await shot(page, 'phone-game');
  });
});

test('manual pictures: lifts, secrets, teleporters and power-ups', async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(DIR, { recursive: true });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pump House', 'empty');
    const cellsIn = (x0: number, y0: number, x1: number, y1: number) => {
      const r: { x: number; y: number }[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.push({ x, y });
      return r;
    };
    sfm.createRoom(2, 2, 16, 12, { roomHeight: 24, wall: 'wall_bunker', floor: 'floor_metal' }); // inside x 3..16, y 3..12
    sfm.placePlayerStart(4, 7, 0);
    sfm.select(cellsIn(13, 3, 16, 12));
    sfm.setHeights({ floorHeight: 16 });
    sfm.setLift(cellsIn(11, 6, 12, 7), { to: 16, wait: 4 });
    const sw = sfm.placeThing(5, 3, 'switch', { angle: 270 })!;
    sfm.linkSwitch(sw, 11, 6);
    sfm.setHazard(cellsIn(6, 9, 10, 12), 'lava');
    sfm.setLightEffect(cellsIn(6, 9, 10, 12), 'fire');
    sfm.setLightEffect(cellsIn(3, 3, 5, 5), 'flicker');
    sfm.setSecret(cellsIn(15, 11, 16, 12));
    sfm.placeThing(16, 12, 'power_mega');
    sfm.placeThing(7, 4, 'barrel');
    sfm.placeThing(8, 4, 'barrel');
    sfm.placeThing(4, 11, 'power_suit');
    sfm.placeThing(9, 7, 'power_speed');
    sfm.placeTeleporter(3, 12, 15, 4, { angle: 180 });
    sfm.createRoom(21, 2, 14, 12, { floorHeight: 16, roomHeight: 16, wall: 'wall_rust', floor: 'floor_metal' });
    sfm.connect({ x: 16, y: 8 }, { x: 22, y: 8 }, { width: 2 });
    sfm.placeThing(31, 8, 'enemy_boss', { angle: 180 });
    sfm.placeThing(33, 4, 'exit');
    sfm.setView({ zoom: 26, x: 40, y: 40 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });

  // The Special settings of a lift cell.
  await page.keyboard.press('v');
  await page.evaluate(() =>
    window.sfm.select([
      { x: 11, y: 6 },
      { x: 12, y: 6 },
      { x: 11, y: 7 },
      { x: 12, y: 7 },
    ]),
  );
  await page.getByTestId('prop-special').scrollIntoViewIfNeeded();
  await shot(page, 'special');
  // A teleporter's properties.
  await page.keyboard.press('Escape');
  const pad = await cellPoint(page, 3, 12);
  await page.mouse.click(pad.x, pad.y);
  await expect(page.getByTestId('prop-teleport-to')).toBeVisible();
  await shot(page, 'teleporter');
  await page.keyboard.press('Escape');
  // Copy and paste: the copy follows the mouse.
  await page.evaluate(() => {
    const cells: { x: number; y: number }[] = [];
    for (let y = 3; y <= 5; y++) for (let x = 3; x <= 9; x++) cells.push({ x, y });
    window.sfm.select(cells);
  });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.evaluate(() => window.sfm.setView({ zoom: 17, x: 30, y: 40 }));
  const to = await cellPoint(page, 23, 4);
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await shot(page, 'paste');
  await page.keyboard.press('Escape');
  // Power-ups in the library, and their settings.
  await openTab(page, 'powerups');
  await shot(page, 'powerups-tab');
  await page.getByTestId('powerups-settings').click();
  await expect(page.getByTestId('gs-powerups')).toBeVisible();
  await shot(page, 'powerup-settings');
  await page.keyboard.press('Escape');

  // In the game.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const at = (x: number, y: number, a: number, pitch = 0) =>
    page.evaluate(([x, y, a, p]) => (window.sfm.play.teleport(x, y), window.sfm.play.face(a, p), window.sfm.play.simulate({}, 0.4)), [x, y, a, pitch] as const);
  // The lift on its way up, seen from across the room.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(11.5, 6.5);
    p.face(0);
    p.use(0.05);
    p.teleport(6.5, 8.5);
  });
  await at(6.5, 8.5, -15, 0.05);
  expect(await page.evaluate(() => window.sfm.play.state()!.lifts[0].pos)).toBeGreaterThan(4);
  await shot(page, 'game-lift');
  await at(4.5, 9.5, 0, -0.25);
  await shot(page, 'game-lava');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('automap')).toBeVisible();
  await shot(page, 'game-automap');
  await page.keyboard.press('Tab');
  await at(9.5, 7.5, 0);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(4.5, 11.5);
    p.simulate({}, 0.1);
    p.teleport(24.5, 8.5, 0);
    p.face(0);
    p.wakeAll();
    p.setCondition(100, 50);
    p.simulate({}, 0.6);
  });
  await shot(page, 'game-boss');
});

test('manual pictures: multiplayer (Advanced mode)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Relay Arena', 'empty');
    sfm.createRoom(2, 2, 16, 12, { roomHeight: 24 });
    sfm.createRoom(21, 2, 14, 12, { roomHeight: 24 });
    sfm.connect({ x: 17, y: 7 }, { x: 21, y: 7 }, { width: 2 });
    sfm.placePlayerStart(4, 7, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true } });
    for (const [x, y, a] of [
      [16, 3, 180],
      [16, 12, 180],
      [32, 4, 180],
      [32, 11, 180],
    ] as const)
      sfm.placeThing(x, y, 'start_dm', { angle: a });
    sfm.placeThing(9, 4, 'start_red', { angle: 0 });
    sfm.placeThing(9, 11, 'start_blue', { angle: 0 });
    sfm.placeThing(5, 10, 'start_coop', { angle: 0 });
    sfm.placeThing(33, 7, 'horde_spawn');
    sfm.placeThing(10, 7, 'weapon_shotgun');
    sfm.placeThing(27, 7, 'weapon_rocket');
    sfm.placeThing(24, 4, 'pickup_health');
    sfm.placeThing(24, 11, 'pickup_armor');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The Multiplayer tab of the library, with the starts on the map.
  await openTab(page, 'multiplayer');
  await page.getByTestId('thing-start_dm').click();
  await shot(page, 'mp-library');
  // Game settings → Multiplayer.
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.setTool('select'));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Multiplayer').click();
  await expect(page.getByTestId('gs-multiplayer')).toBeVisible();
  await shot(page, 'mp-settings', page.getByTestId('game-settings'));
  await page.getByTestId('game-settings-done').click();
  // The Multiplayer menu and a host's lobby with an invite.
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'team');
  await markMapsFor(page, 'deathmatch');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('team')).click();
  await page.getByTestId('mp-name').fill('Sam');
  await shot(page, 'mp-menu');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-team').click();
  await page.getByTestId('mp-add-bot').click();
  await page.getByTestId('mp-add-bot').click();
  await page.getByTestId('mp-add-bot').click();
  await page.getByTestId('mp-invite').click();
  await expect(page.getByTestId('mp-invite-code')).not.toHaveValue('');
  await shot(page, 'mp-lobby');
  await page.getByTestId('mp-close').click();
  // A deathmatch against bots, with the score table.
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  await page.getByTestId('mp-bots').fill('4');
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.setCondition(100, 100);
    p.simulate({}, 14);
    p.setCondition(100, 100);
  });
  await page.evaluate(() => {
    const p = window.sfm.play;
    const m = p.match()!;
    const bot = m.fighters.find((f) => f.kind === 'bot' && !f.dead)!;
    const me = p.state()!;
    p.face((Math.atan2(bot.y - me.y, bot.x - me.x) * 180) / Math.PI);
  });
  await shot(page, 'mp-game');
  await page.keyboard.down('Tab');
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await shot(page, 'mp-scores');
  await page.keyboard.up('Tab');
});

test('manual pictures: bows and crossbows, aiming, the flashlight, new enemies, theme packs', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Relay Armory', 'empty');
    sfm.createRoom(2, 2, 22, 12, { roomHeight: 32 });
    sfm.placePlayerStart(4, 8, 0);
    for (const [i, w] of (['longbow', 'recurve', 'crossbow', 'repeater', 'sniper', 'grenade'] as const).entries()) sfm.placeThing(6 + i * 2, 4, `weapon_${w}`);
    for (const [i, e] of (['alien', 'gunner', 'hound', 'bloater'] as const).entries()) {
      const id = sfm.placeThing(16 + (i % 2) * 3, 6 + Math.floor(i / 2) * 4, `enemy_${e}`, { angle: 180 })!;
      // Posing for the picture: they stay where they are and do no harm.
      sfm.setThingProps(id, { ambush: true, speed: 0, damage: 0, aggression: 0 });
    }
    sfm.placeThing(14, 12, 'decoration', { props: { art: 'deco_brazier' } });
    sfm.placeThing(3, 3, 'charger', { angle: 270 });
    sfm.placeThing(5, 3, 'medic_station', { angle: 270 });
    sfm.setGameSettings({ aim: { mode: 'hold' } });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The weapons tab in its three groups, and the theme packs on the walls tab.
  await openTab(page, 'weapons');
  await shot(page, 'weapons-tab');
  await openTab(page, 'walls');
  await page.getByTestId('tex-pack-scifi').click();
  await shot(page, 'library-packs');
  await page.getByTestId('tex-pack-all').click();
  // Game settings: arrows and bolts, aiming, the flashlight.
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.setTool('select'));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
  await page.getByTestId('gs-weapon-longbow-more').click();
  await page.getByTestId('gs-archery-longbow').scrollIntoViewIfNeeded();
  await shot(page, 'archery-settings', page.getByTestId('game-settings'));
  await page.getByTestId('game-settings-tabs').getByText('Aiming', { exact: true }).click();
  await shot(page, 'aiming-settings', page.getByTestId('game-settings'));
  await page.getByTestId('game-settings-tabs').getByText('Flashlight', { exact: true }).click();
  await shot(page, 'flashlight-settings', page.getByTestId('game-settings'));
  await page.getByTestId('game-settings-done').click();

  // In the game: a bow at full draw, the sniper scope, the flashlight, the new enemies.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.give('longbow');
    p.simulate({ weapon: 'longbow' }, 0.8);
    p.teleport(8.5, 8.5);
    p.face(0);
    p.simulate({ fire: true }, 1.4);
  });
  await shot(page, 'game-bow');
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 0.3);
    p.give('sniper');
    p.simulate({ weapon: 'sniper' }, 0.8);
    p.simulate({ aim: true }, 0.4);
  });
  await shot(page, 'game-scope');
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 0.4);
    p.give('crossbow');
    p.simulate({ weapon: 'crossbow' }, 0.8);
    p.teleport(11.5, 9.5);
    p.face(0);
    p.flashlight();
    p.simulate({}, 0.1);
  });
  await shot(page, 'game-enemies');
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(4.5, 4.4);
    p.face(270, -0.1);
    p.simulate({}, 0.1);
  });
  await shot(page, 'game-stations');
});

test('manual pictures: the Animation studio', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Studio Demo', 'empty');
    sfm.createRoom(2, 2, 18, 10, { roomHeight: 32 });
    sfm.placePlayerStart(4, 7, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  await page.getByTestId('lib-new-animation').click();
  await page.getByTestId('st-kind-enemy').click();
  await shot(page, 'studio-start', page.getByTestId('studio'));
  // A small walking robot, drawn by script on three layers.
  await page.evaluate(() => {
    const st = window.studio;
    const pic = st.open({ kind: 'enemy', w: 40, h: 48, name: 'Scrap walker' });
    const walk = pic.animations.find((a) => a.name === 'walk')!.frames;
    const steps = [-4, -1, 4, 1];
    const draw = (f: number, swing: number) => {
      // Legs (bottom layer).
      st.rect(14 + swing, 32, 17 + swing, 46, '#4a4f57', { frame: f, layer: 0, filled: true });
      st.rect(22 - swing, 32, 25 - swing, 46, '#3b3f46', { frame: f, layer: 0, filled: true });
      st.rect(12 + swing, 45, 18 + swing, 47, '#2a2d33', { frame: f, layer: 0, filled: true });
      st.rect(21 - swing, 45, 27 - swing, 47, '#2a2d33', { frame: f, layer: 0, filled: true });
      // Body and arms.
      st.rect(10, 16, 29, 33, '#8a6a3a', { frame: f, layer: 1, filled: true });
      st.rect(10, 16, 29, 33, '#5a4424', { frame: f, layer: 1 });
      st.rect(13, 20, 26, 23, '#c9a060', { frame: f, layer: 1, filled: true });
      st.rect(5, 17 - swing / 2, 9, 30 - swing / 2, '#6e7480', { frame: f, layer: 1, filled: true });
      st.rect(30, 17 + swing / 2, 34, 30 + swing / 2, '#6e7480', { frame: f, layer: 1, filled: true });
      // Head and its eye (top layer).
      st.ellipse(12, 2, 27, 15, '#9aa2ad', { frame: f, layer: 2, filled: true });
      st.ellipse(12, 2, 27, 15, '#5d636c', { frame: f, layer: 2 });
      st.rect(15, 7, 24, 10, '#1a1c20', { frame: f, layer: 2, filled: true });
      st.rect(17 + (swing > 0 ? 2 : 0), 8, 20 + (swing > 0 ? 2 : 0), 9, '#ff4a2a', { frame: f, layer: 2, filled: true });
    };
    walk.forEach((f, i) => draw(f, steps[i]));
    draw(0, 0);
    st.setAnimation('walk', walk, { fps: 6 });
    st.select({ animation: 'walk', frame: walk[2], layer: 2 });
  });
  await shot(page, 'studio-window', page.getByTestId('studio'));
  await page.evaluate(async () => {
    await window.studio.save({ useFor: 'enemy_soldier' });
    window.studio.close();
    const id = window.sfm.placeThing(14, 7, 'enemy_soldier', { angle: 180 })!;
    window.sfm.setThingProps(id, { damage: 0, ambush: true });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(9.5, 7.5);
    p.face(0);
    p.simulate({}, 0.9);
  });
  await shot(page, 'studio-game');
});

test('manual pictures: dialogue and narration', async ({ page }) => {
  test.setTimeout(120_000);
  // The device voice ends at once, so lines show the same way every time.
  await page.addInitScript(() => {
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.speak = (u: SpeechSynthesisUtterance) => setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 50);
    speechSynthesis.cancel = () => {};
  });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Relay Station', 'empty');
    sfm.createRoom(2, 2, 20, 10);
    sfm.placePlayerStart(4, 7, 0);
    const control = sfm.addSpeaker('Control', { style: 'radio', radio: true, pitch: 0.8, color: '#7dff9a' });
    const vance = sfm.addSpeaker('Dr. Vance', { color: '#ffb35a' });
    const d = sfm.addDialogue('Intercom: the sealed door');
    sfm.addLine(d, 'This is Control. Can you hear me?', { speaker: control });
    const ask = sfm.addLine(d, 'The east door is sealed. Want me to open it?', { speaker: control });
    const yes = sfm.addLine(d, 'Opening it now. Stay sharp.', { speaker: control, set: { door_open: true }, next: 'end' });
    const no = sfm.addLine(d, 'Suit yourself. I will be here.', { speaker: control });
    sfm.addChoice(d, ask, 'Open it', { goto: yes });
    sfm.addChoice(d, ask, 'Leave it shut', { goto: no });
    sfm.triggerDialogue(d, { enter: { x: 9, y: 3, w: 2, h: 8 } });
    const talk = sfm.addDialogue('Vance talks', { pause: false });
    sfm.addLine(talk, 'Keep moving. They are in the vents.', { speaker: vance });
    sfm.placeThing(14, 7, 'npc', { angle: 180, props: { name: 'Dr. Vance', dialogue: talk, color: 6 } });
    return { d, control };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'story');
  await shot(page, 'story-dialogues', page.getByTestId('story-dialogues'));
  await page.getByTestId(`story-dialogues-open-${ids.d}`).click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  await page.getByTestId('dlg-line-1-more').click();
  await shot(page, 'dialogue-editor', page.getByTestId('story-dialogue-dialog'));
  await page.getByTestId('story-dialogue-done').click();
  await page.getByTestId(`story-speakers-open-${ids.control}`).click();
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();
  await shot(page, 'speaker-editor', page.getByTestId('story-speaker-dialog'));
  await page.getByTestId('story-speaker-done').click();

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(9.5, 7.5);
    p.face(0);
    p.simulate({}, 0.1);
    p.dialogueNext();
  });
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
  await shot(page, 'game-dialogue');
  await page.evaluate(() => {
    window.sfm.play.choose(0);
    window.sfm.play.dialogueNext();
    const p = window.sfm.play;
    p.teleport(13.2, 7.5);
    p.face(0);
    p.simulate({}, 0.05);
    p.use();
  });
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await shot(page, 'game-person');
});

test('manual pictures: water', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pumping Station', 'empty');
    const cells = (x0: number, y0: number, x1: number, y1: number) => {
      const r: { x: number; y: number }[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.push({ x, y });
      return r;
    };
    sfm.createRoom(2, 2, 34, 18, { roomHeight: 24, wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    sfm.paint([...cells(23, 3, 25, 8), ...cells(23, 11, 25, 18)], 'wall');
    sfm.placePlayerStart(5, 10, 0);
    sfm.setWater(cells(9, 3, 10, 18), { depth: 'shallow', colour: 'murky', current: { dir: 'south', speed: 1.5 } });
    sfm.setWater(cells(13, 5, 20, 14), { depth: 'deep' });
    sfm.setWater(cells(21, 9, 25, 10), { depth: 'deep' });
    sfm.select(cells(23, 9, 25, 10));
    sfm.setHeights({ ceilingHeight: -8 });
    sfm.setLight(45);
    sfm.setWater(cells(26, 7, 29, 12), { depth: 'deep', sink: true });
    sfm.setWater(cells(14, 16, 19, 18), { depth: 8, colour: 'sewer', hazard: 'acid' });
    sfm.placeThing(16, 7, 'pickup_health');
    sfm.placeThing(33, 4, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // The Water settings of the pool.
  await page.keyboard.press('v');
  await page.evaluate(() =>
    window.sfm.select([
      { x: 15, y: 9 },
      { x: 16, y: 9 },
      { x: 15, y: 10 },
      { x: 16, y: 10 },
    ]),
  );
  await page.getByTestId('prop-water').scrollIntoViewIfNeeded();
  await shot(page, 'water-panel');

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  // Wading up the murky stream.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(9.5, 4.5);
    p.face(90, -0.12);
    p.simulate({}, 0.3);
  });
  await shot(page, 'game-wading');
  // Swimming at the top of the pool, looking across it.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(14.5, 12.5);
    p.face(-30, -0.05);
    p.simulate({ rise: 1 }, 2.5);
  });
  await shot(page, 'game-swimming');
  // Under water, at the mouth of the passage.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(19.5, 10);
    p.face(0, 0.05);
    p.simulate({}, 0.4);
  });
  await shot(page, 'game-underwater');
});

test('manual pictures: Asset Studio characters, Weapon Studio, controller settings, store packages', async ({ page }) => {
  test.setTimeout(300_000);
  // A test controller (as tests/e2e/controller-support.spec.ts): the pause menu shows its settings only with one.
  await page.addInitScript(() => {
    const pad = {
      id: 'Controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      timestamp: 0,
    };
    (window as unknown as { __press: (i: number, on: boolean) => void }).__press = (i, on) => (pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.padPrompt', 'off');
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.gamepad');
    localStorage.removeItem('sfm.charstudio.last');
  });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Relay Station', 'empty');
    s.createRoom(2, 2, 16, 10);
    s.placePlayerStart(4, 7, 0);
    s.placeThing(12, 7, 'enemy_zombie', { angle: 180 });
  });

  // Asset Studio → Characters: a character drawn from a description.
  await openTab(page, 'library');
  await page.getByTestId('lib-asset-studio').click();
  await page.getByTestId('as-tab-characters').click();
  await page.getByTestId('cs-describe').fill('a zombie in a lab coat');
  await page.getByTestId('cs-read').click();
  await page.getByTestId('cs-draw').click();
  await expect(page.getByTestId('cs-again-anim')).toBeVisible({ timeout: 60_000 });
  await shot(page, 'asset-studio-characters', page.getByTestId('asset-studio'));
  await page.getByTestId('as-close').click();

  // Weapon Studio: described, read, added, its pictures made.
  await page.getByTestId('lib-weapon-studio').click();
  await page.getByTestId('wst-describe').fill('A black tactical submachine gun, full auto, 12 shots a second, 30 round magazine');
  await page.getByTestId('wst-read').click();
  await page.getByTestId('wst-create').click();
  await expect(page.getByTestId('wst-numbers')).toBeVisible();
  await shot(page, 'weapon-studio');
  await page.keyboard.press('Escape');

  // Game settings → Aiming: the creator's controller aim assist.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Aiming', { exact: true }).click();
  await page.getByTestId('gs-controller').scrollIntoViewIfNeeded();
  await shot(page, 'controller-assist', page.getByTestId('game-settings'));
  await page.keyboard.press('Escape');

  // The pause menu with a controller: its settings, the more settings open.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  const press = (i: number, on: boolean) => page.evaluate(([i, on]) => (window as unknown as { __press: (i: number, on: boolean) => void }).__press(i as number, on as boolean), [i, on] as const);
  await press(9, true);
  await page.waitForTimeout(150);
  await press(9, false);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-pad-more-open').click();
  await page.getByTestId('play-pad-status').scrollIntoViewIfNeeded();
  await shot(page, 'pause-controller');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Export → For stores: itch.io and Steam ticked, the Publishing section.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-format-itch').check();
  await page.getByTestId('export-format-steam').check();
  await page.getByTestId('export-settings-publishing').scrollIntoViewIfNeeded();
  await shot(page, 'export-stores');
});

test('manual pictures: the demo campaign, Paintball Mode and the family-friendly options', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // The quick starts on the home screen, with the demo campaign under them.
  await shot(page, 'home-demo', page.locator('.home-quick-demo').locator('xpath=..'));
  // Paintball Mode on (as a player turns it on in Options), then a shotgun blast at a zombie.
  await page.evaluate(() => localStorage.setItem('sfm.play.access', JSON.stringify({ paintball: true })));
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Paint Range', 'empty');
    sfm.createRoom(2, 2, 16, 7, { roomHeight: 32, wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(7, 5, 'enemy_zombie');
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.give('shotgun' as never);
    p.simulate({ weapon: 'shotgun' as never }, 0.8);
    p.face(0);
    p.fire(0.02);
  });
  await shot(page, 'game-paintball', page.getByTestId('play-view'));
  // The two switches in the pause menu (the title screen's Options has them too).
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-paintball').locator('xpath=..').scrollIntoViewIfNeeded();
  // Just the rows from Head bob to Paintball Mode's note.
  const menu = (await page.getByTestId('play-menu').boundingBox())!;
  const from = (await page.getByTestId('play-bob').locator('xpath=..').boundingBox())!;
  const to = (await page.getByTestId('play-paintball').locator('xpath=../following-sibling::p[1]').boundingBox())!;
  await page.waitForTimeout(350);
  const y = from.y - 8;
  await page.screenshot({ path: `${DIR}/options-family.jpg`, type: 'jpeg', quality: 82, clip: { x: menu.x, y, width: menu.width, height: to.y + to.height + 10 - y } });
});
