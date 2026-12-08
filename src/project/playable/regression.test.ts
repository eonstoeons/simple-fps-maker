/**
 * PROG regression: the exact generator codes that, before the fixes (audit 1, 2026-12-08), made maps a player could
 * get stuck in or that had broken pieces: fake switch-only doors, secret closets sealed by props, doors onto empty
 * sealed rooms, starts cut off, objects in the way. Each must now come out of generateMap passing the strict
 * playability check, and generateMap must say ok (the gate is part of its own check).
 */
import { describe, expect, it } from 'vitest';
import { buildOnce, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions } from '../generator';
import { checkGenerated } from './gate';

const CASES: [Partial<GenOptions>, string][] = [
  [
    {
      theme: 'scifi',
      mode: 'campaign',
      setting: 'wilderness',
      size: 'medium',
      complexity: 5,
      difficulty: 'insane',
      weapons: 'game',
      mixIn: null,
      boss: false,
      code: 'CSGT-YPA2',
    },
    'fake switch-only door; props sealing a secret door',
  ],
  [
    {
      theme: 'western',
      mode: 'coop',
      setting: 'mixed',
      size: 'small',
      complexity: 5,
      difficulty: 'hard',
      weapons: 'any',
      mixIn: null,
      boss: true,
      monsters: true,
      code: '5WPX-23C2',
    },
    'fake switch-only door',
  ],
  [
    {
      theme: 'fantasy',
      mode: 'campaign',
      setting: 'random',
      size: 'medium',
      complexity: 4,
      difficulty: 'insane',
      weapons: 'game',
      mixIn: null,
      boss: true,
      code: 'JZRJ-6CC2',
    },
    'fake switch-only door',
  ],
  [
    {
      theme: 'zombie',
      mode: 'campaign',
      setting: 'ruins',
      size: 'small',
      complexity: 4,
      difficulty: 'insane',
      weapons: 'any',
      mixIn: 'postapoc',
      boss: true,
      code: 'SDE4-3NC2',
    },
    'fake switch-only door; item out of reach',
  ],
  [
    {
      theme: 'scifi',
      mode: 'campaign',
      setting: 'ruins',
      size: 'medium',
      complexity: 5,
      difficulty: 'insane',
      weapons: 'game',
      mixIn: null,
      boss: false,
      code: 'P9NC-JKD2',
    },
    'props sealing secret doors',
  ],
  [
    {
      theme: 'postapoc',
      mode: 'campaign',
      setting: 'random',
      size: 'medium',
      complexity: 5,
      difficulty: 'insane',
      weapons: 'any',
      mixIn: null,
      monsters: true,
      code: 'T3DD-CLA2',
    },
    'door onto an empty sealed room',
  ],
  [
    {
      theme: 'wilderness',
      mode: 'campaign',
      setting: 'town',
      size: 'small',
      complexity: 3,
      difficulty: 'insane',
      weapons: 'any',
      mixIn: null,
      boss: true,
      code: 'UY52-P4D2',
    },
    'door onto an empty sealed room',
  ],
  [
    {
      theme: 'zombie',
      mode: 'campaign',
      setting: 'random',
      size: 'medium',
      complexity: 3,
      difficulty: 'medium',
      weapons: 'any',
      mixIn: 'hell',
      boss: true,
      code: 'FG4Q-V7D2',
    },
    'fake door; door onto an empty room',
  ],
  [
    {
      theme: 'wilderness',
      mode: 'campaign',
      setting: 'random',
      size: 'large',
      complexity: 2,
      difficulty: 'easy',
      weapons: 'any',
      mixIn: null,
      hybrid: true,
      code: '24ZB-T9B2',
    },
    'door onto an empty sealed room',
  ],
  [
    {
      theme: 'scifi',
      mode: 'campaign',
      setting: 'caves',
      size: 'small',
      complexity: 2,
      difficulty: 'hard',
      weapons: 'theme',
      mixIn: null,
      boss: true,
      code: 'EJAV-V6C2',
    },
    'objects blocking the way to the exit',
  ],
  [
    {
      theme: 'western',
      mode: 'deathmatch',
      setting: 'wilderness',
      size: 'small',
      complexity: 3,
      difficulty: 'insane',
      weapons: 'game',
      mixIn: null,
      code: 'NBVK-QHA2',
    },
    'deathmatch start cut off',
  ],
  [
    {
      theme: 'prehistoric',
      mode: 'team',
      setting: 'town',
      size: 'small',
      complexity: 1,
      difficulty: 'medium',
      weapons: 'theme',
      mixIn: 'military',
      code: '4JJP-7CC2',
    },
    'team map',
  ],
  [
    {
      theme: 'zombie',
      mode: 'campaign',
      setting: 'ruins',
      size: 'small',
      complexity: 4,
      difficulty: 'hard',
      weapons: 'game',
      mixIn: null,
      maze: true,
      code: 'HEN3-LCC2',
    },
    'item out of reach (maze)',
  ],
  [
    {
      theme: 'scifi',
      mode: 'campaign',
      setting: 'random',
      size: 'medium',
      complexity: 3,
      difficulty: 'insane',
      weapons: 'any',
      mixIn: 'prehistoric',
      boss: true,
      code: 'WM9H-4JB2',
    },
    'door onto an empty sealed room',
  ],
];

describe('PROG regression: codes that made broken maps', () => {
  for (const [o, was] of CASES)
    it(`${o.code} (${o.theme} ${o.mode} ${o.size}; was: ${was}) comes out playable`, () => {
      const r = generateMap(o);
      const check = checkGenerated(r.level, r.options.mode, {
        sequences: r.sequences ?? [],
        documents: r.documents,
        speakers: r.speakers ?? [],
        dialogues: r.dialogues ?? [],
      });
      expect(check.failures.map((f) => `${f.code}: ${f.message}`)).toEqual([]);
      expect(r.ok).toBe(true);
    }, 120000);
});

// LVL's gate cases (first try of each code): a door whose two sides join some other way round was taken for a door
// onto an empty sealed room (the second side's walk stopped where the first side's had been).
const LOOPS: Partial<GenOptions>[] = [
  { mode: 'campaign', size: 'small', complexity: 2, theme: 'fantasy', code: 'GATE-0021', music: false },
  { mode: 'campaign', size: 'medium', complexity: 4, theme: 'industrial', code: 'GATE-0028', music: false },
];

describe('PROG regression: a door on a loop is not a door to nowhere', () => {
  for (const o of LOOPS)
    it(`${o.code}`, () => {
      const r = buildOnce(normalizeOptions(o), DEFAULT_CONTEXT, 0);
      expect(checkGenerated(r.level, 'campaign').failures.filter((f) => f.code === 'door-to-nowhere')).toEqual([]);
    }, 120000);
});
