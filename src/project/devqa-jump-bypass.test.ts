/**
 * DEVQA (opt-in: DQA_JUMP=1): with a key door's key taken away, PROG's bot v2 still reaches the exit on some generated
 * maps that the strict checker (no jumps, as generated maps are checked) calls stuck. Is it jumping round the door?
 * For each case in .agents/devqa/botqa/jump-bypass.json: the checker with and without jumps, and the bot with jumping
 * on (the game's default, allowJump true) and off. One line per map to .agents/devqa/botqa/jump-bypass.jsonl.
 * Note: checkPlayable ignores jump when strict (playable/index.ts), so the jump column is the NON-strict check.
 * Jump edges (for LVL): with the removed colour's doors shut, the spans walkable without jumping from the start
 * (space.ts reachableSpans, the game's step rule); each neighbouring span outside that set the bot's jump rule reaches
 * (rise above MAX_STEP_UP and below JUMP_HEIGHT, room to stand) is listed with both cells and floor heights.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from './defaults';
import { generateMap, type GenOptions } from './generator';
import { checkPlayable } from './playable';
import { playBot } from './playable/bot';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans } from './space';
import { JUMP_HEIGHT } from '../runtime/player';
import type { Story } from './story';
import { thingInfo } from './things';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Level } from './types';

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
        const botJump = playBot(broken, { story, difficulty: 'medium', maxSeconds: 900, settings: { ...s, allowJump: true } });
        const botNoJump = playBot(broken, { story, difficulty: 'medium', maxSeconds: 900, settings: { ...s, allowJump: false } });
        Object.assign(row, {
          removed: color,
          checkerNoJump: noJump.finishable,
          checkerJump: withJump.finishable,
          botJump: botJump.finished,
          botNoJump: botNoJump.finished,
          botNoJumpReason: botNoJump.reason,
          defaultAllowJump: s.allowJump,
          jumpEdges: jumpEdges(broken, color),
        });
      }
      appendFileSync(resolve(DIR, 'jump-bypass.jsonl'), JSON.stringify(row) + '\n');
      expect(row.code).toBeTruthy();
    });
  }
});

function jumpEdges(level: Level, color: string) {
  const space = buildSpace(level);
  const f0 = level.floors[0];
  const W = space.width;
  const blocked = new Uint8Array(space.spanCount);
  f0.cells.forEach((c, i) => {
    if (c.door?.key === color) {
      const sp = cellSpan(space, 0, i % W, Math.floor(i / W));
      if (sp >= 0) blocked[sp] = 1;
    }
  });
  const start = f0.things.find((t) => t.type === 'player_start');
  if (!start) return null;
  const reach = reachableSpans(space, cellSpan(space, 0, Math.floor(start.x), Math.floor(start.y)), blocked);
  const out: { from: [number, number, number]; to: [number, number, number]; up: number }[] = [];
  let count = 0;
  for (let a = 0; a < space.spanCount; a++) {
    if (!reach[a]) continue;
    const ax = space.column[a] % W;
    const ay = Math.floor(space.column[a] / W);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const c = columnIndex(space, ax + dx, ay + dy);
      if (c < 0) continue;
      for (let b = space.first[c]; b < space.first[c] + space.count[c]; b++) {
        if (reach[b] || blocked[b] || canStepSpans(space, a, b)) continue;
        const up = space.bottom[b] - space.bottom[a];
        if (!(up > MAX_STEP_UP && up < JUMP_HEIGHT && Math.min(space.top[a], space.top[b]) - space.bottom[b] >= PLAYER_HEIGHT)) continue;
        count++;
        if (out.length < 8) out.push({ from: [ax, ay, space.bottom[a]], to: [ax + dx, ay + dy, space.bottom[b]], up });
      }
    }
  }
  return { count, edges: out };
}
