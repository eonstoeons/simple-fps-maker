import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_ENEMIES, DIFFICULTIES, WEAPON_IDS, enemyStats, setBalance, weaponSettingsOf } from '../project/rules';
import { defaultSettings } from '../project/defaults';
import { DEFAULT_MULTIPLAYER, enemyScale } from '../project/multiplayer';
import { WEAPONS } from './weapons';
import { CLASSIC_ROLE } from './hordeDirector';
import type { EnemyId } from '../project/things';

/** Hits and seconds to kill, from the game's own settings and damage numbers (average roll, every pellet lands, no misses). */
export function ttk(health: number, w: (typeof WEAPON_IDS)[number], rules = defaultSettings('Bal', 'l0')) {
  const s = weaponSettingsOf(rules, w);
  const def = WEAPONS[w];
  const perShot = Math.max(1, Math.round(s.damage)) * def.pellets;
  const shots = Math.ceil(health / perShot);
  const rate = 1 / s.shotsPerSecond;
  const mag = def.magazine > 0 ? s.magazine : 0;
  const reloads = mag > 0 ? Math.floor((shots - 1) / mag) : 0;
  return { shots, secs: (shots - 1) * rate + reloads * s.reload };
}

export function ttkReport(title: string): string {
  const rules = defaultSettings('Bal', 'l0');
  const out: string[] = [`# ${title}`, '', 'Cells: shots / seconds to kill (average damage roll, all pellets hit, no misses, reloads counted).', ''];
  const ids = Object.keys(DEFAULT_ENEMIES) as EnemyId[];
  const classic = ids.filter((id) => id === 'boss' || id in CLASSIC_ROLE);
  const others = ids.filter((id) => !classic.includes(id));
  const bands: [string, (h: number) => boolean][] = [
    ['library creatures, base health under 40', (h) => h < 40],
    ['library creatures, base health 40-79', (h) => h >= 40 && h < 80],
    ['library creatures, base health 80-159', (h) => h >= 80 && h < 160],
    ['library creatures, base health 160+', (h) => h >= 160],
  ];
  for (const d of DIFFICULTIES) {
    out.push(
      `## ${d} (enemy health x${rules.difficulty.levels[d].enemyHealth / 100})`,
      '',
      `| enemy (role, health) | ${WEAPON_IDS.join(' | ')} |`,
      `|---|${WEAPON_IDS.map(() => '---').join('|')}|`,
    );
    for (const id of classic) {
      const h = enemyStats(rules, id, null, d).health;
      const role = id === 'boss' ? 'boss' : CLASSIC_ROLE[id as Exclude<EnemyId, 'boss'>];
      out.push(
        `| ${id} (${role}, ${h}) | ${WEAPON_IDS.map((w) => {
          const t = ttk(h, w, rules);
          return `${t.shots} / ${t.secs.toFixed(1)}s`;
        }).join(' | ')} |`,
      );
    }
    for (const [name, inBand] of bands) {
      const hs = others.filter((id) => inBand(DEFAULT_ENEMIES[id].health)).map((id) => enemyStats(rules, id, null, d).health);
      if (!hs.length) continue;
      const mean = Math.round(hs.reduce((a, b) => a + b, 0) / hs.length);
      out.push(
        `| ${name} (n=${hs.length}, mean ${mean}) | ${WEAPON_IDS.map((w) => {
          const ts = hs.map((h) => ttk(h, w, rules));
          const m = (f: (t: (typeof ts)[0]) => number) => ts.reduce((a, t) => a + f(t), 0) / ts.length;
          return `${m((t) => t.shots).toFixed(1)} / ${m((t) => t.secs).toFixed(1)}s`;
        }).join(' | ')} |`,
      );
    }
    out.push('');
  }
  const mp = DEFAULT_MULTIPLAYER;
  out.push('## Co-op and horde scaling (health, on top of the difficulty)', '');
  for (const n of [1, 2, 3, 4])
    out.push(`- ${n} player(s): co-op x${enemyScale(mp, 'coop', n, 'health').toFixed(2)}, horde x${enemyScale(mp, 'horde', n, 'health').toFixed(2)}`);
  out.push(
    '',
    'Zombie on Medium, pistol, 3 players in co-op: ' +
      (() => {
        const h = Math.round(enemyStats(rules, 'zombie', null, 'medium').health * enemyScale(mp, 'coop', 3, 'health'));
        const t = ttk(h, 'pistol', rules);
        return `${h} hp, ${t.shots} shots, ${t.secs.toFixed(1)}s`;
      })(),
  );
  return out.join('\n');
}

describe('bal ttk report', () => {
  it('measures hits and seconds to kill for every weapon, enemy and difficulty', () => {
    setBalance(process.env.BAL_ON === '1');
    const report = ttkReport(process.env.BAL_TITLE ?? 'Time to kill');
    if (process.env.BAL_OUT) {
      mkdirSync(dirname(process.env.BAL_OUT), { recursive: true });
      writeFileSync(process.env.BAL_OUT, report);
    }
    expect(report).toContain('soldier');
  });
});
