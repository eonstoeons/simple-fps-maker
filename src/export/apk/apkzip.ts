/**
 * The ZIP layer of an APK, lower level than project/zip.ts: entries keep their
 * order, compression method and raw (still compressed) bytes, so the shell's
 * files are copied untouched, and the writer aligns entries the way Android
 * wants (what the `zipalign` tool does):
 *
 * - Every STORED (uncompressed) entry starts its data on a 4-byte boundary,
 *   native libraries (.so) on a 16 KB page. The padding goes in the local
 *   header's extra field, as an "Android ZIP alignment" record (id 0xd935).
 * - resources.arsc is always STORED (Android 11+ refuses a compressed or
 *   unaligned one).
 * - No data descriptors, no ZIP64, no comment; local headers match the
 *   central directory.
 */

import { ZipError, crc32 } from '../../project/zip';

export interface ZipRecord {
  name: string;
  /** 0 = stored, 8 = deflated. */
  method: number;
  crc: number;
  /** Uncompressed size. */
  size: number;
  /** The entry's bytes as they are in the file (compressed when method is 8). */
  raw: Uint8Array;
  /** MS-DOS time and date. */
  time: number;
  date: number;
}

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
/** The "Android ZIP alignment" extra field that zipalign and apksigner write. */
export const ALIGNMENT_EXTRA_ID = 0xd935;
/** 1981-01-01 00:00, the fixed time Android's build tools use. */
const FIXED_TIME = 0;
const FIXED_DATE = (1 << 9) | (1 << 5) | 1;

/** Where the End Of Central Directory record starts, or -1. */
export function findEocd(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === EOCD_SIG && i + 22 + view.getUint16(i + 20, true) === data.length) return i;
  }
  return -1;
}

/** Every entry of a ZIP file, in central directory order, without decompressing anything. */
export function readZipRecords(data: Uint8Array): ZipRecord[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const eocd = findEocd(data);
  if (eocd < 0) throw new ZipError('This file is not a ZIP package.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipRecord[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== CENTRAL_SIG) throw new ZipError('The ZIP package is damaged.');
    const method = view.getUint16(p + 10, true);
    const time = view.getUint16(p + 12, true);
    const date = view.getUint16(p + 14, true);
    const crc = view.getUint32(p + 16, true);
    const csize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(data.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (csize === 0xffffffff || size === 0xffffffff) throw new ZipError('ZIP64 packages are not supported.');
    if (local + 30 > data.length || view.getUint32(local, true) !== LOCAL_SIG) throw new ZipError('The ZIP package is damaged.');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = data.subarray(start, start + csize);
    if (raw.length !== csize) throw new ZipError('The ZIP package is cut short.');
    if (method !== 0 && method !== 8) throw new ZipError(`"${name}" uses a ZIP compression this app cannot read.`);
    out.push({ name, method, crc, size, raw, time, date });
  }
  return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The entry's uncompressed bytes, checked against its CRC. */
export async function entryData(r: ZipRecord): Promise<Uint8Array> {
  const data = r.method === 0 ? r.raw : await pipe(r.raw, new DecompressionStream('deflate-raw'));
  if (data.length !== r.size || crc32(data) !== r.crc) throw new ZipError(`"${r.name}" in the ZIP package is damaged.`);
  return data;
}

/** A new STORED entry. */
export function storedRecord(name: string, data: Uint8Array): ZipRecord {
  return { name, method: 0, crc: crc32(data), size: data.length, raw: data, time: FIXED_TIME, date: FIXED_DATE };
}

/** A new DEFLATED entry (stored instead when deflating does not make it smaller). */
export async function deflatedRecord(name: string, data: Uint8Array): Promise<ZipRecord> {
  const packed = await pipe(data, new CompressionStream('deflate-raw'));
  if (packed.length >= data.length) return storedRecord(name, data);
  return { name, method: 8, crc: crc32(data), size: data.length, raw: packed, time: FIXED_TIME, date: FIXED_DATE };
}

/** How a STORED entry's data must be aligned. */
export function alignmentOf(name: string): number {
  return name.endsWith('.so') ? 16384 : 4;
}

/** The finished ZIP and where its central directory starts. */
export interface WrittenZip {
  bytes: Uint8Array;
  centralDirectoryOffset: number;
}

/**
 * Write an APK-ready ZIP: entries in the given order, STORED ones aligned,
 * resources.arsc required to be STORED. Names must be unique.
 */
export function writeApkZip(records: readonly ZipRecord[]): WrittenZip {
  const enc = new TextEncoder();
  const seen = new Set<string>();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const r of records) {
    if (seen.has(r.name)) throw new Error(`The app has two files named "${r.name}".`);
    seen.add(r.name);
    if (r.name === 'resources.arsc' && r.method !== 0) throw new Error('resources.arsc must be stored uncompressed.');
    const name = enc.encode(r.name);
    const utf8 = /[^\x20-\x7e]/.test(r.name);
    const version = r.method === 8 ? 20 : 10;
    let extra = new Uint8Array(0);
    if (r.method === 0) {
      const align = alignmentOf(r.name);
      // The alignment record is at least 6 bytes: id, size, alignment, then padding.
      const dataStart = offset + 30 + name.length + 6;
      const pad = (align - (dataStart % align)) % align;
      extra = new Uint8Array(6 + pad);
      const ev = new DataView(extra.buffer);
      ev.setUint16(0, ALIGNMENT_EXTRA_ID, true);
      ev.setUint16(2, 2 + pad, true);
      ev.setUint16(4, align, true);
    }
    const local = new Uint8Array(30 + name.length + extra.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL_SIG, true);
    lv.setUint16(4, version, true);
    lv.setUint16(6, utf8 ? 0x0800 : 0, true);
    lv.setUint16(8, r.method, true);
    lv.setUint16(10, r.time, true);
    lv.setUint16(12, r.date, true);
    lv.setUint32(14, r.crc, true);
    lv.setUint32(18, r.raw.length, true);
    lv.setUint32(22, r.size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, extra.length, true);
    local.set(name, 30);
    local.set(extra, 30 + name.length);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, CENTRAL_SIG, true);
    cv.setUint16(4, version, true);
    cv.setUint16(6, version, true);
    cv.setUint16(8, utf8 ? 0x0800 : 0, true);
    cv.setUint16(10, r.method, true);
    cv.setUint16(12, r.time, true);
    cv.setUint16(14, r.date, true);
    cv.setUint32(16, r.crc, true);
    cv.setUint32(20, r.raw.length, true);
    cv.setUint32(24, r.size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);

    locals.push(local, r.raw);
    centrals.push(central);
    offset += local.length + r.raw.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(8, records.length, true);
  ev.setUint16(10, records.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const bytes = new Uint8Array(offset + cdSize + end.length);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    bytes.set(part, at);
    at += part.length;
  }
  return { bytes, centralDirectoryOffset: offset };
}
