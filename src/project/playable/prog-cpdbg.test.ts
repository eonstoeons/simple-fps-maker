// PROG temporary debug (to be deleted): why the death-test bot never reaches some checkpoints.
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import type { Story } from '../story';
import { defaultSettings } from '../defaults';
import { playBot } from './bot';

it('PROG checkpoint debug', () => {
  const want = ['2S39-BQB2', 'Q9Z6-SXC2', 'LJHP-ABC2'];
  const rows = readFileSync('.agents/prog/death-d320.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const out: string[] = [];
  for (const r of rows.filter((x: { code: string }) => want.includes(x.code))) {
    const g = generateMap(r.opts as Partial<GenOptions>);
    const story = { sequences: g.sequences ?? [], documents: g.documents, speakers: g.speakers ?? [], dialogues: g.dialogues ?? [] } as Story;
    const pads = g.level.floors.flatMap((f, i) => f.things.filter((t) => t.type === 'checkpoint').map((t) => ({ i, id: t.id, x: t.x, y: t.y, a: t.angle, props: t.props })));
    out.push(`== ${r.code} pads ${JSON.stringify(pads)}`);
    const b = playBot(g.level, { story, difficulty: r.opts.difficulty, deaths: 'normal', settings: defaultSettings('', g.level.id), trace: (l) => out.push(l) });
    out.push(`finished ${b.finished} order ${b.checkpointOrder} saved ${b.checkpointSaved}`);
  }
  writeFileSync('.agents/prog/cpdbg.txt', out.join('\n'));
}, 600000);
