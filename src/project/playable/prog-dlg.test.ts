// PROG temporary debug (to be deleted): why the bot does not finish the owner's Dialogue Demo and two old maps.
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { parseProjectJson } from '../normalize';
import { playBot } from './bot';

const S = 'C:/Users/User/AppData/Local/Temp/claude/s/836748762707/scratchpad';

it('bot traces', () => {
  const out: string[] = [];
  const run = (name: string, text: string) => {
    const p = parseProjectJson(text).project;
    const lines: string[] = [];
    const r = playBot(p.levels[0], { story: p.story, difficulty: 'medium', maxSeconds: 200, trace: (l) => lines.push(l) });
    out.push(`===== ${name}`, JSON.stringify(r), ...lines.slice(0, 60), '...', ...lines.slice(-30));
  };
  run('dialogue demo', readFileSync(`${S}/owner-sfm/DialogueDemo.sfm/project.json`, 'utf8'));
  for (const line of readFileSync(`${S}/oldgen1722.jsonl`, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    const o = r.opts ?? {};
    if ((r.source === 'generateRun#2' && o.code === 'D7MS-66D2') || (r.source === 'endless#0' && o.start === 'LXPH-BNB2'))
      run(`${r.source} ${o.code ?? o.start}`, typeof r.project === 'string' ? r.project : JSON.stringify(r.project));
  }
  writeFileSync('.agents/prog/dlg-trace.txt', out.join('\n'));
}, 300000);
