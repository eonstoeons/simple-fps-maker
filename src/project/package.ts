/**
 * Portable project packages (".sfm" files, which are ZIP archives):
 *
 *   manifest.json        what made the package and when; from format 2 also what it holds (counts) and every
 *                        asset file it carries (name, size, CRC-32), so a reader can tell what is missing
 *   project.json         the Project (levels, settings, story, campaigns, generator records, asset metadata)
 *   assets/<fileKey>     every imported or drawn file, byte for byte
 *
 * Built-in textures are referenced by id and ship with the app, so they are
 * not copied into packages. Writing with a check after it, and reading with a full report: src/project/sfm.ts.
 */
import { ProjectError, normalizeProject, serializeProject, type NormalizeResult } from './normalize';
import { PROJECT_VERSION, type Project } from './types';
import { ZipError, crc32, createZip, readZip, type ZipEntry } from './zip';
import { hasStoredFile } from './music';

export const PACKAGE_EXTENSION = '.sfm';
export const PACKAGE_KIND = 'simple-fps-maker/package';
export const APP_VERSION = '1.0.0';
/** The version as people see it (top left, the home screen, About). The owner, 2026-12-10, the V1.0 release: "V1.0" (was "Alpha Prototype v1.0"). */
export const APP_VERSION_LABEL = 'V1.0';

/**
 * The .sfm container's own format. 1: the manifest had only kind, appVersion, exportedAt and projectName (0.9.0 and
 * before; still read). 2: it also lists what the project holds and every asset file in the package.
 */
export const SFM_FORMAT_VERSION = 2;

/** What a project holds, counted (the manifest's `contents`, and what an import or a check reports). */
export interface SfmContents {
  maps: number;
  floors: number;
  objects: number;
  checkpoints: number;
  episodes: number;
  campaigns: number;
  sequences: number;
  documents: number;
  dialogues: number;
  speakers: number;
  /** Own pictures, sounds and music (made-in-app music has no file). */
  assets: number;
  /** Of those, how many have a stored file. */
  assetFiles: number;
  packs: number;
  campaignPlans: number;
  generationHistory: number;
  /** Normal Checkpoints or Persistent World Respawn (GameSettings.checkpointRespawn). */
  checkpointRespawn: 'normal' | 'persistent';
  /** The map types used by at least one map (campaign, coop, deathmatch, team, horde). */
  modes: string[];
}

/** One asset file in a package (format 2 manifests). */
export interface SfmFileEntry {
  /** Its name in the package: assets/<file>. */
  file: string;
  asset: string;
  name: string;
  bytes: number;
  crc32: number;
}

export interface PackageManifest {
  kind: typeof PACKAGE_KIND;
  appVersion: string;
  exportedAt: string;
  projectName: string;
  /** Absent in format 1 packages. */
  formatVersion?: number;
  projectVersion?: number;
  projectId?: string;
  contents?: SfmContents;
  files?: SfmFileEntry[];
  /** Assets whose file was not in the project when the package was made (by name). */
  missingFiles?: string[];
}

export interface ImportedPackage extends NormalizeResult {
  /** Imported asset files keyed by their stored file key (AssetMeta.file, or the asset id). */
  files: Map<string, Uint8Array>;
  /** The package's manifest, when it had a readable one. */
  manifest?: PackageManifest;
  /** Changes made to bring an older project up to date (not problems; for reports). */
  migrations?: string[];
  /** Names of the own pictures and sounds whose files were missing (also in repairs). */
  missing?: string[];
}

/** Counts of what a project holds. */
export function projectContents(project: Project): SfmContents {
  let floors = 0;
  let objects = 0;
  let checkpoints = 0;
  const modes = new Set<string>();
  for (const l of project.levels) {
    floors += l.floors.length;
    for (const f of l.floors) {
      objects += f.things.length;
      for (const t of f.things) if (t.type === 'checkpoint') checkpoints++;
    }
    for (const [m, on] of Object.entries(l.modes ?? {})) if (on === true) modes.add(m);
  }
  return {
    maps: project.levels.length,
    floors,
    objects,
    checkpoints,
    episodes: project.episodes.length,
    campaigns: project.campaigns.length,
    sequences: project.story.sequences.length,
    documents: project.story.documents.length,
    dialogues: project.story.dialogues.length,
    speakers: project.story.speakers.length,
    assets: project.assets.length,
    assetFiles: project.assets.filter(hasStoredFile).length,
    packs: project.packs?.length ?? 0,
    campaignPlans: project.campaignPlans?.length ?? 0,
    generationHistory: project.generationHistory?.length ?? 0,
    checkpointRespawn: project.settings.checkpointRespawn === 'persistent' ? 'persistent' : 'normal',
    modes: [...modes].sort(),
  };
}

export async function buildPackage(project: Project, files: Map<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  return buildPackageText(project, serializeProject(project), files);
}

/** buildPackage with the project's text already made (serializeProject(project)), so it is not made twice. */
export async function buildPackageText(project: Project, text: string, files: Map<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const assetEntries: ZipEntry[] = [];
  const listed: SfmFileEntry[] = [];
  const missingFiles: string[] = [];
  const seen = new Set<string>();
  for (const a of project.assets) {
    const key = a.file ?? a.id;
    const data = files.get(key);
    if (data) {
      if (seen.has(key)) continue;
      seen.add(key);
      assetEntries.push({ name: `assets/${key}`, data });
      listed.push({ file: key, asset: a.id, name: a.name, bytes: data.length, crc32: crc32(data) });
    } else if (hasStoredFile(a)) missingFiles.push(a.name);
  }
  const manifest: PackageManifest = {
    kind: PACKAGE_KIND,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    projectName: project.name,
    formatVersion: SFM_FORMAT_VERSION,
    projectVersion: project.version,
    projectId: project.id,
    contents: projectContents(project),
    files: listed,
    ...(missingFiles.length ? { missingFiles } : {}),
  };
  const entries: ZipEntry[] = [
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) },
    { name: 'project.json', data: enc.encode(text) },
    ...assetEntries,
  ];
  return createZip(entries);
}

