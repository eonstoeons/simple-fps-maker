import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from './templates';
import { ProjectError, normalizeProject, parseProjectJson, serializeProject } from './normalize';
import { addFloor } from './maps';
import { MAX_TOTAL_CELLS } from './types';

/** The same project the way version 1 stored it: one plain cell list per map. */
function asVersion1(p: ReturnType<typeof createProjectFromTemplate>) {
  const raw = JSON.parse(JSON.stringify(p));
  raw.version = 1;
  raw.levels = raw.levels.map((l: { floors: { cells: unknown[]; things: unknown[] }[] }) => {
    const { floors, ...rest } = l;
    return { ...rest, cells: floors[0].cells, things: floors[0].things };
  });
  return raw;
}

describe('normalizeProject', () => {
  it('round-trips a project unchanged', () => {
    const p = createProjectFromTemplate('Round Trip', 'two-rooms');
    const { project, repairs } = parseProjectJson(serializeProject(p));
    expect(repairs).toEqual([]);
    expect(project).toEqual(p);
  });

  it('refuses things that are not projects', () => {
    expect(() => normalizeProject(null)).toThrow(ProjectError);
    expect(() => normalizeProject({ hello: 1 })).toThrow(ProjectError);
    expect(() => normalizeProject({ format: 'something-else', levels: [] })).toThrow(ProjectError);
    expect(() => parseProjectJson('{not json')).toThrow(/damaged/);
    expect(() => normalizeProject({ format: 'simple-fps-maker/project', version: 99, levels: [] })).toThrow(/newer version/);
  });

  it('repairs damaged data and says what it did', () => {
    const p = createProjectFromTemplate('Broken', 'starter-room');
    const raw = asVersion1(p);
    const lvl = raw.levels[0];
    lvl.cells.length = 100; // truncated grid
    lvl.cells[5] = 'garbage';
    lvl.cells[6] = { kind: 'floor', floorHeight: 10, ceilingHeight: 2 };
    lvl.things.push({ type: 'player_start', x: 'nope' });
    raw.levels.push({ id: lvl.id, name: 'Copy', width: 16, height: 16, cells: [] });
    raw.levels.push(42);
    raw.settings.startLevelId = 'gone';
    const { project, repairs } = normalizeProject(raw);
    expect(project.levels).toHaveLength(2);
    expect(project.levels[0].floors[0].cells).toHaveLength(48 * 48);
    expect(project.levels[0].floors[0].cells[6]).toMatchObject({ floorHeight: 10, ceilingHeight: 16 });
    expect(project.levels[1].id).not.toBe(project.levels[0].id);
    expect(project.settings.startLevelId).toBe(project.levels[0].id);
    expect(repairs.join('\n')).toMatch(/2304|cells instead/);
    expect(repairs.join('\n')).toMatch(/damaged cell/);
    expect(repairs.join('\n')).toMatch(/unreadable object/);
    expect(repairs.join('\n')).toMatch(/new one/);
    expect(repairs.join('\n')).toMatch(/left out/);
    expect(repairs.join('\n')).toMatch(/start map/);
  });

  it('opens older skies as night and keeps the four skies', () => {
    for (const [raw, want] of [
      ['sky_night', 'night'],
      ['made-up', 'night'],
      [42, 'night'],
      ['dusk', 'dusk'],
      ['sunny', 'sunny'],
    ] as const) {
      const p = createProjectFromTemplate('Sky', 'starter-room');
      const json = JSON.parse(serializeProject(p));
      json.levels[0].environment.sky = raw;
      expect(normalizeProject(json).project.levels[0].environment.sky).toBe(want);
    }
  });

  it('adds a map when none survive', () => {
    const { project, repairs } = normalizeProject({ format: 'simple-fps-maker/project', levels: [] });
    expect(project.levels).toHaveLength(1);
    expect(repairs[0]).toMatch(/empty map/);
  });

  it('turns a version 1 project into maps with one floor', () => {
    const p = createProjectFromTemplate('Old', 'two-rooms');
    const { project, repairs } = normalizeProject(asVersion1(p));
    expect(repairs).toEqual([]);
    expect(project.version).toBe(2);
    expect(project.levels[0].floors).toHaveLength(1);
    expect(project.levels[0].floors[0]).toMatchObject({ elevation: 0, name: 'Ground floor' });
    expect(project.levels[0].floors[0].cells).toEqual(p.levels[0].floors[0].cells);
    expect(project.levels[0].environment.rain).toBe(false);
  });

  it('packs cells so big maps stay small, and shares identical cells after loading', () => {
    const p = createProjectFromTemplate('Packed', 'courtyard-house');
    const text = serializeProject(p);
    expect(text.length).toBeLessThan(JSON.stringify(p).length / 10);
    const { project } = parseProjectJson(text);
    expect(project).toEqual(p);
    const cells = project.levels[0].floors[0].cells;
    expect(new Set(cells).size).toBeLessThan(40);
  });

  it('sorts floors and keeps within the size limit', () => {
    let lvl = createProjectFromTemplate('Tall', 'empty').levels[0];
    lvl = addFloor(lvl, 'top').level;
    const raw = JSON.parse(serializeProject({ ...createProjectFromTemplate('Tall', 'empty'), levels: [lvl] }));
    raw.levels[0].floors.reverse();
    let fixed = normalizeProject(raw);
    expect(fixed.project.levels[0].floors.map((f) => f.elevation)).toEqual([0, 10]);
    expect(fixed.repairs.join()).toMatch(/sorted/);
    const extra = Array.from({ length: 70 }, (_, i) => ({ ...raw.levels[0].floors[0], id: `f${i}`, elevation: i * 10 }));
    raw.levels[0].floors = extra;
    raw.levels[0].width = 256;
    raw.levels[0].height = 256;
    fixed = normalizeProject(raw);
    expect(fixed.project.levels[0].floors.length * 256 * 256).toBeLessThanOrEqual(MAX_TOTAL_CELLS);
    expect(fixed.repairs.join()).toMatch(/top ones were left out/);
  });
});
