/**
 * The map generator in the real app: the Generate screen (Maps panel), and the seven kinds of map spec 8 asks for,
 * each generated through sfm.generateMap, checked, played and walked by a simple bot (start → keys → exit on
 * campaign maps; between the starts and to every horde entry on the others), with screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/generator-shots';

interface Walk {
  cells: number;
  stuck: number;
  /** Stuck with a live enemy in the way (the bot does not fight well). */
  byFoes: number;
  doors: number;
  keys: string[];
  finished: boolean;
  visited: number;
  targets: number;
  notes: string[];
}

/** In the page: walk the running game's player along cell paths (4-way, steps of 2 up at most, doors used). */
async function walkBot(page: Page, mode: 'exit' | 'starts'): Promise<Walk> {
  return page.evaluate(async (mode) => {
    const sfm = window.sfm;
    const p = sfm.play;
    const f = sfm.getLevel()!.floors[0];
    const W = f.width;
    const at = (x: number, y: number) => f.cells[y * W + x];
    const out = { cells: 0, stuck: 0, byFoes: 0, doors: 0, keys: [] as string[], finished: false, visited: 0, targets: 0, notes: [] as string[] };
    const keys = new Set<string>();
    // Cells a solid prop stands in (a player walks round them; the bot's paths do too, when there is a way round).
    const solid = new Set<number>();
    for (const t of f.things)
      if ((t.type === 'decoration' && t.props.solid === true) || t.type === 'barrel' || t.type === 'computer') {
        // As the game's bodies (game.ts): built-in decorations at most 0.45 across the middle, library props by size.
        const size = typeof t.props.size === 'number' ? t.props.size : 1;
        const r = t.type === 'decoration' ? Math.min(Math.max(0.45, size * 0.4), Math.max(0.3, size * 0.3)) : 0.35;
        for (let y = Math.floor(t.y - 2); y <= Math.floor(t.y + 2); y++)
          for (let x = Math.floor(t.x - 2); x <= Math.floor(t.x + 2); x++) if (Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y) < r + 0.3) solid.add(y * W + x);
      }
    let avoid = true;
    const ok = (ax: number, ay: number, bx: number, by: number) => {
      const a = at(ax, ay);
      const b = at(bx, by);
      if (!b || b.kind !== 'floor') return false;
      if (avoid && solid.has(by * W + bx)) return false;
      if (b.ceilingHeight - b.floorHeight < 6) return false;
      if (b.floorHeight - a.floorHeight > 2) return false;
      if (b.door?.remote) return false;
      if (b.door?.key && !keys.has(b.door.key)) return false;
      return true;
    };
    const path = (sx: number, sy: number, goal: (x: number, y: number) => boolean): { x: number; y: number }[] | null => {
      avoid = true;
      const r = route0(sx, sy, goal);
      if (r) return r;
      avoid = false;
      const r2 = route0(sx, sy, goal);
      if (r2 && out.notes.length < 12) out.notes.push(`only a way past solid props from ${sx},${sy} to ${r2.at(-1)!.x},${r2.at(-1)!.y}`);
      return r2;
    };
    const route0 = (sx: number, sy: number, goal: (x: number, y: number) => boolean): { x: number; y: number }[] | null => {
      const prev = new Int32Array(f.cells.length).fill(-2);
      const q = [sy * W + sx];
      prev[q[0]] = -1;
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % W;
        const y = Math.floor(i / W);
        if (goal(x, y)) {
          const route: { x: number; y: number }[] = [];
          for (let k = i; k !== -1; k = prev[k]) route.unshift({ x: k % W, y: Math.floor(k / W) });
          return route;
        }
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= f.height) continue;
          const j = ny * W + nx;
          if (prev[j] !== -2 || !ok(x, y, nx, ny)) continue;
          prev[j] = i;
          q.push(j);
        }
      }
      return null;
    };
    const here = () => {
      const s = p.state()!;
      return { x: Math.floor(s.x), y: Math.floor(s.y), s };
    };
    const go = (route: { x: number; y: number }[]) => {
      for (const c of route.slice(1)) {
        p.setCondition(200, 200);
        const cell = at(c.x, c.y);
        if (cell.door) {
          const s = p.state()!;
          p.face((Math.atan2(c.y + 0.5 - s.y, c.x + 0.5 - s.x) * 180) / Math.PI, 0);
          p.use(0.05);
          p.simulate({}, 1.1);
          out.doors++;
        }
        let reached = false;
        for (let k = 0; k < 60 && !reached; k++) {
          // Something in the way after a while (an enemy, as a rule): shoot ahead, as a player would.
          if (k === 20 || k === 40) p.fire(0.8);
          const s = p.state()!;
          const dx = c.x + 0.5 - s.x;
          const dy = c.y + 0.5 - s.y;
          if (Math.hypot(dx, dy) < 0.3) reached = true;
          else {
            p.face((Math.atan2(dy, dx) * 180) / Math.PI, 0);
            p.simulate({ forward: Math.hypot(dx, dy) < 0.6 ? 0.5 : 1 }, 0.05);
          }
        }
        if (!reached) {
          out.stuck++;
          const s0 = p.state()!;
          const foes = s0.enemies.filter((e) => e.health > 0 && Math.hypot(e.x - s0.x, e.y - s0.y) < 2.2);
          if (foes.length) out.byFoes++;
          if (out.notes.length < 8) {
            const s = p.state()!;
            const from = at(Math.floor(s.x), Math.floor(s.y));
            const near = f.things.filter((t) => Math.hypot(t.x - s.x, t.y - s.y) < 1.6).map((t) => t.type);
            out.notes.push(
              `${foes.length ? `[${foes.map((e) => e.type)}] ` : ''}stuck before ${c.x},${c.y} (h ${cell.floorHeight}/${cell.ceilingHeight}${cell.stairs ? ' stairs' : ''}${cell.water ? ' water' : ''}) at ${s.x.toFixed(1)},${s.y.toFixed(1)} h ${from?.floorHeight} near [${near}]`,
            );
          }
          p.teleport(c.x + 0.5, c.y + 0.5);
        }
        out.cells++;
        const s = p.state()!;
        for (const k of s.keys) keys.add(k);
        if (s.finished) {
          out.finished = true;
          return;
        }
      }
    };
    if (mode === 'exit') {
      for (let round = 0; round < 8 && !out.finished; round++) {
        const { x, y } = here();
        const exitCells = new Set(f.things.filter((t) => t.type === 'exit').map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
        let route = path(x, y, (cx, cy) => exitCells.has(cy * W + cx));
        if (!route) {
          const want = new Set(
            f.things.filter((t) => t.type.startsWith('key_') && !keys.has(t.type.slice(4))).map((t) => Math.floor(t.y) * W + Math.floor(t.x)),
          );
          route = path(x, y, (cx, cy) => want.has(cy * W + cx));
          if (!route) {
            out.notes.push(`no way on with keys [${[...keys]}]`);
            break;
          }
        }
        go(route);
        p.simulate({}, 0.3);
        for (const k of p.state()!.keys) keys.add(k);
        if (p.state()!.finished) out.finished = true;
      }
    } else {
      // Every start and horde entry: reachable from the first start, and each one walked to in turn.
      const marks = f.things.filter((t) => t.type.startsWith('start_') || t.type === 'horde_spawn' || t.type === 'player_start');
      out.targets = marks.length;
      for (const m of marks) {
        const { x, y } = here();
        const route = path(x, y, (cx, cy) => cx === Math.floor(m.x) && cy === Math.floor(m.y));
        if (!route) {
          out.notes.push(`cannot reach ${m.type} at ${Math.floor(m.x)},${Math.floor(m.y)}`);
          continue;
        }
        go(route);
        out.visited++;
      }
    }
    out.keys = [...keys];
    return out;
  }, mode);
}

