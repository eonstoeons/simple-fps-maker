/**
 * Just enough ASN.1 DER to write a self-signed X.509 certificate, and to read
 * one back (tests, and finding the public key in a certificate).
 */

function lengthBytes(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff);
  return [0x80 | out.length, ...out];
}

/** One DER element: tag, length, content. */
export function tlv(tag: number, ...content: Uint8Array[]): Uint8Array {
  const size = content.reduce((n, c) => n + c.length, 0);
  const head = [tag, ...lengthBytes(size)];
  const out = new Uint8Array(head.length + size);
  out.set(head, 0);
  let at = head.length;
  for (const c of content) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export const seq = (...items: Uint8Array[]) => tlv(0x30, ...items);
export const setOf = (...items: Uint8Array[]) => tlv(0x31, ...items);
export const nul = () => tlv(0x05);
export const utf8String = (s: string) => tlv(0x0c, new TextEncoder().encode(s));
/** [n] EXPLICIT, constructed. */
export const explicit = (n: number, inner: Uint8Array) => tlv(0xa0 | n, inner);
/** BIT STRING with no unused bits. */
export const bitString = (bytes: Uint8Array) => tlv(0x03, Uint8Array.of(0), bytes);

/** A non-negative INTEGER from big-endian bytes (leading zeros dropped, a 0 added when the top bit is set). */
export function uint(bytes: Uint8Array): Uint8Array {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const b = bytes.subarray(i);
  return b[0] & 0x80 ? tlv(0x02, Uint8Array.of(0), b) : tlv(0x02, b);
}

export function oid(dotted: string): Uint8Array {
  const parts = dotted.split('.').map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (const p of parts.slice(2)) {
    const bytes = [p & 0x7f];
    for (let v = Math.floor(p / 128); v > 0; v = Math.floor(v / 128)) bytes.unshift(0x80 | (v & 0x7f));
    out.push(...bytes);
  }
  return tlv(0x06, Uint8Array.from(out));
}

/** UTCTime before 2050, GeneralizedTime from 2050 on (RFC 5280). */
export function time(d: Date): Uint8Array {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const y = d.getUTCFullYear();
  const rest = `${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  const enc = new TextEncoder();
  return y < 2050 ? tlv(0x17, enc.encode(`${p(y % 100)}${rest}`)) : tlv(0x18, enc.encode(`${p(y, 4)}${rest}`));
}

/** A parsed DER element: its tag, where its content is, and the whole element. */
export interface DerNode {
  tag: number;
  /** The content bytes. */
  value: Uint8Array;
  /** Tag, length and content. */
  whole: Uint8Array;
}

/** Read the DER element starting at `at`. */
export function readDer(bytes: Uint8Array, at = 0): DerNode {
  const tag = bytes[at];
  let len = bytes[at + 1];
  let head = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4) throw new Error('Bad DER length.');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + bytes[at + 2 + i];
    head += n;
  }
  if (at + head + len > bytes.length) throw new Error('DER element is cut short.');
  return { tag, value: bytes.subarray(at + head, at + head + len), whole: bytes.subarray(at, at + head + len) };
}

/** The elements inside a constructed element (a SEQUENCE or SET). */
export function children(node: DerNode): DerNode[] {
  const out: DerNode[] = [];
  for (let at = 0; at < node.value.length;) {
    const c = readDer(node.value, at);
    out.push(c);
    at += c.whole.length;
  }
  return out;
}
