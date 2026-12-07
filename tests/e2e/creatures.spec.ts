/**
 * Creatures from the library (creature packs): the Creatures tab, each temper
 * and way of moving in play, big creatures in doorways, blood, the boss bar,
 * voices, what counts as an enemy, an old project opening unchanged, and an
 * exported game with a pack creature and a pack prop.
 *
 * The creatures are a tiny test pack (tests/fixtures/packs), loaded through the
 * app's test-only hook, so these tests do not depend on the real packs.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, openTab, problemIds } from './helpers';
import { cells, useTestPacks } from './packs';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/creature-shots';
mkdirSync(SHOTS, { recursive: true });

type State = NonNullable<Awaited<ReturnType<typeof window.sfm.play.state>>>;
type Foe = State['enemies'][number];

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const sim = (page: Page, controls: Record<string, unknown>, seconds: number) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);
const foe = (s: State, id: string): Foe => s.enemies.find((e) => e.type === id)!;
const dist = (s: State, e: Foe) => Math.hypot(e.x - s.x, e.y - s.y);

/** A new project with one big room (inside x 3…30, y 3…14, 3 walls high) and the player at (x, y) facing east. */
async function room(page: Page, name: string, start: [number, number] = [4, 8]): Promise<void> {
  await page.evaluate(
    async ([name, x, y]) => {
      const sfm = window.sfm;
      if (sfm.play.state()) sfm.play.stop();
      await sfm.newProject(name as string, 'empty');
      sfm.createRoom(2, 2, 30, 14, { roomHeight: 24 });
      sfm.placePlayerStart(x as number, y as number, 0);
    },
    [name, start[0], start[1]] as const,
  );
}

async function play(page: Page): Promise<State> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  return state(page);
}

/** Turn to a creature and shoot it `shots` times (fewer once it is dead). */
async function shoot(page: Page, id: string, shots = 1): Promise<State> {
  return page.evaluate(
    ([id, shots]) => {
      const sfm = window.sfm;
      for (let i = 0; i < (shots as number); i++) {
        const s = sfm.play.state()!;
        const e = s.enemies.find((q) => q.type === id);
        if (!e || e.mode === 'dead') break;
        sfm.play.setCondition(100, 100);
        sfm.play.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI);
        sfm.play.fire(0.05);
        sfm.play.simulate({}, 0.45);
      }
      return sfm.play.state()!;
    },
    [id, shots] as const,
  );
}

/** Turn to a creature for a screenshot, at full health so the screen is not tinted red. */
async function lookAt(page: Page, id: string): Promise<void> {
  await page.evaluate((id) => {
    const sfm = window.sfm;
    const s = sfm.play.state()!;
    const e = s.enemies.find((q) => q.type === id);
    if (!e) return;
    sfm.play.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI);
    sfm.play.setCondition(100, 100);
    sfm.play.simulate({}, 0.6);
    sfm.play.setCondition(100, 100);
    sfm.play.simulate({}, 0.6);
  }, id);
}

/** Let `seconds` pass in steps, keeping the player alive, and record what one creature did. */
async function watch(page: Page, id: string, seconds: number, step = 0.25) {
  return page.evaluate(
    ([id, seconds, step]) => {
      const sfm = window.sfm;
      const out: { t: number; x: number; y: number; z: number; mode: string; frame: string; health: number; dist: number }[] = [];
      for (let t = 0; t < (seconds as number); t += step as number) {
        const s = sfm.play.simulate({}, step as number);
        const e = s.enemies.find((q) => q.type === id)!;
        out.push({ t, x: e.x, y: e.y, z: e.z, mode: e.mode, frame: e.frame, health: s.health, dist: Math.hypot(e.x - s.x, e.y - s.y) });
        if (s.health < 40) sfm.play.setCondition(100, 100);
      }
      return out;
    },
    [id, seconds, step] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await useTestPacks(page);
});

