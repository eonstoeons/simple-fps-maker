/**
 * REP / LEN (owner 2026-12-09: the campaign generator "seems to repeat a lot of the same phrasing", and the campaign
 * length, continuity and repetition brief): the repetition detector (exact and near, callbacks allowed), and built
 * campaigns from 1 to 20 missions: the right number, a whole arc, no contradictions, few repeats, the courier line
 * varied, objectives not the same word for word.
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { planCampaign } from './bible';
import { buildCampaign } from './build';
import { isConfirmed } from './continuity';
import { findRepeats, nearSame, type Said } from './repeats';

const said = (mission: number, text: string, kind: Said['kind'] = 'line', callback = false): Said => ({ mission, text, kind, callback });

describe('REP: the repetition detector', () => {
  it('the airport example: the same instruction three ways is caught; a story that moves on is not', () => {
    const same = findRepeats([said(0, 'Meet at the airport.'), said(1, 'Meet at the airport.'), said(2, 'You need to meet at the airport.')]);
    expect(same.map((r) => [r.again.mission, r.how])).toEqual([
      [1, 'exact'],
      [2, 'near'],
    ]);
    const moves = findRepeats([
      said(0, 'Meet our contact at the airport.'),
      said(1, 'The airport is compromised. Find another way inside.'),
      said(2, 'Our contact never made it out. Search the terminal for answers.'),
    ]);
    expect(moves).toEqual([]);
  });

  it('near repeats: filler words and small rewordings; other numbers or other names are other things', () => {
    expect(nearSame('Go and find the records at the mill.', 'You must find the records at the mill.')).toBe(true);
    expect(nearSame('Reach the radio mast before dark.', 'Reach the radio mast before dark, quickly.')).toBe(true);
    expect(nearSame('Part 2 of 3.', 'Part 3 of 3.')).toBe(false);
    expect(nearSame('Find Kofi at the gate.', 'Find Abel at the gate.')).toBe(false);
    expect(nearSame('Hold the bridge.', 'Burn the bridge.')).toBe(false);
  });

  it('not repeats: deliberate callbacks, the same mission, very short lines; objectives only against objectives', () => {
    const q = 'Who is sending the signal from the station?';
    expect(findRepeats([said(0, `The question: ${q.toLowerCase()}`), said(3, `You still wonder: ${q.toLowerCase()}`)], [q])).toEqual([]);
    expect(findRepeats([said(0, 'We hold here tonight.', 'line', true), said(4, 'We hold here tonight.', 'line', true)])).toEqual([]);
    expect(findRepeats([said(2, 'Find the generator room.'), said(2, 'Find the generator room.')])).toEqual([]);
    expect(findRepeats([said(0, 'Go.'), said(1, 'Go.')])).toEqual([]);
    expect(findRepeats([said(0, 'Find the records', 'objective'), said(1, 'Find the records.', 'line')])).toEqual([]);
    expect(findRepeats([said(0, 'Find the records', 'objective'), said(1, 'Find the records', 'objective')])).toHaveLength(1);
  });
});

describe('LEN and REP: built campaigns from 1 to 20 missions', () => {
  const CASES = [
    ['military', 1, 'LEN-1'],
    ['zombie', 3, 'LEN-S3'],
    ['horror', 4, 'LEN-S4'],
    ['western', 5, 'LEN-S5'],
    ['scifi', 8, 'LEN-M8'],
    ['urban', 10, 'LEN-M10'],
    ['fantasy', 12, 'LEN-L12'],
    ['industrial', 15, 'LEN-L15'],
    ['postapoc', 20, 'LEN-L20'],
  ] as const;
  for (const [genre, length, seed] of CASES)
    it(`${length} mission${length === 1 ? '' : 's'} (${genre}): that many maps, a whole arc, no contradictions, few repeats, varied courier lines`, () => {
      const { bible } = planCampaign({ length, genre, seed }, undefined as never);
      expect(bible.outline).toHaveLength(length);
      const beats = (bible.plan as unknown as { craft: { missions: { beat: string }[] } }).craft.missions.map((m) => m.beat);
      // The arc: the last mission is the climax; a longer campaign opens with an arrival and has its answer before the end.
      expect(beats[length - 1]).toBe('climax');
      if (length >= 2) expect(beats[0]).toBe('arrival');
      if (length >= 3) expect(beats.slice(0, -1)).toContain('reveal');
      if (length >= 8) expect(beats).toContain('dark');
      // Chapters grow with the length; titles are all different.
      if (length >= 12) expect(bible.plan.chapters.length).toBeGreaterThanOrEqual(3);
      expect(new Set(bible.outline.map((m) => m.title)).size).toBe(length);
      const r = buildCampaign(createProject('Length'), bible);
      expect(r.record.built).toHaveLength(length);
      expect(r.record.findings.filter(isConfirmed)).toEqual([]);
      // Repeats left after the rewrites: fewer than one a mission (before: the courier line alone came every mission).
      const reps = r.record.findings.filter((f) => f.subject.startsWith('repeat:'));
      expect(reps.length, reps.map((f) => f.message).join('\n')).toBeLessThanOrEqual(Math.max(1, length - 1));
      // The narrator's courier lines: none more than once per five missions (plus one).
      const narr = new Map<string, number>();
      for (const d of r.project.story.dialogues) for (const l of d.lines) if (!l.speaker && l.text.length > 20) narr.set(l.text, (narr.get(l.text) ?? 0) + 1);
      expect(Math.max(0, ...narr.values())).toBeLessThanOrEqual(Math.ceil(length / 5) + 1);
      // Objectives (reaching the exit aside) not word for word the same in two missions.
      const objs = r.project.levels.flatMap((l) => (l.story.objectives ?? []).map((o) => o.text));
      const twice = objs.filter(
        (t, k) =>
          objs.indexOf(t) !== k &&
          !/^(get|leave|walk|find the way|find a way|go on|move on|keep going|slip|head|break|cut|push|pull|fall|bring|carry|see|lead|report)/i.test(t),
      );
      expect(twice.length, twice.join(' | ')).toBeLessThanOrEqual(Math.floor(length / 6));
    }, 180_000);
});
