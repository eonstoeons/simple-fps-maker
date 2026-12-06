/**
 * Android binary XML (AXML), the compiled form of AndroidManifest.xml in an
 * APK. Enough of it to change attribute values:
 *
 *   file    RES_XML_TYPE chunk: string pool, resource map, then XML nodes
 *   pool    every string the file uses (UTF-16 or UTF-8), found by index
 *   map     the attribute resource id of the first N strings (attribute names)
 *   nodes   namespaces, elements and text; an element's attributes are fixed
 *           20-byte records: namespace, name, raw value (string index), and a
 *           typed value (type + 32-bit data)
 *
 * A changed value gets its own string: new strings go at the END of the pool,
 * so no index the file already uses moves (the resource map in particular).
 * The pool is then written again with its offsets, its size and the file size
 * worked out afresh, so new values can be any length.
 */

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const UTF8_FLAG = 0x100;
const SORTED_FLAG = 0x1;
const NO_INDEX = 0xffffffff;

/** Res_value data types used here. */
export const TYPE_STRING = 0x03;
export const TYPE_INT_DEC = 0x10;

export const ANDROID_NS = 'http://schemas.android.com/apk/res/android';

/** Resource ids of the android: attributes an export changes. */
export const ATTR = {
  label: 0x01010001,
  screenOrientation: 0x0101001e,
  versionCode: 0x0101021b,
  versionName: 0x0101021c,
} as const;

export class AxmlError extends Error {
  constructor(message: string) {
    super(`The app's manifest could not be read: ${message}`);
    this.name = 'AxmlError';
  }
}

interface Pool {
  strings: string[];
  utf8: boolean;
  flags: number;
  styleCount: number;
  /** Style offsets and style data, copied as they are (styles point at string indexes, which never move). */
  styleOffsets: Uint8Array;
  styleData: Uint8Array;
}

/** One attribute of one element, as found in the file. */
export interface AxmlAttribute {
  element: string;
  /** Namespace URI ('' for none). */
  ns: string;
  name: string;
  /** Resource id of the attribute name, 0 when it has none. */
  resId: number;
  /** The raw value string, or null when there is none. */
  raw: string | null;
  type: number;
  data: number;
  /** The value as text: the string for string values, else the number. */
  value: string;
}

export class Axml {
  private pool: Pool;
  /** Everything after the string pool (resource map and nodes), editable in place. */
  private body: Uint8Array;
  private resIds: number[] = [];

  private constructor(pool: Pool, body: Uint8Array) {
    this.pool = pool;
    this.body = body;
    this.forEachChunk((type, at, size) => {
      if (type !== RES_XML_RESOURCE_MAP_TYPE) return;
      const v = this.view();
      const header = v.getUint16(at + 2, true);
      for (let p = at + header; p + 4 <= at + size; p += 4) this.resIds.push(v.getUint32(p, true));
    });
  }