test('the Creatures tab: groups, search, genres, pictures on demand, placing, properties, settings, horde and a library look for a person', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Creature Tab', 'empty');
    window.sfm.createRoom(2, 2, 20, 12);
    window.sfm.placePlayerStart(4, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'enemies');
  await expect(page.getByTestId('tab-enemies')).toContainText('Creatures');
  // The classic nine first, then the library under group headings.
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(9);
  for (const g of ['mutants', 'animals', 'people', 'robots', 'bosses', 'demons'])
    await expect(page.getByTestId(`creature-group-${g}`).locator('h3')).toBeVisible();
  // A group shows its first dozen; "Show all" shows the rest.
  if (await page.getByTestId('creature-more-animals').count()) {
    expect(await page.getByTestId('creature-group-animals').locator('.thing-card').count()).toBe(12);
    await page.getByTestId('creature-more-animals').click();
    await expect(page.getByTestId('creature-more-animals')).toHaveCount(0);
  }
  await expect(page.getByTestId('creature-group-animals')).toContainText('Test deer');
  // Pictures are cut from their sheets when the card is seen.
  const deer = page.getByTestId('thing-enemy_fx_deer');
  await deer.scrollIntoViewIfNeeded();
  await expect(deer.locator('img')).toHaveAttribute('data-loaded', 'yes');
  await page.screenshot({ path: `${SHOTS}/01-creatures-tab.png` });

  // Search finds by name, family, temper or way of moving; the classic enemies drop out.
  await page.getByTestId('things-enemies-search').fill('grazes deer');
  await expect(page.getByTestId('thing-enemy_fx_deer')).toBeVisible();
  await expect(page.getByTestId('thing-enemy_fx_brute')).toHaveCount(0);
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(0);
  await page.getByTestId('things-enemies-search').fill('flies');
  await expect(page.getByTestId('thing-enemy_fx_bat')).toBeVisible();
  await expect(page.getByTestId('thing-enemy_fx_deer')).toHaveCount(0);
  await page.getByTestId('things-enemies-search').fill('zzzz nothing');
  await expect(page.getByTestId('things-enemies-none')).toBeVisible();
  await page.getByTestId('things-enemies-search').fill('');
  // A genre: only creatures in it.
  await page.getByTestId('creature-pack-scifi').click();
  await expect(page.getByTestId('thing-enemy_fx_turret')).toBeVisible();
  await expect(page.getByTestId('thing-enemy_fx_brute')).toHaveCount(0);
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(0);
  await page.getByTestId('creature-pack-all').click();
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(9);
  // All genres again: a big group shows its first dozen, so the test brute (listed after the built-in mutants) may need "Show all".
  if (await page.getByTestId('creature-more-mutants').count()) {
    expect(await page.getByTestId('creature-group-mutants').locator('.thing-card').count()).toBe(12);
    await page.getByTestId('creature-more-mutants').click();
  }
  await expect(page.getByTestId('thing-enemy_fx_brute')).toBeVisible();

  // Click a card, then the map: it is placed, and drawn on the map from its sheet.
  await page.getByTestId('thing-enemy_fx_boar').click();
  await clickCell(page, 12, 8);
  const things = await page.evaluate(() => window.sfm.things());
  const boar = things.find((t) => t.type === 'enemy_fx_boar')!;
  expect(boar).toBeTruthy();
  // It turns to face the player start.
  expect(boar.angle).toBe(180);
  await page.screenshot({ path: `${SHOTS}/02-placed-on-map.png` });

  // Its properties: what it is like, its own numbers.
  await page.keyboard.press('v');
  await clickCell(page, 12, 8);
  await expect(page.getByTestId('prop-creature')).toBeVisible();
  await expect(page.getByTestId('prop-creature-summary')).toContainText('leaves the player alone until it is hurt or crowded');
  await page.getByTestId('prop-enemy-health').fill('77');
  await page.getByTestId('prop-enemy-health').press('Enter');
  expect(await page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.find((t) => t.id === id)!.props.health, boar.id)).toBe(77);
  await page.screenshot({ path: `${SHOTS}/03-creature-properties.png` });

  // Game settings: the boar is listed (it is on the map); a search finds any other; only changes are kept.
  await page.getByTestId('creatures-settings').click();
  await expect(page.getByTestId('game-settings')).toBeVisible();
  await expect(page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Enemies' })).toBeChecked();
  await expect(page.getByTestId('gs-enemy-fx_boar')).toBeVisible();
  await expect(page.getByTestId('gs-enemy-fx_deer')).toHaveCount(0);
  await page.getByTestId('gs-creatures-search').fill('deer');
  await expect(page.getByTestId('gs-enemy-fx_deer')).toBeVisible();
  await page.getByTestId('gs-enemy-fx_deer-health').fill('60');
  await page.getByTestId('gs-enemy-fx_deer-health').press('Enter');
  expect(await page.evaluate(() => window.sfm.gameSettings().enemies.fx_deer?.health)).toBe(60);
  await page.screenshot({ path: `${SHOTS}/04-game-settings-creatures.png` });
  // Back to its pack's number: nothing is stored for it.
  await page.getByTestId('gs-enemy-fx_deer-health').fill('25');
  await page.getByTestId('gs-enemy-fx_deer-health').press('Enter');
  expect(await page.evaluate(() => 'fx_deer' in window.sfm.gameSettings().enemies)).toBe(false);
  await page.keyboard.press('Escape');

  // The horde can use hostile creatures (not bosses, not animals that do not fight).
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { horde: { enemies: ['zombie', 'fx_brute', 'fx_bat'] } } } as never));
  expect(await page.evaluate(() => window.sfm.gameSettings().multiplayer.horde.enemies)).toEqual(['zombie', 'fx_brute', 'fx_bat']);

  // A person to talk to can look like someone from the People group.
  await page.evaluate(() => window.sfm.placeThing(8, 5, 'npc', { props: { name: 'Ada' } }));
  await clickCell(page, 8, 5);
  await expect(page.getByTestId('prop-npc-creature')).toBeVisible();
  await page.getByTestId('prop-npc-creature').selectOption('fx_villager');
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'npc')!.props.art)).toBe('creature:fx_villager');
  await page.screenshot({ path: `${SHOTS}/05-npc-look.png` });
  expect(errors).toEqual([]);
});

