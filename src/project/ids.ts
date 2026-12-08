/** Stable random ids such as "lvl_k3j9x2m1qa". */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${out}`;
}

/**
 * A copy of `value` with ids swapped: every string that is a key of `remap` (an id, or a
 * reference to one, such as a teleporter's destination or an event's floor) becomes its new id.
 */
export function renameIds<T>(value: T, remap: ReadonlyMap<string, string>): T {
  if (!remap.size) return structuredClone(value);
  const text = JSON.stringify(value).replace(/"([A-Za-z0-9_-]+)"/g, (m, id: string) => (remap.has(id) ? `"${remap.get(id)}"` : m));
  return JSON.parse(text) as T;
}
