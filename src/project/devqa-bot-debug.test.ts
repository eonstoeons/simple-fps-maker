/**
 * DEVQA/BOTQA debug (opt-in: BOTQA_DEBUG=<sample code>): replay one map where the bot and the checker disagree, with a
 * trace of the bot in the real game (where it walks, each Use and what was ahead, the doors' state), written to
 * .agents/devqa/botqa/debug-<code>.txt. The game is the bot's own (playable/headless.ts), only watched.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { generateMap, type GenOptions } from './generator';
import { checkPlayable } from './playable';
import { playBot } from './playable/bot';
import { thingInfo } from './things';
import type { Story } from './story';
import type { Difficulty, Level } from './types';

interface Watched {
  simulate: (input: Record<string, unknown>, dt: number) => void;
  player: { x: number; y: number; z: number; yaw: number };
  state: () => { keys: string[]; doors: { x: number; y: number; floor: number; open: number }[] };
}
const box: { game: Watched | null; log: string[]; t: number; lastCell: string } = { game: null, log: [], t: 0, lastCell: '' };

vi.mock('./playable/headless', async (importOriginal) => {
  const m = (await importOriginal()) as { headlessGame: (...a: unknown[]) => Watched };
  return {
    ...m,
    headlessGame: (...a: unknown[]) => {
      const g = m.headlessGame(...a);
      box.game = g;
      box.log = [];
      box.t = 0;
      box.lastCell = '';
      const sim = g.simulate.bind(g);
      g.simulate = (input, dt) => {
        const p = g.player;
        const before = input.use ? JSON.stringify(g.state().doors.filter((d) => Math.hypot(d.x + 0.5 - p.x, d.y + 0.5 - p.y) < 3)) : '';
        sim(input, dt);
        box.t += dt;
        const cell = `${Math.floor(p.x)},${Math.floor(p.y)}`;
        if (input.use) {
          const after = JSON.stringify(g.state().doors.filter((d) => Math.hypot(d.x + 0.5 - p.x, d.y + 0.5 - p.y) < 3));
          box.log.push(
            `${box.t.toFixed(2)}s USE at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, z ${p.z.toFixed(1)}) yaw ${((p.yaw * 180) / Math.PI).toFixed(0)}° doors near before ${before} after ${after} keys ${g.state().keys}`,
          );
        }
        if (cell !== box.lastCell) {
          box.log.push(`${box.t.toFixed(2)}s cell ${cell} z ${p.z.toFixed(1)}`);
          box.lastCell = cell;
        }
      };
      return g;
    },
  };
});

const CODE = process.env.BOTQA_DEBUG;
const OPTS = process.env.BOTQA_DEBUG_OPTS;

function ascii(level: Level, x0: number, y0: number, x1: number, y1: number, mark: Set<string>): string[] {
  const f = level.floors[0];
  const at = new Map<string, string>();
  for (const t of f.things) {
    const info = thingInfo(t.type);
    const ch = info?.key
      ? info.key[0].toUpperCase()
      : t.type === 'exit'
        ? 'E'
        : t.type === 'switch'
          ? 'S'
          : t.type === 'button'
            ? 'B'
            : t.type === 'player_start'
              ? 'P'
              : '';
    if (ch) at.set(`${Math.floor(t.x)},${Math.floor(t.y)}`, ch);
  }
  const out: string[] = [`    ${Array.from({ length: x1 - x0 + 1 }, (_, i) => String((x0 + i) % 10)).join('')}`];
  for (let y = y0; y <= y1; y++) {
    let s = `${String(y).padStart(3)} `;
    for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= f.width || y >= f.height) {
        s += ' ';
        continue;
      }
      const c = f.cells[y * f.width + x];
      let ch = c.kind !== 'floor' ? '#' : c.window ? 'w' : c.door ? (c.door.remote ? '=' : c.door.key ? c.door.key[0] : 'D') : '.';
      if (mark.has(`${x},${y}`) && ch === '.') ch = '*';
      ch = at.get(`${x},${y}`) ?? ch;
      s += ch;
    }
    out.push(s);
  }
  return out;
}

describe.skipIf(!CODE)('DEVQA/BOTQA debug: one disagreement, traced', () => {
  it(`trace ${CODE}`, { timeout: 600_000 }, () => {
    const o = JSON.parse(OPTS ?? '{}') as Partial<GenOptions>;
    const r = generateMap({ ...o, code: CODE });
    const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
    const out: string[] = [`${CODE} ${JSON.stringify(o)} genOk ${r.ok} ${r.summary.line}`];
    const c = checkPlayable(r.level, { mode: 'campaign', story, strict: true });
    out.push(`checker ok ${c.ok} finishable ${c.finishable} failures ${JSON.stringify(c.failures.map((x) => x.code))}`);
    const f = r.level.floors[0];
    for (const t of f.things)
      if (t.type === 'switch' || t.type === 'button' || t.type === 'exit' || t.type === 'player_start' || thingInfo(t.type)?.key)
        out.push(
          `thing ${t.type} ${t.id} at (${t.x.toFixed(2)}, ${t.y.toFixed(2)}) cell z ${f.cells[Math.floor(t.y) * f.width + Math.floor(t.x)].floorHeight} angle ${t.angle} links ${JSON.stringify(t.links ?? [])} props ${JSON.stringify(t.props)}`,
        );
    f.cells.forEach((q, i) => {
      if (q.door) out.push(`door (${i % f.width}, ${Math.floor(i / f.width)}) ${JSON.stringify(q.door)} floor ${q.floorHeight} ceil ${q.ceilingHeight}`);
    });
    const d = (process.env.BOTQA_DEBUG_DIFF ?? 'medium') as Difficulty;
    const b = playBot(r.level, { story, difficulty: d, maxSeconds: Number(process.env.BOTQA_MAX ?? 200) });
    out.push(`bot ${d}: ${JSON.stringify(b)}`);
    const g = box.game!;
    out.push(`end: player (${g.player.x.toFixed(2)}, ${g.player.y.toFixed(2)}, z ${g.player.z.toFixed(1)}) doors ${JSON.stringify(g.state().doors)}`);
    const cells = new Set(box.log.filter((l) => l.includes(' cell ')).map((l) => l.split(' cell ')[1].split(' ')[0]));
    const xs = [...cells].map((s) => Number(s.split(',')[0]));
    const ys = [...cells].map((s) => Number(s.split(',')[1]));
    out.push(`visited x ${Math.min(...xs)}..${Math.max(...xs)} y ${Math.min(...ys)}..${Math.max(...ys)}`);
    out.push(...ascii(r.level, 0, 0, f.width - 1, f.height - 1, cells));
    out.push('--- trace (first 400 and last 200 lines) ---');
    out.push(...box.log.slice(0, 400), '...', ...box.log.slice(-200));
    writeFileSync(resolve(process.cwd(), `.agents/devqa/botqa/debug-${CODE}.txt`), out.join('\n') + '\n');
  });
});
