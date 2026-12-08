/**
 * CKQA: checkpoints on every generator path the script reaches (owner spec Block 1 Stage 3, Block 5 §11, Block 7 §1-§7):
 * generateRun (a run of maps), randomMap, and generatePack (a story campaign with horde and deathmatch maps).
 * Each campaign or co-op map: its checkpoints pass the strict checks, number 1..N on that map alone, and the editor's
 * ordering would renumber nothing. Deathmatch, team and horde maps have none. The checkpoint behavior (Normal /
 * Persistent) is set only when asked, never by the randomizer, and never changes a checkpoint.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation as sfm } from './automation';
import { createProjectFromTemplate } from '../project/templates';
import { checkpointsOf } from '../project/checkpoints';
import { checkCheckpoints, checkpointOrder } from '../project/checkpointgen';
import { modesOf } from '../project/playable/project';
import type { Level } from '../project/types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
type Any = (...a: unknown[]) => unknown;
const call = <T>(name: string, ...args: unknown[]) => (sfm as unknown as Record<string, Any>)[name](...args) as T;

beforeEach(() => fresh());
/** A new empty project in the editor. */
function fresh(): void {
  const p = createProjectFromTemplate('Paths', 'empty');
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
}

const project = () => store.getState().project!;
const levelById = (id: string): Level => project().levels.find((l) => l.id === id)!;
const respawn = () => project().settings.checkpointRespawn ?? 'normal';

/** What is wrong with one map's checkpoints (empty: nothing). */
function audit(level: Level): string[] {
  const m = modesOf(level);
  const mode = m.includes('campaign') ? 'campaign' : m.includes('coop') ? 'coop' : null;
  const list = checkpointsOf(level);
  if (!mode) return list.length ? [`${level.name}: ${list.length} checkpoints on a ${m.join('/')} map`] : [];
  const out: string[] = [];
  const stored = list.map((c) => c.thing.props.order);
  if (stored.some((n, i) => n !== i + 1)) out.push(`${level.name}: stored numbers ${stored.join(',')}`);
  if (!list.length) return out;
  const rep = checkCheckpoints(level, { mode, story: project().story, generated: true });
  if (!rep.ok) out.push(...rep.failed.map((f) => `${level.name}: check ${f.rule}: ${f.message}`));
  const ord = checkpointOrder(level, { mode, story: project().story });
  if (list.length > 1 && !ord.ok) out.push(`${level.name}: no way through: ${ord.why}`);
  if (list.length > 1 && ord.ok && ord.changed) out.push(`${level.name}: the editor would renumber ${ord.changed}`);
  if (ord.warnings.some((w) => /either order/i.test(w))) out.push(`${level.name}: ${ord.warnings.find((w) => /either order/i.test(w))}`);
  const ids = level.floors.flatMap((f) => f.things.map((t) => t.id));
  if (new Set(ids).size !== ids.length) out.push(`${level.name}: an id used twice`);
  return out;
}
const count = (level: Level) => checkpointsOf(level).length;
const places = (level: Level) =>
  checkpointsOf(level)
    .map((c) => `${c.thing.id}@${c.floor}:${c.thing.x},${c.thing.y}#${c.n}`)
    .join(' ');

describe('CKQA paths: generateRun', () => {
  test('a run of 4 small maps, Many: every map passes, each numbers from 1; the behavior left as it was', () => {
    const r = call<{ mapIds: string[] } | null>('generateRun', { count: 4, size: 'small', checkpoints: 'many', code: 'CKQR-0001', music: false });
    expect(r, JSON.stringify(sfm.lastError())).not.toBeNull();
    const levels = r!.mapIds.map(levelById);
    expect(levels.flatMap(audit)).toEqual([]);
    expect(levels.map(count).every((n) => n >= 1)).toBe(true);
    expect(respawn()).toBe('normal');
  });

  test('the same run with Persistent World Respawn: the same checkpoints, the game set to Persistent', () => {
    const opts = { count: 3, size: 'small', checkpoints: 'normal', code: 'CKQR-0002', music: false };
    const a = call<{ mapIds: string[] } | null>('generateRun', opts)!;
    const first = a.mapIds.map((id) => places(levelById(id)));
    const b = call<{ mapIds: string[] } | null>('generateRun', { ...opts, checkpointRespawn: 'persistent' })!;
    expect(b, JSON.stringify(sfm.lastError())).not.toBeNull();
    expect(respawn()).toBe('persistent');
    const second = b.mapIds.map((id) => places(levelById(id)));
    // Ids are made fresh for each new map; places and numbers must be the same.
    const strip = (s: string) => s.replace(/[^ @]+@/g, '@');
    expect(second.map(strip)).toEqual(first.map(strip));
    expect(b.mapIds.map(levelById).flatMap(audit)).toEqual([]);
  });

  test('a run with checkpoints Off has none on any map', () => {
    const r = call<{ mapIds: string[] } | null>('generateRun', { count: 3, size: 'small', checkpoints: 'off', code: 'CKQR-0003', music: false })!;
    expect(r.mapIds.map((id) => count(levelById(id)))).toEqual([0, 0, 0]);
  });

  test('asked for a deathmatch run: it is refused, or its maps are deathmatch maps with no checkpoints (never campaign maps instead)', () => {
    let r: { mapIds: string[] } | null = null;
    try {
      r = call<{ mapIds: string[] } | null>('generateRun', { count: 2, size: 'small', mode: 'deathmatch', code: 'CKQR-0004', music: false });
    } catch {
      return; // refused plainly
    }
    if (!r) return; // refused, with sfm.lastError()
    const got = r.mapIds.map(levelById).map((l) => ({ modes: modesOf(l), checkpoints: count(l) }));
    expect(got).toEqual(got.map(() => ({ modes: ['deathmatch'], checkpoints: 0 })));
  });
});