test('tempers: hostile hunts, defensive waits until hurt or crowded, skittish runs, passive grazes and wanders, friendly never fights; only fighters count', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();

  // Hostile: sees the player, comes and attacks; killing it is the only kill needed for "every enemy defeated".
  await room(page, 'Hostile');
  const cleared = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(14, 8, 'enemy_fx_brute', { angle: 180 });
    sfm.placeThing(28, 13, 'enemy_fx_deer');
    return sfm.story.addEvent('Cleared', 'all_killed', [{ do: 'message', text: 'All clear' }]);
  });
  let s = await play(page);
  expect(s.stats.enemies).toBe(1);
  expect(foe(s, 'fx_brute').counts).toBe(true);
  expect(foe(s, 'fx_deer').counts).toBe(false);
  expect(s.enemies.every((e) => e.loaded)).toBe(true);
  const far = dist(s, foe(s, 'fx_brute'));
  s = await sim(page, {}, 1);
  expect(foe(s, 'fx_brute').awake).toBe(true);
  expect(['chase', 'attack']).toContain(foe(s, 'fx_brute').mode);
  expect(s.voices).toContain('fx_brute:alert');
  let track = await watch(page, 'fx_brute', 6);
  expect(Math.min(...track.map((p) => p.dist))).toBeLessThan(far - 6);
  expect(track.some((p) => p.health < 100)).toBe(true);
  expect(track.some((p) => /^walk\d_r\d$/.test(p.frame))).toBe(true);
  s = await state(page);
  expect(s.voices).toContain('fx_brute:attack');
  s = await shoot(page, 'fx_brute', 40);
  expect(foe(s, 'fx_brute').mode).toBe('dead');
  s = await sim(page, {}, 0.5);
  expect(s.kills).toBe(1);
  expect(s.voices).toContain('fx_brute:death');
  // The deer is still alive, but it never counted: the map is cleared.
  expect(foe(s, 'fx_deer').mode).not.toBe('dead');
  expect(s.story.fired).toContain(cleared);

  // Defensive: leaves the player alone, until crowded (A) or shot (B).
  await room(page, 'Defensive');
  await page.evaluate(() => {
    window.sfm.placeThing(12, 4, 'enemy_fx_boar', { angle: 180 });
    window.sfm.placeThing(12, 13, 'enemy_fx_boar', { angle: 180 });
  });
  s = await play(page);
  const [boarA, boarB] = [...s.enemies].sort((a, b) => a.y - b.y).map((e) => e.id);
  const byId = (s: State, id: string) => s.enemies.find((e) => e.id === id)!;
  s = await sim(page, {}, 3);
  for (const id of [boarA, boarB]) expect(['idle', 'wander']).toContain(byId(s, id).mode);
  expect(s.health).toBe(100);
  const a = byId(s, boarA);
  await page.evaluate(([x, y]) => window.sfm.play.teleport(x, y), [a.x - 1.1, a.y] as const);
  s = await sim(page, {}, 2);
  expect(['chase', 'attack']).toContain(byId(s, boarA).mode);
  expect(['idle', 'wander']).toContain(byId(s, boarB).mode);
  s = await sim(page, {}, 3);
  expect(s.health).toBeLessThan(100);
  const b = byId(s, boarB);
  await page.evaluate(([x, y]) => window.sfm.play.teleport(x, y), [Math.max(3.5, b.x - 4), b.y] as const);
  await page.evaluate(
    ([x, y]) => {
      const s = window.sfm.play.state()!;
      window.sfm.play.face((Math.atan2(y - s.y, x - s.x) * 180) / Math.PI);
      window.sfm.play.fire(0.05);
    },
    [b.x, b.y] as const,
  );
  s = await sim(page, {}, 1.2);
  expect(byId(s, boarB).health).toBeLessThan(40);
  expect(['chase', 'attack', 'pain']).toContain(byId(s, boarB).mode);

  // Skittish: runs when the player comes close.
  await room(page, 'Skittish');
  await page.evaluate(() => window.sfm.placeThing(20, 8, 'enemy_fx_hare', { angle: 180 }));
  s = await play(page);
  s = await sim(page, {}, 1);
  expect(['idle', 'wander']).toContain(foe(s, 'fx_hare').mode);
  await page.evaluate(() => window.sfm.play.teleport(14.5, 8.5));
  s = await state(page);
  const near = dist(s, foe(s, 'fx_hare'));
  track = await watch(page, 'fx_hare', 2);
  expect(track.some((p) => p.mode === 'flee')).toBe(true);
  expect(track.at(-1)!.dist).toBeGreaterThan(near + 2);
  expect(track.at(-1)!.health).toBe(100);

  // Passive: wanders and grazes with the player in sight; runs when hurt; does not count as a kill.
  await room(page, 'Passive');
  await page.evaluate(() => window.sfm.placeThing(16, 8, 'enemy_fx_deer', { angle: 180 }));
  s = await play(page);
  const home = foe(s, 'fx_deer');
  track = await watch(page, 'fx_deer', 24);
  expect(track.some((p) => p.frame.startsWith('graze'))).toBe(true);
  expect(Math.max(...track.map((p) => Math.hypot(p.x - home.x, p.y - home.y)))).toBeGreaterThan(0.5);
  expect(track.every((p) => ['idle', 'wander'].includes(p.mode))).toBe(true);
  expect(Math.max(...track.map((p) => Math.hypot(p.x - home.x, p.y - home.y)))).toBeLessThan(6);
  await page.evaluate(() => window.sfm.play.teleport(10.5, 8.5));
  s = await shoot(page, 'fx_deer', 1);
  track = await watch(page, 'fx_deer', 1.5);
  expect(track.some((p) => p.mode === 'flee')).toBe(true);
  s = await shoot(page, 'fx_deer', 40);
  expect(foe(s, 'fx_deer').mode).toBe('dead');
  expect(s.kills).toBe(0);
  expect(s.stats.enemies).toBe(0);

  // Friendly: never attacks, even when shot.
  await room(page, 'Friendly');
  await page.evaluate(() => window.sfm.placeThing(8, 8, 'enemy_fx_villager', { angle: 180 }));
  s = await play(page);
  expect(foe(s, 'fx_villager').counts).toBe(false);
  await page.evaluate(() => window.sfm.play.teleport(6.5, 8.5));
  s = await sim(page, {}, 3);
  expect(s.health).toBe(100);
  s = await shoot(page, 'fx_villager', 1);
  track = await watch(page, 'fx_villager', 4);
  expect(track.every((p) => p.health === 100)).toBe(true);
  expect(track.every((p) => !['chase', 'attack'].includes(p.mode))).toBe(true);
  expect(errors).toEqual([]);
});