/** The top-level parts of a project file this version reads (a newer version's extra parts are reported, never dropped silently). */
const KNOWN_PARTS = new Set([
  'format',
  'version',
  'id',
  'name',
  'createdAt',
  'updatedAt',
  'settings',
  'levels',
  'assets',
  'story',
  'episodes',
  'campaigns',
  'generationHistory',
  'originality',
  'campaignPlans',
  'packs',
]);

/** Top-level parts of a raw project this version does not know (so they would be left out). */
export function unknownProjectParts(raw: unknown, read: Project): string[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [];
  return Object.keys(raw).filter((k) => !KNOWN_PARTS.has(k) && !(k in read));
}

/** normalizeProject plus the notes a reader reports: parts left out (repairs) and what was brought up to date (migrations). */
export function readProjectObject(raw: unknown): NormalizeResult & { migrations: string[] } {
  const result = normalizeProject(raw);
  const unknown = unknownProjectParts(raw, result.project);
  if (unknown.length)
    result.repairs.push(
      `This file has ${unknown.length === 1 ? 'a part' : 'parts'} this version of Simple FPS Maker - Retro does not know (${unknown.map((k) => `"${k}"`).join(', ')}), probably from a newer version. ${unknown.length === 1 ? 'It was' : 'They were'} left out; keep the file to open it in a newer version.`,
    );
  const migrations: string[] = [];
  const v = typeof raw === 'object' && raw !== null && typeof (raw as Record<string, unknown>).version === 'number' ? (raw as { version: number }).version : null;
  if (v !== null && v < PROJECT_VERSION) migrations.push(`Saved in project format ${v}; brought up to format ${PROJECT_VERSION}.`);
  if (v === null) migrations.push(`Saved without a format number (an early project); read as format ${PROJECT_VERSION}.`);
  return { ...result, migrations };
}

const isManifest = (v: unknown): v is PackageManifest =>
  typeof v === 'object' && v !== null && (v as Record<string, unknown>).kind === PACKAGE_KIND && typeof (v as Record<string, unknown>).appVersion === 'string';

/**
 * Read a package. Accepts .sfm/.zip packages and also a bare project.json.
 * Missing asset files are reported as repairs; the project still opens.
 */
export async function readPackage(bytes: Uint8Array): Promise<ImportedPackage> {
  const looksLikeJson = bytes.length > 0 && (bytes[0] === 0x7b || (bytes[0] === 0xef && bytes[3] === 0x7b));
  if (looksLikeJson) {
    const text = new TextDecoder().decode(bytes).replace(/^﻿/, '');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ProjectError('The project file is damaged: it is not a valid Simple FPS Maker - Retro project file.');
    }
    return { ...readProjectObject(raw), files: new Map(), missing: [] };
  }

  let zip: Map<string, Uint8Array>;
  try {
    zip = await readZip(bytes);
  } catch (e) {
    if (e instanceof ZipError) throw new ProjectError(`This is not a project package we can read: ${e.message}`);
    throw e;
  }
  // Allow packages that were re-zipped inside a folder.
  const projectKey = [...zip.keys()].find((k) => k === 'project.json' || k.endsWith('/project.json'));
  if (!projectKey) throw new ProjectError('This file has no Simple FPS Maker - Retro project inside.');
  const prefix = projectKey.slice(0, -'project.json'.length);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(zip.get(projectKey)!));
  } catch {
    throw new ProjectError('The project inside this file is damaged: it is not a valid Simple FPS Maker - Retro project.');
  }
  const result = readProjectObject(raw);
  let manifest: PackageManifest | undefined;
  const manifestBytes = zip.get(`${prefix}manifest.json`);
  if (manifestBytes)
    try {
      const m: unknown = JSON.parse(new TextDecoder().decode(manifestBytes));
      if (isManifest(m)) manifest = m;
    } catch {
      // A damaged manifest only loses the package's notes; the project itself is read from project.json.
    }
  if (manifest?.formatVersion !== undefined && manifest.formatVersion > SFM_FORMAT_VERSION)
    result.migrations.push(`The package was made by a newer version (package format ${manifest.formatVersion}); read as format ${SFM_FORMAT_VERSION}.`);
  if (manifest && manifest.formatVersion === undefined) result.migrations.push('An older backup file (package format 1); read as it is.');
  const files = new Map<string, Uint8Array>();
  const missing: string[] = [];
  const keep = [];
  for (const a of result.project.assets) {
    if (!hasStoredFile(a)) {
      keep.push(a); // a tune made in the app: its recipe is in the project
      continue;
    }
    const key = a.file ?? a.id;
    const data = zip.get(`${prefix}assets/${key}`);
    if (data) {
      files.set(key, data);
      keep.push(a);
    } else {
      missing.push(a.name);
      result.repairs.push(`The imported file "${a.name}" was missing from the package and has been removed.`);
    }
  }
  result.project.assets = keep;
  return { ...result, files, manifest, missing };
}

/** A safe file name for a package, e.g. "My Game.sfm". */
export function packageFileName(projectName: string): string {
  const base =
    projectName
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'project';
  return `${base}${PACKAGE_EXTENSION}`;
}
