/**
 * The HUD: eight styles from Game settings → HUD, crosshairs, hit markers and
 * the enemy health bar, damage direction, low health and ammunition warnings,
 * pickup notices, objectives with markers and a compass, the collectibles
 * counter, boss bar looks, and aiming down the sights still in the hints.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/hud-shots';
mkdirSync(SHOTS, { recursive: true });

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page, held = true) {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(page.getByTestId('play-status')).toBeVisible();
  if (held) await page.evaluate(() => window.sfm.play.holdTime(true));
  return state(page);
}

async function stop(page: Page) {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toBeHidden();
}

test('HUD styles: Game settings → HUD picks one of eight looks; every one shows health, armour and ammunition', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Styles');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(14, 8, 'enemy_zombie', { angle: 180 });
    sfm.setHud({ objectives: true });
    // HUD-1: an exit to reach (play refuses an objective the map cannot have, and this one is about the exit).
    sfm.placeThing(21, 8, 'exit');
    sfm.story.addObjective('Reach the far wall', 'exit');
  });

  // The HUD tab: a card for each style, with a small picture.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('HUD', { exact: true }).click();
  await expect(page.getByTestId('gs-hud')).toBeVisible();
  await expect(page.getByTestId('gs-hud-style').locator('button')).toHaveCount(8);
  await page.getByTestId('gs-hud-style-scifi').click();
  await expect(page.getByTestId('gs-hud-style-scifi')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gs-hud-style-about')).toContainText('cyan');
  expect(await page.evaluate(() => window.sfm.hud().style)).toBe('scifi');
  await page.screenshot({ path: `${SHOTS}/01-hud-styles.png` });
  await page.getByTestId('gs-hud-compass').check({ force: true });
  expect(await page.evaluate(() => window.sfm.hud().compass)).toBe(true);
  await page.getByTestId('gs-hud-crosshair').getByText('Cross', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.hud().crosshair)).toBe('cross');
  // The map's objectives, under the HUD settings: one made by sfm, one added here.
  await expect(page.getByTestId('gs-objectives')).toBeVisible();
  await expect(page.getByTestId('gs-objective-text-0')).toHaveValue('Reach the far wall');
  await page.getByTestId('gs-objective-add').click();
  await expect(page.getByTestId('gs-objective-1')).toBeVisible();
  await page.getByTestId('gs-objective-text-1').fill('Then find the exit');
  expect(await page.evaluate(() => window.sfm.story.objectives().list.map((o) => o.text))).toEqual(['Reach the far wall', 'Then find the exit']);
  await page.screenshot({ path: `${SHOTS}/01-hud-objectives.png` });
  await page.getByTestId('game-settings-done').click();

  const styles = await page.evaluate(() => window.sfm.hudStyles().styles.map((s) => s.id));
  expect(styles).toEqual(['standard', 'boomer', 'pixel', 'military', 'minimal', 'scifi', 'horror', 'fantasy']);
  for (const style of styles) {
    await page.evaluate((style) => window.sfm.setHud({ style: style as 'standard' }), style);
    await play(page);
    await expect(page.getByTestId('play-loading')).toBeHidden();
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.give('shotgun');
      p.simulate({ weapon: 'shotgun' }, 0.8);
      p.setCondition(64, 30);
      return p.simulate({}, 0.1);
    });
    const view = page.getByTestId('play-view');
    await expect(view).toHaveClass(new RegExp(`hud-${style}`));
    await expect(view).toHaveAttribute('data-hud', style);
    await expect(page.getByTestId('play-health')).toContainText('64');
    await expect(page.getByTestId('play-armor')).toContainText('30');
    await expect(page.getByTestId('play-ammo')).toBeVisible();
    // Health and armour have a bar too (the fantasy style shows health as an orb that empties).
    await expect(page.getByTestId('play-health-bar')).toBeAttached();
    await expect(page.getByTestId('play-armor-bar')).toBeAttached();
    await expect(page.getByTestId('play-objectives')).toContainText('Reach the far wall');
    if (style === 'boomer') await expect(page.locator('.play-bar')).toBeVisible();
    if (style === 'pixel') await expect(page.locator('[data-testid="play-health"] .pixel-num')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/02-style-${style}.png` });
    await stop(page);
  }
  expect(errors).toEqual([]);
});

test('crosshairs: dot, cross, circle or none, in any colour; hit and kill markers; the enemy health bar', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Crosshairs');
  await page.evaluate(() => {
    const sfm = window.sfm;
    const z = sfm.placeThing(12, 8, 'enemy_zombie', { angle: 180 })!;
    sfm.setThingProps(z, { health: 60, speed: 0, aggression: 0, damage: 0 });
    sfm.setHud({ crosshair: 'cross', crosshairColor: '#5cff7a', crosshairSize: 150, enemyHealth: true });
  });
  await play(page);
  const ch = page.getByTestId('play-crosshair');
  await expect(ch).toHaveClass(/ch-cross/);
  expect(await ch.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--ch-color'))).toBe('#5cff7a');
  await page.screenshot({ path: `${SHOTS}/03-crosshair-cross.png` });

  // A shot that hits: the hit marker and the enemy's health bar.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('pistol');
    p.simulate({ weapon: 'pistol' }, 0.8);
    p.face(0);
    // Until one shot lands (the pistol can miss a little).
    for (let i = 0; i < 6; i++) {
      p.fire(0.05);
      if (p.simulate({}, 0.3).enemies[0].health < 60) break;
    }
  });
  expect((await page.evaluate(() => window.sfm.play.state()!.enemies[0].health)) < 60).toBe(true);
  await expect(page.getByTestId('play-hitmarker')).toHaveAttribute('data-kind', 'hit');
  await expect(page.getByTestId('play-enemy-health')).toContainText('Zombie');
  await page.screenshot({ path: `${SHOTS}/04-hit-marker.png` });
  // Kill it: the kill marker.
  const s = await page.evaluate(() => {
    window.sfm.play.fire(3);
    return window.sfm.play.simulate({}, 0.3);
  });
  expect(s.enemies[0].health).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('play-hitmarker')).toHaveAttribute('data-kind', 'kill');
  await page.screenshot({ path: `${SHOTS}/05-kill-marker.png` });
  await stop(page);

  for (const c of ['dot', 'circle', 'none'] as const) {
    await page.evaluate((c) => window.sfm.setHud({ crosshair: c }), c);
    await play(page);
    if (c === 'none') await expect(page.getByTestId('play-crosshair')).toBeHidden();
    else await expect(page.getByTestId('play-crosshair')).toHaveClass(new RegExp(`ch-${c}`));
    await stop(page);
  }
  // Markers can be turned off.
  await page.evaluate(() => window.sfm.setHud({ hitMarkers: false, crosshair: 'circle' }));
  expect(errors).toEqual([]);
});

test('damage direction, low health and ammunition warnings, pickup notices', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Warnings');
  await page.evaluate(() => {
    const sfm = window.sfm;
    // An enemy to the south: on the player's right while they face east.
    const z = sfm.placeThing(7, 11, 'enemy_zombie', { angle: 270 })!;
    sfm.setThingProps(z, { speed: 0, aggression: 0, damage: 0 });
    sfm.placeThing(16, 8, 'pickup_health');
  });
  await play(page);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.wakeAll();
    p.face(0);
    return p.damage(30);
  });
  // The mark is a point in the middle of the screen with an arc round it, turned towards the attack.
  const mark = page.getByTestId('play-damage-dir').first();
  await expect(mark).toBeAttached();
  await expect(mark.locator('span')).toBeVisible();
  const angle = Number(await mark.getAttribute('data-angle'));
  expect(angle).toBeGreaterThan(45);
  expect(angle).toBeLessThan(135);
  await page.screenshot({ path: `${SHOTS}/06-damage-direction.png` });

  // Low health: a warning and a red edge.
  await page.evaluate(() => window.sfm.play.setCondition(15));
  await expect(page.getByTestId('play-warning-health')).toBeVisible();
  await expect(page.getByTestId('play-lowhealth')).toBeVisible();
  // Low ammunition, then none at all.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('pistol');
    p.simulate({ weapon: 'pistol' }, 0.8);
    p.setReserve('bullets', 0);
    p.face(180);
    // One shot at a time (the pistol fires once per press) until two rounds are left.
    for (let i = 0; i < 30 && (p.state()!.ammo ?? 0) > 2; i++) {
      p.fire(0.05);
      p.simulate({}, 0.4);
    }
    return p.state();
  });
  await expect(page.getByTestId('play-warning-ammo')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/07-low-health-ammo.png` });
  const kind = await page.getByTestId('play-warning-ammo').getAttribute('data-kind');
  expect(['low', 'empty']).toContain(kind);

  // A pickup: its notice shows by the health box, not in the middle.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(14.5, 8.5);
    p.face(0);
    return p.simulate({ forward: 1 }, 0.8);
  });
  const msg = page.getByTestId('play-message');
  await expect(msg).toHaveClass(/pickup/);
  await expect(page.getByTestId('play-warning-health')).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/08-pickup-notice.png` });
  expect(errors).toEqual([]);
});

test('objectives one after another, with a marker, the compass and the collectibles counter', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Objectives');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const key = sfm.placeThing(14, 8, 'key_red')!;
    const idol = sfm.placeThing(20, 6, 'artifact', { props: { name: 'Jade Idol', text: 'Small and cold.' } })!;
    sfm.placeThing(20, 11, 'artifact', { props: { name: 'Bone Idol' } });
    sfm.setHud({ compass: true, minimap: true });
    const first = sfm.story.addObjective('Find the red key', 'take', { thing: key });
    const second = sfm.story.addObjective('Take the jade idol', 'take', { thing: idol });
    const side = sfm.story.addObjective('Find every secret', 'secrets', { optional: true });
    return { key, idol, first, second, side };
  });
  expect(await page.evaluate(() => window.sfm.story.objectives().list.length)).toBe(3);
  await play(page);
  await expect(page.getByTestId(`play-objective-${ids.first}`)).toHaveAttribute('data-done', 'no');
  await expect(page.getByTestId(`play-objective-${ids.side}`)).toBeVisible();
  await expect(page.getByTestId(`play-objective-${ids.second}`)).toBeHidden();
  // The marker sits on the key, straight ahead; the compass shows east.
  const marker = page.getByTestId('play-marker');
  await expect(marker).toHaveAttribute('data-objective', ids.first);
  await expect(page.getByTestId('play-compass')).toHaveAttribute('data-heading', 'E');
  await expect(page.getByTestId('play-compass-marker')).toBeVisible();
  await expect(page.getByTestId('play-collectibles')).toContainText('0 / 2');
  await expect(page.getByTestId('play-minimap')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/09-objectives.png` });
  // Facing away: the marker moves to the edge.
  await page.evaluate(() => window.sfm.play.face(90));
  await expect(marker).toHaveAttribute('data-edge', 'left');
  await expect(page.getByTestId('play-compass')).toHaveAttribute('data-heading', 'S');

  // Take the key: ticked off, and the next one shows.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(12.5, 8.5);
    p.face(0);
    return p.simulate({ forward: 1 }, 1);
  });
  await expect(page.getByTestId(`play-objective-${ids.first}`)).toHaveAttribute('data-done', 'yes');
  await expect(page.getByTestId('play-objective-done')).toContainText('Find the red key');
  await expect(page.getByTestId(`play-objective-${ids.second}`)).toBeVisible();
  await expect(marker).toHaveAttribute('data-objective', ids.second);
  await page.screenshot({ path: `${SHOTS}/10-objective-done.png` });

  // Take the idol: the counter goes up.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(19.2, 6.5);
    p.face(0);
    return p.simulate({}, 0.05);
  });
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('artifact-view')).toBeVisible();
  await page.getByTestId('artifact-take').click();
  await expect(page.getByTestId('play-collectibles')).toContainText('1 / 2');
  await expect(page.getByTestId(`play-objective-${ids.second}`)).toHaveAttribute('data-done', 'yes');

  // The journal lists the objectives; the inventory lists the key and the idol.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-journal').click();
  await expect(page.getByTestId('journal-objectives')).toContainText('Find the red key');
  await page.screenshot({ path: `${SHOTS}/11-journal-objectives.png` });
  await page.getByTestId('journal-close').click();
  await page.getByTestId('play-inventory-open').click();
  await expect(page.getByTestId('play-inventory')).toContainText('Red key');
  await expect(page.getByTestId('inv-collectibles')).toContainText('Jade Idol');
  await page.screenshot({ path: `${SHOTS}/12-inventory.png` });
  await page.getByTestId('inventory-close').click();
  expect(errors).toEqual([]);
});

test('boss bar looks follow the HUD style or are chosen', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Boss bars');
  await page.evaluate(() => {
    window.sfm.placeThing(20, 8, 'enemy_boss', { angle: 0 });
  });
  for (const [style, bossBar, look] of [
    ['scifi', 'auto', 'segmented'],
    ['fantasy', 'auto', 'ornate'],
    ['standard', 'thin', 'thin'],
  ] as const) {
    await page.evaluate(([style, bossBar]) => window.sfm.setHud({ style, bossBar }), [style, bossBar] as const);
    await play(page);
    await page.evaluate(() => window.sfm.play.wakeAll());
    await expect(page.getByTestId('play-boss')).toHaveAttribute('data-look', look);
    await page.screenshot({ path: `${SHOTS}/13-boss-${look}.png` });
    await stop(page);
  }
  expect(errors).toEqual([]);
});

test('aiming down the sights stays in the hints (right-click or Q)', async ({ page }) => {
  await arena(page, 'Aim');
  await page.evaluate(() => window.sfm.setGameSettings({ aim: { mode: 'hold' } }));
  await play(page);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('pistol');
    return p.simulate({ weapon: 'pistol' }, 0.8);
  });
  await expect(page.getByTestId('play-hint')).toContainText('right-click or Q aim');
  await expect(page.getByTestId('play-hint')).toContainText('Space jump');
});
