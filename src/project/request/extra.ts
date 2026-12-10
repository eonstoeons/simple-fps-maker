/**
 * DESC: a further campaign a description asked for ("then a separate 3-map bonus campaign"), planned from the main one:
 * the same world's genre and choices, a seed of its own, its own length, none of the main campaign's story (the
 * description's enemy and weapon wishes carry over). A survival campaign has more fighting and less story.
 */
import { planCampaign } from '../campaigngen/bible';
import { normalizeSettings } from '../campaigngen/settings';
import type { Bible } from '../campaigngen/types';
import { lengthFor } from './apply';
import type { CampaignPart } from './types';

export function extraCampaign(main: Bible, part: CampaignPart, k: number): Bible {
  const brief = main.settings.brief;
  const keep = brief ? { text: brief.text, ...(brief.enemies ? { enemies: brief.enemies } : {}), ...(brief.weapons ? { weapons: brief.weapons } : {}) } : undefined;
  const survival = part.role === 'survival';
  const settings = normalizeSettings({
    ...main.settings,
    length: lengthFor(part.maps, Math.max(1, Math.round(main.settings.length / 2))),
    seed: `${main.settings.seed}-${part.role.toUpperCase()}${k + 1}`.slice(0, 40),
    ...(survival ? { combat: 0.9, story: 0.2, documents: 0.2 } : {}),
    brief: keep,
  });
  const b = planCampaign(settings).bible;
  b.plan.title = `${main.plan.title}: ${survival ? 'Survival' : part.role === 'bonus' ? 'Bonus Campaign' : `Part ${k + 2}`}`.slice(0, 80);
  return b;
}