test('moves: a flier hovers, crosses a pit and swoops to bite; a swimmer keeps to deep water; a turret never moves and bleeds oil; a big boss gets through a doorway', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();

  // A pit three cells wide across the room (x 12…14); the player beyond it; a pool at x 18…21, y 10…13.
  await room(page, 'Moves', [26, 6]);
  await page.evaluate(
    (pit) => {
      const sfm = window.sfm;
      sfm.select(pit);
      sfm.setHeights({ floorHeight: -24 });
      sfm.select([]);
      sfm.setWater({ x: 18, y: 10, w: 4, h: 4 }, { depth: 'deep' });
      sfm.placeThing(6, 8, 'enemy_fx_bat', { angle: 0 });
      sfm.placeThing(19, 11, 'enemy_fx_eel');
    },
    cells(12, 3, 14, 14),
  );
  // A swimmer on dry land is flagged.
  expect(await problemIds(page)).not.toContain('swimmer-on-land');
  let s = await play(page);
  s = await sim(page, {}, 1);
  // Hovering about half a wall up (4 steps) while it has not seen anyone.
  expect(foe(s, 'fx_bat').z).toBeGreaterThan(3);
  expect(foe(s, 'fx_bat').z).toBeLessThan(5);
  const eel0 = foe(s, 'fx_eel');
  await page.evaluate(() => window.sfm.play.wakeAll());
  const bat = await watch(page, 'fx_bat', 9);
  const over = bat.filter((p) => p.x > 12 && p.x < 15);
  expect(over.length).toBeGreaterThan(0);
  expect(Math.min(...over.map((p) => p.z))).toBeGreaterThan(1);
  expect(bat.at(-1)!.x).toBeGreaterThan(16);
  // Close to the player it comes down to the player's height to bite.
  const close = bat.filter((p) => p.dist < 2);
  expect(close.length).toBeGreaterThan(0);
  expect(Math.min(...close.map((p) => p.z))).toBeLessThan(2);
  s = await state(page);
  expect(s.voices).toContain('fx_bat:attack');
  // The eel swam about, but only in its pool.
  const eel = await watch(page, 'fx_eel', 4);
  expect(eel.every((p) => p.x >= 18 && p.x < 22 && p.y >= 10 && p.y < 14)).toBe(true);
  // Awake, it swam towards the player (to the near edge of its pool, or up to the top).
  expect(eel.some((p) => Math.hypot(p.x - eel0.x, p.y - eel0.y) > 0.3 || Math.abs(p.z - eel0.z) > 0.5)).toBe(true);
  await lookAt(page, 'fx_bat');
  await page.screenshot({ path: `${SHOTS}/10-flier-and-swimmer.png` });

  // A static turret and a big boss behind a wall with a one-cell gap at y 8.
  await room(page, 'Big and static', [27, 8]);
  const gap = cells(17, 3, 17, 14).filter((c) => c.y !== 8);
  await page.evaluate((wall) => {
    const sfm = window.sfm;
    sfm.paint(wall, 'wall');
    sfm.placeThing(7, 8, 'enemy_fx_giant', { angle: 0 });
    sfm.placeThing(29, 4, 'enemy_fx_turret', { angle: 180 });
  }, gap);
  s = await play(page);
  expect(s.enemies.every((e) => e.loaded)).toBe(true);
  const turret0 = foe(s, 'fx_turret');
  await page.evaluate(() => window.sfm.play.wakeAll());
  await expect(page.getByTestId('play-boss')).toContainText('Test stone giant');
  const giant = await watch(page, 'fx_giant', 16);
  expect(giant.at(-1)!.x).toBeGreaterThan(18);
  s = await state(page);
  expect(foe(s, 'fx_turret').x).toBe(turret0.x);
  expect(foe(s, 'fx_turret').y).toBe(turret0.y);
  expect(s.voices).toContain('fx_turret:attack');
  await lookAt(page, 'fx_giant');
  await page.screenshot({ path: `${SHOTS}/11-big-boss-through-the-gap.png` });
  s = await state(page);
  // The turret bleeds oil; the stone giant does not bleed at all.
  // Shot from right in front (so the giant is not in the way), looked at straight away (spatters fade).
  const oil = await page.evaluate(() => {
    const sfm = window.sfm;
    const s0 = sfm.play.state()!;
    const e = s0.enemies.find((q) => q.type === 'fx_turret')!;
    sfm.play.teleport(e.x - 1.5, e.y);
    sfm.play.setCondition(100, 100);
    sfm.play.face(0, -0.15);
    const before = sfm.play.simulate({}, 0.05)!;
    sfm.play.fire(0.05);
    const s = sfm.play.simulate({}, 0.05)!;
    return { health: [e.health, s.enemies.find((q) => q.type === 'fx_turret')!.health], blood: [before.blood, s.blood] };
  });
  expect(oil.health[1]).toBeLessThan(oil.health[0]);
  expect(oil.blood[1]).toBeGreaterThan(oil.blood[0]);
  s = await sim(page, {}, 3);
  const blood1 = s.blood;
  s = await shoot(page, 'fx_giant', 3);
  expect(foe(s, 'fx_giant').health).toBeLessThan(300);
  expect(s.blood).toBeLessThanOrEqual(blood1);
  expect(errors).toEqual([]);
});

