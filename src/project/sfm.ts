/**
 * The native project file (.sfm): an editable project, not a game. Written with a check after it, and read with a
 * full report, so a backup is never trusted before it has been read back.
 *
 * - writeSfm(project, files): builds the .sfm (package.ts), reads it back and checks it (validateSfm). Throws
 *   SfmError when the check fails, so a caller never gets a file that would not open again.
 * - validateSfm(bytes, expected?): is this a complete, readable .sfm? With `expected`, is it exactly that project
 *   and those files?
 * - readSfm(bytes): read for importing, with repairs, migrations, missing assets and parts left out reported.
 * - checkProjectText(text): the same project check on project JSON text alone (no ZIP), for version history.
 *
 * Pure: no DOM, no store. Used by the Export window, sfm.exportFormats, and Project Recovery's backups.
 */
import { ProjectError, serializeProject } from './normalize';
import {
  PACKAGE_KIND,
  buildPackageText,
  packageFileName,
  projectContents,
  readPackage,
  readProjectObject,
  unknownProjectParts,
  type ImportedPackage,
  type PackageManifest,
  type SfmContents,
} from './package';
import { hasStoredFile } from './music';
import type { Project } from './types';
import { ZipError, crc32, readZip } from './zip';

export { SFM_FORMAT_VERSION, projectContents, type SfmContents } from './package';

/** A .sfm that failed its check; `problems` says why, in plain words. */
export class SfmError extends Error {
  constructor(
    message: string,
    readonly problems: string[],
  ) {
    super(message);
    this.name = 'SfmError';
  }
}

/** The result of checking a .sfm. `ok`: it opens again as the project it says it is. */
export interface SfmCheck {
  ok: boolean;
  /** What makes it unusable or incomplete (ok is false when there are any). */
  problems: string[];
  /** What is worth knowing but does not stop it opening (an asset already missing in the project, repairs). */
  warnings: string[];
  /** What the project in it holds (null when it could not be read). */
  contents: SfmContents | null;
  /** The package format (1: an older backup without a format number), null when not readable. */
  formatVersion: number | null;
  projectName: string | null;
  bytes: number;
}

/** The result of checking project JSON text. `ok`: it loads as a project. */
export interface ProjectTextCheck {
  ok: boolean;
  project?: Project;
  /** Fixes made while loading (a clean project has none). */
  repairs: string[];
  /** Top-level parts this version does not know (also named in repairs). */
  unknownParts: string[];
  /** Notes on bringing an older project up to date (not problems). */
  migrations: string[];
  contents?: SfmContents;
  /** Why it does not load (when ok is false). */
  problem?: string;
}

/** Check project JSON text (what serializeProject makes): does it load, and what does loading it change? */
export function checkProjectText(text: string): ProjectTextCheck {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, repairs: [], unknownParts: [], migrations: [], problem: 'The project data is damaged: it is not readable project text.' };
  }
  try {
    const r = readProjectObject(raw);
    return {
      ok: true,
      project: r.project,
      repairs: r.repairs,
      unknownParts: unknownProjectParts(raw, r.project),
      migrations: r.migrations,
      contents: projectContents(r.project),
    };
  } catch (e) {
    const problem = e instanceof ProjectError ? e.message : `The project data could not be read: ${(e as Error).message}`;
    return { ok: false, repairs: [], unknownParts: [], migrations: [], problem };
  }
}

const CONTENT_NAMES: Record<keyof SfmContents, string> = {
  maps: 'maps',
  floors: 'floors',
  objects: 'objects',
  checkpoints: 'checkpoints',
  episodes: 'episodes',
  campaigns: 'campaigns',
  sequences: 'story sequences',
  documents: 'documents',
  dialogues: 'dialogues',
  speakers: 'speakers',
  assets: 'own pictures and sounds',
  assetFiles: 'own picture and sound files',
  packs: 'game packs',
  campaignPlans: 'campaign generator records',
  generationHistory: 'generation history entries',
  checkpointRespawn: 'checkpoint setting',
  modes: 'game modes',
};

