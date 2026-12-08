/**
 * PROG debugging aid (skipped unless SFM_PROG_DBG is set to generateMap options as JSON): makes the map, checks it,
 * and prints the cells round each finding. Legend: # wall, space empty, . floor (reachable), , floor (not reachable),
 * D door, K key door, R switch-only door, s secret door, S switch, k key, E exit, P start, o solid body, * thing,
 * @ the finding. A digit instead of . is the floor height / 4 when it differs from the finding's.
 */
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap } from '../generator';
import { buildSpace, cellSpan } from '../space';
import { buildNav, buildModel, checkPlayable, nodeAt, solve } from './index';

const OUT: string[] = [];
const log = (...a: unknown[]) => OUT.push(a.map(String).join(' '));
const RAW = process.env.SFM_PROG_DBG;

it.skipIf(!RAW)('debug one map', () => {
  const opts = JSON.parse(RAW!);
  const r = generateMap(opts);
  const level = r.level;
  const res = checkPlayable(level, { mode: r.options.mode, strict: true });
  log('gen ok', r.ok, 'attempt', r.attempt, 'strict ok', res.ok, res.stats);
  for (const f of [...res.failures, ...res.warnings]) log(f.code, '|', f.message);
  const space = buildSpace(level);
  const nav = buildNav(level, space, r.options.difficulty);
  const m = buildModel(nav);
  const fl = level.floors[0];
  const st = fl.things.find((t) => t.type === 'player_start')!;
  const s = solve(m, nodeAt(nav, 0, st.x, st.y), 'exit');
  const R = 9;
  for (const f of res.failures.slice(0, 6)) {
    if (!f.at) continue;
    const base = fl.cells[f.at.y * fl.width + f.at.x]?.floorHeight ?? 0;
    log(`--- ${f.code} at (${f.at.x}, ${f.at.y})`);
    const lines: string[] = [];
    for (let y = f.at.y - R; y <= f.at.y + R; y++) {
      let line = `${String(y).padStart(3)} `;
      for (let x = f.at.x - R; x <= f.at.x + R; x++) {
        if (x < 0 || y < 0 || x >= fl.width || y >= fl.height) {
          line += ' ';
          continue;
        }
        const c = fl.cells[y * fl.width + x];
        const th = fl.things.filter((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
        let ch = ' ';
        if (c.kind === 'wall') ch = '#';
        else if (c.kind === 'floor') {
          const sp = cellSpan(space, 0, x, y);
          let reached = false;
          if (sp >= 0) for (let a = nav.spanFirst[sp]; a < nav.spanFirst[sp] + nav.spanCount[sp]; a++) if (s.ever[a]) reached = true;
          const dh = Math.round((c.floorHeight - base) / 4);
          ch = reached ? (dh ? String(Math.min(9, Math.abs(dh))) : '.') : ',';
          if (c.window) ch = 'w';
          if (c.door) ch = c.door.remote ? 'R' : c.door.key ? 'K' : c.secret ? 's' : 'D';
          if (th.some((t) => nav.bodies.some((b) => b.thing === t))) ch = 'o';
          else if (th.some((t) => t.type === 'switch' || t.type === 'button')) ch = 'S';
          else if (th.some((t) => t.type.startsWith('key_'))) ch = 'k';
          else if (th.some((t) => t.type === 'exit')) ch = 'E';
          else if (th.some((t) => t.type === 'player_start')) ch = 'P';
          else if (th.some((t) => t.type !== 'decoration')) ch = '*';
        }
        if (x === f.at.x && y === f.at.y) ch = '@';
        line += ch;
      }
      lines.push(line);
    }
    log(lines.join('\n'));
    // Heights round the finding.
    const hs: string[] = [];
    for (let y = f.at.y - 2; y <= f.at.y + 2; y++) {
      const row: string[] = [];
      for (let x = f.at.x - 3; x <= f.at.x + 3; x++) {
        const c = fl.cells[y * fl.width + x];
        row.push(c?.kind === 'floor' ? `${c.floorHeight}/${c.ceilingHeight}` : c?.kind === 'wall' ? '##' : '--');
      }
      hs.push(row.map((v) => v.padStart(6)).join(''));
    }
    log(hs.join('\n'));
    const near = fl.things.filter((t) => Math.abs(t.x - f.at!.x) < 3 && Math.abs(t.y - f.at!.y) < 3).map((t) => `${t.type}${t.props.art ? `(${t.props.art})` : ''}@${t.x.toFixed(2)},${t.y.toFixed(2)}${t.links ? ` links ${JSON.stringify(t.links)}` : ''}`);
    log(near.join('\n'));
  }
  writeFileSync(`.agents/prog/dbg-${process.env.SFM_PROG_DBG_NAME ?? 'one'}.txt`, OUT.join(String.fromCharCode(10)));
});
