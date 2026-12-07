/**
 * Portable project packages (".sfm" files, which are ZIP archives):
 *
 *   manifest.json        what made the package and when
 *   project.json         the Project (levels, settings, asset metadata)
 *   assets/<fileKey>     every imported or drawn file, byte for byte
 *
 * Built-in textures are referenced by id and ship with the app, so they are
 * not copied into packages.
 */
import { ProjectError, normalizeProject, serializeProject, type NormalizeResult } from './normalize';
import type { Project } from './types';
import { ZipError, createZip, readZip, type ZipEntry } from './zip';
import { hasStoredFile } from './music';

export const PACKAGE_EXTENSION = '.sfm';
export const PACKAGE_KIND = 'simple-fps-maker/package';
export const APP_VERSION = '0.9.0-alpha.prototype';

export interface PackageManifest {
  kind: typeof PACKAGE_KIND;
  appVersion: string;
  exportedAt: string;
  projectName: string;
}

export interface ImportedPackage extends NormalizeResult {
  /** Imported asset files keyed by their stored file key (AssetMeta.file, or the asset id). */
  files: Map<string, Uint8Array>;
}

export async function buildPackage(project: Project, files: Map<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const manifest: PackageManifest = {
    kind: PACKAGE_KIND,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    projectName: project.name,
  };
  const entries: ZipEntry[] = [
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) },
    { name: 'project.json', data: enc.encode(serializeProject(project)) },
  ];
  for (const a of project.assets) {
    const key = a.file ?? a.id;
    const data = files.get(key);
    if (data) entries.push({ name: `assets/${key}`, data });
  }
  return createZip(entries);
}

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
      throw new ProjectError('The project file is damaged: it is not a valid Simple FPS Maker project file.');
    }
    return { ...normalizeProject(raw), files: new Map() };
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
  if (!projectKey) throw new ProjectError('This package has no project.json inside, so it is not a Simple FPS Maker project.');
  const prefix = projectKey.slice(0, -'project.json'.length);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(zip.get(projectKey)!));
  } catch {
    throw new ProjectError('The project inside this file is damaged: it is not a valid Simple FPS Maker project.');
  }
  const result = normalizeProject(raw);
  const files = new Map<string, Uint8Array>();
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
    } else result.repairs.push(`The imported file "${a.name}" was missing from the package and has been removed.`);
  }
  result.project.assets = keep;
  return { ...result, files };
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
