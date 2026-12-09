import { describe, expect, it } from 'vitest';
import { DEFAULT_HANDS, GLOVES, HAND_CODES, SKINS, SLEEVES, handColors, handsFor, normalizeHands, paintHands, skinOf } from './hands';
import { floorHazard } from './powers';
import { defaultRules, normalizeRules } from './rules';
import type { Cell } from './types';

/** One pixel per code, plus a weapon pixel and an empty one: [r, g, b, a] each, grey level `l`. */
function pixels(l: number): Uint8ClampedArray {
  const codes = [HAND_CODES.skin, HAND_CODES.nail, HAND_CODES.tip, HAND_CODES.wrist, HAND_CODES.sleeve, 255, 0];
  return new Uint8ClampedArray(codes.flatMap((a) => [l, l, l, a]));
}
const px = (d: Uint8ClampedArray, i: number) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]];

describe('hands', () => {
  it('colours only coded pixels, and makes them opaque', () => {
    const d = pixels(128);
    expect(paintHands(d, handColors(DEFAULT_HANDS))).toBe(5);
    for (let i = 0; i < 5; i++) expect(px(d, i)[3]).toBe(255);
    expect(px(d, 5)).toEqual([128, 128, 128, 255]); // the weapon is left alone
    expect(px(d, 6)).toEqual([128, 128, 128, 0]); // and so is empty space
  });

  it('the middle grey of skin is the skin colour itself; dark is darker, light is lighter', () => {
    for (const s of SKINS) {
      const h = { ...DEFAULT_HANDS, skin: s.id };
      const mid = pixels(128);
      paintHands(mid, handColors(h));
      const [r, g, b] = px(mid, 0);
      expect(Math.abs(r - s.color[0])).toBeLessThanOrEqual(3);
      expect(Math.abs(g - s.color[1])).toBeLessThanOrEqual(3);
      expect(Math.abs(b - s.color[2])).toBeLessThanOrEqual(3);
      const dark = pixels(20);
      const light = pixels(240);
      paintHands(dark, handColors(h));
      paintHands(light, handColors(h));
      const sum = (p: number[]) => p[0] + p[1] + p[2];
      expect(sum(px(dark, 0))).toBeLessThan(sum(px(mid, 0)));
      expect(sum(px(light, 0))).toBeGreaterThan(sum(px(mid, 0)));
    }
  });

  it('gloves cover the hand; fingerless gloves leave fingertips and nails bare', () => {
    const bare = pixels(128);
    paintHands(bare, handColors(DEFAULT_HANDS));
    const tactical = pixels(128);
    paintHands(tactical, handColors({ ...DEFAULT_HANDS, gloves: 'tactical' }));
    expect(px(tactical, 0)).not.toEqual(px(bare, 0));
    expect(px(tactical, 2)).toEqual(px(tactical, 0)); // fingertip gloved like the hand
    const fingerless = pixels(128);
    paintHands(fingerless, handColors({ ...DEFAULT_HANDS, gloves: 'fingerless' }));
    expect(px(fingerless, 0)).not.toEqual(px(bare, 0)); // the glove
    expect(px(fingerless, 2)).toEqual(px(bare, 2)); // bare fingertip
    expect(px(fingerless, 1)).toEqual(px(bare, 1)); // bare nail
  });

  it('own colours work for skin and sleeves; bare arms are skin', () => {
    const h = normalizeHands({ skin: '#3A8F5C', finish: 'metal', sleeve: '#112233' });
    expect(h.skin).toBe('#3a8f5c');
    expect(skinOf(h)).toEqual({ color: [0x3a, 0x8f, 0x5c], finish: 'metal' });
    const d = pixels(128);
    paintHands(d, handColors(h));
    expect(px(d, 4).slice(0, 3)).toEqual([0x11, 0x22, 0x33]);
    const arms = pixels(128);
    paintHands(arms, handColors({ ...DEFAULT_HANDS, sleeve: 'bare' }));
    expect(px(arms, 4)).toEqual(px(arms, 0));
  });

  it('repairs bad settings from a file', () => {
    expect(normalizeHands({ skin: 'purple', gloves: 'mittens', sleeve: 7, size: 900, left: 'yes', finish: 'fur', x: -500, y: 'low', sway: 1e9 })).toEqual({
      ...DEFAULT_HANDS,
      size: 140,
      x: -60,
      sway: 200,
    });
    expect(normalizeHands(undefined)).toEqual(DEFAULT_HANDS);
    const back = normalizeRules({ ...defaultRules(), hands: { skin: 'alien_blue', gloves: 'gauntlet', sleeve: 'armor', size: 85, left: true } });
    expect(back.hands).toEqual({ ...DEFAULT_HANDS, skin: 'alien_blue', gloves: 'gauntlet', sleeve: 'armor', size: 85, left: true });
    expect(GLOVES.some((g) => g.id === 'none') && SLEEVES.some((s) => s.id === 'bare')).toBe(true);
  });
});

