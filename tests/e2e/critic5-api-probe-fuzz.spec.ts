/**
 * Critic 5 (API) probe for API-38: random rooms with platforms and ramps, pillars, pools, odd corridors,
 * locked doors and keys; applyRoomStyle with furniture in random styles. The critic's walker (heights,
 * water, the player's radius, prop bodies) judges whether the exit and every key stay reachable.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'node:fs';

const src = fs.readFileSync('tests/e2e/critic5-api-probe-furniture.spec.ts', 'utf8');
const REACH = src.slice(src.indexOf('String.raw`') + 11, src.indexOf('`;'));

test('P4 random rooms, random styles with furniture: nothing reachable before is cut off after', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(() => window.sfm.newProject('P4', 'empty'));
  await page.addScriptTag({ content: REACH });
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const w = window as never as { __reach: (o?: object) => { exit: boolean | null; keys: Record<string, boolean>; goals: boolean[] } };
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const presets = sfm.roomPresets().map((p) => p.id);
    const fails: unknown[] = [];
    let layouts = 0;
    let usable = 0;
    let runs = 0;
    let silent = 0;
    for (let n = 0; n < 260; n++) {
      layouts++;
      const bx = 14, by = 2, bw = ri(5, 16), bh = ri(5, 14);
      const ix0 = bx + 1, iy0 = by + 1, ix1 = bx + bw - 2, iy1 = by + bh - 2;
      const plan: string[] = [];
      sfm.batch('layout', () => {
        sfm.createRoom(2, 2, 8, 10);
        sfm.createRoom(bx, by, bw, bh, { roomHeight: 20 });
        const cx = bx + bw + 4;
        sfm.createRoom(cx, 2, 8, 10);
        // Ways in and out at random rows of B (any row, corners included), 1 or 2 wide.
        const yIn = ri(iy0, iy1), yOut = ri(iy0, iy1);
        sfm.connect({ x: 8, y: Math.min(10, yIn) }, { x: ix0, y: yIn }, { width: ri(1, 2) === 1 ? 1 : 1 });
        sfm.connect({ x: ix1, y: yOut }, { x: cx + 1, y: Math.min(10, yOut) });
        plan.push(`in y${yIn} out y${yOut}`);
        // Maybe a south way too, at a random column.
        if (rnd() < 0.3 && bh >= 5) {
          const xs = ri(ix0, ix1);
          sfm.createRoom(xs - 3, by + bh + 3, 8, 6);
          sfm.connect({ x: xs, y: iy1 }, { x: xs, y: by + bh + 4 }, { bend: 'vertical-first' });
          plan.push(`south x${xs}`);
        }
        // Pillars.
        const np = ri(0, 3);
        for (let k = 0; k < np; k++) {
          const px = ri(ix0 + 1, ix1 - 1), py = ri(iy0 + 1, iy1 - 1);
          if (px > ix0 && py > iy0) sfm.paint([{ x: px, y: py }], 'wall');
        }
        // A raised platform with a ramp, or a pool.
        const kind = ri(0, 3);
        if (kind === 1 && bw >= 8 && bh >= 6) {
          const pw = ri(2, 4), ph = ri(2, 4);
          const px = ix1 - pw + 1, py = iy0;
          const cells = [];
          for (let y = py; y < py + ph; y++) for (let x = px; x < px + pw; x++) cells.push({ x, y });
          sfm.select(cells);
          sfm.setHeights({ floorHeight: 6 });
          // A ramp of three steps leading west from the platform's bottom row.
          const ry = py + ph - 1;
          [[px - 1, 4], [px - 2, 2]].forEach(([x, h]) => { if (x > ix0) { sfm.select([{ x, y: ry }]); sfm.setHeights({ floorHeight: h }); } });
          plan.push(`platform ${px},${py} ${pw}x${ph}`);
        } else if (kind === 2 && bw >= 7 && bh >= 6) {
          sfm.setWater({ x: ix0 + 2, y: iy0 + 2, w: 2, h: 2 }, { depth: 'shallow' });
          plan.push('pool');
        }
        sfm.placePlayerStart(4, 6, 0);
        const onPlatform = kind === 1 && rnd() < 0.5;
        if (onPlatform) {
          const lv = sfm.getLevel()!.floors[0];
          const hi = lv.cells.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'floor' && c.floorHeight === 6);
          const pick = hi[ri(0, Math.max(0, hi.length - 1))];
          if (pick) sfm.placeThing(pick.i % lv.width, Math.floor(pick.i / lv.width), 'exit');
          plan.push('exit on platform');
        } else sfm.placeThing(cx + 4, 6, 'exit');
        // A locked way out and its key somewhere in B.
        if (rnd() < 0.4) {
          sfm.placeDoor(ix1 + 1, yOut, { key: 'red' });
          for (let tries = 0; tries < 20; tries++) {
            const kx = ri(ix0, ix1), ky = ri(iy0, iy1);
            const c = sfm.getCell(kx, ky)!;
            if (c.kind === 'floor' && !c.door && !c.water && c.floorHeight === 0 && !sfm.things().some((t) => Math.floor(t.x) === kx && Math.floor(t.y) === ky)) {
              sfm.placeThing(kx, ky, 'key_red');
              plan.push(`key ${kx},${ky}`);
              break;
            }
          }
        }
      });
      const base = w.__reach();
      const ok = (x: { exit: boolean | null; keys: Record<string, boolean> }) => x.exit !== false && Object.values(x.keys).every(Boolean);
      if (ok(base) && base.exit) {
        usable++;
        for (let k = 0; k < 8; k++) {
          const id = presets[ri(0, presets.length - 1)];
          const cell = (() => {
            for (let t = 0; t < 40; t++) {
              const x = ri(ix0, ix1), y = ri(iy0, iy1);
              const c = sfm.getCell(x, y)!;
              if (c.kind === 'floor' && !c.door) return { x, y };
            }
            return { x: ix0, y: iy0 };
          })();
          runs++;
          const res = sfm.applyRoomStyle(cell, id, { furniture: true });
          const now = w.__reach();
          if (!ok(now)) {
            const checker = sfm.problems().map((p) => p.id.split(':')[0]).filter((x) => /exit|unreach|key/.test(x));
            if (!checker.length) silent++;
            fails.push({ n, plan: plan.join('; '), bw, bh, id, cell, added: res?.furniture, now, checker });
          }
          if (res) sfm.undo();
        }
      }
      sfm.undo();
    }
    return { layouts, usable, runs, silent, fails: fails.slice(0, 30), failCount: fails.length };
  });
  fs.writeFileSync('.agents/critic5-api/probe-fuzz.json', JSON.stringify(r, null, 1));
  expect(r.usable).toBeGreaterThan(100);
  expect(r.failCount).toBe(0);
});
