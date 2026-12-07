import { describe, expect, it } from 'vitest';
import { normalizeAim } from './aiming';
import { defaultRules, normalizeRules } from './rules';

// Aiming down the sights is on for new games, but a game saved before aiming existed keeps playing as it did (BAR.md 4).
describe('aim settings in old and new games', () => {
  it('a game saved before aiming existed (no aim settings) opens with aiming off', () => {
    expect(normalizeAim(undefined).mode).toBe('off');
    expect(normalizeRules({}).aim.mode).toBe('off');
  });

  it('a new game has aiming on, and keeps it after saving and opening again', () => {
    const fresh = defaultRules();
    expect(fresh.aim.mode).toBe('hold');
    const reopened = normalizeRules(JSON.parse(JSON.stringify(fresh)) as Record<string, unknown>);
    expect(reopened.aim.mode).toBe('hold');
  });

  it('a game saved before aiming existed keeps its minigun as it came then (no aiming); new and saved games keep theirs (SAV-28)', () => {
    // The release example (and every game from before aiming): no aim settings at all, a minigun with numbers but no aim.
    expect(normalizeRules({ weapons: { minigun: { damage: 6 } } }).weapons.minigun.aim).toEqual({ on: false, style: 'zoom', zoom: 1.3 });
    expect(normalizeRules({}).weapons.minigun.aim?.on).toBe(false);
    // A new game's minigun aims, and keeps that after saving and opening again.
    const fresh = defaultRules();
    expect(fresh.weapons.minigun.aim?.on).toBe(true);
    expect(normalizeRules(JSON.parse(JSON.stringify(fresh)) as Record<string, unknown>).weapons.minigun.aim).toEqual(fresh.weapons.minigun.aim);
    // A choice saved in a game from before aiming is kept too; other weapons get their own aiming as before.
    expect(normalizeRules({ weapons: { minigun: { aim: { on: true, style: 'zoom', zoom: 1.6 } } } }).weapons.minigun.aim).toEqual({ on: true, style: 'zoom', zoom: 1.6 });
    expect(normalizeRules({}).weapons.rifle.aim).toEqual(fresh.weapons.rifle.aim);
  });

  it('a saved choice is always kept', () => {
    for (const mode of ['off', 'hold', 'toggle'] as const) expect(normalizeRules({ aim: { mode } }).aim.mode).toBe(mode);
  });

  it('aim settings with no mode (or a broken one) use the default for new games', () => {
    expect(normalizeAim({}).mode).toBe('hold');
    expect(normalizeAim({ mode: 'sideways' }).mode).toBe('hold');
  });
});
