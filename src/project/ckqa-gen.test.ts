/**
 * CKQA: checkpoints on generated maps, from the outside (owner spec Block 1 Stage 3, Block 2 Part 6, Block 4 Part 6).
 * Each generated campaign or co-op map: its checkpoints pass the strict checks, the count stays within the density,
 * each stands on open floor of its own floor (no hazard), ids are unique, numbers are 1..N, and the same map with
 * Checkpoints set to Off is the same map without them (checkpoints never move a wall or an object). Deathmatch,
 * team and horde maps have none. Timings go to .agents/ckqa/gen-*.json (stability: checker cost per map).
 *
 * CKQA_GEN_MAPS (default 6) maps per size and layout; set higher for a soak run through runheavy.sh.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkpointsOf } from './checkpoints';
import { checkCheckpoints, checkpointOrder, maxCount, type CheckpointDensity } from './checkpointgen';
import { generateMap, type GenOptions, type GenResult } from './generator';
import type { SizeId } from './generator/rules';
import { emptyStory, type Story } from './story';
import type { Level } from './types';

const N = Math.max(1, Number(process.env.CKQA_GEN_MAPS ?? 6));
const THEMES = ['military', 'horror', 'scifi', 'fantasy', 'zombie', 'industrial'];

const storyOf = (r: GenResult): Story => ({
  ...emptyStory(),
  documents: r.documents,
  dialogues: r.dialogues ?? [],
  speakers: r.speakers ?? [],
  sequences: r.sequences ?? [],
});
const withoutCps = (l: Level) => JSON.stringify(l.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'checkpoint') })));

interface Row {
  code: string;
  mode: string;
  size: SizeId;
  route: string;
  density: CheckpointDensity;
  ok: boolean;
  checkpoints: number;
  /** Checkpoints with a health or ammo pickup within 4 cells (spec: "where possible, a small supply nearby"). */
  supplied: number;
  notes: string[];
  problems: string[];
  genMs: number;
  checkMs: number;
  /** checkpointOrder (Block 7: what the editor runs after every edit that could change the way through). */
  orderMs: number;
}

function audit(o: Partial<GenOptions> & { size: SizeId; checkpoints: CheckpointDensity; mode: 'campaign' | 'coop' }): Row {
  const t0 = performance.now();
  const r = generateMap({ music: false, ...o });
  const t1 = performance.now();
  const level = r.level;
  const problems: string[] = [];
  const list = checkpointsOf(level);
  const t2 = performance.now();
  const rep = checkCheckpoints(level, { mode: o.mode, story: storyOf(r), generated: true, density: o.checkpoints, size: o.size });
  const t3 = performance.now();
  // Block 7: the editor's live numbering must agree with the generator's numbers (opening the map renumbers nothing).
  const ord = checkpointOrder(level, { mode: o.mode, story: storyOf(r) });
  const t4 = performance.now();
  if (list.length > 1 && !ord.ok) problems.push(`order: no way through: ${ord.why}`);
  // Coordinator ruling: generated maps put no checkpoint inside a stretch that can be played in either order.
  if (ord.warnings.some((w) => /either order/i.test(w))) problems.push(`order: ${ord.warnings.find((w) => /either order/i.test(w))}`);
  if (list.length > 1 && ord.ok && ord.changed)
    problems.push(`order: the editor would renumber ${ord.changed} (${ord.order.map((c) => `${c.was}->${c.n}`).join(',')})`);
  if (list.length && !rep.ok) problems.push(...rep.failed.map((f) => `check: ${f.rule}: ${f.message}`));
  if (o.checkpoints === 'off' && list.length) problems.push(`Off, yet ${list.length} checkpoints`);
  if (list.length > maxCount(o.checkpoints, o.size))
    problems.push(`${list.length} checkpoints, ${o.checkpoints} ${o.size} allows ${maxCount(o.checkpoints, o.size)}`);
  const stored = list.map((c) => c.thing.props.order);
  if (stored.some((n, i) => n !== i + 1)) problems.push(`stored numbers ${stored.join(',')}`);
  for (const c of list) {
    const fl = level.floors[c.floor];
    const cell = fl.cells[Math.floor(c.thing.y) * fl.width + Math.floor(c.thing.x)];
    if (!cell || cell.kind !== 'floor') problems.push(`checkpoint ${c.n} on a ${cell?.kind ?? 'missing'} cell`);
    else if (cell.hazard && cell.hazard !== 'none') problems.push(`checkpoint ${c.n} on ${cell.hazard}`);
    else if (cell.lift) problems.push(`checkpoint ${c.n} on a lift`);
  }
  const SUPPLY = /^(pickup_|ammo_|power_health|power_armor|charger|medic_station)/;
  const supplied = list.filter((c) =>
    level.floors[c.floor].things.some((t) => SUPPLY.test(t.type) && Math.hypot(t.x - c.thing.x, t.y - c.thing.y) <= 4),
  ).length;
  const ids = level.floors.flatMap((f) => f.things.map((t) => t.id));
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) problems.push(`ids used twice: ${twice.join(',')}`);
  return {
    code: o.code ?? '',
    mode: o.mode,
    size: o.size,
    route: String(o.route ?? 'straightforward'),
    density: o.checkpoints,
    ok: r.ok,
    checkpoints: list.length,
    supplied,
    notes: r.checkpointNotes ?? [],
    problems,
    genMs: Math.round(t1 - t0),
    checkMs: Math.round(t3 - t2),
    orderMs: Math.round(t4 - t3),
  };
}

