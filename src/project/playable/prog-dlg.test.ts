// PROG temporary debug (to be deleted): DEVQA's 17 negative controls (a key taken away) the bot still finished.
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { thingInfo } from '../things';
import type { Level } from '../types';
import type { Story } from '../story';
import { checkPlayable } from './index';
import { playBot } from './bot';
import { buildSpace, columnIndex } from '../space';

it('negative controls: jump on and off', () => {
  const out: string[] = [];
  const rows = readFileSync('.agents/devqa/botqa/sample.jsonl', 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .filter((r) => r.neg && r.neg.botFinished && !r.neg.finishable);
  for (const row of rows) {
    const r = generateMap(row.opts as Partial<GenOptions>);
    const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
    const kd = r.level.floors[0].cells.find((q) => q.kind === 'floor' && q.door?.key && !q.door.remote);
    const color = kd!.door!.key;
    const f0 = r.level.floors[0];
    const broken: Level = { ...r.level, floors: [{ ...f0, things: f0.things.filter((q) => thingInfo(q.type)?.key !== color) }, ...r.level.floors.slice(1)] };
    const loose = checkPlayable(broken, { mode: 'campaign', story, strict: false });
    const lines: string[] = [];
    const on = playBot(broken, { story, difficulty: 'medium', maxSeconds: 600, trace: (l) => lines.push(l) });
    const off = playBot(broken, { story, difficulty: 'medium', maxSeconds: 600, jump: false });
    out.push(
      `${row.opts.code} -${color}: jump on finished ${on.finished} jumps ${on.jumps}; jump off finished ${off.finished} (${off.reason}); non-strict check finishable ${loose.finishable} ${loose.failures.map((f) => f.code).join(',')}`,
    );
    const space = buildSpace(broken);
    lines.forEach((l, i) => {
      const m = /\((\d+), (\d+), ([-\d.]+)\): jumps towards \((\d+), (\d+)\)/.exec(l);
      if (!m) return;
      out.push(`  ${l}`, `  ${lines[i + 1]}`);
      const [fx, fy, tx, ty] = [+m[1], +m[2], +m[4], +m[5]];
      for (let y = Math.min(fy, ty) - 1; y <= Math.max(fy, ty) + 1; y++) {
        const row: string[] = [];
        for (let x = Math.min(fx, tx) - 1; x <= Math.max(fx, tx) + 1; x++) {
          const c = columnIndex(space, x, y);
          const cell = broken.floors[0].cells[y * broken.floors[0].width + x];
          const sp: string[] = [];
          if (c >= 0) for (let k = space.first[c]; k < space.first[c] + space.count[c]; k++) sp.push(`${space.bottom[k]}-${space.top[k]}`);
          row.push(`(${x},${y}) ${cell?.kind ?? '?'}${cell && 'door' in cell && cell.door ? ` door ${cell.door.key ?? ''}${cell.door.remote ? 'remote' : ''}` : ''} [${sp.join(' ')}]`);
        }
        out.push(`    ${row.join(' | ')}`);
      }
    });
  }
  writeFileSync('.agents/prog/neg-trace.txt', out.join('\n'));
}, 600000);
