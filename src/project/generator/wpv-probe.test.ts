/** WPV probe (temporary): the arsenal by group, base and tier; then weapon pickups over a matrix of generated maps. */
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { PACK_WEAPON_LIST } from '../../assets/weaponPacks';
import { allThemes, themeKit } from './catalog';
import { generateMap } from './index';
import { isFoe } from '../rules';
import { isAutomatic, weaponCategory } from './weaponMix';

const run = process.env.SFM_WPV ? it : it.skip;
run('weapon probe', () => {
  const out: Record<string, unknown> = {};
  const groups: Record<string, string[]> = {};
  for (const w of PACK_WEAPON_LIST) (groups[`${w.kind}|${w.group}|${w.base}`] ??= []).push(w.id);
  out.arsenal = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]));
  out.themes = Object.fromEntries(allThemes().slice(0, 40).map((t) => [t.id, themeKit(t).arms.map((a) => `${a.id}:${a.tier}`).join(' ')]));
  const base = new Map(PACK_WEAPON_LIST.map((w) => [w.id, `${w.group}`]));
  const tag = process.env.SFM_WPV!;
  const counts: Record<string, number> = {};
  const maps: unknown[] = [];
  const themes = ['horror', 'military', 'scifi', 'classic', 'fantasy', 'western', 'prehistoric', 'random'];
  let n = 0;
  const densities = ['sparse', 'normal', 'heavy'] as const;
  const one = (theme: string, size: 'small' | 'medium' | 'large', complexity: 2 | 4, mode: 'campaign' | 'coop' | 'horde', enemyDensity: (typeof densities)[number]) => {
    const code = `WPV${n++}-${theme.slice(0, 3).toUpperCase()}${size[0]}${complexity}`;
    const r = generateMap({ code, theme, size, complexity, mode, music: false, enemyDensity }, undefined, () => 0);
    const things = r.level.floors.flatMap((f) => f.things);
    const st = things.find((t) => t.type === 'player_start')!;
    const far = Math.max(1, ...things.map((t) => Math.hypot(t.x - st.x, t.y - st.y)));
    const wt = things.filter((t) => t.type.startsWith('weapon_')).sort((a, b) => Math.hypot(a.x - st.x, a.y - st.y) - Math.hypot(b.x - st.x, b.y - st.y));
    const ws = wt.map((t) => t.type.slice(7));
    for (const w of ws) {
      const g = base.get(w) ?? `classic:${w}`;
      counts[g] = (counts[g] ?? 0) + 1;
    }
    const cnt = (re: RegExp) => things.filter((t) => re.test(t.type)).length;
    maps.push({
      code, theme: r.options.theme, size, complexity, mode, density: enemyDensity, ok: r.check.ok,
      weapons: ws.map((w) => base.get(w) ?? w),
      cats: ws.map((w) => (isAutomatic(w) && weaponCategory(w) === 'energy' ? 'energy-auto' : weaponCategory(w))),
      ids: ws,
      at: wt.map((t) => +(Math.hypot(t.x - st.x, t.y - st.y) / far).toFixed(2)),
      enemies: things.filter((t) => isFoe(t)).length,
      ammo: cnt(/^ammo_/), health: cnt(/^pickup_(health|medkit)$/), vials: cnt(/^pickup_vial$/), score: r.score.total,
    });
  };
  for (const theme of themes)
    for (const size of ['small', 'medium', 'large'] as const)
      for (const complexity of [2, 4] as const)
        for (const mode of ['campaign', 'coop'] as const) {
          if (mode === 'coop' && complexity === 2) continue;
          one(theme, size, complexity, mode, densities[n % 3]);
        }
  for (const theme of themes) for (const size of ['small', 'large'] as const) one(theme, size, 2, 'horde', 'normal');
  out.counts = Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
  out.maps = maps;
  writeFileSync(`.agents/wpv/probe-${tag}.json`, JSON.stringify(out, null, 1));
}, 600_000);
