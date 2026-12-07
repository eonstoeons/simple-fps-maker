import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { buildOnce, generateMap, nextCode, allThemes, DEFAULT_CONTEXT } from './index';
const FEATURE = /^wall_(chalkboard|bookshelf|command|computer|control|cryo|fusebox|holo|lockers|machinery|morgue|racking|reactor|shop_shelves|tapestry|win_|egypt_paint|fresco)/;
it('tells', () => {
  const themes = allThemes().map((t) => t.id);
  const out: string[] = [];
  const graphs = new Map<string, string>();
  const rectsSeen = new Map<string, string>();
  let dupG = 0, dupR = 0, flat = 0, seen = 0, camp = 0, runs = 0, n = 0, score = 0, ratioSum = 0, ratioN = 0, bends = 0, links = 0, oneCeil = 0;
  const sizes = ['small', 'medium', 'large'] as const;
  for (let k = 0; k < 240; k++) {
    const theme = themes[k % themes.length];
    const size = sizes[Math.floor(k / 80)];
    const code = k % 2 ? 'BLND-0001' : nextCode('TELL-0001', k);
    const mode = (['campaign', 'campaign', 'coop', 'horde', 'deathmatch', 'team'] as const)[k % 6];
    const o = { theme, size, complexity: 1 + (k % 5), code, mode, music: false };
    const r = generateMap(o);
    n++;
    score += r.score.total;
    const b = buildOnce({ ...r.options }, DEFAULT_CONTEXT, r.attempt);
    const g = JSON.stringify([b.plan.cols, b.plan.rows, b.plan.areas.map((a) => [a.kind, a.plots]), b.plan.links.map((l) => [l.a, l.b])]);
    const rs = JSON.stringify(b.plan.areas.map((a) => [a.rect.x, a.rect.y, a.rect.w, a.rect.h]));
    const tag = `${theme}/${code}/${size}/${mode}/c${o.complexity}`;
    if (graphs.has(g)) { dupG++; out.push(`same graph: ${tag} = ${graphs.get(g)}`); } else graphs.set(g, tag);
    if (rectsSeen.has(rs)) { dupR++; out.push(`same rects: ${tag} = ${rectsSeen.get(rs)}`); } else rectsSeen.set(rs, tag);
    if (r.score.parts.height === 0) flat++;
    const f = r.level.floors[0];
    const W = f.width;
    // Feature runs > 2 along rows and columns.
    for (let y = 0; y < f.height; y++) { let run = 0, t = ''; for (let x = 0; x <= W; x++) { const c = x < W ? f.cells[y * W + x] : null; const ft = c && c.kind === 'wall' && FEATURE.test(c.wall) ? c.wall : ''; if (ft && ft === t) run++; else { if (run > 2) runs++; run = ft ? 1 : 0; t = ft; } } }
    for (let x = 0; x < W; x++) { let run = 0, t = ''; for (let y = 0; y <= f.height; y++) { const c = y < f.height ? f.cells[y * W + x] : null; const ft = c && c.kind === 'wall' && FEATURE.test(c.wall) ? c.wall : ''; if (ft && ft === t) run++; else { if (run > 2) runs++; run = ft ? 1 : 0; t = ft; } } }
    // Room sizes: anchor vs median.
    const rooms = b.plan.areas.filter((a) => a.kind === 'room').map((a) => (a.rect.w - 2) * (a.rect.h - 2)).sort((p, q) => p - q);
    if (rooms.length >= 3) { ratioSum += rooms[rooms.length - 1] / rooms[Math.floor(rooms.length / 2)]; ratioN++; }
    // Ceiling variety among rooms.
    const ceils = new Set(b.plan.areas.filter((a) => a.kind === 'room').map((a) => f.cells[(a.rect.y + 2) * W + a.rect.x + 2]).filter((c) => c && c.kind === 'floor').map((c) => c!.ceilingHeight - c!.floorHeight));
    if (ceils.size <= 1) oneCeil++;
    // Start to exit in sight.
    if (mode === 'campaign' || mode === 'coop') {
      camp++;
      const s = f.things.find((t) => t.type === 'player_start')!;
      const e = f.things.find((t) => t.type === 'exit');
      if (e) {
        const a = { x: Math.floor(s.x), y: Math.floor(s.y) }, bb = { x: Math.floor(e.x), y: Math.floor(e.y) };
        const m = Math.max(Math.abs(bb.x - a.x), Math.abs(bb.y - a.y));
        let clear = true;
        for (let j = 1; j < m && clear; j++) { const c = f.cells[Math.round(a.y + ((bb.y - a.y) * j) / m) * W + Math.round(a.x + ((bb.x - a.x) * j) / m)]; if (!c || c.kind !== 'floor' || c.door) clear = false; }
        if (clear) seen++;
      }
    }
    // Corridor bends: corridor cells not all on one line.
    for (const op of b.built.openings) {
      if (op.corridor.length < 3) continue;
      links++;
      const xs = new Set(op.corridor.map((p) => p.x)), ys = new Set(op.corridor.map((p) => p.y));
      const horiz = xs.size >= ys.size;
      const across = horiz ? ys.size : xs.size;
      const w = b.plan.links[op.link]?.width ?? 1;
      if (across > w) bends++;
    }
  }
  const head = [
    `maps ${n}, average score ${(score / n).toFixed(2)}`,
    `same room graph as another map: ${dupG}; same room rectangles: ${dupR}`,
    `flat (height part 0): ${flat} (${((flat / n) * 100).toFixed(0)}%)`,
    `rooms all one ceiling height: ${oneCeil}`,
    `exit in sight of the start: ${seen}/${camp}`,
    `feature-texture runs over 2: ${runs}`,
    `largest room / median room: ${(ratioSum / Math.max(1, ratioN)).toFixed(2)}`,
    `corridors with a bend: ${bends}/${links}`,
  ];
  writeFileSync('.agents/generator/dbg/tells.txt', head.join('\n') + '\n' + out.slice(0, 40).join('\n'));
}, 900000);
