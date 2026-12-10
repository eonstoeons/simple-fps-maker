import { describe, expect, it } from 'vitest';
import { DEFAULT_ZIP } from './formats';
import {
  compareEntries,
  fingerprint,
  HISTORY_KEY,
  HISTORY_MAX,
  keptChecks,
  loadHistory,
  markDownloaded,
  normalizeHistory,
  saveHistory,
  staleness,
  withEntry,
  type HistoryEntry,
} from './history';

const entry = (id: string, over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  at: '2026-12-10T12:00:00.000Z',
  name: 'Night Lab',
  project: { id: 'p1', title: 'Night Lab', fingerprint: fingerprint('{"a":1}'), savedAt: 1 },
  version: '1.0',
  config: {
    formats: ['html', 'windows'],
    scope: 'project',
    ids: [],
    choice: 'all',
    preset: null,
    selection: null,
    androidKind: 'apk',
    zip: DEFAULT_ZIP,
    sfmWithoutKey: false,
  },
  files: [
    { format: 'html', file: 'Night Lab.html', status: 'completed', bytes: 8_000_000, checks: ['Opened offline.'], error: null, downloaded: false },
    { format: 'windows', file: 'Night Lab.exe', status: 'failed', bytes: null, checks: [], error: 'Out of memory.', downloaded: false },
  ],
  notes: [],
  ...over,
});

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('export history (Export & Publishing)', () => {
  it('keeps the newest first, at most 40, and reads back what it wrote', () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < HISTORY_MAX + 5; i++) list = withEntry(list, entry(`e${i}`));
    expect(list).toHaveLength(HISTORY_MAX);
    expect(list[0].id).toBe(`e${HISTORY_MAX + 4}`);
    const s = memory();
    expect(saveHistory(list, s)).toBe(true);
    expect(loadHistory(s)).toEqual(list);
    // A retry updates the same entry instead of adding one.
    expect(withEntry(list, entry(`e${HISTORY_MAX + 4}`, { version: '1.1' }))).toHaveLength(HISTORY_MAX);
  });

  it('repairs or drops broken entries and never throws on bad storage', () => {
    expect(normalizeHistory('x')).toEqual([]);
    const fixed = normalizeHistory([
      {
        ...entry('a'),
        config: { formats: ['html', 'dmg', 'nope'], zip: 'bad' },
        files: [{ format: 'html', file: 'a.html', status: 'completed', bytes: 'x' }, { format: 'dmg' }],
      },
      { id: 'b', at: 'not a date', project: {}, config: {}, files: [] },
      null,
    ]);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].config.formats).toEqual(['html']);
    expect(fixed[0].config.zip).toEqual(DEFAULT_ZIP);
    expect(fixed[0].files).toEqual([{ format: 'html', file: 'a.html', status: 'completed', bytes: null, checks: [], error: null, downloaded: false }]);
    expect(loadHistory({ getItem: () => '{oops' })).toEqual([]);
    expect(
      loadHistory({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toEqual([]);
  });

  it('when the storage is full it keeps the newest half rather than nothing', () => {
    const list = Array.from({ length: 8 }, (_, i) => entry(`e${i}`));
    const s = memory();
    const tight = {
      setItem: (k: string, v: string) =>
        JSON.parse(v).length > 3
          ? (() => {
              throw new Error('full');
            })()
          : s.setItem(k, v),
    };
    expect(saveHistory(list, tight)).toBe(true);
    expect(JSON.parse(s.m.get(HISTORY_KEY)!).map((e: HistoryEntry) => e.id)).toEqual(['e0', 'e1']);
  });

  it('tells when the project has changed since (an out-of-date build)', () => {
    const e = entry('a');
    expect(staleness(e, { id: 'p1', fingerprint: fingerprint('{"a":1}') })).toBe('same');
    expect(staleness(e, { id: 'p1', fingerprint: fingerprint('{"a":2}') })).toBe('changed');
    expect(staleness(e, { id: 'p2', fingerprint: fingerprint('{"a":1}') })).toBe('other');
    expect(staleness({ ...e, project: { ...e.project, fingerprint: '' } }, { id: 'p1', fingerprint: 'x' })).toBe('changed');
    expect(staleness(e, { id: 'p1', fingerprint: null })).toBe('unknown');
  });

  it('compares an export with the one before in plain words', () => {
    const before = entry('a');
    const now = entry('b', {
      version: '1.1',
      project: { ...before.project, fingerprint: fingerprint('{"a":2}') },
      config: { ...before.config, formats: ['html', 'itch'] },
      files: [{ ...before.files[0], bytes: 8_400_000 }],
    });
    const d = compareEntries(now, before);
    expect(d).toContain('version 1.0 → 1.1');
    expect(d).toContain('the project changed in between');
    expect(d).toContain('added: itch');
    expect(d).toContain('not made this time: windows');
    expect(d.some((x) => x.startsWith('Night Lab.html: 7.6 MB → 8.0 MB'))).toBe(true);
    expect(compareEntries(before, before)).toEqual(['the same project']);
  });

  it('marks downloads, shortens checks, and keeps no keys', () => {
    const list = markDownloaded([entry('a'), entry('b')], 'a', 'Night Lab.html');
    expect(list[0].files.map((f) => f.downloaded)).toEqual([true, false]);
    expect(list[1].files[0].downloaded).toBe(false);
    expect(markDownloaded([entry('a')], 'a', 'Night Lab - all exports.zip')[0].files.map((f) => f.downloaded)).toEqual([true, false]);
    expect(keptChecks(['x'.repeat(500), 'b', 'c', 'd', 'e'])).toHaveLength(4);
    expect(keptChecks(['x'.repeat(500)])[0]).toHaveLength(220);
    expect(Object.keys(entry('a').config)).not.toContain('signingKey');
  });
});
