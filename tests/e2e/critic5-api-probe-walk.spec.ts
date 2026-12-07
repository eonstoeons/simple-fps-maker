/**
 * Critic 5 (API) probe for API-38 (BAR 3: proven by playing): each genre template with every room
 * restyled with furniture (a different style per room, several rounds), enemies taken out, then the
 * player is walked by the critic's own route finder from the start to the key and on to the exit, in
 * the game. The map must finish.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'node:fs';

const ROUTE = String.raw`
window.__route = function (from, to, keys, avoidHurt) {
  const sfm = window.sfm;
  const f = sfm.getLevel().floors[0];
  const W = f.width, H = f.height, S = 4, R = 0.26;
  if (!window.__props) window.__props = new Map(sfm.props().map((p) => [p.id, p]));
  const P = window.__props;
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? f.cells[y * W + x] : null);
  const hurt = (c) => c.hazard && c.hazard !== 'none' || /^floor_(lava|acid|slime)$/.test(c.floor);
  const walk = (c) => !!c && c.kind === 'floor' && !c.window && c.floor !== 'open' && (!c.door || !c.door.key || keys.has(c.door.key)) && !(avoidHurt && hurt(c));
  const bodies = [];
  for (const t of f.things) {
    if (t.type !== 'decoration' || t.props.solid !== true) continue;
    const p = P.get(t.props.art);
    let r = 0.45;
    if (p) { if (p.mount !== 'stand') continue; const size = typeof t.props.size === 'number' ? t.props.size : p.size; r = Math.min(Math.max(0.45, size * 0.4), size * 0.3); }
    bodies.push({ x: t.x, y: t.y, r });
  }
  const top = (a) => a.floorHeight + (a.water ? a.water.depth : 0);
  const canStep = (a, b) => b.floorHeight - top(a) <= 2 && Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight) >= 6;
  const SW = W * S, SH = H * S;
  const free = new Uint8Array(SW * SH);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const c = at(cx, cy);
    if (!walk(c)) continue;
    const solidN = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const n = at(cx + dx, cy + dy);
      if (!walk(n) || !canStep(c, n)) solidN.push([cx + dx, cy + dy]);
    }
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const px = cx + (sx + 0.5) / S, py = cy + (sy + 0.5) / S;
      let ok = true;
      for (const [nx, ny] of solidN) {
        const ddx = Math.max(nx - px, 0, px - (nx + 1)), ddy = Math.max(ny - py, 0, py - (ny + 1));
        if (Math.hypot(ddx, ddy) < R) { ok = false; break; }
      }
      if (ok) for (const b of bodies) if (Math.abs(px - b.x) < 3 && Math.abs(py - b.y) < 3 && Math.hypot(px - b.x, py - b.y) < b.r + R) { ok = false; break; }
      if (ok) free[(cy * S + sy) * SW + cx * S + sx] = 1;
    }
  }
  const idx = (x, y) => Math.floor(y * S) * SW + Math.floor(x * S);
  let s0 = idx(from.x, from.y);
  if (!free[s0]) { let best = -1, bd = 9; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const j = s0 + dy * SW + dx; if (free[j] && Math.hypot(dx, dy) < bd) { bd = Math.hypot(dx, dy); best = j; } } s0 = best; }
  if (s0 < 0) return null;
  const prev = new Int32Array(SW * SH).fill(-1);
  prev[s0] = s0;
  const q = [s0];
  let goal = -1;
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    const sx = i % SW, sy = (i - sx) / SW;
    if (Math.hypot((sx + 0.5) / S - to.x, (sy + 0.5) / S - to.y) < 0.4) { goal = i; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = sx + dx, ny = sy + dy;
      if (nx < 0 || ny < 0 || nx >= SW || ny >= SH) continue;
      const j = ny * SW + nx;
      if (prev[j] >= 0 || !free[j]) continue;
      const ca = at(Math.floor(sx / S), Math.floor(sy / S)), cb = at(Math.floor(nx / S), Math.floor(ny / S));
      if (ca !== cb && !canStep(ca, cb)) continue;
      prev[j] = i;
      q.push(j);
    }
  }
  if (goal < 0) return null;
  const path = [];
  for (let i = goal; ; i = prev[i]) { const sx = i % SW, sy = (i - sx) / SW; path.push({ x: (sx + 0.5) / S, y: (sy + 0.5) / S }); if (i === s0) break; }
  return path.reverse();
};
`;

test('P6 genre templates, every room furnished, walked from start to key to exit in the game', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.addScriptTag({ content: ROUTE });
  const genres = ['horror', 'classic', 'military', 'scifi', 'fantasy', 'survival'];
  const results: unknown[] = [];
  for (const g of genres)
    for (let round = 0; round < 4; round++) {
      const r = await page.evaluate(
        async ([g, round]) => {
          const sfm = window.sfm;
          const w = window as never as { __route: (a: object, b: object, k: Set<string>, h: boolean) => { x: number; y: number }[] | null };
          await sfm.newProject(`P6 ${g} ${round}`, g as never);
          const presets = sfm.roomPresets().map((p) => p.id);
          const pick = (k: number) => presets[(k * 37 + round * 53 + g.length * 11) % presets.length];
          // The three rooms and the two corridors.
          const rooms = [{ x: 8, y: 22 }, { x: 24, y: 20 }, { x: 40, y: 22 }, { x: 15, y: 22 }, { x: 33, y: 22 }];
          const used: string[] = [];
          let pieces = 0;
          rooms.forEach((c, k) => {
            const id = pick(k);
            used.push(id);
            pieces += sfm.applyRoomStyle(c, id, { furniture: true })?.furniture ?? 0;
          });
          for (const t of sfm.things().filter((t) => t.type.startsWith('enemy_'))) sfm.removeThing(t.id);
          const things = sfm.things();
          const key = things.find((t) => t.type.startsWith('key_'));
          const exit = things.find((t) => t.type === 'exit')!;
          await sfm.play.start();
          sfm.play.holdTime(true);
          sfm.play.simulate({}, 0.1);
          const log: string[] = [];
          const held = new Set<string>();
          const goTo = (tx: number, ty: number, label: string) => {
            const s0 = sfm.play.state()!;
            const path = w.__route({ x: s0.x, y: s0.y }, { x: tx, y: ty }, held, true) ?? w.__route({ x: s0.x, y: s0.y }, { x: tx, y: ty }, held, false);
            if (!path) { log.push(`${label}: no route`); return false; }
            let i = 0;
            let stuck = 0;
            let last = { x: s0.x, y: s0.y };
            for (let step = 0; step < 4000 && i < path.length; step++) {
              const s = sfm.play.state()!;
              if (s.finished) return true;
              if (s.health < 60) sfm.play.setCondition(100);
              // aim a little ahead on the path
              while (i < path.length - 1 && Math.hypot(path[i].x - s.x, path[i].y - s.y) < 0.35) i++;
              const p = path[Math.min(path.length - 1, i + 1)];
              if (i >= path.length - 1 && Math.hypot(p.x - s.x, p.y - s.y) < 0.3) break;
              sfm.play.face((Math.atan2(p.y - s.y, p.x - s.x) * 180) / Math.PI);
              sfm.play.simulate({ forward: 1, use: step % 6 === 0 }, 0.05);
              if (step % 20 === 19) {
                const n = sfm.play.state()!;
                if (Math.hypot(n.x - last.x, n.y - last.y) < 0.1) {
                  stuck++;
                  // A closed door ahead: turn to each side and press E (as a player would).
                  for (const ang of [0, 90, 180, 270]) { sfm.play.face(ang); sfm.play.simulate({ use: true }, 0.4); }
                }
                else stuck = 0;
                last = { x: n.x, y: n.y };
                if (stuck > 4) { log.push(`${label}: stuck at ${n.x.toFixed(2)},${n.y.toFixed(2)}`); return false; }
              }
            }
            const e = sfm.play.state()!;
            log.push(`${label}: at ${e.x.toFixed(2)},${e.y.toFixed(2)}`);
            return true;
          };
          let ok = true;
          if (key) {
            ok = goTo(key.x, key.y, 'to key');
            for (let k = 0; k < 10 && !(sfm.play.state() as unknown as { keys: string[] }).keys.includes(key.type.slice(4)); k++) {
              const s = sfm.play.state()!;
              sfm.play.face((Math.atan2(key.y - s.y, key.x - s.x) * 180) / Math.PI);
              sfm.play.simulate({ forward: 1 }, 0.05);
            }
            log.push(`keys ${JSON.stringify((sfm.play.state() as unknown as { keys: string[] }).keys)}`);
            held.add(key.type.slice(4));
            sfm.play.simulate({}, 0.2);
          }
          if (ok) goTo(exit.x, exit.y, 'to exit');
          sfm.play.simulate({ forward: 1 }, 0.3);
          const st = sfm.play.state()!;
          const out = { g, round, used, pieces, finished: st.finished, health: st.health, at: `${st.x.toFixed(1)},${st.y.toFixed(1)}`, log, problems: sfm.problems().map((p) => p.id.split(':')[0]) };
          sfm.play.stop();
          return out;
        },
        [g, round] as const,
      );
      results.push(r);
    }
  fs.writeFileSync('.agents/critic5-api/probe-walk.json', JSON.stringify(results, null, 1));
  const unfinished = results.filter((r) => !(r as { finished: boolean }).finished);
  expect(unfinished).toEqual([]);
});