test('the Generate screen: preview, music, keep and play, remembered choices', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Gen UI', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  const dlg = page.getByTestId('generate-dialog');
  await expect(dlg).toBeVisible();
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('gen-theme-scifi').click();
  await page.getByTestId('gen-size').getByText('Small').click();
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-summary')).toContainText(/sci|Sci|space|Space|station/i, { timeout: 15000 });
  await expect(page.getByTestId('gen-score')).toContainText('/10');
  await expect(page.getByTestId('gen-shot')).toBeVisible({ timeout: 15000 });
  const firstMusic = await page.getByTestId('gen-music-name').textContent();
  await page.getByTestId('gen-music-change').click();
  await expect(page.getByTestId('gen-music-name')).not.toHaveText(firstMusic ?? '');
  await page.getByTestId('gen-score').getByRole('button').click();
  await expect(page.getByTestId('gen-score-parts')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/ui-generate-screen.png` });
  const code = await page.getByTestId('gen-result-code').textContent();
  const before = await page.evaluate(() => window.sfm.getProject()!.levels.length);
  await page.getByTestId('gen-keep-play').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/ui-kept-playing.png` });
  await page.evaluate(() => window.sfm.play.stop());
  const after = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = window.sfm.getLevel()!;
    return { maps: p.levels.length, music: l.environment.music, asset: p.assets.some((a) => a.id === l.environment.music), name: l.name };
  });
  expect(after.maps).toBe(before + 1);
  expect(after.asset).toBe(true);
  // LVL: a campaign map is named after its place ("Vega-12: Orbital station"), not its code.
  expect(after.name).toMatch(/\S: \S/);
  expect(after.name).not.toContain(code!);
  // One undo takes it away again.
  expect(await page.evaluate(() => (window.sfm.undo(), window.sfm.getProject()!.levels.length))).toBe(before);
  // The choices are remembered.
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('gen-theme-scifi')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 15000 });
  // Generate a run: an episode of 3 maps.
  await page.getByTestId('gen-run').click();
  await page.getByTestId('gen-run-panel').scrollIntoViewIfNeeded();
  await page.getByTestId('gen-run-create').click();
  await expect(dlg).toBeHidden({ timeout: 60000 });
  const run = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const ep = p.episodes.at(-1)!;
    return { name: ep.name, maps: ep.levels.length };
  });
  expect(run.name).toMatch(/Generated run/);
  expect(run.maps).toBe(4);
  expect(errors).toEqual([]);
});

