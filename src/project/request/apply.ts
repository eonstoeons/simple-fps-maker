/**
 * DESC: what the description understood (interpret.ts) put together with the window's own choices.
 *
 * - A choice the owner made in the window (touched) wins over the description, and the clash is said.
 * - Anything the description says outright wins over a default or a remembered choice.
 * - A style word only nudges the sliders the owner has not moved.
 * - Everything the description does not mention keeps its value.
 * - An item the owner unticked in "What I understood" (dropped) is left out.
 */
import { normalizeSettings } from '../campaigngen/settings';
import { GENRE_IDS, type CampaignSettings } from '../campaigngen/types';
import { normalizePackOptions } from '../pack/save';
import { PACK_MAX_CAMPAIGN, PACK_MAX_EACH, PACK_TUNE_NUMBERS, PACK_TUNE_WORDS, type PackOptions, type PackTune } from '../pack/types';

const GENRE_LIST: readonly string[] = GENRE_IDS;
import { countWords } from './interpret';
import { normalizeBrief, type CampaignBrief, type CampaignPart, type Count, type Interpretation } from './types';

export interface Applied {
  settings: CampaignSettings;
  /** What changed, in words ("Maps: 5 → 8, from 'eight missions'"). */
  changed: string[];
  /** Where a choice made in the window was kept over the description. */
  kept: string[];
  /** Further campaigns asked for (a bonus or survival campaign after the main one). */
  extra: CampaignPart[];
}

const FIELDS = [
  'genre',
  'genre2',
  'horrorKind',
  'outbreakStart',
  'difficulty',
  'mapSize',
  'enemyDensity',
  'checkpoints',
  'narrator',
  'story',
  'combat',
  'exploration',
  'documents',
  'horror',
  'seed',
] as const;

const NAMES: Record<string, string> = {
  length: 'Maps',
  genre: 'Genre',
  genre2: 'Mixed with',
  horrorKind: 'Kind of horror',
  outbreakStart: 'The outbreak starts',
  difficulty: 'Difficulty',
  mapSize: 'Map size',
  enemyDensity: 'Enemy density',
  checkpoints: 'Checkpoints',
  narrator: 'Narrator',
  story: 'Story',
  combat: 'Fighting',
  exploration: 'Exploring',
  documents: 'Documents',
  horror: 'Horror',
  seed: 'Seed',
};
const show = (v: unknown) => (typeof v === 'number' ? (v <= 1 && !Number.isInteger(v) ? `${Math.round(v * 100)}%` : String(v)) : v === null || v === undefined ? 'none' : String(v));

/** A number of maps that meets a count, as close to the current one as it can be. */
export function lengthFor(c: Count, current: number, max = 100): number {
  let v = c.exact ?? current;
  if (c.min !== undefined) v = Math.max(v, c.min);
  if (c.max !== undefined) v = Math.min(v, c.max);
  return Math.max(1, Math.min(max, Math.round(v)));
}

/** The brief without the items unticked in "What I understood". */
export function dropFromBrief(brief: CampaignBrief, dropped: ReadonlySet<string>): CampaignBrief {
  const b: CampaignBrief = JSON.parse(JSON.stringify(brief));
  const off = (id: string) => dropped.has(id);
  if (off('twist')) delete b.twist;
  if (off('reveal')) delete b.revealFrom;
  if (off('ending')) delete b.ending;
  if (off('sequel')) delete b.sequel;
  if (off('events')) delete b.events;
  if (off('lines')) delete b.lines;
  if (off('mediums')) delete b.mediums;
  if (off('title')) delete b.title;
  if (off('setting')) delete b.setting;
  if (off('player')) delete b.protagonist;
  if (off('style')) delete b.styles;
  if (off('chapters')) delete b.chapters;
  if (off('bosses') || off('bossSpan')) delete b.bosses;
  if (off('enemyKinds') && b.enemies) delete b.enemies.kinds;
  if (off('weapons:old') || off('weapons:modern')) delete b.weapons?.era;
  if (off('weapons:progression')) delete b.weapons?.progression;
  if (b.bosses?.at) b.bosses.at = b.bosses.at.filter((a) => !off(`boss@${JSON.stringify(a)}`));
  if (b.spans) b.spans = b.spans.filter((s) => !off(s.role));
  if (b.people) b.people = b.people.filter((p) => !off(`person:${p.name}`));
  if (b.enemies) {
    b.enemies.avoid = b.enemies.avoid.filter((g) => !off(`avoid:${g}`));
    b.enemies.prefer = b.enemies.prefer.filter((g) => !off(`prefer:${g}`));
  }
  return b;
}

