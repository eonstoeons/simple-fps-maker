import { describe, expect, it } from 'vitest';
import { newCampaign, newEpisode } from './campaign';
import { createProject } from './defaults';
import { modeProblems } from './modeChecks';
import { addStarterMarkers, prepareNewMap } from './starters';
import { buildTemplateLevel } from './templates';
import type { Level, Project, ThingType } from './types';

const ids = (level: Level, project: Project) => modeProblems(level, project).map((p) => p.id.split(':')[0]);

/** A project with a starter room as its first map (Campaign + Co-op, start and exit) and multiplayer on. */
function game(): Project {
  const p = createProject('Checks');
  p.levels = [buildTemplateLevel('starter-room', 'Start')];
  p.settings.startLevelId = p.levels[0].id;
  return p;
}

const without = (level: Level, type: ThingType): Level => ({
  ...level,
  floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== type) })),
});

describe('mode checks (spec 1 §9)', () => {
  it('a Horde map with no entries: a warning, gone once the fix adds two', () => {
    const p = game();
    const h = without(prepareNewMap(buildTemplateLevel('starter-room', 'Waves'), 'horde'), 'horde_spawn');
    p.levels.push(h);
    expect(ids(h, p)).toContain('horde-no-entries');
    const fixed = addStarterMarkers(h, 'horde');
    expect(fixed.added.horde_spawn).toBe(2);
    p.levels[1] = fixed.level;
    expect(ids(fixed.level, p)).not.toContain('horde-no-entries');
    // Horde turned off for the game: not checked (kept, not deleted).
    p.settings.multiplayer = { ...p.settings.multiplayer, modes: { ...p.settings.multiplayer.modes, horde: false } };
    expect(ids(h, p)).not.toContain('horde-no-entries');
  });

  it('Deathmatch starts: missing (warning), too few (info), one team only (warning)', () => {
    const p = game();
    const a = without(prepareNewMap(buildTemplateLevel('starter-room', 'Pit'), 'arena'), 'start_dm');
    p.levels.push(a);
    expect(ids(a, p)).toContain('dm-no-starts');
    const one = addStarterMarkers(a, 'arena').level;
    const few: Level = {
      ...one,
      floors: one.floors.map((f, i) =>
        i ? f : { ...f, things: f.things.filter((t, k, all) => t.type !== 'start_dm' || all.findIndex((x) => x.type === 'start_dm') === k) },
      ),
    };
    expect(ids(few, p)).toEqual(['dm-few-starts']);
    expect(ids(one, p)).toEqual([]);
    const red: Level = {
      ...one,
      floors: one.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'start_blue') })),
    };
    expect(ids(red, p)).toContain('team-starts-one-side');
    // Its fix adds two blue starts, on the other side from the red ones.
    const fixed = addStarterMarkers(red, 'arena', ['start_red', 'start_blue']);
    expect(fixed.added).toEqual({ start_blue: 2 });
    expect(ids(fixed.level, p)).toEqual([]);
    // Multiplayer off: nothing about multiplayer.
    p.settings.multiplayer = { ...p.settings.multiplayer, enabled: false };
    expect(ids(a, p)).toEqual([]);
  });

  it('a Campaign map with no exit before another map; not for the last one', () => {
    const p = game();
    const second = buildTemplateLevel('starter-room', 'Second');
    p.levels.push(second);
    const first = without(p.levels[0], 'exit');
    p.levels[0] = first;
    expect(ids(first, p)).toContain('campaign-no-exit');
    const last = without(second, 'exit');
    p.levels[1] = last;
    expect(ids(last, p)).not.toContain('campaign-no-exit');
  });

  it('a map marked for nothing; a map in an episode that is not a Campaign map', () => {
    const p = game();
    const none = prepareNewMap(buildTemplateLevel('starter-room', 'Nowhere'), 'none');
    const horde = prepareNewMap(buildTemplateLevel('starter-room', 'Waves'), 'horde');
    p.levels.push(none, horde);
    expect(ids(none, p)).toContain('map-no-types');
    const ep = newEpisode('Episode 1', [p.levels[0].id, horde.id]);
    p.episodes = [ep];
    expect(ids(horde, p)).toContain('episode-not-campaign');
  });

  it('game-wide, on the start map: modes on with no maps, a campaign with no episodes, an episode with no maps', () => {
    const p = game();
    const start = p.levels[0];
    // A new project (every mode on, just its first map): no note.
    expect(ids(start, p)).toEqual([]);
    // A Horde map made: Deathmatch and Team are still on with no map for them (one note, not two).
    p.levels.push(prepareNewMap(buildTemplateLevel('starter-room', 'Waves'), 'horde'));
    const note = modeProblems(start, p).filter((x) => x.id === 'mode-no-maps');
    expect(note).toHaveLength(1);
    expect(note[0].severity).toBe('info');
    expect(note[0].message).toContain('Deathmatch and Team deathmatch are on');
    p.episodes = [newEpisode('Empty')];
    p.campaigns = [newCampaign('Lonely')];
    expect(ids(start, p)).toEqual(expect.arrayContaining(['episode-no-maps', 'campaign-no-episodes']));
    // Only on the start map.
    const other = buildTemplateLevel('starter-room', 'Other');
    p.levels.push(other);
    expect(ids(other, p)).not.toContain('episode-no-maps');
    // Multiplayer off: no note about modes.
    p.settings.multiplayer = { ...p.settings.multiplayer, enabled: false };
    expect(ids(start, p)).not.toContain('mode-no-maps');
  });
});