  static parse(bytes: Uint8Array): Axml {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 8 || v.getUint16(0, true) !== RES_XML_TYPE) throw new AxmlError('it is not binary XML.');
    const headerSize = v.getUint16(2, true);
    const fileSize = v.getUint32(4, true);
    if (fileSize > bytes.length || headerSize < 8) throw new AxmlError('it is cut short.');
    const at = headerSize;
    if (v.getUint16(at, true) !== RES_STRING_POOL_TYPE) throw new AxmlError('the string pool is missing.');
    const poolSize = v.getUint32(at + 4, true);
    const pool = readPool(bytes.subarray(at, at + poolSize));
    return new Axml(pool, bytes.slice(at + poolSize, fileSize));
  }

  /** The file again, with the string pool rewritten (in UTF-8 or UTF-16 when asked, else as it was). */
  toBytes(encoding?: 'utf8' | 'utf16'): Uint8Array {
    const utf8 = encoding ? encoding === 'utf8' : this.pool.utf8;
    const pool = writePool({ ...this.pool, utf8, flags: utf8 ? this.pool.flags | UTF8_FLAG : this.pool.flags & ~UTF8_FLAG });
    const out = new Uint8Array(8 + pool.length + this.body.length);
    const v = new DataView(out.buffer);
    v.setUint16(0, RES_XML_TYPE, true);
    v.setUint16(2, 8, true);
    v.setUint32(4, out.length, true);
    out.set(pool, 8);
    out.set(this.body, 8 + pool.length);
    return out;
  }

  get strings(): readonly string[] {
    return this.pool.strings;
  }

  get isUtf8(): boolean {
    return this.pool.utf8;
  }

  /** Every attribute of every element, in document order. */
  attributes(): AxmlAttribute[] {
    const out: AxmlAttribute[] = [];
    this.forEachAttribute((a) => out.push(this.describe(a)));
    return out;
  }

  /** The first matching attribute of the first element with this name, or null. */
  find(element: string, attr: AttrRef): AxmlAttribute | null {
    let found: AxmlAttribute | null = null;
    this.forEachAttribute((a) => {
      if (!found && a.element === element && this.matches(a, attr)) found = this.describe(a);
    });
    return found;
  }

  /** Set a string attribute (raw value and typed value). Throws when the attribute is not there. */
  setString(element: string, attr: AttrRef, value: string): void {
    const index = this.stringIndex(value);
    this.patch(element, attr, (v, at) => {
      v.setUint32(at + 8, index, true);
      v.setUint16(at + 12, 8, true);
      v.setUint8(at + 14, 0);
      v.setUint8(at + 15, TYPE_STRING);
      v.setUint32(at + 16, index, true);
    });
  }

  /**
   * Set an integer attribute (versionCode, or an enum like screenOrientation).
   * The value keeps its integer type; a raw value, if the file kept one, is
   * replaced by `raw` (the number itself by default).
   */
  setInt(element: string, attr: AttrRef, value: number, raw = String(value)): void {
    this.patch(element, attr, (v, at) => {
      const type = v.getUint8(at + 15);
      if (type < 0x10 || type > 0x1f) throw new AxmlError(`${attr.name} is not a number.`);
      if (v.getUint32(at + 8, true) !== NO_INDEX) v.setUint32(at + 8, this.stringIndex(raw), true);
      v.setUint32(at + 16, value >>> 0, true);
    });
  }

  /** The index of a string in the pool, adding it at the end when it is new. */
  private stringIndex(s: string): number {
    const i = this.pool.strings.indexOf(s);
    if (i >= 0) return i;
    this.pool.strings.push(s);
    this.pool.flags &= ~SORTED_FLAG;
    return this.pool.strings.length - 1;
  }

  private patch(element: string, attr: AttrRef, fn: (v: DataView, at: number) => void): void {
    let done = false;
    this.forEachAttribute((a) => {
      if (done || a.element !== element || !this.matches(a, attr)) return;
      fn(this.view(), a.at);
      done = true;
    });
    if (!done) throw new AxmlError(`<${element}> has no ${attr.name} attribute.`);
  }

  private matches(a: RawAttr, attr: AttrRef): boolean {
    if (attr.resId && this.resIds[a.nameIndex] === attr.resId) return true;
    return a.name === attr.name && a.ns === (attr.ns ?? '');
  }

  private describe(a: RawAttr): AxmlAttribute {
    const v = this.view();
    const rawIndex = v.getUint32(a.at + 8, true);
    const type = v.getUint8(a.at + 15);
    const data = v.getUint32(a.at + 16, true);
    const raw = rawIndex === NO_INDEX ? null : (this.pool.strings[rawIndex] ?? null);
    const value = type === TYPE_STRING ? (this.pool.strings[data] ?? '') : String(type === TYPE_INT_DEC ? data | 0 : data);
    return { element: a.element, ns: a.ns, name: a.name, resId: this.resIds[a.nameIndex] ?? 0, raw, type, data, value };
  }

  private view(): DataView {
    return new DataView(this.body.buffer, this.body.byteOffset, this.body.byteLength);
  }

  private str(index: number): string {
    return index === NO_INDEX ? '' : (this.pool.strings[index] ?? '');
  }

  private forEachChunk(fn: (type: number, at: number, size: number) => void): void {
    const v = this.view();
    for (let at = 0; at + 8 <= this.body.length;) {
      const type = v.getUint16(at, true);
      const size = v.getUint32(at + 4, true);
      if (size < 8 || at + size > this.body.length) throw new AxmlError('a part of it is damaged.');
      fn(type, at, size);
      at += size;
    }
  }

  private forEachAttribute(fn: (a: RawAttr) => void): void {
    const v = this.view();
    this.forEachChunk((type, at) => {
      if (type !== RES_XML_START_ELEMENT_TYPE) return;
      const ext = at + v.getUint16(at + 2, true);
      const element = this.str(v.getUint32(ext + 4, true));
      const attrStart = v.getUint16(ext + 8, true);
      const attrSize = v.getUint16(ext + 10, true);
      const count = v.getUint16(ext + 12, true);
      for (let i = 0; i < count; i++) {
        const p = ext + attrStart + i * attrSize;
        const nameIndex = v.getUint32(p + 4, true);
        fn({ at: p, element, ns: this.str(v.getUint32(p, true)), name: this.str(nameIndex), nameIndex });
      }
    });
  }
}