/** The window's settings with the description applied. */
export function applyToSettings(
  base: CampaignSettings,
  it: Interpretation,
  o: { touched?: ReadonlySet<string>; dropped?: ReadonlySet<string>; maxLength?: number } = {},
): Applied {
  const touched = o.touched ?? new Set<string>();
  const dropped = o.dropped ?? new Set<string>();
  const next: Record<string, unknown> = { ...base };
  const changed: string[] = [];
  const kept: string[] = [];
  const put = (field: string, value: unknown, source: string, explicit: boolean) => {
    const was = next[field];
    if (JSON.stringify(was) === JSON.stringify(value)) return;
    if (touched.has(field)) {
      if (explicit) kept.push(`${NAMES[field] ?? field}: you chose ${show(was)} in the window; the description asks for ${show(value)} ("${source}"). Your choice is kept.`);
      return;
    }
    next[field] = value;
    changed.push(`${NAMES[field] ?? field}: ${show(was)} → ${show(value)}${source ? ` (from "${source}")` : ''}`);
  };
  // Maps: the main campaign's count.
  const main = it.campaigns[0];
  if (main && !dropped.has('maps')) put('length', lengthFor(main.maps, base.length, o.maxLength ?? 100), main.source, true);
  const dropField: Record<string, string> = { genre: 'genre', genre2: 'genre', difficulty: 'difficulty', mapSize: 'mapSize' };
  for (const s of it.settings) {
    if (!(FIELDS as readonly string[]).includes(s.field)) continue;
    if (dropField[s.field] && dropped.has(dropField[s.field])) continue;
    if ((s.field === 'story' || s.field === 'combat' || s.field === 'documents' || s.field === 'exploration' || s.field === 'horror') && !s.explicit && dropped.has('style')) continue;
    put(s.field, s.value, s.source, s.explicit);
  }
  if (next.genre === next.genre2) next.genre2 = null;
  if (next.preset && changed.length) next.preset = null;
  const brief = normalizeBrief(dropFromBrief(it.brief, dropped));
  const settings = normalizeSettings({ ...next, ...(brief ? { brief } : { brief: undefined }) });
  if (!brief) delete settings.brief;
  const extra = it.campaigns.slice(1).filter((_c, k) => !dropped.has(`campaign${k + 2}`));
  return { settings, changed, kept, extra };
}

/** One line per campaign, for the summary ("A campaign of exactly 6 maps, then a bonus campaign of exactly 3 maps"). */
export function campaignsLine(parts: readonly CampaignPart[]): string {
  return parts.map((c, k) => `${k === 0 ? 'a campaign' : `a separate ${c.role === 'survival' ? 'survival' : c.role === 'bonus' ? 'bonus' : 'second'} campaign`} of ${countWords(c.maps, 'map')}`).join(', then ');
}

/** DESC: the game pack window's choices with a description applied (the same rules as applyToSettings). */
export interface AppliedPack {
  options: PackOptions;
  changed: string[];
  kept: string[];
  extra: CampaignPart[];
}

/** Pack fields → the campaign settings they stand for (touched in the window: the description does not change them). */
const PACK_TO_CAMPAIGN: Record<string, string> = {
  theme: 'genre',
  theme2: 'genre2',
  size: 'mapSize',
  'campaign.count': 'length',
  'campaign.difficulty': 'difficulty',
  'campaign.checkpoints': 'checkpoints',
};

