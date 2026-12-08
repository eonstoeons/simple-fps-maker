// DEVQA / GENSTRESS: make maps from the mass run again and draw them as text, to find why the oracle calls them stuck.
// DQA_REPRO='[{"theme":"horror","mode":"campaign","size":"small","complexity":3,"code":"DQAM-0003",...}, …]'
// Writes .agents/devqa/mass/repro-<code>.txt for each (a map of kinds and things, and one of floor heights).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateMap } from './generator';
import { oracle, oracleReach } from './devqa-oracle';
import { floorHazard } from './powers';

type CheckFn = (l: unknown, o: unknown) => { ok: boolean; failures: { code: string; message: string }[] };
const list: Record<string, unknown>[] = JSON.parse(process.env.DQA_REPRO || '[]');
const DIR = path.resolve(__dirname, '../../.agents/devqa/mass');

describe.skipIf(!list.length)('GENSTRESS repro', () => {
  it(
    `draws ${list.length} map(s)`,
    async () => {
      let checkPlayable: CheckFn | null = null;
      try {
        checkPlayable = (await import('./playable')).checkPlayable as unknown as CheckFn;
      } catch {
        checkPlayable = null;
      }
      for (const options of list) {
        const g = generateMap({ ...options, music: false } as never);
        const o = oracle(g.level, String(options.mode));
        const f = g.level.floors[0];
        const W = f.width;
        const { reach, held } = oracleReach(g.level);
        const thingAt = new Map<number, string>();
        for (const t of f.things) {
          const i = Math.floor(t.y) * W + Math.floor(t.x);
          const ch =
            t.type === 'player_start'
              ? 'S'
              : t.type === 'exit'
                ? 'E'
                : t.type.startsWith('key_')
                  ? t.type[4]
                  : t.type === 'switch' || t.type === 'button'
                    ? 'w'
                    : t.type === 'decoration' && t.props.solid === true
                      ? 'P'
                      : t.type === 'teleporter'
                        ? 'T'
                        : t.type === 'start_coop'
                          ? 'C'
                          : null;
          if (ch && !(thingAt.get(i) ?? '').match(/[SEryb]/)) thingAt.set(i, ch);
        }
        const kinds: string[] = [];
        const heights: string[] = [];
        for (let y = 0; y < f.height; y++) {
          let a = '';
          let b = '';
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            const c = f.cells[i];
            let ch = c.kind === 'wall' ? '#' : c.kind === 'empty' ? ' ' : reach[i] ? '.' : ',';
            if (c.kind === 'floor') {
              if (c.water) ch = '~';
              if (floorHazard(c)) ch = '^';
              if (c.lift) ch = 'L';
              if (c.window) ch = '=';
              if (c.door) ch = c.door.key ? c.door.key[0].toUpperCase() : c.door.remote ? 'W' : c.secret ? 'Q' : 'D';
              const t = thingAt.get(i);
              if (t) ch = t;
            }
            a += ch;
            b += c.kind === 'floor' ? (c.floorHeight + 16 < 0 ? '-' : (c.floorHeight + 16).toString(36).slice(-1)) : c.kind === 'wall' ? '#' : ' ';
          }
          kinds.push(a);
          heights.push(b);
        }
        const text = [
          JSON.stringify(options),
          `generator ok=${g.ok} attempt=${g.attempt} failures=${JSON.stringify(g.check.failures.slice(0, 6))}`,
          `oracle: ${o.verdict} / ${o.kind}: ${o.reason}`,
          `details: ${o.details.join(' | ')}`,
          `unknowns: ${o.unknowns.join(', ')}`,
          `oracle warnings: ${o.warnings.join(' | ')}`,
          `PROG: ${checkPlayable ? JSON.stringify(checkPlayable(g.level, { mode: options.mode, strict: true }).failures.map((x) => x.message)) : 'not loaded'}`,
          `reached from the start holding: ${held.join(', ') || 'nothing'}`,
          'legend: # wall, . reached floor, , floor NOT reached, ~ water, ^ hurting floor, = window, R/B/Y key doors, W switch door, D door, Q secret door,',
          '        S start, E exit, r/b/y keys, w switch, P solid prop, T teleporter, C co-op start. Heights map: floorHeight+16 in base 36 (g = 0).',
          '',
          ...kinds,
          '',
          ...heights,
        ].join('\n');
        fs.writeFileSync(path.join(DIR, `repro-${String(options.code)}-${String(options.mode)}.txt`), text);
      }
      expect(true).toBe(true);
    },
    20 * 60 * 1000,
  );
});