/** Which attribute: its name, its namespace URI ('' or left out for none) and, for android: ones, its resource id. */
export interface AttrRef {
  name: string;
  ns?: string;
  resId?: number;
}

interface RawAttr {
  /** Offset of the 20-byte attribute record in the body. */
  at: number;
  element: string;
  ns: string;
  name: string;
  nameIndex: number;
}

// ---------------------------------------------------------------- string pool

function readPool(chunk: Uint8Array): Pool {
  const v = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  const headerSize = v.getUint16(2, true);
  const count = v.getUint32(8, true);
  const styleCount = v.getUint32(12, true);
  const flags = v.getUint32(16, true);
  const stringsStart = v.getUint32(20, true);
  const stylesStart = v.getUint32(24, true);
  const utf8 = (flags & UTF8_FLAG) !== 0;
  const strings: string[] = [];
  const dec8 = new TextDecoder('utf-8');
  const dec16 = new TextDecoder('utf-16le');
  for (let i = 0; i < count; i++) {
    let p = stringsStart + v.getUint32(headerSize + i * 4, true);
    if (p >= chunk.length) throw new AxmlError('a string is out of place.');
    if (utf8) {
      p += v.getUint8(p) & 0x80 ? 2 : 1; // length in UTF-16 units (not needed)
      let n = v.getUint8(p);
      if (n & 0x80) {
        n = ((n & 0x7f) << 8) | v.getUint8(p + 1);
        p += 2;
      } else p += 1;
      strings.push(dec8.decode(chunk.subarray(p, p + n)));
    } else {
      let n = v.getUint16(p, true);
      if (n & 0x8000) {
        n = ((n & 0x7fff) << 16) | v.getUint16(p + 2, true);
        p += 4;
      } else p += 2;
      strings.push(dec16.decode(chunk.subarray(p, p + n * 2)));
    }
  }
  const offsetsEnd = headerSize + count * 4;
  const styleOffsets = chunk.slice(offsetsEnd, offsetsEnd + styleCount * 4);
  const styleData = styleCount && stylesStart ? chunk.slice(stylesStart, chunk.length) : new Uint8Array(0);
  return { strings, utf8, flags, styleCount, styleOffsets, styleData };
}

function encodeString(s: string, utf8: boolean): Uint8Array {
  if (utf8) {
    const bytes = new TextEncoder().encode(s);
    const units = s.length;
    if (units > 0x7fff || bytes.length > 0x7fff) throw new AxmlError('a text is too long.');
    const len = (n: number) => (n > 0x7f ? [0x80 | (n >> 8), n & 0xff] : [n]);
    return Uint8Array.from([...len(units), ...len(bytes.length), ...bytes, 0]);
  }
  const n = s.length;
  const head = n > 0x7fff ? [0x8000 | (n >>> 16), n & 0xffff] : [n];
  const out = new Uint8Array((head.length + n + 1) * 2);
  const v = new DataView(out.buffer);
  head.forEach((h, i) => v.setUint16(i * 2, h, true));
  for (let i = 0; i < n; i++) v.setUint16((head.length + i) * 2, s.charCodeAt(i), true);
  return out; // ends with a 0x0000 terminator (already zero)
}

function writePool(pool: Pool): Uint8Array {
  const encoded = pool.strings.map((s) => encodeString(s, pool.utf8));
  const headerSize = 28;
  const count = pool.strings.length;
  const stringsStart = headerSize + count * 4 + pool.styleCount * 4;
  let dataLen = encoded.reduce((n, e) => n + e.length, 0);
  dataLen += (4 - (dataLen % 4)) % 4;
  const stylesStart = pool.styleCount ? stringsStart + dataLen : 0;
  const size = stringsStart + dataLen + (pool.styleCount ? pool.styleData.length : 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint16(0, RES_STRING_POOL_TYPE, true);
  v.setUint16(2, headerSize, true);
  v.setUint32(4, size, true);
  v.setUint32(8, count, true);
  v.setUint32(12, pool.styleCount, true);
  v.setUint32(16, pool.flags, true);
  v.setUint32(20, stringsStart, true);
  v.setUint32(24, stylesStart, true);
  let off = 0;
  encoded.forEach((e, i) => {
    v.setUint32(headerSize + i * 4, off, true);
    out.set(e, stringsStart + off);
    off += e.length;
  });
  out.set(pool.styleOffsets, headerSize + count * 4);
  if (pool.styleCount) out.set(pool.styleData, stylesStart);
  return out;
}
