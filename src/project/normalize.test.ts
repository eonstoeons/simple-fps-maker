import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from './templates';
import { ProjectError, normalizeProject, parseProjectJson, serializeProject } from './normalize';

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
    const raw = JSON.parse(serializeProject(p));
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
    expect(project.levels[0].cells).toHaveLength(48 * 48);
    expect(project.levels[0].cells[6]).toMatchObject({ floorHeight: 10, ceilingHeight: 16 });
    expect(project.levels[1].id).not.toBe(project.levels[0].id);
    expect(project.settings.startLevelId).toBe(project.levels[0].id);
    expect(repairs.join('\n')).toMatch(/2304|cells instead/);
    expect(repairs.join('\n')).toMatch(/damaged cell/);
    expect(repairs.join('\n')).toMatch(/unreadable object/);
    expect(repairs.join('\n')).toMatch(/new one/);
    expect(repairs.join('\n')).toMatch(/left out/);
    expect(repairs.join('\n')).toMatch(/start map/);
  });

  it('adds a map when none survive', () => {
    const { project, repairs } = normalizeProject({ format: 'simple-fps-maker/project', levels: [] });
    expect(project.levels).toHaveLength(1);
    expect(repairs[0]).toMatch(/empty map/);
  });
});
