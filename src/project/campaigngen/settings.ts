/** The campaign generator's settings: defaults, and reading them back safely (light: no generator code, for normalize.ts). */
import type { CampaignSettings } from './types';
import { normalizeBrief } from '../request/types';
import { isDuration } from '../powers';

export const GEN_VERSION = 1;

export const DEFAULT_SETTINGS: CampaignSettings = {
  length: 5,
  genre: 'zombie',
  genre2: null,
  horrorKind: 'auto',
  outbreakStart: 'auto',
  preset: null,
  seed: 'CAMPAIGN',
  story: 0.6,
  combat: 0.6,
  exploration: 0.5,
  documents: 0.5,
  horror: 0.5,
  mapSize: 'small',
  difficulty: 'medium',
};

const unit = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

/** Settings read back from anywhere (a file, the window): every field present and in range. */
export function normalizeSettings(raw: unknown): CampaignSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CampaignSettings>;
  const d = DEFAULT_SETTINGS;
  const pickOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
  const genres = [
    'zombie',
    'horror',
    'military',
    'scifi',
    'fantasy',
    'ancient',
    'prehistoric',
    'industrial',
    'postapoc',
    'urban',
    'western',
    'hell',
    'wilderness',
    'random',
  ] as const;
  return {
    length: Math.max(1, Math.min(100, Math.round(Number(r.length) || d.length))),
    genre: pickOf(r.genre, genres, d.genre),
    genre2: r.genre2 === null || r.genre2 === undefined ? null : pickOf(r.genre2, genres, 'random'),
    horrorKind: typeof r.horrorKind === 'string' ? (r.horrorKind as CampaignSettings['horrorKind']) : 'auto',
    outbreakStart: pickOf(r.outbreakStart, ['auto', 'first-hours', 'spreading', 'collapse', 'years-after'] as const, 'auto'),
    preset: typeof r.preset === 'string' ? r.preset.slice(0, 40) : null,
    seed: typeof r.seed === 'string' && r.seed.trim() ? r.seed.trim().slice(0, 40) : d.seed,
    story: unit(r.story, d.story),
    combat: unit(r.combat, d.combat),
    exploration: unit(r.exploration, d.exploration),
    documents: unit(r.documents, d.documents),
    horror: unit(r.horror, d.horror),
    mapSize: pickOf(r.mapSize, ['small', 'medium', 'large'] as const, d.mapSize),
    difficulty: pickOf(r.difficulty, ['easy', 'medium', 'hard', 'insane'] as const, d.difficulty),
    ...(r.checkpoints === 'off' || r.checkpoints === 'few' || r.checkpoints === 'many' ? { checkpoints: r.checkpoints } : {}),
    // DENS: the enemy density (only when not normal).
    ...(r.enemyDensity === 'sparse' || r.enemyDensity === 'increased' || r.enemyDensity === 'heavy' ? { enemyDensity: r.enemyDensity } : {}),
    // PWR: power-ups on every map and how long each lasts (only when on).
    ...(isDuration(r.powerups) ? { powerups: r.powerups } : {}),
    // VOICE: the narrator (only when there is one).
    ...(r.narrator === 'female' || r.narrator === 'male' || r.narrator === 'auto' ? { narrator: r.narrator } : {}),
    // GAMEPLAY: a gameplay-only campaign (only when it is one, so older plans read back unchanged).
    ...(r.gameplayOnly === true ? { gameplayOnly: true } : {}),
    // DESC: the description's brief (only when there is one, so older plans read back unchanged).
    ...(() => {
      const brief = normalizeBrief(r.brief);
      return brief ? { brief } : {};
    })(),
  };
}
