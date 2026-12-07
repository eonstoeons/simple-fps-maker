/**
 * Built-in assets given new ids (src/assets/renamed.ts): a project saved with the old ids opens
 * through Import in the real editor with the new ids, plays, and the sfm API still takes the old
 * ids. Also: Settings shows where the built-in art, sound and music come from (ASSETS.md).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, newProject } from './helpers';

const OLD_THINGS = ['enemy_undead_shambler', 'enemy_undead_revenant', 'enemy_demon_imp', 'enemy_demon_bomb_imp', 'enemy_demon_imp_swarm', 'weapon_gravity_gun'];
const NEW_THINGS = [
  'enemy_undead_lost_clerk',
  'enemy_undead_rustbound_knight',
  'enemy_demon_cinderling',
  'enemy_demon_bomb_cinderling',
  'enemy_demon_cinder_swarm',
  'weapon_implosion_projector',
];

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
}

/** Errors and warnings from the map checker (notes left out). */
const serious = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity !== 'info')
      .map((p) => `${p.id.split(':')[0]}: ${p.message}`),
  );

test('a project saved with the old creature and weapon ids opens with Import, plays, and the API takes old ids', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Old names', 'two-rooms');
  const before = await serious(page);

  // The same project as a file saved before the renames: every old id on the map (far from the
  // start, waiting in ambush), a start weapon and changed numbers in Game settings, the horde.
  const made = await page.evaluate((types) => {
    const p = JSON.parse(JSON.stringify(window.sfm.getProject()));
    const l = p.levels[0];
    const f = l.floors[0];
    const start = f.things.find((t: { type: string }) => t.type === 'player_start');
    const taken = new Set(f.things.map((t: { x: number; y: number }) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
    const open: { x: number; y: number }[] = [];
    for (let y = 1; y < l.height - 1; y++)
      for (let x = 1; x < l.width - 1; x++) {
        const c = f.cells[y * l.width + x];
        if (c.kind === 'floor' && !c.door && !c.window && !c.water && !c.lift && !taken.has(`${x},${y}`)) open.push({ x, y });
      }
    open.sort((a, b) => Math.hypot(b.x - start.x, b.y - start.y) - Math.hypot(a.x - start.x, a.y - start.y));
    types.forEach((type, i) =>
      f.things.push({ id: `old${i}`, type, x: open[i].x + 0.5, y: open[i].y + 0.5, angle: 0, props: type.startsWith('enemy_') ? { ambush: true } : {} }),
    );
    p.id = 'prj_old_names_file';
    p.name = 'Old names (saved before)';
    p.settings.weapons.gravity_gun = { damage: 50, shotsPerSecond: 1.4, magazine: 20, reload: 2.2, range: 40, start: true };
    p.settings.enemies.demon_imp = { health: 77, damage: 10, speed: 3.6, aggression: 85, sight: 18 };
    p.settings.multiplayer.horde.enemies = ['zombie', 'demon_imp', 'undead_shambler'];
    return { json: JSON.stringify(p), spare: open[types.length + 2] };
  }, OLD_THINGS);
  expect(made.json).toContain('enemy_demon_imp');

  // Open it the way a person does: Open, then Import.
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles({ name: 'Old names.json', mimeType: 'application/json', buffer: Buffer.from(made.json) });
  await expect(page.getByTestId('editor')).toBeVisible();
  const opened = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return {
      name: p.name,
      things: p.levels[0].floors[0].things.filter((t) => t.id.startsWith('old')).map((t) => t.type),
      start: p.settings.weapons.implosion_projector?.start,
      health: p.settings.enemies.demon_cinderling?.health,
      horde: p.settings.multiplayer.horde.enemies,
      oldIds: JSON.stringify(p).match(/shambler|revenant|demon_imp|bomb_imp|gravity_gun/g),
    };
  });
  expect(opened).toEqual({
    name: 'Old names (saved before)',
    things: NEW_THINGS,
    start: true,
    health: 77,
    horde: ['zombie', 'demon_cinderling', 'undead_lost_clerk'],
    oldIds: null,
  });
  // Nothing new for the map checker to complain about.
  expect(await serious(page)).toEqual(before);

  // The sfm API still takes the old ids, and answers with the new ones.
  const api = await page.evaluate((spot) => {
    const id = window.sfm.placeThing(spot.x, spot.y, 'enemy_demon_imp' as never);
    const placed = window.sfm.getLevel()!.floors[0].things.find((t) => t.id === id)?.type;
    window.sfm.setGameSettings({ enemies: { undead_shambler: { health: 55 } } } as never);
    const enemies = window.sfm.gameSettings().enemies as Record<string, { health: number } | undefined>;
    window.sfm.removeThing(id!);
    return { placed, clerk: enemies.undead_lost_clerk?.health, oldKey: 'undead_shambler' in enemies };
  }, made.spare);
  expect(api).toEqual({ placed: 'enemy_demon_cinderling', clerk: 55, oldKey: false });

  // Play it briefly: the creatures are there with their pictures, the start weapon is in hand and fires.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.sfm.play
          .state()!
          .enemies.filter((e) => e.loaded)
          .map((e) => e.type)
          .sort(),
      ),
    )
    .toEqual(['demon_bomb_cinderling', 'demon_cinder_swarm', 'demon_cinderling', 'undead_lost_clerk', 'undead_rustbound_knight']);
  const played = await page.evaluate(() => {
    const p = window.sfm.play;
    const s0 = p.state()!;
    const given = p.give('gravity_gun' as never);
    const held = p.simulate({ weapon: 'implosion_projector' as never }, 0.8);
    p.fire(0.3);
    const s = p.simulate({}, 1);
    return {
      startWeapon: s0.owned.includes('implosion_projector' as never),
      given: given.owned.includes('implosion_projector' as never),
      held: held.weapon,
      frames: s.frames > 0,
      dead: s.health <= 0,
    };
  });
  expect(played).toEqual({ startWeapon: true, given: true, held: 'implosion_projector', frames: true, dead: false });
  await page.evaluate(() => window.sfm.play.stop());

  // Settings shows where the built-in art, sound and music come from.
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('about-credits')).toContainText('All built-in art, sound and music were generated by Claude (Anthropic) for eons2eons');
  await page.waitForTimeout(500); // the window fades in
  await page.getByTestId('settings-dialog').screenshot({ path: `${process.env.SFM_SHOTS ?? 'test-results'}/renamed-assets-settings.png` });
  expect(errors).toEqual([]);
});
