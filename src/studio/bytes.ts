/** The bytes of a data URL ("data:image/png;base64,…"), or of bare base64 text. */
export function dataUrlBytes(url: string): Uint8Array {
  const comma = url.indexOf(',');
  const text = url.startsWith('data:') && comma > 0 ? url.slice(comma + 1) : url;
  let bin: string;
  try {
    bin = atob(text.replace(/\s+/g, ''));
  } catch {
    throw new Error('That is not a picture as a data URL ("data:image/png;base64,…").');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Bytes as base64 text. */
export function bytesBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
