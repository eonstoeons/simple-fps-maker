/**
 * Saving the campaign generator's records in a project (Project.campaignPlans): read back from a file, every record is
 * checked for the parts the generator needs (settings, world, story plan, outline) and dropped when they are missing
 * or broken; everything else (STORY's craft notes included) is kept exactly as saved.
 */
import { GEN_VERSION, normalizeSettings } from './settings';
import type { Bible, CampaignPlanRecord, Finding } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const MAX_RECORDS = 20;

function normalizeBible(raw: unknown): Bible | null {
  if (!isObj(raw) || !isObj(raw.world) || !isObj(raw.plan) || !Array.isArray(raw.outline)) return null;
  const plan = raw.plan as Record<string, unknown>;
  const world = raw.world as Record<string, unknown>;
  if (!Array.isArray(plan.beats) || !Array.isArray(plan.chapters) || !Array.isArray(plan.characters) || !Array.isArray(plan.facts)) return null;
  if (!Array.isArray(world.places) || !world.places.length || !isObj(world.threat) || !isObj(world.calendar)) return null;
  const outline = raw.outline as unknown[];
  if (!outline.length || outline.length > 100 || outline.length !== plan.beats.length) return null;
  const places = new Set((world.places as unknown[]).map((p) => (isObj(p) ? p.id : '')));
  for (const [k, m] of outline.entries())
    if (!isObj(m) || m.index !== k || typeof m.id !== 'string' || typeof m.start !== 'number' || !places.has(m.place)) return null;
  // A JSON copy: generated data, kept as saved (STORY's plan.craft included).
  const copy = JSON.parse(JSON.stringify({ world, plan, outline })) as Pick<Bible, 'world' | 'plan' | 'outline'>;
  const settings = normalizeSettings(raw.settings);
  settings.length = copy.outline.length;
  const locks = Array.isArray(raw.locks) ? raw.locks.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];
  return { settings, world: copy.world, plan: copy.plan, outline: copy.outline, locks, version: typeof raw.version === 'number' ? raw.version : GEN_VERSION };
}

/** Campaign records read back from a file; undefined when there are none (as in older projects). */
export function normalizeCampaignPlans(raw: unknown): CampaignPlanRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CampaignPlanRecord[] = [];
  const ids = new Set<string>();
  for (const r of raw) {
    if (!isObj(r)) continue;
    const id = str(r.id, 80);
    if (!id || ids.has(id)) continue;
    const bible = normalizeBible(r.bible);
    if (!bible) continue;
    const built = Array.isArray(r.built)
      ? r.built
          .filter((x): x is { missionId: string; levelId: string } => isObj(x) && typeof x.missionId === 'string' && typeof x.levelId === 'string')
          .map((x) => ({ missionId: x.missionId, levelId: x.levelId }))
      : [];
    const findings = Array.isArray(r.findings) ? (JSON.parse(JSON.stringify(r.findings.filter(isObj).slice(0, 400))) as Finding[]) : [];
    out.push({
      id,
      bible,
      built,
      episodes: Array.isArray(r.episodes) ? r.episodes.map((x) => str(x, 80)) : [],
      campaignId: str(r.campaignId, 80),
      findings,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
    });
    ids.add(id);
    if (out.length >= MAX_RECORDS) break;
  }
  return out.length ? out : undefined;
}

/** After the rest of the project is read: forget maps, episodes and campaigns that are gone. */
export function dropMissingCampaignRefs(
  records: CampaignPlanRecord[],
  levels: ReadonlySet<string>,
  episodes: ReadonlySet<string>,
  campaigns: ReadonlySet<string>,
): void {
  for (const r of records) {
    r.built = r.built.filter((x) => levels.has(x.levelId));
    r.episodes = r.episodes.map((e) => (episodes.has(e) ? e : ''));
    if (!campaigns.has(r.campaignId)) r.campaignId = '';
  }
}
