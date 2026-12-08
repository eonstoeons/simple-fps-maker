/**
 * DEVQA (DQA-25 follow-up, PROG's 'needs-jump' advice): with jumping on (not strict), a map whose exit only a jump
 * reaches is passed with the warning 'needs-jump', naming the jump; no other map gets it. Independent of PROG's tests:
 * the adversarial fixtures (devqa-adv-fixtures.ts), where 'stairs-too-steep', 'key-at-bottom-of-drop' and 'jump-needed-ledge'
 * are the ones only a jumping player gets through (ADV_BOT 06:49), and generated maps, which walk to their exit.
 */
import { describe, expect, it } from 'vitest';
import { ADV_FIXTURES } from './devqa-adv-fixtures';
import { generateMap } from './generator';
import { checkPlayable } from './playable';

// (jump-needed-ledge: a 3-step ledge with no stairs, made to need a jump.)
const JUMP_ONLY = new Set(['stairs-too-steep', 'key-at-bottom-of-drop', 'jump-needed-ledge']);
const needsJump = (r: ReturnType<typeof checkPlayable>) => r.warnings.filter((w) => w.code === 'needs-jump');

describe("DEVQA: 'needs-jump' only on maps only a jump gets through", () => {
  for (const f of ADV_FIXTURES)
    it(`${f.id} (${f.expect})`, () => {
      const b = f.build();
      const r = checkPlayable(b.level, { mode: 'campaign', story: b.story, jump: true });
      const nj = needsJump(r);
      if (JUMP_ONLY.has(f.id)) {
        expect(r.ok, `${f.id}: a jumping player gets through, so it passes with jumping on`).toBe(true);
        expect(nj.length, `${f.id}: says only a jump gets there: ${JSON.stringify(r.warnings)}`).toBe(1);
        expect(nj[0].message).toMatch(/only be reached with a jump/);
        // Strict (walking only) still fails it.
        expect(checkPlayable(b.level, { mode: 'campaign', story: b.story, strict: true }).ok, `${f.id}: walking alone is stuck`).toBe(false);
      } else {
        expect(nj, `${f.id}: no 'needs-jump' on a map that is walkable or stuck either way`).toEqual([]);
      }
    });
  for (const code of ['DQNJ-0001', 'DQNJ-0002', 'DQNJ-0003', 'DQNJ-0004'])
    it(`generated ${code}: no 'needs-jump'`, () => {
      const r = generateMap({ theme: 'horror', size: 'medium', complexity: 3, code, mode: 'campaign', music: false });
      expect(r.ok).toBe(true);
      expect(needsJump(checkPlayable(r.level, { mode: 'campaign', jump: true }))).toEqual([]);
    });
});
