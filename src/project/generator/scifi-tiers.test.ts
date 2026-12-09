/**
 * WDIST-2: energy weapons built on the plasma gun go by their own firepower, so a sci-fi map has a weaker-to-stronger
 * ladder (energy pistol first, energy cannon last) instead of every gun counting as heavy. Other themes' tiers are
 * unchanged.
 */
import { describe, expect, it } from 'vitest';
import { allThemes, themeKit } from './catalog';

const tiers = (id: string) => Object.fromEntries(themeKit(allThemes().find((t) => t.id === id)!).arms.map((a) => [a.id, a.tier]));

describe('sci-fi weapon tiers (WDIST-2)', () => {
  it('has a ladder from the energy pistol up to the energy cannon', () => {
    const t = tiers('scifi');
    expect(t.energy_pistol).toBe(1);
    expect(t.energy_cannon).toBe(4);
    expect(t.plasma).toBe(4);
    expect(t.knife).toBe(0);
    // Something between the start pistol and the heaviest guns.
    expect(Object.values(t).some((v) => v === 2 || v === 3)).toBe(true);
  });
  it('leaves weapons not built on the plasma gun as they were', () => {
    const m = tiers('military');
    for (const [id, v] of Object.entries({ pistol: 1, shotgun: 2, smg: 2, rifle: 3, rocket: 5 })) if (id in m) expect(m[id]).toBe(v);
  });
});