/** Where two content counts differ, in words ([] when they agree). */
export function contentDifferences(want: SfmContents, got: SfmContents): string[] {
  const out: string[] = [];
  for (const k of Object.keys(CONTENT_NAMES) as (keyof SfmContents)[]) {
    const a = JSON.stringify(want[k]);
    const b = JSON.stringify(got[k]);
    if (a !== b) out.push(`${CONTENT_NAMES[k]}: expected ${a.replace(/"/g, '')}, found ${b.replace(/"/g, '')}`);
  }
  return out;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && crc32(a) === crc32(b);

/**
 * Check a .sfm: a readable package (every entry's checksum), a manifest, a project that loads, every asset file it
 * lists present and intact, every own picture and sound the project uses present, and its counts as the manifest says.
 * `expected`: also the exact project text and files it should hold (a just-written file is compared with its source).
 */
export async function validateSfm(bytes: Uint8Array, expected?: { text?: string; files?: Map<string, Uint8Array> }): Promise<SfmCheck> {
  const problems: string[] = [];
  const warnings: string[] = [];
  const out = (contents: SfmContents | null, formatVersion: number | null, projectName: string | null): SfmCheck => ({
    ok: problems.length === 0,
    problems,
    warnings,
    contents,
    formatVersion,
    projectName,
    bytes: bytes?.length ?? 0,
  });
  if (!bytes || bytes.length === 0) {
    problems.push('The file is empty.');
    return out(null, null, null);
  }
  let zip: Map<string, Uint8Array>;
  try {
    zip = await readZip(bytes);
  } catch (e) {
    problems.push(e instanceof ZipError ? `The file is damaged: ${e.message}` : `The file could not be read: ${(e as Error).message}`);
    return out(null, null, null);
  }
  let manifest: PackageManifest | null = null;
  const mBytes = zip.get('manifest.json');
  if (!mBytes) warnings.push('It has no manifest (an older or hand-made package); the project inside is still checked.');
  else
    try {
      const m = JSON.parse(new TextDecoder().decode(mBytes)) as PackageManifest;
      if (m?.kind !== PACKAGE_KIND) problems.push('Its manifest is not a Simple FPS Maker - Retro manifest.');
      else manifest = m;
    } catch {
      problems.push('Its manifest is damaged.');
    }
  const formatVersion = manifest ? (manifest.formatVersion ?? 1) : null;
  const pBytes = zip.get('project.json');
  if (!pBytes) {
    problems.push('This file has no Simple FPS Maker - Retro project inside.');
    return out(null, formatVersion, manifest?.projectName ?? null);
  }
  const text = new TextDecoder().decode(pBytes);
  if (expected?.text !== undefined && text !== expected.text) problems.push('The project data in the file is not the same as the project it was made from.');
  const check = checkProjectText(text);
  if (!check.ok || !check.project) {
    problems.push(check.problem ?? 'The project inside could not be read.');
    return out(null, formatVersion, manifest?.projectName ?? null);
  }
  const project = check.project;
  for (const r of check.repairs) warnings.push(`Opening it will fix something: ${r}`);
  const contents = check.contents ?? projectContents(project);
  if (manifest?.contents) {
    // Generator records are worth a word; anything a player or the creator works on missing is a problem.
    const diff = contentDifferences(manifest.contents, contents);
    const records = /^(game packs|campaign generator records|generation history entries):/;
    const vital = diff.filter((d) => !records.test(d));
    if (vital.length) problems.push(`What the project holds does not match its manifest (${vital.join('; ')}).`);
    if (vital.length < diff.length) warnings.push(`Some generator records will not open again (${diff.filter((d) => records.test(d)).join('; ')}).`);
  }
  if (manifest && manifest.projectName !== project.name) problems.push('The manifest names a different project.');
  // Every asset file the manifest lists, present and intact.
  for (const f of manifest?.files ?? []) {
    const data = zip.get(`assets/${f.file}`);
    if (!data) problems.push(`The file for "${f.name}" is missing from the package.`);
    else if (data.length !== f.bytes || crc32(data) !== f.crc32) problems.push(`The file for "${f.name}" is damaged.`);
  }
  // Every own picture or sound with a file, present (or known to have been missing in the project already).
  const knownMissing = new Set(manifest?.missingFiles ?? []);
  const keys = new Set<string>();
  for (const a of project.assets) {
    if (!hasStoredFile(a)) continue;
    const key = a.file ?? a.id;
    keys.add(`assets/${key}`);
    const data = zip.get(`assets/${key}`);
    if (!data) {
      if (knownMissing.has(a.name)) warnings.push(`"${a.name}" had no file in the project when this was made, so it opens without it.`);
      else problems.push(`The file for "${a.name}" is missing from the package.`);
      continue;
    }
    const want = expected?.files?.get(key);
    if (expected?.files && want && !sameBytes(want, data)) problems.push(`The file for "${a.name}" is not the same as in the project.`);
  }
  for (const name of zip.keys())
    if (name !== 'manifest.json' && name !== 'project.json' && !keys.has(name)) warnings.push(`It holds a file the project does not use: "${name}".`);
  return out(contents, formatVersion, project.name);
}

export interface SfmWritten {
  bytes: Uint8Array;
  /** A safe file name, e.g. "My Game.sfm". */
  name: string;
  check: SfmCheck;
}

/**
 * Make a .sfm of the project with its own pictures and sounds, then read it back and check it against what it was made
 * from. Throws SfmError if the check fails (nothing half-made is ever handed out). `text`: serializeProject(project)
 * when the caller already has it.
 */
export async function writeSfm(project: Project, files: Map<string, Uint8Array>, opts: { text?: string; name?: string } = {}): Promise<SfmWritten> {
  const text = opts.text ?? serializeProject(project);
  const bytes = await buildPackageText(project, text, files);
  const check = await validateSfm(bytes, { text, files });
  if (!check.ok) throw new SfmError(`The project file did not pass its check: ${check.problems.join(' ')}`, check.problems);
  return { bytes, name: packageFileName(opts.name ?? project.name), check };
}

export interface SfmRead extends ImportedPackage {
  check: SfmCheck;
}

/**
 * Read a .sfm (or a bare project.json) for importing: the project, its files, and a report. Throws ProjectError with a
 * plain message when it cannot be opened at all; a file that opens with fixes reports them in `repairs`.
 */
export async function readSfm(bytes: Uint8Array): Promise<SfmRead> {
  const isZip = bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const check = isZip ? await validateSfm(bytes) : emptyCheck(bytes.length);
  const pkg = await readPackage(bytes);
  if (!isZip) Object.assign(check, { ok: true, contents: projectContents(pkg.project), projectName: pkg.project.name });
  return { ...pkg, check };
}

const emptyCheck = (bytes: number): SfmCheck => ({ ok: false, problems: [], warnings: [], contents: null, formatVersion: null, projectName: null, bytes });
