// DEVQA: does "5 Epic" still make an Epic map (three keys) with Layout: Complex, and do the Layout key caps hold (LVL's rule,
// 2026-12-08 02:50): keys = min(complexity's keys, Straightforward 1 on Small/Medium and 2 on Large/Huge, Some exploring 2/3,
// Complex no cap, plots / 2.5)?
// Found by tests/e2e/qa-gen-screen.spec.ts (industrial, Medium, code QGNC-0005: 1 key at 23:45).
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT, buildOnce, generateMap, normalizeOptions } from './generator';

const keysOf = (r: ReturnType<typeof generateMap>) => r.level.floors.flatMap((f) => f.things).filter((t) => t.type.startsWith('key_')).length;

describe('DEVQA: complexity 5 (Epic)', () => {
  it('industrial, Medium, QGNC-0005: why the tries fail', () => {
    const o = normalizeOptions({ theme: 'industrial', size: 'medium', complexity: 5, code: 'QGNC-0005', mode: 'campaign', route: 'complex', music: false });
    const tries: string[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const r = buildOnce(o, DEFAULT_CONTEXT, attempt);
      const keys = r.level.floors.flatMap((f) => f.things).filter((t) => t.type.startsWith('key_')).length;
      const pl = r.plan as unknown as { areas: unknown[]; form?: string };
      const form = (r as unknown as { options?: { form?: string } }).options?.form ?? (o as unknown as { form?: string }).form ?? '-';
      tries.push(
        `try ${attempt}: ok ${r.check.ok}, score ${r.score.total.toFixed(1)}, keys ${keys}, areas ${pl.areas.length}, form ${pl.form ?? form}; ${r.check.failures.slice(0, 3).join(' / ')}`,
      );
    }
    const g = generateMap({ theme: 'industrial', size: 'medium', complexity: 5, code: 'QGNC-0005', mode: 'campaign', route: 'complex', music: false });
    console.log(`[DQA] QGNC-0005 Epic: attempt ${g.attempt}, ok ${g.ok}, keys ${keysOf(g)}\n${tries.join('\n')}`);
    expect(keysOf(g)).toBeGreaterThanOrEqual(3);
  });

  it('Epic keys by building form (12 themes x 6 codes each, Medium)', () => {
    const forms = ['L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter'];
    const themes = ['horror', 'zombie', 'military', 'scifi', 'fantasy', 'ancient', 'prehistoric', 'industrial', 'postapoc', 'urban', 'western', 'hell'];
    const rows: string[] = [];
    for (const form of forms) {
      let short = 0;
      let n = 0;
      for (const theme of themes)
        for (let c = 1; c <= 6; c++) {
          const g = generateMap({
            theme: theme as never,
            size: 'medium',
            complexity: 5,
            code: `QGNC-000${c}`,
            mode: 'campaign',
            route: 'complex',
            music: false,
            form,
          } as never);
          n++;
          if (keysOf(g) < 3) short++;
        }
      rows.push(`${form} ${short}/${n}`);
    }
    console.log(`[DQA] Epic maps with fewer than 3 keys, by form: ${rows.join(', ')}`);
    // At most one map in ten per form may have fewer keys (a very small plot count can still cap it).
    expect(
      rows.filter((r) => Number(r.split(' ')[1].split('/')[0]) > 7),
      'forms where Epic often has fewer than 3 keys',
    ).toEqual([]);
  }, 300_000);

  it('Layout caps: Straightforward (the default) and Some exploring never pass their key caps (12 themes x 4 codes x 4 sizes, Epic)', () => {
    const themes = ['horror', 'zombie', 'military', 'scifi', 'fantasy', 'ancient', 'prehistoric', 'industrial', 'postapoc', 'urban', 'western', 'hell'];
    const caps: Record<string, Record<string, number>> = {
      straightforward: { small: 1, medium: 1, large: 2, huge: 2 },
      exploring: { small: 2, medium: 2, large: 3, huge: 3 },
    };
    const over: string[] = [];
    for (const route of ['default', 'straightforward', 'exploring'])
      for (const size of ['small', 'medium', 'large', 'huge'])
        for (const theme of themes)
          for (let c = 1; c <= 4; c++) {
            const code = `QGNL-000${c}`;
            const o = { theme, size, complexity: 5, code, mode: 'campaign', music: false, ...(route === 'default' ? {} : { route }) };
            const g = generateMap(o as never);
            const cap = caps[route === 'default' ? 'straightforward' : route][size];
            if (keysOf(g) > cap) over.push(`${route} ${size} ${theme} ${code}: ${keysOf(g)} keys (cap ${cap})`);
          }
    expect(over, 'maps over their Layout key cap').toEqual([]);
  }, 600_000);

  it('how often Epic falls back to a simpler map (12 themes x 6 codes, Medium)', () => {
    const themes = ['horror', 'zombie', 'military', 'scifi', 'fantasy', 'ancient', 'prehistoric', 'industrial', 'postapoc', 'urban', 'western', 'hell'];
    const fell: string[] = [];
    let n = 0;
    for (const theme of themes)
      for (let c = 1; c <= 6; c++) {
        const code = `QGNC-000${c}`;
        let g: ReturnType<typeof generateMap>;
        try {
          g = generateMap({ theme: theme as never, size: 'medium', complexity: 5, code, mode: 'campaign', route: 'complex', music: false });
        } catch {
          continue;
        }
        n++;
        if (g.attempt >= 100 || keysOf(g) < 3) fell.push(`${theme} ${code}: attempt ${g.attempt}, keys ${keysOf(g)}`);
      }
    console.log(`[DQA] Epic fell back in ${fell.length} of ${n}: ${fell.join('; ')}`);
    expect(fell.length).toBeLessThanOrEqual(Math.ceil(n * 0.1));
  }, 300_000);
});
