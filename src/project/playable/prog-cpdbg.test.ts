// PROG temporary debug (to be deleted): the death-test bot and checkpoints; Q9Z6-SXC2's stuck gap jump.
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import type { Story } from '../story';
import { defaultSettings } from '../defaults';
import { buildSpace, columnIndex } from '../space';
import { checkPlayable } from './index';
import { playBot } from './bot';

it('PROG checkpoint debug', () => {
  const want = ['2S39-BQB2', 'Q9Z6-SXC2', 'LJHP-ABC2'];
  const rows = readFileSync('.agents/prog/death-d320.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const out: string[] = [];
  for (const r of rows.filter((x: { code: string }) => want.includes(x.code))) {
    const g = generateMap(r.opts as Partial<GenOptions>);
    const story = { sequences: g.sequences ?? [], documents: g.documents, speakers: g.speakers ?? [], dialogues: g.dialogues ?? [] } as Story;
    const pads = g.level.floors.flatMap((f, i) => f.things.filter((t) => t.type === 'checkpoint').map((t) => ({ i, x: t.x, y: t.y })));
    out.push(`== ${r.code} pads ${JSON.stringify(pads)}`);
    for (const jump of [false, true]) {
      const c = checkPlayable(g.level, { story, jump, mode: r.opts.mode });
      out.push(`check jump ${jump}: ok ${c.ok} finishable ${c.finishable} ${JSON.stringify(c.failures.concat(c.warnings).map((f) => f.code + ': ' + f.message)).slice(0, 600)}`);
    }
    if (r.code === 'Q9Z6-SXC2') {
      const sp = buildSpace(g.level);
      for (let y = 43; y <= 54; y++) {
        const row: string[] = [];
        for (let x = 14; x <= 23; x++) {
          const col = columnIndex(sp, x, y);
          if (col < 0) { row.push(`${x}:-`); continue; }
          const spans: string[] = [];
          for (let k = sp.first[col]; k < sp.first[col] + sp.count[col]; k++) spans.push(`${sp.bottom[k]}/${sp.top[k] === Infinity ? 'S' : sp.top[k]}`);
          row.push(`${x}:${spans.join('|') || '#'}`);
        }
        out.push(`y${y} ${row.join(' ')}`);
      }
      const near = g.level.floors[0].things.filter((t) => t.x >= 12 && t.x <= 25 && t.y >= 42 && t.y <= 56).map((t) => `${t.type}@${t.x},${t.y}`);
      out.push(`things ${near.join(' ')}`);
    }
    for (const deaths of ['normal', undefined] as const) {
      const b = playBot(g.level, { story, difficulty: r.opts.difficulty, deaths, settings: defaultSettings('', g.level.id), trace: (l) => out.push(l) });
      out.push(`deaths ${deaths} finished ${b.finished} order ${b.checkpointOrder} saved ${b.checkpointSaved} ${b.reason}`);
    }
  }
  writeFileSync('.agents/prog/cpdbg.txt', out.join('\n'));
}, 600000);
