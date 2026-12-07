/**
 * Critic 5 (enemies) probe for ENM-30: short ranged creatures (the hell crawler, 2.4 steps; the venomous spider, 3.4)
 * behind a window with a 3-step sill. The rule a player expects: if I can shoot it through the window, it can fight back
 * (or move to where it can). A grid of where the creature and the player stand, two room heights and both window sizes.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

type Cell = { kind: string; size: string; room: number; ex: number; px: number; hits: boolean; fought: boolean; saw: boolean; moved: number; end: string };

/** Build the window map (wall x 12, window at y 8), then for each player and creature spot: can the player hit it, does it fight back? */
async function grid(page: Page, kind: string, size: 'large' | 'small', room: number, exs: number[], pxs: number[]): Promise<Cell[]> {
  return page.evaluate(
    async ([kind, size, room, exs, pxs]) => {
      const sfm = window.sfm;
      sfm.play.stop();
      await sfm.newProject('Sill', 'empty');
      sfm.createRoom(1, 2, 12, 12, { roomHeight: room });
      sfm.createRoom(12, 2, 12, 12, { roomHeight: room });
      const w = sfm.placeWindow(12, 8, size);
      if (w !== true) throw new Error('window: ' + w);
      sfm.placePlayerStart(5, 8, 0);
      const id = sfm.placeThing(20, 8, kind as 'enemy_zombie', { angle: 180 })!;
      if (!(await sfm.play.start())) throw new Error('did not start');
      const p = sfm.play;
      p.holdTime(true);
      p.give('minigun');
      p.setReserve('bullets', 999);
      const height = sfm.creatures().find((c) => c.type === kind)?.height ?? 7;
      const out: Cell[] = [];
      for (const ex of exs)
        for (const px of pxs) {
          // 1) Can the player hurt it from here (aimed at its middle)? It is asleep and facing away from the window.
          p.restart();
          p.holdTime(true);
          p.teleport(px, 8.5);
          p.moveEnemy(id, ex, 8.5);
          let s = p.simulate({ weapon: 'minigun' }, 1);
          const h0 = s.enemies[0].health;
          const eye = s.eyeZ;
          const aim = () => {
            const e = s.enemies[0];
            const d = Math.hypot(e.x - s.x, e.y - s.y);
            p.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI, Math.atan2((e.z + height * 0.6 - eye) / 8, d));
          };
          aim();
          s = p.fire(0.6);
          const hits = s.enemies[0].health < h0;
          // 2) Awake from the start: within 15 s does it hurt the player or start an attack?
          p.restart();
          p.holdTime(true);
          p.teleport(px, 8.5);
          p.moveEnemy(id, ex, 8.5);
          p.face(0);
          p.wakeAll();
          s = p.simulate({}, 0.05);
          const e0 = s.enemies[0];
          let fought = false;
          let saw = false;
          let moved = 0;
          for (let t = 0; t < 15 && !fought; t += 0.1) {
            p.setCondition(100);
            s = p.simulate({}, 0.1);
            const e = s.enemies[0];
            fought = s.health < 100; // hurt: an attack whose shots only hit the sill does not count
            saw ||= e.sees;
            moved = Math.max(moved, Math.hypot(e.x - e0.x, e.y - e0.y));
          }
          const e = s.enemies[0];
          out.push({ kind, size, room, ex, px, hits, fought, saw, moved: +moved.toFixed(2), end: `${e.x.toFixed(2)},${e.y.toFixed(2)} ${e.mode}` });
        }
      return out;
    },
    [kind, size, room, exs, pxs] as const,
  ) as Promise<Cell[]>;
}

for (const kind of ['enemy_demon_hell_crawler', 'enemy_bug_venom_spider', 'enemy_soldier'] as const)
  test(`ENM-30 probe: ${kind.slice(6)} behind a window: where the player can shoot it, it fights back`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const all: Cell[] = [];
    for (const [size, room] of [
      ['large', 24],
      ['large', 8],
      ['small', 8],
    ] as const)
      all.push(...(await grid(page, kind, size, room, [13.5, 14.5, 15.5, 17.5, 21.5], [11.5, 9.5, 6.5])));
    const table = all.map((c) => `${c.size}/${c.room} enemy x${c.ex} player x${c.px}: player hits ${c.hits}, fights back ${c.fought}, saw ${c.saw}, moved ${c.moved}, end ${c.end}`);
    console.log(`[ENM-30 ${kind}]\n  ` + table.join('\n  '));
    const unfair = all.filter((c) => c.hits && !c.fought);
    expect(
      unfair.map((c) => `${c.size} window, room ${c.room}: creature at x ${c.ex}, player at x ${c.px}`),
      'spots where the player shoots it through the window but it never fights back',
    ).toEqual([]);
    expect(errors).toEqual([]);
  });