const rows: Row[] = [];

describe('CKQA: checkpoints on generated campaign and co-op maps', () => {
  for (const size of ['small', 'medium', 'large'] as const)
    for (const route of ['straightforward', 'exploring', 'complex'] as const)
      it(`${size} ${route}: ${N} maps, each density in turn, campaign and co-op`, () => {
        const densities: CheckpointDensity[] = ['few', 'normal', 'many', 'off'];
        for (let i = 0; i < N; i++) {
          const code = `CKQ${size[0].toUpperCase()}${route[0].toUpperCase()}-${String(1000 + i * 37)}`;
          const mode = i % 3 === 2 ? 'coop' : 'campaign';
          const row = audit({
            code,
            size,
            route,
            mode,
            theme: THEMES[i % THEMES.length],
            complexity: 2 + (i % 3),
            checkpoints: densities[i % densities.length],
            boss: i % 4 === 1,
          });
          rows.push(row);
        }
        const bad = rows.filter((r) => r.size === size && r.route === route && r.problems.length);
        expect(bad.map((r) => `${r.code} ${r.mode} ${r.density}: ${r.problems.join(' | ')}`)).toEqual([]);
      }, 600000);

  it('the same code with Checkpoints Off is the same map without them (nothing else moves)', () => {
    const diffs: string[] = [];
    for (let i = 0; i < Math.max(4, N); i++) {
      const o: Partial<GenOptions> = {
        code: `CKQO-${2000 + i * 53}`,
        mode: i % 2 ? 'coop' : 'campaign',
        size: (['small', 'medium', 'large'] as const)[i % 3],
        theme: THEMES[i % THEMES.length],
        music: false,
      };
      const off = generateMap({ ...o, checkpoints: 'off' });
      const on = generateMap({ ...o, checkpoints: 'many' });
      if (withoutCps(off.level) !== withoutCps(on.level)) diffs.push(`${o.code} ${o.mode} ${o.size}`);
    }
    expect(diffs).toEqual([]);
  }, 600000);

  it('the default is Normal: a campaign map generated with no checkpoint setting has checkpoints', () => {
    const r = generateMap({ code: 'CKQD-0001', mode: 'campaign', size: 'medium', music: false });
    expect(r.options.checkpoints).toBe('normal');
    expect(checkpointsOf(r.level).length + (r.checkpointNotes?.length ?? 0)).toBeGreaterThan(0);
  }, 120000);

  it('writes the measurements', () => {
    const done = rows.length;
    const withCps = rows.filter((r) => r.checkpoints > 0).length;
    const ms = rows.map((r) => r.checkMs).sort((a, b) => a - b);
    const summary = {
      maps: done,
      withCheckpoints: withCps,
      checkpoints: rows.reduce((n, r) => n + r.checkpoints, 0),
      suppliedNear: rows.reduce((n, r) => n + r.supplied, 0),
      problems: rows.filter((r) => r.problems.length).length,
      leftOut: rows.filter((r) => r.notes.some((n) => /left out/i.test(n))).length,
      checkMsMedian: ms[Math.floor(ms.length / 2)] ?? 0,
      checkMsMax: ms[ms.length - 1] ?? 0,
      genMsMedian: rows.map((r) => r.genMs).sort((a, b) => a - b)[Math.floor(done / 2)] ?? 0,
    };
    mkdirSync('.agents/ckqa', { recursive: true });
    writeFileSync(`.agents/ckqa/gen-${N}.json`, JSON.stringify({ summary, rows }, null, 1));
  });
});

describe('CKQA: no checkpoints on deathmatch, team or horde maps, whatever the setting says', () => {
  for (const mode of ['deathmatch', 'team', 'horde'] as const)
    it(
      mode,
      () => {
        for (const size of ['small', 'medium', 'large'] as const) {
          const r = generateMap({ code: `CKQM-${mode.slice(0, 2).toUpperCase()}${size[0].toUpperCase()}1`, mode, size, music: false, checkpoints: 'many' });
          expect({ size, n: checkpointsOf(r.level).length }).toEqual({ size, n: 0 });
          expect(r.options.checkpoints).toBeUndefined();
        }
      },
      300000,
    );
});
