/** Stable random ids such as "lvl_k3j9x2m1qa". */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${out}`;
}
