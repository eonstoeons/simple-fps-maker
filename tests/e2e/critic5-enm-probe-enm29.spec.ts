/**
 * Critic 5 (enemies) probe for ENM-29: a flier a door was put on must start beside the door (on the side it faces, never
 * through a wall), the map check must say so truthfully, and it must then come for the player. Many fliers (small, big,
 * wider than a walker, ranged, friendly), doors of every kind, a doorway in a shared wall, an upper floor, the far edge of
 * a 512 map, and a sealed pocket.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

const FLIERS = [
  'enemy_giant_bat',
  'enemy_vampire_bat',
  'enemy_alien_drone',
  'enemy_robot_attack_drone',
  'enemy_demon_winged',
  'enemy_fantasy_wyvern',
  'enemy_pteranodon',
  'enemy_quetzalcoatlus',
  'enemy_bug_fly_swarm',
  'enemy_undead_ghost',
  'enemy_robot_platform',
  'enemy_fantasy_gargoyle',
];

/** Start the game, read where the one enemy is after a moment, stop. */
const firstSpot = `
  return (async () => {
    await sfm.play.start();
    sfm.play.holdTime(true);
    const e = sfm.play.simulate({}, 0.05).enemies[0];
    sfm.play.stop();
    return [Math.floor(e.x), Math.floor(e.y), e.z];
  })();
`;

test('ENM-29 probe: every flier on a corridor door starts on the side it faces (east and west), on the ground floor and upstairs', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(
    async ([fliers, firstSpot]) => {
      const sfm = window.sfm;
      const spot = new Function('sfm', firstSpot) as (s: typeof sfm) => Promise<number[]>;
      const out: Record<string, number[]> = {};
      for (const type of fliers)
        for (const [side, angle] of [
          ['east', 0],
          ['west', 180],
        ] as const)
          for (const upstairs of [false, true]) {
            sfm.play.stop();
            await sfm.newProject('Door', 'empty');
            if (upstairs) {
              sfm.createRoom(0, 0, 8, 12);
              sfm.placePlayerStart(3, 3, 0);
              sfm.addFloor('top');
            }
            sfm.createRoom(0, 0, 8, 12, { roomHeight: 24 });
            sfm.createRoom(13, 0, 10, 12, { roomHeight: 24 });
            sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
            if (!upstairs) sfm.placePlayerStart(3, 3, 0);
            if (!sfm.placeThing(10, 6, type as 'enemy_zombie', { angle })) {
              out[`${type} ${side}${upstairs ? ' upstairs' : ''}`] = [-1, -1];
              continue;
            }
            sfm.placeDoor(10, 6);
            sfm.switchFloor(0);
            out[`${type} ${side}${upstairs ? ' upstairs' : ''}`] = await spot(sfm);
          }
      return out;
    },
    [FLIERS, firstSpot] as const,
  );
  const wrong: string[] = [];
  for (const [k, at] of Object.entries(r)) {
    const want = k.includes('east') ? 11 : 9;
    if (at[0] !== want || at[1] !== 6) wrong.push(`${k}: at ${at.join(', ')}`);
  }
  console.log('[ENM-29 corridor]', JSON.stringify(r));
  expect(wrong, 'fliers not beside the door on the side they face').toEqual([]);
  expect(errors).toEqual([]);
});

for (const lock of ['plain', 'red', 'remote'] as const)
  test(`ENM-29 probe: a flier on a ${lock} door in a doorway cut in the wall between two rooms starts beside it, and the map check is right`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const r = await page.evaluate(
      async ([fliers, lock, firstSpot]) => {
        const sfm = window.sfm;
        const spot = new Function('sfm', firstSpot) as (s: typeof sfm) => Promise<number[]>;
        const out: Record<string, { at: number[]; problem: string }> = {};
        for (const type of fliers) {
          sfm.play.stop();
          await sfm.newProject('Shared wall', 'empty');
          sfm.createRoom(2, 2, 10, 10, { roomHeight: 24 }); // x 2..11
          sfm.createRoom(11, 2, 10, 10, { roomHeight: 24 }); // shares the wall x 11
          sfm.paint([{ x: 11, y: 6 }], 'floor');
          sfm.placePlayerStart(4, 4, 0);
          const id = sfm.placeThing(11, 6, type as 'enemy_zombie', { angle: 180 });
          if (!id) {
            out[type] = { at: [-1, -1], problem: 'not placed: ' + sfm.lastError()?.message };
            continue;
          }
          if (!sfm.placeDoor(11, 6, lock === 'red' ? { key: 'red' } : lock === 'remote' ? { remote: true } : {})) {
            out[type] = { at: [-2, -2], problem: 'no door: ' + sfm.lastError()?.message };
            continue;
          }
          const problem = sfm.problems().find((p) => p.id === `enemy-in-door:${id}`)?.message ?? '';
          out[type] = { at: await spot(sfm), problem };
        }
        return out;
      },
      [FLIERS, lock, firstSpot] as const,
    );
    console.log(`[ENM-29 shared wall, ${lock}]`, JSON.stringify(r));
    const wrong = Object.entries(r)
      .filter(([, v]) => v.at[0] !== 10 || v.at[1] !== 6 || !/beside the door/.test(v.problem))
      .map(([k, v]) => `${k}: ${v.at.join(', ')} "${v.problem}"`);
    expect(wrong, 'fliers not on the west side (they face west), or no map-check warning').toEqual([]);
    expect(errors).toEqual([]);
  });

