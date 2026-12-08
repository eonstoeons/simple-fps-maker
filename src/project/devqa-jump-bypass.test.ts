/**
 * DEVQA (opt-in: DQA_JUMP=1): with a key door's key taken away, PROG's bot v2 still reaches the exit on some generated
 * maps that the strict checker (no jumps, as generated maps are checked) calls stuck. Is it jumping round the door?
 * For each case in .agents/devqa/botqa/jump-bypass.json: the checker with and without jumps, and the bot with jumping
 * on (the game's default, allowJump true) and off. One line per map to .agents/devqa/botqa/jump-bypass.jsonl.
 * Note: checkPlayable ignores jump when strict (playable/index.ts), so the jump column is the NON-strict check.
 * Where it jumped: the bot's own trace ("jumps towards (x, y)"). (A first version guessed jump edges from space.ts
 * with a rise below 3.2; the game's jump reaches 4-step ledges, 3-cell gaps and sky-topped windows, so it was dropped.)
 * DQA-25 regression test: with the key gone, neither the jumping bot nor the checker with jumps may finish the map.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from './defaults';
import { generateMap, type GenOptions } from './generator';
import { checkPlayable } from './playable';
import { playBot } from './playable/bot';
import type { Story } from './story';
import { thingInfo } from './things';
import type { Level } from './types';

const ON = process.env.DQA_JUMP === '1';
const DIR = resolve(process.cwd(), '.agents/devqa/botqa');
const cases: (Partial<GenOptions> & { code: string })[] = ON ? JSON.parse(readFileSync(resolve(DIR, 'jump-bypass.json'), 'utf8')) : [];

describe.skipIf(!ON)('DEVQA: key doors bypassed by jumping?', () => {
  for (const o of cases) {
    it(`${o.code}`, { timeout: 600_000 }, () => {
      const r = generateMap(o);
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
      const kd = r.level.floors[0].cells.find((q) => q.kind === 'floor' && q.door?.key && !q.door.remote);
      const row: Record<string, unknown> = { code: o.code, ok: r.ok };
      if (kd?.door?.key) {
        const color = kd.door.key;
        const f0 = r.level.floors[0];
        const broken: Level = {
          ...r.level,
          floors: [{ ...f0, things: f0.things.filter((q) => thingInfo(q.type)?.key !== color) }, ...r.level.floors.slice(1)],
        };
        const noJump = checkPlayable(broken, { mode: 'campaign', story, strict: true });
        const withJump = checkPlayable(broken, { mode: 'campaign', story, jump: true });
        const s = defaultSettings('', broken.id);
        const jumped: string[] = [];
        const botJump = playBot(broken, {
          story,
          difficulty: 'medium',
          maxSeconds: 900,
          settings: { ...s, allowJump: true },
          trace: (l) => {
            if (/jumps towards/.test(l) && jumped.length < 12) jumped.push(l);
          },
        });
        const botNoJump = playBot(broken, { story, difficulty: 'medium', maxSeconds: 900, settings: { ...s, allowJump: false } });
        Object.assign(row, {
          removed: color,
          checkerNoJump: noJump.finishable,
          checkerJump: withJump.finishable,
          botJump: botJump.finished,
          botNoJump: botNoJump.finished,
          botNoJumpReason: botNoJump.reason,
          defaultAllowJump: s.allowJump,
          jumps: botJump.jumps,
          jumped,
        });
      }
      appendFileSync(resolve(DIR, 'jump-bypass.jsonl'), JSON.stringify(row) + '\n');
      // DQA-25 regression: with the key gone, neither the jumping bot nor the checker with jumps may finish the map.
      expect(row.removed, 'the map has a key door').toBeTruthy();
      expect(row.botJump, `${o.code}: a jumping player finishes without the ${row.removed} key: ${JSON.stringify(row.jumped)}`).toBe(false);
      expect(row.checkerJump, `${o.code}: the checker with jumps finishes it without the ${row.removed} key`).toBe(false);
    });
  }
});
