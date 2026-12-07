import { describe, expect, it } from 'vitest';
import { copyEpisode, newCampaign, newEpisode } from './campaign';
import { MAX_CAMPAIGNS, MAX_EPISODES, normalizeProject, projectTooBig, serializeProject } from './normalize';
import { createProjectFromTemplate } from './templates';

// C5-13 (FXB): a file keeps up to 200 episodes and 100 campaigns, so no change may make more (copying an
// episode adds one too); otherwise the last ones are cut when the project is opened again.
describe('episode and campaign limits', () => {
  const full = () => {
    const p = createProjectFromTemplate('Many episodes', 'empty');
    const map = p.levels[0].id;
    return { ...p, episodes: Array.from({ length: MAX_EPISODES }, (_, i) => newEpisode(`Episode ${i}`, [map])) };
  };

  it('a copy of an episode past 200 is refused, with the reason', () => {
    const p = full();
    const made = copyEpisode(p, p.episodes[0].id, 'One too many')!;
    expect(made.project.episodes.length).toBe(MAX_EPISODES + 1);
    expect(projectTooBig(p, made.project)).toMatch(/up to 200 episodes, and this one has 200/);
  });

  it('at the limit is taken and reads the same after reopen; a change that adds none is always fine', () => {
    const p = full();
    expect(projectTooBig({ ...p, episodes: p.episodes.slice(1) }, p)).toBeNull();
    expect(normalizeProject(JSON.parse(serializeProject(p))).project.episodes.length).toBe(MAX_EPISODES);
    const renamed = { ...p, name: 'Renamed' };
    expect(projectTooBig(p, renamed)).toBeNull();
    // An old file already past the limit can still be edited (it does not grow).
    const past = { ...p, episodes: [...p.episodes, newEpisode('Extra', [])] };
    const pastRenamed = { ...past, name: 'x' };
    expect(projectTooBig(past, pastRenamed)).toBeNull();
  });

  it('a campaign past 100 is refused', () => {
    const p = createProjectFromTemplate('Many campaigns', 'empty');
    const at = { ...p, campaigns: Array.from({ length: MAX_CAMPAIGNS }, (_, i) => newCampaign(`Campaign ${i}`, [])) };
    expect(projectTooBig(p, at)).toBeNull();
    expect(projectTooBig(at, { ...at, campaigns: [...at.campaigns, newCampaign('One too many', [])] })).toMatch(/up to 100 campaigns/);
  });
});