describe('floors that hurt', () => {
  const floor = (patch: Partial<Cell>): Cell => ({ kind: 'floor', floor: 'floor_concrete', wall: 'wall_concrete', ceiling: 'ceil_panels', ...patch }) as Cell;
  it('a lava, acid or slime texture hurts by itself', () => {
    expect(floorHazard(floor({ floor: 'floor_lava' }))).toBe('lava');
    expect(floorHazard(floor({ floor: 'floor_acid' }))).toBe('acid');
    expect(floorHazard(floor({ floor: 'floor_slime' }))).toBe('slime');
    expect(floorHazard(floor({}))).toBeNull();
  });
  it('a hazard set on the cell wins; "none" makes a lava floor harmless', () => {
    expect(floorHazard(floor({ hazard: 'acid' }))).toBe('acid');
    expect(floorHazard(floor({ floor: 'floor_lava', hazard: 'slime' }))).toBe('slime');
    expect(floorHazard(floor({ floor: 'floor_lava', hazard: 'none' }))).toBeNull();
    expect(floorHazard(floor({ kind: 'wall', floor: 'floor_lava' } as Partial<Cell>))).toBeNull();
    expect(floorHazard(null)).toBeNull();
  });
  it('enemies are hurt by floors unless the creator turns it off', () => {
    expect(defaultRules().hazardEnemies).toBe(true);
    expect(normalizeRules({ hazardEnemies: false }).hazardEnemies).toBe(false);
    expect(normalizeRules({}).hazardEnemies).toBe(true);
  });
});

describe('handsFor', () => {
  it('puts team and free-for-all colours on the sleeves only', async () => {
    const { PLAYER_COLORS, TEAM_COLOR } = await import('./multiplayer');
    const base = { ...DEFAULT_HANDS, skin: 'skin2', gloves: 'military', size: 90 };
    const team = handsFor(base, PLAYER_COLORS[TEAM_COLOR[0]])!;
    expect(team.sleeve).toBe(PLAYER_COLORS[TEAM_COLOR[0]]);
    expect({ ...team, sleeve: base.sleeve }).toEqual(base);
    expect(handsFor(base, PLAYER_COLORS[4])!.sleeve).toBe(PLAYER_COLORS[4]);
    expect(base.sleeve).toBe(DEFAULT_HANDS.sleeve);
    expect(normalizeHands(team).sleeve).toBe(PLAYER_COLORS[TEAM_COLOR[0]]);
  });
  it('gives the settings back unchanged with no colour', () => {
    expect(handsFor(DEFAULT_HANDS, null)).toBe(DEFAULT_HANDS);
    expect(handsFor(undefined, null)).toBeUndefined();
    // No saved hands yet: the defaults, with the colour on the sleeves.
    expect(handsFor(undefined, '#ff4d4d')).toEqual({ ...DEFAULT_HANDS, sleeve: '#ff4d4d' });
  });
});
