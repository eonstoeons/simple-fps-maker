/**
 * Ready-made choices for campaign and co-op maps on the Generate screen. Each sets the choices that make that kind of
 * map (size, how complex, the design personality, the outline of the place, the light, a maze), not just a name; the
 * player can change anything after picking one. The place itself still comes from the theme and the code.
 */
import type { GenOptions } from './index';

export interface CampaignPreset {
  id: string;
  name: string;
  /** Plain words: what it makes. */
  hint: string;
  patch: Partial<GenOptions>;
}

const BASE: Partial<GenOptions> = { layout: 'auto', maze: false, form: 'auto', chaos: 20, mixIn: null };

export const CAMPAIGN_PRESETS: readonly CampaignPreset[] = [
  {
    id: 'classic',
    name: 'Classic',
    hint: 'A medium map with a bit of everything: keys and locked doors, a few set-piece fights, a secret or two.',
    patch: { ...BASE, size: 'medium', complexity: 3, personality: 'hybrid' },
  },
  {
    id: 'exploration',
    name: 'Exploration',
    hint: 'A large place to look round: many rooms off the way, more secrets and notes, fewer, spaced-out fights.',
    patch: { ...BASE, size: 'large', complexity: 3, personality: 'explorer' },
  },
  {
    id: 'arena',
    name: 'Combat arena',
    hint: 'Big halls and courtyards joined by short ways: fights back to back, with room to move and weapons before each.',
    patch: { ...BASE, size: 'medium', complexity: 2, personality: 'arena', form: 'cross' },
  },
  {
    id: 'horror',
    name: 'Horror',
    hint: 'Dark, narrow and quiet for long stretches: long halls, closed doors, ambushes when a note is read or a door opened.',
    patch: { ...BASE, theme: 'horror', size: 'medium', complexity: 3, personality: 'explorer', mood: 'dark', form: 'L' },
  },
  {
    id: 'facility',
    name: 'Complex facility',
    hint: 'A large building of wings and floors: several keys, loops, maintenance ways and a deep secure end.',
    patch: { ...BASE, size: 'large', complexity: 5, personality: 'labyrinth', form: 'comb' },
  },
  {
    id: 'open',
    name: 'Open and nonlinear',
    hint: 'Scattered buildings and open ground with many ways between them: go where you like, in any order.',
    patch: { ...BASE, size: 'large', complexity: 4, personality: 'expansive', setting: 'random', form: 'scatter' },
  },
  {
    id: 'tight',
    name: 'Tight and claustrophobic',
    hint: 'A small indoor map of narrow ways and low rooms: close fights round corners, little light.',
    patch: { ...BASE, size: 'small', complexity: 4, personality: 'tactical', setting: 'indoor', mood: 'night', form: 'linear' },
  },
  {
    id: 'experimental',
    name: 'Experimental',
    hint: 'Anything goes: an unusual outline, a maze and a design style picked by the code, the same map from the same code.',
    patch: { ...BASE, size: 'medium', complexity: 4, personality: 'auto', chaos: 80, maze: true, form: 'stepped' },
  },
];

/** A preset's choices, for a campaign map (co-op stays co-op). */
export function campaignPresetOptions(id: string, mode: GenOptions['mode']): Partial<GenOptions> {
  const p = CAMPAIGN_PRESETS.find((x) => x.id === id) ?? CAMPAIGN_PRESETS[0];
  return { ...p.patch, mode: mode === 'coop' ? 'coop' : 'campaign' };
}

/** The outlines in plain words (the Generate screen's "Outline" choice). */
export const FORM_NAMES: Record<string, string> = {
  auto: 'Suited to the place',
  L: 'L-shaped building',
  T: 'T-shaped building',
  U: 'U round a forecourt',
  H: 'H: two wings and a link',
  comb: 'Comb: a spine with wings',
  cross: 'Cross: four arms round a middle',
  cloister: 'Rooms round a courtyard',
  linear: 'One long run with side rooms',
  compound: 'Two blocks and a way between',
  stepped: 'Stepped across the map',
  block: 'One solid block',
  scatter: 'Scattered buildings',
};
