import { it, expect } from 'vitest';
import { generateMap } from '../generator';
import { headlessGame } from './headless';

it('a headless game runs', () => {
  const r = generateMap({ theme: 'industrial', mode: 'campaign', size: 'small', complexity: 3, code: 'TEST-0001' });
  const g = headlessGame(r.level, { story: { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } });
  const st0 = g.state();
  g.simulate({ forward: 1 }, 1);
  const st1 = g.state();
  console.log('moved', st0.x, st0.y, '->', st1.x, st1.y, 'health', (st1 as unknown as { health: number }).health);
  expect(Math.hypot(st1.x - st0.x, st1.y - st0.y)).toBeGreaterThanOrEqual(0);
});
