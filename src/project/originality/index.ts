/**
 * The originality check (owner spec "Originality & IP protection"): one layer every generator calls before it
 * accepts what it made. Offline and procedural like the generators themselves: hashed lists, no network, no AI.
 *
 * - checkName / originalName: a name generator asks before it keeps a name, and picks again on a finding.
 * - checkText: dialogue, documents, briefings.
 * - checkMission: one written mission (intro, objective, documents, scenes, ending).
 * - checkCampaign: a whole campaign: every name and text in its world and plan, its story shape against very
 *   famous stories, and the project's originality memory (earlier campaigns).
 * - redesign: make, check, and make again with a different seed stream, at most a few times; when it still is not
 *   clear, the result says so plainly and asks a person to look ("review"), instead of pretending.
 */
import { capped, checkName, checkShape, checkStrings, resultOf, type OriginalityFinding, type OriginalityResult } from './check';
import { campaignShape, compareWithMemory, fingerprint, remember, type CampaignLike, type OriginalityMemory, type OriginalityMemoryEntry } from './memory';

export * from './check';
export * from './memory';
export { shapeOf, type StoryShape } from './structure';

/** How many versions a redesign loop makes at most before asking a person to look. */
export const MAX_REDESIGNS = 6;
/** How many names a name generator tries at most. */
export const MAX_NAME_TRIES = 24;

/** The seed for redesign attempt n: the same seed for the first, a different stream after that. */
export const seedFor = (seed: string, attempt: number): string => (attempt > 0 ? `${seed}~orig${attempt}` : seed);

/**
 * Pick a name that passes the check: `make(attempt)` is asked again (with the attempt number, for a different pick)
 * until one passes, at most MAX_NAME_TRIES times. `ok` is false when none did (the last one is returned).
 */
export function originalName(make: (attempt: number) => string, max = MAX_NAME_TRIES): { name: string; ok: boolean; attempts: number } {
  let name = '';
  for (let a = 0; a < max; a++) {
    name = make(a);
    if (!checkName(name).length) return { name, ok: true, attempts: a + 1 };
  }
  return { name, ok: false, attempts: max };
}

/** Check one written mission: every name and line in it. */
export function checkMission(story: unknown, mission?: number): OriginalityResult {
  return resultOf(capped(checkStrings(story, { mission })));
}

export interface CampaignCheckOptions {
  /** The project's originality memory (earlier campaigns). */
  memory?: OriginalityMemory | null;
  /** The campaign's own id (its earlier entry in the memory is not compared with it). */
  id?: string;
  /** The written missions, if written already (each checked too). */
  missions?: unknown[];
}

/**
 * Check a whole campaign (a campaign bible: settings, world, plan): its names and text, its story shape and the
 * memory of earlier campaigns. Returns the findings and the memory entry to remember once it is accepted.
 */
export function checkCampaign(c: CampaignLike, options: CampaignCheckOptions = {}): OriginalityResult & { entry: OriginalityMemoryEntry } {
  const findings: OriginalityFinding[] = [];
  findings.push(...checkStrings({ world: c.world, plan: c.plan }));
  options.missions?.forEach((m, i) => findings.push(...checkStrings(m, { mission: i })));
  findings.push(...checkShape(campaignShape(c)));
  const entry = fingerprint(c, options.id ?? '', 0);
  findings.push(...compareWithMemory(entry, options.memory));
  return { ...resultOf(capped(findings)), entry };
}

export interface Redesigned<T> {
  value: T;
  result: OriginalityResult;
  /** Versions made. */
  attempts: number;
  /** Still not clear after the most attempts: a person should look (the result has a "review" finding saying so). */
  review: boolean;
}

const weight = (r: OriginalityResult) => r.findings.reduce((n, f) => n + (f.severity === 'high' ? 100 : f.severity === 'medium' ? 10 : 0), 0);

/**
 * The bounded redesign loop: make a version (`make(attempt)`, which should use seedFor(seed, attempt)), check it,
 * keep it when clear; otherwise make another, at most `max` versions. When none is clear, the least troubled one is
 * returned with a plain "please look at this yourself" finding, and `review` true. Never loops forever, and never
 * calls a troubled version clear.
 */
export function redesign<T>(make: (attempt: number) => T, check: (value: T) => OriginalityResult, max = MAX_REDESIGNS): Redesigned<T> {
  let best: { value: T; result: OriginalityResult } | null = null;
  for (let a = 0; a < Math.max(1, max); a++) {
    const value = make(a);
    const result = check(value);
    if (result.ok) return { value, result, attempts: a + 1, review: false };
    if (!best || weight(result) < weight(best.result)) best = { value, result };
  }
  const b = best!;
  return {
    value: b.value,
    attempts: Math.max(1, max),
    review: true,
    result: {
      ok: false,
      findings: [
        ...b.result.findings,
        {
          area: 'review',
          severity: 'medium',
          why: `We made ${Math.max(1, max)} different versions and each one still had something too close to another work or to an earlier campaign. This is the closest to clear.`,
          suggestion: 'Please read the parts listed above yourself and change them by hand, or try a different seed.',
        },
      ],
    },
  };
}

/**
 * For the campaign generator: plan a campaign through the check. `plan(seed)` makes one (planCampaign with that
 * seed); when the check finds something, it plans again with a different seed stream (seedFor), at most
 * MAX_REDESIGNS times, then hands back the closest with `review` set. `bibleOf` picks the bible out of what plan returns.
 */
export function planWithCheck<T>(
  plan: (seed: string) => T,
  bibleOf: (made: T) => CampaignLike,
  seed: string,
  options: { memory?: OriginalityMemory | null; id?: string } = {},
): Redesigned<T> {
  return redesign(
    (a) => plan(seedFor(seed, a)),
    (made) => checkCampaign(bibleOf(made), options),
  );
}

/**
 * The project with a kept campaign remembered in its originality memory (call it when the campaign is built or
 * kept): `id` the campaign plan's id, `campaignId` the built campaign's id (for the game's credits), `at` a time.
 */
export function rememberCampaign<P extends { originality?: OriginalityMemory }>(project: P, c: CampaignLike, id: string, campaignId = '', at = 0): P {
  const entry: OriginalityMemoryEntry = { ...fingerprint(c, id, at), ...(campaignId ? { campaignId } : {}) };
  return { ...project, originality: remember(project.originality, entry) };
}

/** One plain sentence for a result ("Originality check: nothing to look at." / "…: 3 things to look at."). */
export function summaryOf(result: OriginalityResult): string {
  const serious = result.findings.filter((f) => f.severity !== 'low').length;
  const notes = result.findings.length - serious;
  if (!serious && !notes) return 'Originality check: nothing found that is too close to the works on its list or to your earlier campaigns.';
  if (!serious) return `Originality check: nothing too close; ${notes} note${notes === 1 ? '' : 's'} to read.`;
  return `Originality check: ${serious} thing${serious === 1 ? '' : 's'} to look at.`;
}
