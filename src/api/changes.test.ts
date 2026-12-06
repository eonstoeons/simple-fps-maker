import { describe, expect, it } from 'vitest';
import { plainChanges, type BatchRecord } from './changes';

const rec = (over: Partial<BatchRecord>): BatchRecord => ({
  label: 'AI: test',
  time: '2026-12-06T12:00:00.000Z',
  ok: true,
  maps: { added: [], removed: [] },
  floors: [],
  other: [],
  ...over,
});

const floor = (cells: number, things: number, area = { x: 2, y: 3, w: 4, h: 5 }) => ({
  map: 'm1',
  mapName: 'Map 1',
  floor: 'f1',
  floorName: 'Ground floor',
  status: 'changed' as const,
  cells: { added: cells, removed: 0, changed: 0, area },
  things: { added: Array.from({ length: things }, (_, i) => ({ id: `t${i}`, type: 'enemy_zombie', x: 1, y: 1 })), removed: [], changed: [] },
});

describe('plainChanges', () => {
  it('says what changed in one sentence and where to look', () => {
    const r = plainChanges(rec({ maps: { added: [{ id: 'm1', name: 'Hospital' }], removed: [] }, floors: [floor(140, 1)], other: ['game settings'] }));
    expect(r.text).toBe('Added map "Hospital"; 140 cells and 1 object on Map 1, Ground floor; game settings');
    expect(r.area).toEqual({ levelId: 'm1', floorId: 'f1', rect: { x: 2, y: 3, w: 4, h: 5 } });
  });

  it('says so when nothing changed, and has nowhere to show', () => {
    expect(plainChanges(rec({}))).toEqual({ text: 'Nothing changed', area: null });
  });

  it('uses the plural only for more than one', () => {
    expect(plainChanges(rec({ floors: [floor(1, 3)] })).text).toBe('1 cell and 3 objects on Map 1, Ground floor');
  });
});
