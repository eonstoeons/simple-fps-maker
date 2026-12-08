/**
 * A small dependency-free ZIP reader and writer, used for project packages.
 * Compression uses the browser's built-in CompressionStream ("deflate-raw").
 * Supports stored and deflated entries, UTF-8 names, no ZIP64 (packages are
 * far below 4 GB) and no encryption.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /**
   * Optional Unix permission bits, e.g. 0o755 for a program or a folder. When set,
   * the entry is marked as made on Unix and its external attributes carry the mode,
   * which macOS Archive Utility, unzip and ditto honour. A name ending in "/" is a
   * folder entry (give it empty data). Without a mode the entry is written as before.
   */
  mode?: number;
}

const S_IFDIR = 0o040000;
const S_IFREG = 0o100000;

/** "Version made by" and external attributes for an entry's central directory record. */
function unixAttributes(e: ZipEntry): { madeBy: number; external: number } {
  if (e.mode === undefined) return { madeBy: 20, external: 0 };
  const folder = e.name.endsWith('/');
  let mode = e.mode & 0o177777;
  if ((mode & 0o170000) === 0) mode |= folder ? S_IFDIR : S_IFREG;
  // 3 = Unix in the high byte; 20 = ZIP spec 2.0. 0x10 is the MS-DOS folder flag.
  return { madeBy: (3 << 8) | 20, external: ((mode << 16) | (folder ? 0x10 : 0)) >>> 0 };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  return crc32Update(0, data);
}

/** CRC-32 continued over more data: crc32Update(crc32(a), b) === crc32(a + b). Start from 0. */
export function crc32Update(crc: number, data: Uint8Array): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The biggest file a package may hold, and the most all its files may add up to once unpacked. */
export const MAX_ZIP_ENTRY = 256 * 1024 * 1024;
export const MAX_ZIP_TOTAL = 1024 * 1024 * 1024;

/** Unpack deflated data, stopping as soon as it grows past `limit` bytes (a tiny damaged or crafted file cannot fill the memory). */
async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array | null> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