test('ENM-29 probe: a flier in a sealed two-cell pocket a door was put on stays in the pocket (never through the wall), on a 512 map edge too', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(
    async ([fliers, firstSpot]) => {
      const sfm = window.sfm;
      const spot = new Function('sfm', firstSpot) as (s: typeof sfm) => Promise<number[]>;
      const out: Record<string, number[]> = {};
      for (const type of fliers) {
        sfm.play.stop();
        await sfm.newProject('Pocket', 'empty');
        sfm.createRoom(1, 6, 10, 10, { roomHeight: 24 });
        sfm.createRoom(10, 10, 3, 4, { roomHeight: 24 }); // pocket (11, 11) and (11, 12)
        sfm.placePlayerStart(4, 8, 0);
        if (!sfm.placeThing(11, 11, type as 'enemy_zombie', { angle: 180 })) continue;
        sfm.placeDoor(11, 11);
        out[`${type} pocket`] = await spot(sfm);
        // At the far corner of a 512 map: corridor to the map's edge wall, door on its last cell, facing the edge.
        sfm.play.stop();
        await sfm.newProject('Edge', 'empty');
        sfm.buildLevel({ width: 512, height: 512, rooms: [{ id: 'r', x: 490, y: 490, w: 14, h: 14, ceilingHeight: 24 }], start: 'r' }, { replace: true });
        sfm.connect({ x: 503, y: 496 }, { x: 510, y: 496 }, { width: 1 });
        const id = sfm.placeThing(509, 496, type as 'enemy_zombie', { angle: 0 });
        if (!id) {
          out[`${type} edge`] = [-1, -1, 0, Number(sfm.getLevel()!.width)];
          continue;
        }
        sfm.placeDoor(509, 496);
        out[`${type} edge`] = await spot(sfm);
      }
      return out;
    },
    [FLIERS, firstSpot] as const,
  );
  console.log('[ENM-29 pocket/edge]', JSON.stringify(r));
  const wrong: string[] = [];
  for (const [k, at] of Object.entries(r)) {
    if (k.endsWith('pocket') && (at[0] !== 11 || at[1] !== 12)) wrong.push(`${k}: ${at.join(', ')}`);
    if (k.endsWith('edge') && !((at[0] === 510 || at[0] === 508) && at[1] === 496)) wrong.push(`${k}: ${at.join(', ')}`);
  }
  expect(wrong).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-29 probe: after starting beside the door, each flier comes through it and fights the player', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async (fliers) => {
    const sfm = window.sfm;
    const out: Record<string, string> = {};
    for (const type of fliers) {
      sfm.play.stop();
      await sfm.newProject('Door', 'empty');
      sfm.createRoom(0, 0, 8, 12, { roomHeight: 24 });
      sfm.createRoom(13, 0, 10, 12, { roomHeight: 24 });
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placePlayerStart(3, 6, 0);
      // Facing away from the player: it starts on the far side, east of the door.
      sfm.placeThing(10, 6, type as 'enemy_zombie', { angle: 0 });
      sfm.placeDoor(10, 6);
      await sfm.play.start();
      const p = sfm.play;
      p.holdTime(true);
      p.wakeAll();
      let s = p.simulate({}, 0.05);
      const startX = s.enemies[0].x;
      let fought = false;
      let minX = Infinity;
      for (let t = 0; t < 40 && !fought; t += 0.1) {
        p.setCondition(100);
        s = p.simulate({}, 0.1);
        const e = s.enemies[0];
        minX = Math.min(minX, e.x);
        fought = s.health < 100 || e.mode === 'attack';
      }
      const e = s.enemies[0];
      out[type] = `${fought ? 'fought' : 'QUIET'} start x ${startX.toFixed(2)}, got to x ${minX.toFixed(2)}, end ${e.x.toFixed(2)},${e.y.toFixed(2)} z${e.z.toFixed(1)} ${e.mode}`;
    }
    return out;
  }, FLIERS);
  console.log('[ENM-29 comes through]\n  ' + Object.entries(r).map(([k, v]) => `${k}: ${v}`).join('\n  '));
  expect(Object.entries(r).filter(([, v]) => v.startsWith('QUIET')).map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  expect(errors).toEqual([]);
});
