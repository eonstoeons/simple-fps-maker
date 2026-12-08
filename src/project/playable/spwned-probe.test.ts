// SPWN-ED temporary probe (deleted after): does the spawn gate change boomer map PB109-Q8LZ?
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateBoomer } from '../boomer/generate';
import { SPAWN_GATE, checkSpawns } from './spawnGate';

it('probe PB109-Q8LZ with the spawn gate on and off', () => {
  const out: string[] = [];
  for (const on of [false, true]) {
    SPAWN_GATE.on = on;
    const r = generateBoomer({ theme: 'everything', seed: 'PB109-Q8LZ', difficulty: 'medium' });
    const f = r.level.floors[0];
    const c = checkSpawns(r.level);
    out.push(
      `gate ${on}: enemies ${f.things.filter((t) => t.type.startsWith('enemy_')).length}, ok ${r.ok}, fatal ${r.review.fatal.join('|')}, spawns ${c.checked} bad ${c.bad.map((b) => b.why).join(' / ')}, notes ${r.notes.join(' | ')}`,
    );
  }
  SPAWN_GATE.on = true;
  writeFileSync('.agents/spwned/probe.txt', out.join('\n') + '\n');
});