/** Build a ZIP file. Entries that do not shrink when deflated are stored as-is. */
export async function createZip(entries: ZipEntry[], compress = true): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(new Date());
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    let method = 0;
    let body = e.data;
    if (compress && e.data.length > 64) {
      const deflated = await pipe(e.data, new CompressionStream('deflate-raw'));
      if (deflated.length < e.data.length) {
        method = 8;
        body = deflated;
      }
    }
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, body);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    const { madeBy, external } = unixAttributes(e);
    cv.setUint16(4, madeBy, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(38, external, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + body.length;
  }

  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const parts = [...locals, ...centrals, end];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Read every file in a ZIP. Throws ZipError for anything that is not a readable ZIP. */
export async function readZip(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('This file is not a ZIP package.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  let unpacked = 0;

  for (let n = 0; n < count; n++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== 0x02014b50) throw new ZipError('The ZIP package is damaged.');
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const csize = view.getUint32(p + 20, true);
    const usize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(data.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // folder entry
    if (csize === 0xffffffff || usize === 0xffffffff) throw new ZipError('ZIP64 packages are not supported.');
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new ZipError('The ZIP package is damaged.');
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const raw = data.subarray(start, start + csize);
    if (raw.length !== csize) throw new ZipError('The ZIP package is cut short.');
    if (usize > MAX_ZIP_ENTRY || unpacked + usize > MAX_ZIP_TOTAL) throw new ZipError(`"${name}" in the ZIP package is too big to open here.`);
    unpacked += usize;
    let file: Uint8Array;
    if (method === 0) file = raw.slice();
    else if (method === 8) {
      let inflated: Uint8Array | null;
      try {
        // It may not grow past the size it says it has.
        inflated = await inflate(raw, usize);
      } catch {
        inflated = null;
      }
      if (!inflated) throw new ZipError(`"${name}" in the ZIP package is damaged.`);
      file = inflated;
    } else throw new ZipError(`"${name}" uses a ZIP compression this app cannot read.`);
    if (file.length !== usize || crc32(file) !== crc) throw new ZipError(`"${name}" in the ZIP package is damaged.`);
    out.set(name, file);
  }
  return out;
}

// ---------------------------------------------------------------- big archives, a file at a time (EXPM)

/** An entry for createZipBlob: its data as a Blob (a finished export) or bytes. `compress`: deflate it (default: stored). */
export interface BlobZipEntry {
  name: string;
  data: Blob | Uint8Array;
  mode?: number;
  compress?: boolean;
}

/** The CRC-32 of a Blob, read a piece at a time. */
export async function blobCrc32(blob: Blob): Promise<number> {
  const reader = blob.stream().getReader();
  let c = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    c = crc32Update(c, value);
  }
  return c;
}

/**
 * Build a ZIP as a Blob, one entry at a time: each file is read in pieces (its CRC, and deflated when asked), and the
 * archive is put together from the pieces, so the browser never holds every file twice. For packages of finished
 * exports (tens of MB each). Throws ZipError past what a ZIP without ZIP64 can hold (4 GB, 65,535 files).
 */
export async function createZipBlob(entries: BlobZipEntry[], signal?: AbortSignal): Promise<Blob> {
  if (entries.length > 0xffff) throw new ZipError('Too many files for one ZIP package.');
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(new Date());
  const parts: BlobPart[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    if (signal?.aborted) throw new ZipError('Cancelled.');
    const src = e.data instanceof Blob ? e.data : new Blob([e.data as Uint8Array<ArrayBuffer>]);
    const name = enc.encode(e.name);
    const crc = await blobCrc32(src);
    let method = 0;
    let body: Blob = src;
    if (e.compress && src.size > 64) {
      const packed = await new Response(src.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
      if (packed.size < src.size) {
        method = 8;
        body = packed;
      }
    }
    if (src.size >= 0xffffffff || offset + 30 + name.length + body.size >= 0xffffffff) throw new ZipError('The ZIP package would be bigger than 4 GB.');
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.size, true);
    lv.setUint32(22, src.size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local as Uint8Array<ArrayBuffer>, body);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    const { madeBy, external } = unixAttributes(e as ZipEntry);
    cv.setUint16(4, madeBy, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.size, true);
    cv.setUint32(24, src.size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(38, external, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + body.size;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...(centrals as Uint8Array<ArrayBuffer>[]), end], { type: 'application/zip' });
}

/** The entries of a ZIP as its central directory lists them (folders too), with their Unix modes when set. */
export function listZip(data: Uint8Array): { name: string; size: number; mode: number | null }[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new ZipError('This file is not a ZIP package.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: { name: string; size: number; mode: number | null }[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== 0x02014b50) throw new ZipError('The ZIP package is damaged.');
    const madeBy = view.getUint16(p + 4, true);
    const usize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const external = view.getUint32(p + 38, true);
    const name = dec.decode(data.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, size: usize, mode: madeBy >> 8 === 3 ? (external >>> 16) & 0o7777 : null });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/**
 * Check every entry of a ZIP (its checksum, after unpacking when it is deflated) without keeping the unpacked files:
 * for checking big packages. Returns the entries as listZip does; throws ZipError naming the first bad one.
 */
export async function verifyZip(data: Uint8Array): Promise<{ name: string; size: number; mode: number | null }[]> {
  const list = listZip(data);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const eocd = (() => {
    for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) if (view.getUint32(i, true) === 0x06054b50) return i;
    return -1;
  })();
  let p = view.getUint32(eocd + 16, true);
  for (const entry of list) {
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const csize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    p += 46 + nameLen + extraLen + commentLen;
    if (entry.name.endsWith('/')) continue;
    if (localOffset + 30 > data.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new ZipError(`"${entry.name}" in the ZIP package is damaged.`);
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const raw = data.subarray(start, start + csize);
    if (raw.length !== csize) throw new ZipError('The ZIP package is cut short.');
    let c = 0;
    let size = 0;
    if (method === 0) {
      c = crc32(raw);
      size = raw.length;
    } else if (method === 8) {
      try {
        const reader = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > entry.size) break;
          c = crc32Update(c, value);
        }
      } catch {
        throw new ZipError(`"${entry.name}" in the ZIP package is damaged.`);
      }
    } else throw new ZipError(`"${entry.name}" uses a ZIP compression this app cannot read.`);
    if (size !== entry.size || c !== crc) throw new ZipError(`"${entry.name}" in the ZIP package is damaged.`);
  }
  return list;
}
