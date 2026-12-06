/** Small byte helpers for the desktop exporters. Browser APIs only. */

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function compress(data: Uint8Array, format: CompressionFormat): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Standard base64 (RFC 4648), optionally wrapped into lines of `lineLength` characters. */
export function toBase64(data: Uint8Array, lineLength = 0): string {
  let text = '';
  // btoa takes a "binary string"; build it in slices to keep the call stack small.
  for (let i = 0; i < data.length; i += 0x6000) text += btoa(String.fromCharCode(...data.subarray(i, i + 0x6000)));
  if (!lineLength) return text;
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += lineLength) lines.push(text.slice(i, i + lineLength));
  return lines.join('\n');
}

export function fromBase64(text: string): Uint8Array {
  const bin = atob(text.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const CKSUM_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();

/**
 * What the POSIX `cksum` command prints for these bytes read from standard
 * input: "<CRC> <byte count>". The Linux script checks its game with it.
 */
export function posixCksum(data: Uint8Array): string {
  let crc = 0;
  const step = (b: number) => {
    crc = ((crc << 8) ^ CKSUM_TABLE[((crc >>> 24) ^ b) & 0xff]) >>> 0;
  };
  for (let i = 0; i < data.length; i++) step(data[i]);
  for (let n = data.length; n > 0; n = Math.floor(n / 256)) step(n & 0xff);
  return `${~crc >>> 0} ${data.length}`;
}

/** True when `hay` holds `needle` starting at index `at`. */
export function bytesAt(hay: Uint8Array, needle: Uint8Array, at: number): boolean {
  if (at < 0 || at + needle.length > hay.length) return false;
  for (let i = 0; i < needle.length; i++) if (hay[at + i] !== needle[i]) return false;
  return true;
}
