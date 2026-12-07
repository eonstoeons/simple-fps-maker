/** Shots / s and how often a weapon really fires, reloads included: the numbers the Weapons tab and the manual give. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_WEAPONS, holdsOneRound, shotsWithReloads } from './rules';
import type { WeaponSettings } from './types';

const manual = readFileSync(new URL('../../MANUAL.md', import.meta.url), 'utf8');
const dialog = readFileSync(new URL('../editor/components/GameSettingsDialog.tsx', import.meta.url), 'utf8');

/** What the words say: with Magazine 1, one shot every 1 ÷ Shots/s + Reload seconds. */
const byTheWords = (ws: WeaponSettings): number => 1 / (1 / ws.shotsPerSecond + ws.reload);

describe('shots per second with reloads', () => {
  it('the manual and the Shots / s tip give the rule, not a list of weapons', () => {
    const rule = 'once every 1 ÷ Shots/s + Reload seconds';
    expect(manual).toContain(`So a weapon with **Magazine** 1 fires ${rule}`);
    expect(dialog).toContain(`so with Magazine 1 a weapon fires ${rule}`);
    for (const words of [manual, dialog]) {
      expect(words).not.toMatch(/hold one round \(/);
      expect(words).not.toContain('while the trigger is held');
    }
  });

  it('the rocket launcher and the crossbow fire as the words say', () => {
    for (const w of ['rocket', 'crossbow'] as const) {
      const ws = DEFAULT_WEAPONS[w];
      expect(holdsOneRound(w, ws)).toBe(true);
      expect(shotsWithReloads(w, ws)).toBeCloseTo(byTheWords(ws), 6);
      // Their own numbers changed: still as the words say.
      const changed = { ...ws, shotsPerSecond: 2.5, reload: 0.7 };
      expect(shotsWithReloads(w, changed)).toBeCloseTo(byTheWords(changed), 6);
    }
    // Built-in numbers: the rocket launcher 1 ÷ 1 + 1.2 = 2.2 s a shot; the crossbow 1 ÷ 1 + 1.8 = 2.8 s.
    expect(shotsWithReloads('rocket', DEFAULT_WEAPONS.rocket)).toBeCloseTo(1 / 2.2, 6);
    expect(shotsWithReloads('crossbow', DEFAULT_WEAPONS.crossbow)).toBeCloseTo(1 / 2.8, 6);
  });

  it('crossbows that hold more bolts, and a magazine changed by the creator, follow the magazine, not the kind of weapon', () => {
    // The Repeating crossbow holds 8 and the Fantasy crossbow 3: 8 (or 3) shots, then one reload.
    for (const w of ['repeater', 'fantasyxbow'] as const) {
      const ws = DEFAULT_WEAPONS[w];
      expect(ws.magazine).toBeGreaterThan(1);
      expect(holdsOneRound(w, ws)).toBe(false);
      expect(shotsWithReloads(w, ws)).toBeCloseTo(ws.magazine / (ws.magazine / ws.shotsPerSecond + ws.reload), 6);
    }
    // A rocket launcher given 4 rounds no longer reloads after every shot; a pistol given 1 does.
    expect(holdsOneRound('rocket', { ...DEFAULT_WEAPONS.rocket, magazine: 4 })).toBe(false);
    const pistol = { ...DEFAULT_WEAPONS.pistol, magazine: 1 };
    expect(holdsOneRound('pistol', pistol)).toBe(true);
    expect(shotsWithReloads('pistol', pistol)).toBeCloseTo(byTheWords(pistol), 6);
  });

  it('a bow holds one arrow and also takes its draw; knives and axes never reload', () => {
    const bow = DEFAULT_WEAPONS.shortbow;
    expect(holdsOneRound('shortbow', bow)).toBe(true);
    expect(shotsWithReloads('shortbow', bow)).toBeCloseTo(1 / (1 / bow.shotsPerSecond + bow.reload + bow.archery!.draw), 6);
    expect(holdsOneRound('knife', DEFAULT_WEAPONS.knife)).toBe(false);
    expect(shotsWithReloads('knife', DEFAULT_WEAPONS.knife)).toBe(DEFAULT_WEAPONS.knife.shotsPerSecond);
  });
});
