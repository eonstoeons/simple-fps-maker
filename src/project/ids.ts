/** Stable random ids such as "lvl_k3j9x2m1qa". */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function makeId(prefix: string): string {
  if (tape && !tape.record) {
    const id = tape.ids[tape.at];
    if (id !== undefined && id.startsWith(`${prefix}_`)) {
      tape.at++;
      return id;
    }
  }
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  const id = `${prefix}_${out}`;
  if (tape?.record) tape.ids.push(id);
  return id;
}

/** The ids made while withIds runs: noted (record), or given again in the same order. */
let tape: { ids: string[]; at: number; record: boolean } | null = null;

/**
 * Run fn noting every id makeId makes in `ids` (record), or making them again from `ids` in the
 * same order: an editor step done again later (see EditorStore.stepOnto) then makes the same
 * objects, with the same ids, as it did the first time.
 */
export function withIds<T>(ids: string[], record: boolean, fn: () => T): T {
  const prev = tape;
  tape = { ids, at: 0, record };
  try {
    return fn();
  } finally {
    tape = prev;
  }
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
