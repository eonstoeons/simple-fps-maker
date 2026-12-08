/**
 * Campaign presets (spec §44): a genre, an optional second genre, a kind of horror or an outbreak start, and the few
 * sliders, set together. A preset is only a starting point: every choice can still be changed after picking one.
 */
import type { CampaignSettings } from './types';

export interface CampaignPreset {
  id: string;
  name: string;
  /** One line in plain words. */
  note: string;
  settings: Partial<CampaignSettings>;
}

export const CAMPAIGN_PRESETS: readonly CampaignPreset[] = [
  {
    id: 'classic-zombie',
    name: 'Classic Zombie',
    note: 'An outbreak from its first hours: escape, shelter, find out how it began.',
    settings: { genre: 'zombie', genre2: null, outbreakStart: 'first-hours', horror: 0.5, combat: 0.65, story: 0.6, documents: 0.5 },
  },
  {
    id: 'military-horror',
    name: 'Military Horror',
    note: 'Soldiers sent to contain something they were not told about.',
    settings: { genre: 'military', genre2: 'horror', horrorKind: 'experimental', horror: 0.6, combat: 0.7, story: 0.6, documents: 0.5 },
  },
  {
    id: 'psychological-horror',
    name: 'Psychological Horror',
    note: 'Little fighting, much doubt: what is real here?',
    settings: { genre: 'horror', genre2: null, horrorKind: 'psychological', horror: 0.8, combat: 0.3, story: 0.8, documents: 0.7 },
  },
  {
    id: 'cosmic-horror',
    name: 'Cosmic Horror',
    note: 'Something vast and old, and the people who went looking for it.',
    settings: { genre: 'horror', genre2: null, horrorKind: 'cosmic', horror: 0.8, combat: 0.45, story: 0.8, documents: 0.8 },
  },
  {
    id: 'survival-horror',
    name: 'Survival Horror',
    note: 'Few supplies, locked doors, and something hunting you.',
    settings: { genre: 'horror', genre2: null, horrorKind: 'creature', horror: 0.7, combat: 0.5, exploration: 0.7, story: 0.6 },
  },
  {
    id: 'post-apocalyptic',
    name: 'Post-Apocalyptic',
    note: 'Years after the fall: settlements, raiders and old secrets.',
    settings: { genre: 'postapoc', genre2: null, horror: 0.3, combat: 0.65, exploration: 0.7, story: 0.6 },
  },
  {
    id: 'scifi-horror',
    name: 'Sci-fi Horror',
    note: 'A station far from help and something loose inside it.',
    settings: { genre: 'scifi', genre2: 'horror', horrorKind: 'extraterrestrial', horror: 0.7, combat: 0.55, story: 0.7, documents: 0.6 },
  },
  {
    id: 'supernatural-investigation',
    name: 'Supernatural Investigation',
    note: 'Records, witnesses and a haunting that has a reason.',
    settings: { genre: 'horror', genre2: null, horrorKind: 'paranormal', horror: 0.6, combat: 0.35, story: 0.8, documents: 0.9, exploration: 0.7 },
  },
  {
    id: 'action-horror',
    name: 'Action-Horror',
    note: 'Loud and fast, with the dread between the fights.',
    settings: { genre: 'zombie', genre2: 'military', outbreakStart: 'spreading', horror: 0.4, combat: 0.9, story: 0.45, documents: 0.3 },
  },
  {
    id: 'mystery',
    name: 'Mystery',
    note: 'Every mission answers one question and asks another.',
    settings: { genre: 'horror', genre2: null, horrorKind: 'cult', horror: 0.45, combat: 0.35, story: 0.9, documents: 0.9, exploration: 0.7 },
  },
  {
    id: 'frontier',
    name: 'Frontier',
    note: 'A territory, a railroad, outlaws and a town with a secret.',
    settings: { genre: 'western', genre2: null, horror: 0.2, combat: 0.65, story: 0.65, documents: 0.5 },
  },
  {
    id: 'weird-west',
    name: 'Weird West',
    note: 'A frontier where the old warnings were true.',
    settings: { genre: 'western', genre2: 'horror', horrorKind: 'ancient', horror: 0.6, combat: 0.6, story: 0.7 },
  },
  {
    id: 'fantasy-quest',
    name: 'Fantasy Quest',
    note: 'A realm in trouble, its rulers, its magic and its price.',
    settings: { genre: 'fantasy', genre2: null, horror: 0.3, combat: 0.6, story: 0.7, exploration: 0.7 },
  },
  {
    id: 'ancient-empire',
    name: 'Ancient Empire',
    note: 'Temples, tombs and an oath broken long ago.',
    settings: { genre: 'ancient', genre2: null, horror: 0.35, combat: 0.55, story: 0.7, documents: 0.6 },
  },
  {
    id: 'dinosaur-expedition',
    name: 'Dinosaur Expedition',
    note: 'A lost valley, a research camp and the animals that rule it.',
    settings: { genre: 'prehistoric', genre2: null, horror: 0.3, combat: 0.6, exploration: 0.8, story: 0.5 },
  },
  {
    id: 'industrial-nightmare',
    name: 'Industrial Nightmare',
    note: 'A company town and the works that never stop.',
    settings: { genre: 'industrial', genre2: 'horror', horrorKind: 'industrial', horror: 0.6, combat: 0.55, story: 0.65 },
  },
  {
    id: 'city-crime',
    name: 'City Under Siege',
    note: 'Streets, offices and the people who run them from the dark.',
    settings: { genre: 'urban', genre2: null, horror: 0.2, combat: 0.7, story: 0.6 },
  },
  {
    id: 'infernal-invasion',
    name: 'Infernal Invasion',
    note: 'A breach, a base and the things coming through.',
    settings: { genre: 'hell', genre2: null, horror: 0.5, combat: 0.9, story: 0.4, documents: 0.35 },
  },
  {
    id: 'wilderness-survival',
    name: 'Wilderness Survival',
    note: 'Forest, mountains, weather and what lives there.',
    settings: { genre: 'wilderness', genre2: null, horror: 0.35, combat: 0.5, exploration: 0.85, story: 0.5 },
  },
  {
    id: 'random-everything',
    name: 'Random Everything',
    note: 'Any world, any mix that can be explained, from the seed.',
    settings: { genre: 'random', genre2: null, horrorKind: 'auto', outbreakStart: 'auto' },
  },
];

/** Settings with a preset applied (the length, seed, size and difficulty stay as they are). */
export function applyPreset(s: CampaignSettings, id: string): CampaignSettings {
  const p = CAMPAIGN_PRESETS.find((x) => x.id === id);
  if (!p) return s;
  return { ...s, horrorKind: 'auto', outbreakStart: 'auto', genre2: null, ...p.settings, preset: p.id };
}