describe('CKQA paths: randomMap', () => {
  test('12 random campaign and co-op maps: every one passes; the randomizer never turns on Persistent World Respawn', () => {
    const problems: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = call<{ mapId: string } | null>('randomMap', {
        mode: i % 3 === 2 ? 'coop' : 'campaign',
        code: `CKQX-${1000 + i * 41}`,
        chaos: (i * 9) % 100,
        music: false,
      });
      expect(r, JSON.stringify(sfm.lastError())).not.toBeNull();
      problems.push(...audit(levelById(r!.mapId)));
      expect(respawn()).toBe('normal');
    }
    expect(problems).toEqual([]);
  });

  test('randomMap({ checkpoints }) keeps the density given; deathmatch and horde random maps have none', () => {
    const off = call<{ mapId: string } | null>('randomMap', { mode: 'campaign', code: 'CKQX-2001', checkpoints: 'off', music: false })!;
    expect(count(levelById(off.mapId))).toBe(0);
    for (const mode of ['deathmatch', 'horde', 'team']) {
      const r = call<{ mapId: string } | null>('randomMap', { mode, code: 'CKQX-2002', music: false });
      expect(r, JSON.stringify(sfm.lastError())).not.toBeNull();
      expect({ mode, n: count(levelById(r!.mapId)) }).toEqual({ mode, n: 0 });
    }
  });

  test('randomMap({ checkpointRespawn: persistent }) sets it; a later random map without it leaves it so', () => {
    call('randomMap', { mode: 'campaign', code: 'CKQX-3001', checkpointRespawn: 'persistent', music: false });
    expect(respawn()).toBe('persistent');
    call('randomMap', { mode: 'campaign', code: 'CKQX-3002', music: false });
    expect(respawn()).toBe('persistent');
  });
});

describe('CKQA paths: generatePack (story campaign + horde + deathmatch)', () => {
  test('a 2-map story campaign with Many, 1 horde and 1 deathmatch map: campaign maps pass and number from 1; the others have none', () => {
    const r = call<{
      campaignMapIds: string[];
      hordeMapIds: string[];
      deathmatchMapIds: string[];
      teamMapIds: string[];
      ok: boolean;
      problems: string[];
    } | null>('generatePack', {
      title: 'CKQA Pack',
      seed: 'CKQP-1',
      size: 'small',
      campaign: { count: 2, story: true, checkpoints: 'many' },
      horde: 1,
      deathmatch: 1,
      team: 0,
      music: false,
    });
    expect(r, JSON.stringify(sfm.lastError())).not.toBeNull();
    const camp = r!.campaignMapIds.map(levelById);
    expect(camp.length).toBe(2);
    expect(camp.flatMap(audit)).toEqual([]);
    expect(camp.map(count).every((n) => n >= 1)).toBe(true);
    const others = [...r!.hordeMapIds, ...r!.deathmatchMapIds, ...r!.teamMapIds].map(levelById);
    expect(others.map(count)).toEqual(others.map(() => 0));
    expect(respawn()).toBe('normal');
  });

  test('generatePack({ checkpointRespawn: persistent }) sets the whole game to Persistent; checkpoints the same as without', () => {
    const opts = {
      title: 'CKQA P',
      seed: 'CKQP-2',
      size: 'small',
      campaign: { count: 1, story: false, checkpoints: 'normal' },
      horde: 0,
      deathmatch: 0,
      music: false,
    };
    // Each in a new project (a second pack in the same project is a new pack with its own campaign).
    const a = call<{ campaignMapIds: string[] } | null>('generatePack', opts)!;
    expect(a, JSON.stringify(sfm.lastError())).not.toBeNull();
    const first = a.campaignMapIds.map((id) => places(levelById(id)).replace(/[^ @]+@/g, '@'));
    fresh();
    const b = call<{ campaignMapIds: string[] } | null>('generatePack', { ...opts, checkpointRespawn: 'persistent' })!;
    expect(b, JSON.stringify(sfm.lastError())).not.toBeNull();
    expect(respawn()).toBe('persistent');
    expect(b.campaignMapIds.map((id) => places(levelById(id)).replace(/[^ @]+@/g, '@'))).toEqual(first);
  });
});
