/**
 * Provenance (owner spec §13): where imported pictures, sounds and music came from, and what the generator made.
 *
 * - An imported file can carry its source, creator and license (Library: right-click, "Source and license…"). They
 *   are kept through save, packages and export, and listed in the exported game's credits (title screen, Options).
 * - Generated content says so: "made by the Simple FPS Maker - Retro generator from seed X" (campaigns remembered in the
 *   originality memory, Pure Boomer Shooter maps).
 * Nothing here judges a license: it only keeps what the creator wrote and shows it.
 */
import type { AssetMeta, Project } from '../types';

/** Where an imported file came from. Each part is optional plain text. */
export interface AssetCredit {
  /** Where it was found: a website, a pack, a book… */
  source?: string;
  /** Who made it. */
  creator?: string;
  /** Its license or terms of use ("CC BY 4.0", "bought, for my games only", "public domain"…). */
  license?: string;
}

export const CREDIT_PARTS = ['source', 'creator', 'license'] as const;
export const CREDIT_MAX = 200;

/** Read saved credit parts: trimmed text, empty parts left out; nothing given at all is none. */
export function normalizeCredit(raw: unknown): AssetCredit | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: AssetCredit = {};
  for (const k of CREDIT_PARTS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().replace(/\s+/g, ' ').slice(0, CREDIT_MAX);
  }
  return Object.keys(out).length ? out : null;
}

/** One line: "by Ana Ruiz · CC BY 4.0 · from opengameart.example". */
export function creditText(c: AssetCredit): string {
  return [c.creator && `by ${c.creator}`, c.license, c.source && `from ${c.source}`].filter(Boolean).join(' · ');
}

export interface CreditLine {
  /** What it is: 'Picture "Brick wall"', 'Campaign "The Long Thaw"'. */
  what: string;
  text: string;
}

const KIND_WORD: Record<AssetMeta['kind'], string> = { texture: 'Picture', sky: 'Sky picture', sprite: 'Picture', sound: 'Sound', music: 'Music' };

/** The credits a game shows: imported files with a source, creator or license, then what the generator made. */
export function gameCredits(project: Pick<Project, 'assets' | 'levels' | 'campaigns' | 'originality'>): CreditLine[] {
  const out: CreditLine[] = [];
  for (const a of project.assets) if (a.credit) out.push({ what: `${KIND_WORD[a.kind] ?? 'File'} "${a.name}"`, text: creditText(a.credit) });
  const campaigns = new Map(project.campaigns.map((c) => [c.id, c.name]));
  for (const e of project.originality?.campaigns ?? [])
    if (e.campaignId && campaigns.has(e.campaignId))
      out.push({ what: `Campaign "${campaigns.get(e.campaignId)}"`, text: `story and maps made by the Simple FPS Maker - Retro generator from seed "${e.seed}"` });
  for (const l of project.levels) {
    const seed = l.generated?.settings?.seed;
    if (seed) out.push({ what: `Map "${l.name}"`, text: `made by the Simple FPS Maker - Retro generator from seed "${seed}"` });
  }
  return out;
}