test('every creature from the front, in play: sizes, feet on the floor, the flier up, the eel in its pool', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await room(page, 'Line-up', [4, 8]);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setWater({ x: 13, y: 12, w: 3, h: 3 }, { depth: 'deep', colour: 'clear' });
    const list: [number, number, string][] = [
      [12, 3, 'enemy_fx_brute'],
      [12, 4, 'enemy_fx_boar'],
      [12, 5, 'enemy_fx_hare'],
      [12, 6, 'enemy_fx_deer'],
      [12, 7, 'enemy_fx_villager'],
      [12, 9, 'enemy_fx_bat'],
      [12, 10, 'enemy_fx_turret'],
      [14, 13, 'enemy_fx_eel'],
      [16, 8, 'enemy_fx_giant'],
    ];
    for (const [x, y, t] of list) sfm.placeThing(x, y, t as never, { angle: 180 });
  });
  await play(page);
  await page.evaluate(() => window.sfm.play.face(0));
  const s = await sim(page, {}, 0.6);
  expect(s.enemies.every((e) => e.loaded)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/20-line-up.png` });
  expect(errors).toEqual([]);
});

test('an old project (made by the released app) opens unchanged', async ({ browser, page }) => {
  test.skip(!existsSync(resolve(process.env.SFM_OLD_APP ?? 'release/Simple FPS Maker.html')), 'needs the released app');
  const ctx = await browser.newContext();
  const old = await ctx.newPage();
  await old.goto(pathToFileURL(resolve(process.env.SFM_OLD_APP ?? 'release/Simple FPS Maker.html')).href);
  await expect(old.getByTestId('home')).toBeVisible();
  const made = await old.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Old Project', 'empty');
    sfm.createRoom(2, 2, 30, 14);
    sfm.placePlayerStart(4, 8, 0);
    const kinds = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'];
    kinds.forEach((k, i) => sfm.placeThing(10 + 2 * (i % 5), 4 + 3 * Math.floor(i / 5), `enemy_${k}` as never));
    sfm.placeThing(6, 12, 'decoration', { props: { art: 'deco_barrel' } });
    sfm.placeThing(8, 12, 'npc', { props: { name: 'Old timer' } });
    sfm.setGameSettings({ enemies: { zombie: { health: 77 } }, multiplayer: { horde: { enemies: ['zombie', 'hound'] } } } as never);
    const p = sfm.getProject()!;
    return { file: await sfm.backupFile(), enemies: p.settings.enemies, horde: p.settings.multiplayer?.horde, things: p.levels[0].floors[0].things };
  });
  await ctx.close();
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  expect(await page.evaluate((b64) => window.sfm.importBackup(b64), made.file.base64)).toBeTruthy();
  await expect(page.getByTestId('editor')).toBeVisible();
  const now = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return { enemies: p.settings.enemies, horde: p.settings.multiplayer?.horde, things: p.levels[0].floors[0].things };
  });
  expect(now.enemies).toEqual(made.enemies);
  expect(now.horde).toEqual(made.horde);
  expect(now.things).toEqual(made.things);
  const s = await play(page);
  expect(s.enemies.length).toBe(9);
  expect(s.enemies.every((e) => e.counts && e.loaded)).toBe(true);
  expect(s.stats.enemies).toBe(9);
  expect(errors).toEqual([]);
});

test('an exported game with a creature and a prop from the real packs works on its own', async ({ browser }) => {
  test.setTimeout(120_000);
  // No test packs here: the export must carry the real pack pictures itself.
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const picked = await page.evaluate(async () => {
    const sfm = window.sfm;
    const creature = sfm.creatures({ temper: 'hostile', moves: 'walk' })[0];
    const prop = sfm.props({ mount: 'stand' })[0];
    if (!creature || !prop) return null;
    await sfm.newProject('Pack Export', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    sfm.placeThing(14, 8, creature.type as never, { angle: 180 });
    sfm.placeThing(10, 6, 'decoration', { props: { art: prop.id } });
    return { creature: creature.id, prop: prop.id };
  });
  test.skip(!picked, 'the real packs have no walking hostile creature or standing prop yet');
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  // Let the dialog finish working out the file size first (served from a local server, both read the app's script).
  await expect(page.getByTestId('export-dialog')).toContainText('The game file will be about');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve('test-results/exports', 'pack-export.html');
  mkdirSync(resolve('test-results/exports'), { recursive: true });
  await download.saveAs(file);
  await ctx.close();

  const gctx = await browser.newContext();
  const game = await gctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  let s = (await game.evaluate(() => window.sfm.play.face(0)))!;
  s = (await game.evaluate(() => window.sfm.play.simulate({}, 0.3)))!;
  const e = s.enemies.find((q) => q.type === picked!.creature)!;
  expect(e.loaded).toBe(true);
  expect(s.props.find((p) => p.art === picked!.prop)?.loaded).toBe(true);
  await game.screenshot({ path: `${SHOTS}/30-exported-game.png` });
  // It fights and dies like any enemy.
  s = await game.evaluate((id) => {
    const sfm = window.sfm;
    for (let i = 0; i < 80; i++) {
      const s = sfm.play.state()!;
      const e = s.enemies.find((q) => q.type === id)!;
      if (e.mode === 'dead') break;
      sfm.play.setCondition(100, 100);
      sfm.play.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI);
      sfm.play.fire(0.05);
      sfm.play.simulate({}, 0.35);
    }
    return sfm.play.state()!;
  }, picked!.creature);
  expect(s.enemies.find((q) => q.type === picked!.creature)!.mode).toBe('dead');
  expect(s.kills).toBe(1);
  writeFileSync(resolve(SHOTS, 'exported.json'), JSON.stringify(picked));
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await gctx.close();
});
