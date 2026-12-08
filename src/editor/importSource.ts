/**
 * Reading what to import from: a backup file (.sfm), a project.json, or a game made with Simple FPS Maker - Retro (.html,
 * .exe, .sh, the Mac .zip, an Android .apk). Besides the project, it finds objects of kinds this version does not
 * know (made with a newer version), which reading the project leaves out, so the import preview can say so.
 */
import { packageFromExport, readAnyProject } from '../export/game';
import { unknownContent, type ImportSource } from '../project/importing';
import { isThingType } from '../project/things';
import { readZip } from '../project/zip';

/** The project as it was written in the file, before it was read (null when it cannot be found). */
async function rawProject(bytes: Uint8Array): Promise<unknown> {
  const json = (data: Uint8Array) => JSON.parse(new TextDecoder().decode(data).replace(/^﻿/, '')) as unknown;
  if (bytes[0] === 0x7b || (bytes[0] === 0xef && bytes[3] === 0x7b)) return json(bytes);
  const pkg = bytes[0] === 0x50 && bytes[1] === 0x4b ? bytes : null;
  const zipped = async (data: Uint8Array) => {
    const zip = await readZip(data);
    const key = [...zip.keys()].find((k) => k === 'project.json' || k.endsWith('/project.json'));
    return key ? json(zip.get(key)!) : null;
  };
  if (pkg) {
    const direct = await zipped(pkg).catch(() => null);
    if (direct) return direct;
  }
  const inner = await packageFromExport(bytes);
  return inner ? zipped(inner) : null;
}

export async function readImportSource(bytes: Uint8Array): Promise<ImportSource> {
  const pkg = await readAnyProject(bytes);
  let unsupported: string[] = [];
  try {
    unsupported = unknownContent(await rawProject(bytes), isThingType);
  } catch {
    /* read already; nothing more to say */
  }
  return { ...pkg, unsupported };
}