const KINDS: { id: string; opts: Record<string, unknown>; walk: 'exit' | 'starts'; types: string[] }[] = [
  {
    id: 'compact-campaign',
    opts: { theme: 'horror', mode: 'campaign', size: 'small', complexity: 3, personality: 'tactical', code: 'CMPT-0001' },
    walk: 'exit',
    types: ['campaign', 'coop'],
  },
  {
    id: 'large-exploration',
    opts: { theme: 'wilderness', mode: 'campaign', size: 'large', complexity: 4, personality: 'explorer', code: 'XPLR-0002' },
    walk: 'exit',
    types: ['campaign'],
  },
  { id: 'deathmatch', opts: { theme: 'scifi', mode: 'deathmatch', size: 'medium', complexity: 3, code: 'DMTC-0003' }, walk: 'starts', types: ['deathmatch'] },
  { id: 'team', opts: { theme: 'military', mode: 'team', size: 'medium', complexity: 3, layout: 'lanes', code: 'TEAM-0004' }, walk: 'starts', types: ['team'] },
  { id: 'horde-arena', opts: { theme: 'zombie', mode: 'horde', size: 'medium', complexity: 3, code: 'HRDE-0005' }, walk: 'starts', types: ['horde'] },
  {
    id: 'industrial-levels',
    opts: { theme: 'industrial', mode: 'campaign', size: 'medium', complexity: 5, personality: 'labyrinth', code: 'INDL-0006' },
    walk: 'exit',
    types: ['campaign'],
  },
  {
    id: 'hybrid-modes',
    opts: { theme: 'hell', mode: 'horde', hybrid: true, size: 'medium', complexity: 3, code: 'HYBR-0007' },
    walk: 'starts',
    types: ['horde', 'deathmatch'],
  },
];

for (const k of KINDS) {
  test(`generated ${k.id}: checks, plays and walks`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await page.goto('/');
    await page.evaluate(async () => window.sfm.newProject('Gen kinds', 'empty'));
    const r = await page.evaluate((o) => window.sfm.generateMap(o as never), k.opts);
    expect(r, 'generated').not.toBeNull();
    expect(r!.ok).toBe(true);
    const info = await page.evaluate((id) => {
      const sfm = window.sfm;
      sfm.switchMap(id);
      const l = sfm.getLevel()!;
      const probs = sfm.problems().filter((p) => p.severity === 'error');
      const types = sfm.mapTypes(id);
      return { probs: probs.map((p) => p.message), types, things: l.floors[0].things.length, w: l.width, h: l.height };
    }, r!.mapId);
    expect(info.probs).toEqual([]);
    for (const t of k.types) expect(info.types[t as keyof typeof info.types], t).toBe(true);
    await openTab(page, 'maps');
    await page.evaluate(() => window.sfm.view?.setMode?.('map'));
    await page.screenshot({ path: `${SHOTS}/${k.id}-editor.png` });
    expect(await page.evaluate(() => window.sfm.play.start(20000))).toBe(true);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/${k.id}-play.png` });
    const w = await walkBot(page, k.walk);
    await page.screenshot({ path: `${SHOTS}/${k.id}-walked.png` });
    await page.evaluate(() => window.sfm.play.stop());
    console.log(`${k.id}: ${JSON.stringify({ score: r!.score.total, line: r!.summary.line, ms: r!.ms, walk: w })}`);
    if (k.walk === 'exit') {
      expect(w.finished, JSON.stringify(w)).toBe(true);
    } else {
      expect(w.visited, JSON.stringify(w)).toBe(w.targets);
    }
    // Stuck on the map itself (no enemy in the way): hardly ever.
    expect(w.stuck - w.byFoes, JSON.stringify(w.notes)).toBeLessThanOrEqual(Math.max(2, Math.round(w.cells * 0.02)));
    expect(errors).toEqual([]);
  });
}
