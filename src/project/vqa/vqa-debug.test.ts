/** VQA: temporary debug probe for the traversal harness self-tests (removed once understood). */
import { it } from 'vitest';
import { buildSpace } from '../space';
import { playBot } from '../playable/bot';
import { floorTargets, islands, liftHall, startOf, stepsFrom, teleportEdges, twoStorey, withStartAt, withExitAt } from './vqa-floors.test';

it('VQA debug: stairs back trip and lift targets', () => {
  for (const [name, level] of [
    ['stairs', twoStorey(true)],
    ['lift16', liftHall(16)],
    ['lift12', liftHall(12)],
  ] as const) {
    const space = buildSpace(level);
    const start = startOf(level, space)!;
    const steps = stepsFrom(space, [start.span], teleportEdges(level, space));
    const t = floorTargets(level, space, start, steps);
    console.log(name, 'start', JSON.stringify(start), 'targets', JSON.stringify(t.map((q) => [q.kind, q.f, q.x, q.y, q.z, q.steps])));
    console.log(name, 'islands', JSON.stringify(islands(level, space, steps).map((i) => [i.cells, i.zMin, i.zMax, i.floors])));
    for (const q of t) {
      for (const [dir, l] of [
        ['to', withExitAt(level, q)],
        ['back', withStartAt(level, q)],
      ] as const) {
        const lines: string[] = [];
        const b = playBot(l, { difficulty: 'medium', maxSeconds: 120, jump: false, trace: (s) => lines.push(s) });
        console.log(name, q.kind, dir, b.finished, b.reason, 'stuck', JSON.stringify(b.stuckAt), 'detours', b.detours.slice(0, 5).join(' | '));
        if (!b.finished) console.log(lines.slice(0, 12).join('\n'), '\n...\n', lines.slice(-12).join('\n'));
      }
    }
  }
}, 120_000);

it('VQA debug: the jammed clump on HS2N-AMC2 (floors item 7)', async () => {
  const { generateMap } = await import('../generator');
  const { headlessGame } = await import('../playable/headless');
  const { floorsOptions } = await import('./vqa-floors.test');
  const o = floorsOptions(7);
  const r = generateMap(o);
  console.log('opts', JSON.stringify(o), 'ok', r.ok);
  const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as never;
  const g = headlessGame(r.level, { story, difficulty: o.difficulty });
  type E = { id: string; x: number; y: number; z: number; span: number; mode: string; awake: boolean; seesPlayer: boolean; stuck: number; jam: number; def: { id: string; radius: number; moves?: string; swims?: boolean }; body: { r: number } };
  const I = g as unknown as { enemies: E[]; nav: { dist: Int32Array }; player: { x: number; y: number; z: number } };
  g.setCondition(200, 100);
  g.wakeAll();
  for (let t = 0; t < 30; t += 0.25) {
    g.setCondition(200, 100);
    g.simulate({}, 0.25);
  }
  const near = I.enemies.filter((e) => Math.hypot(e.x - 15, e.y - 98.5) < 3 || Math.hypot(e.x - 32, e.y - 98.5) < 3);
  console.log('player', JSON.stringify(I.player));
  for (const e of near) console.log('enemy', e.id, e.def.id, 'r', e.def.radius, 'moves', e.def.moves, 'at', e.x.toFixed(2), e.y.toFixed(2), e.z.toFixed(2), 'mode', e.mode, 'awake', e.awake, 'sees', e.seesPlayer, 'stuck', e.stuck?.toFixed?.(1), 'jam', e.jam?.toFixed?.(1), 'dist', I.nav.dist[e.span]);
  const f = r.level.floors[0];
  for (const [cx, cy] of [
    [15, 98],
    [32, 98],
  ])
    for (let y = cy - 2; y <= cy + 2; y++) {
      const row: string[] = [];
      for (let x = cx - 4; x <= cx + 4; x++) {
        const c = f.cells[y * f.width + x];
        row.push(c.kind === 'wall' ? '#####' : `${c.door ? 'D' : c.window ? 'W' : c.lift ? 'L' : c.water ? '~' : c.stairs !== undefined ? 'S' : '.'}${c.floorHeight}/${c.ceilingHeight}`.padEnd(5));
      }
      console.log(`y${y} x${cx - 4}..${cx + 4}: ${row.join(' ')}`);
    }
}, 120_000);