export function applyToPack(base: PackOptions, it: Interpretation, o: { touched?: ReadonlySet<string>; dropped?: ReadonlySet<string> } = {}): AppliedPack {
  const touched = o.touched ?? new Set<string>();
  const dropped = o.dropped ?? new Set<string>();
  const camTouched = new Set<string>();
  for (const k of touched) if (PACK_TO_CAMPAIGN[k]) camTouched.add(PACK_TO_CAMPAIGN[k]);
  // The campaign part as campaign settings, the description applied to it, and back.
  const cam: CampaignSettings = normalizeSettings({
    genre: base.theme,
    genre2: base.theme2,
    length: base.campaign.count,
    mapSize: base.size,
    difficulty: base.campaign.difficulty,
    ...(base.campaign.checkpoints ? { checkpoints: base.campaign.checkpoints } : {}),
    ...(base.tune ?? {}),
  });
  if (!GENRE_LIST.includes(base.theme)) camTouched.add('genre');
  const a = applyToSettings(cam, it, { touched: camTouched, dropped, maxLength: PACK_MAX_CAMPAIGN });
  const s = a.settings;
  const next: PackOptions = { ...base, campaign: { ...base.campaign } };
  if (GENRE_LIST.includes(base.theme) || !camTouched.has('genre')) next.theme = s.genre;
  next.theme2 = s.genre2;
  next.size = s.mapSize;
  next.campaign.count = s.length;
  next.campaign.difficulty = s.difficulty;
  if (s.checkpoints) next.campaign.checkpoints = s.checkpoints;
  const tune: PackTune = { ...(base.tune ?? {}) };
  for (const k of PACK_TUNE_NUMBERS) if (s[k] !== cam[k]) tune[k] = s[k];
  for (const k of PACK_TUNE_WORDS) {
    const v = (s as unknown as Record<string, unknown>)[k];
    if (typeof v === 'string' && v !== (cam as unknown as Record<string, unknown>)[k]) tune[k] = v;
  }
  if (Object.keys(tune).length) next.tune = tune;
  else delete next.tune;
  if (s.brief) next.brief = s.brief;
  else delete next.brief;
  const changed = [...a.changed];
  const kept = [...a.kept];
  const main = it.campaigns[0];
  if (main && !dropped.has('maps') && lengthFor(main.maps, base.campaign.count, 100) > PACK_MAX_CAMPAIGN)
    kept.push(`A game pack's campaign holds up to ${PACK_MAX_CAMPAIGN} maps, so it has ${PACK_MAX_CAMPAIGN}. Generate campaign (Maps panel) makes longer ones.`);
  // The pack's own parts.
  const put = <K extends keyof PackOptions>(key: K, value: PackOptions[K], what: string, show: (v: PackOptions[K]) => string = String) => {
    if (next[key] === value) return;
    if (touched.has(key as string)) {
      kept.push(`${what}: you chose ${show(next[key])} in the window; the description asks for ${show(value)}. Your choice is kept.`);
      return;
    }
    changed.push(`${what}: ${show(next[key])} → ${show(value)}`);
    next[key] = value;
  };
  const p = it.pack;
  const off = (n: number | undefined, word: string) => n !== undefined && [...dropped].some((d) => d.startsWith('pack:') && d.includes(word));
  if (p.horde !== undefined && !off(p.horde, 'horde')) put('horde', Math.min(PACK_MAX_EACH, p.horde), 'Horde maps');
  if (p.deathmatch !== undefined && !off(p.deathmatch, 'deathmatch')) put('deathmatch', Math.min(PACK_MAX_EACH, p.deathmatch), 'Deathmatch maps');
  if (p.team !== undefined && !off(p.team, 'team')) put('team', Math.min(PACK_MAX_EACH, p.team), 'Team maps');
  if (p.hordeWaves !== undefined) put('hordeWaves', p.hordeWaves, 'Horde waves', (v) => (v ? String(v) : 'endless'));
  if (p.music !== undefined && !dropped.has('pack:music')) put('music', p.music, 'Music', (v) => (v ? 'on' : 'off'));
  if (p.title && !dropped.has('title')) put('title', p.title.slice(0, 80), 'Game title', (v) => `"${v}"`);
  const yes = (v: boolean) => (v ? 'yes' : 'no');
  if (p.coop && !dropped.has('pack:coop') && !next.campaign.coop) {
    if (touched.has('campaign.coop')) kept.push('Co-op: you turned it off in the window; the description asks for it. Your choice is kept.');
    else {
      changed.push(`Co-op: ${yes(false)} → ${yes(true)}`);
      next.campaign.coop = true;
    }
  }
  if (p.noCampaign && next.campaign.enabled) {
    if (touched.has('campaign.enabled')) kept.push('Campaign: you turned it on in the window; the description asks for none. Your choice is kept.');
    else {
      changed.push('Campaign: yes → no');
      next.campaign.enabled = false;
    }
  }
  return { options: normalizePackOptions(next), changed, kept, extra: a.extra };
}
