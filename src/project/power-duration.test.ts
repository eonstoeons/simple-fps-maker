// PWR (owner spec, 2026-12-11): power-up durations: 15, 30, 60 seconds, until the end of the round, the entire game.
import { describe, expect, it } from 'vitest';
import { DEFAULT_DURATION, DEFAULT_POWERS, POWER_DURATIONS, durationOf, isDuration, isTimed, powerSpan, spanWords, withDuration, POWERS } from './powers';
import { normalizeRules } from './rules';

describe('power-up durations', () => {
  it('has the five choices, 30 seconds by default, and every timed power-up lasts 30 seconds in a new project', () => {
    expect(POWER_DURATIONS).toEqual(['15', '30', '60', 'round', 'game']);
    expect(DEFAULT_DURATION).toBe('30');
    for (const p of POWERS.filter((x) => isTimed(x.id))) {
      expect(durationOf(DEFAULT_POWERS[p.id])).toBe('30');
      expect(powerSpan(DEFAULT_POWERS[p.id])).toBe(30);
    }
  });

  it('turns each choice into what the game does, and back', () => {
    const base = DEFAULT_POWERS.speed;
    expect(powerSpan(withDuration(base, '15'))).toBe(15);
    expect(powerSpan(withDuration(base, '60'))).toBe(60);
    expect(powerSpan(withDuration(base, 'round'))).toBe('round');
    expect(powerSpan(withDuration(base, 'game'))).toBe('game');
    // Back to seconds: the round or game is gone, the other numbers kept.
    const back = withDuration(withDuration(base, 'game'), '30');
    expect(back).toEqual({ ...base, seconds: 30 });
    for (const d of POWER_DURATIONS) expect(durationOf(withDuration(base, d))).toBe(d);
  });

  it('keeps a saved project’s other number of seconds as Custom, and Berserk’s old 0 as the round', () => {
    expect(durationOf({ ...DEFAULT_POWERS.goggles, seconds: 120 })).toBeNull();
    expect(powerSpan({ ...DEFAULT_POWERS.goggles, seconds: 120 })).toBe(120);
    expect(powerSpan({ ...DEFAULT_POWERS.berserk, seconds: 0 })).toBe('round');
    expect(durationOf({ ...DEFAULT_POWERS.berserk, seconds: 0 })).toBe('round');
  });

  it('a placed power-up’s own duration wins over the game settings', () => {
    expect(powerSpan(DEFAULT_POWERS.invuln, 'game')).toBe('game');
    expect(powerSpan(DEFAULT_POWERS.invuln, '15')).toBe(15);
    // Anything else on the power-up: the settings'.
    expect(powerSpan(DEFAULT_POWERS.invuln, 'forever')).toBe(30);
    expect(powerSpan(DEFAULT_POWERS.invuln, 45)).toBe(30);
    expect(isDuration('60')).toBe(true);
    expect(isDuration(60)).toBe(false);
  });

  it('says how long in plain words', () => {
    expect(spanWords(30)).toBe('for 30 seconds');
    expect(spanWords('round')).toBe('until the end of the map');
    expect(spanWords('round', 'wave')).toBe('until the end of the wave');
    expect(spanWords('game')).toBe('for the rest of the game');
  });

  it('loads settings safely: lasts kept only on timed power-ups and only as round or game; missing numbers are 30 s', () => {
    const r = normalizeRules({
      powerups: {
        speed: { seconds: 15, amount: 1.5, lasts: 'game' },
        invuln: { seconds: 30, lasts: 'round' },
        damage: { seconds: 60, lasts: 'forever' },
        mega: { amount: 100, max: 200, lasts: 'game' },
        goggles: { seconds: 120 },
      },
    });
    expect(r.powerups.speed.lasts).toBe('game');
    expect(r.powerups.speed.seconds).toBe(15);
    expect(r.powerups.invuln.lasts).toBe('round');
    expect(r.powerups.damage.lasts).toBeUndefined();
    expect(r.powerups.damage.seconds).toBe(60);
    expect(r.powerups.mega.lasts).toBeUndefined();
    // A saved number that is not one of the five stays (Custom).
    expect(r.powerups.goggles.seconds).toBe(120);
    // Missing: the defaults (30 s).
    expect(r.powerups.suit.seconds).toBe(30);
    expect(r.powerups.suit.lasts).toBeUndefined();
    // An older project (no power-ups at all): every timed one lasts 30 s.
    const old = normalizeRules({});
    for (const p of POWERS.filter((x) => isTimed(x.id))) expect(powerSpan(old.powerups[p.id])).toBe(30);
  });
});
