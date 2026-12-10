/**
 * WPN-20: every library melee weapon's light and heavy swing does its damage while its own hit picture is shown
 * (the pack data names it). Before the fix a hit due exactly on a game tick (the frying pan's at 0.1 s, the spear's at
 * 0.2 s) landed one picture early: the swing's countdown allowed for rounding, the picture clock did not.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const PACKS = resolve('src/assets/builtin/weapons/packs');
type Raw = { hits?: { light?: string | string[]; heavy?: string | string[] } };
const RAW: Record<string, Raw> = Object.assign(
  {},
  ...readdirSync(PACKS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => (JSON.parse(readFileSync(join(PACKS, f), 'utf8')) as { weapons?: Record<string, Raw> }).weapons ?? {}),
);
const first = (h: string | string[] | undefined) => (Array.isArray(h) ? h[0] : h) ?? null;

test('every melee weapon hits on its own hit picture, light and heavy', async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Melee timing', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    // Four tough targets, far off and waiting (every swing of every weapon could wear one out).
    for (const y of [5, 7, 9, 11]) sfm.placeThing(20, y, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({ enemies: { soldier: { health: 10000, damage: 0 } }, aim: { mode: 'hold' } } as never);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const ids = await page.evaluate(() => window.sfm.weapons({ kind: 'melee' }).map((w) => w.id));
  const expected = Object.fromEntries(ids.filter((id) => RAW[id]?.hits).map((id) => [id, { light: first(RAW[id].hits!.light), heavy: first(RAW[id].hits!.heavy) }]));
  expect(Object.keys(expected).length).toBeGreaterThan(20);
  for (const w of ['frying_pan', 'spear', 'kukri']) expect(Object.keys(expected), w).toContain(w);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const res = await page.evaluate(async (ids) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const out: Record<string, { light: string | null; heavy: string | null }> = {};
    for (const id of ids) {
      p.give(id as never);
      p.simulate({ weapon: id as never }, 0.6);
      for (let i = 0; i < 100 && p.state()!.picturesLoading > 0; i++) await new Promise((r) => setTimeout(r, 50));
      p.teleport(6.5, 8.5);
      p.face(0, 0);
      const target = p.state()!.enemies.find((e) => e.health > 0)!.id;
      p.moveEnemy(target, 7.3, 8.5);
      p.simulate({}, 1);
      const hp = () => p.state()!.enemies.find((e) => e.id === target)!.health;
      // The picture on screen in the tick the enemy first loses health.
      const swing = (heavy: boolean): string | null => {
        const h0 = hp();
        let landed: string | null = null;
        // The heavy attack: aim held, as a player holds it (it starts once the last swing has recovered).
        for (let t = 0; t < 240 && landed === null; t++) {
          const s = heavy ? p.simulate({ aim: true }, 1 / 60) : t === 0 ? p.fire(1 / 60) : p.simulate({}, 1 / 60);
          if (hp() < h0) landed = (s.viewFrame ?? '').replace(/^.*\//, '');
        }
        p.simulate({}, 3);
        return landed;
      };
      out[id] = { light: swing(false), heavy: swing(true) };
    }
    return out;
  }, Object.keys(expected));
  const wrong: string[] = [];
  for (const [id, want] of Object.entries(expected))
    for (const k of ['light', 'heavy'] as const) if (want[k] && res[id][k] !== want[k]) wrong.push(`${id} ${k}: landed on ${res[id][k]}, its hit picture is ${want[k]}`);
  expect(wrong).toEqual([]);
});
