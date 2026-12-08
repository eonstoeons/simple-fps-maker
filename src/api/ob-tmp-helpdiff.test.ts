import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';
import { helpMarkdown } from './help';

// OLDBUG temporary: which Reference lines differ from sfm.help (deleted after use).
test('diff', () => {
  const doc = readFileSync(resolve(__dirname, '../../docs/SFM_API.md'), 'utf8').replace(/\r\n/g, '\n');
  const start = '<!-- reference:start (made from src/api/help.ts; do not edit by hand) -->';
  const have = doc.slice(doc.indexOf(start), doc.indexOf('<!-- reference:end -->')).split('\n');
  const want = `${start}\n\n${helpMarkdown()}\n`.split('\n');
  const hs = new Set(have);
  const ws = new Set(want);
  const out = ['ONLY IN DOC:', ...have.filter((l) => !ws.has(l)), 'ONLY IN HELP:', ...want.filter((l) => !hs.has(l))];
  writeFileSync('C:/Users/User/AppData/Local/Temp/claude/s/836748762707/scratchpad/ob-helpdiff.txt', out.join('\n'));
});
