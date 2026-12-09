/**
 * VOICE (owner's narration brief, 2026-12-09): voice types that work on any device. Spoken lines use the device's own
 * voices (the browser's speech), and every device has its own list, so a voice chosen by name on one computer ("Microsoft
 * Zira") is missing on another. A voice type, '@female' or '@male' (with a number for a second or third voice of the
 * kind: '@female:2'), is matched on the player's device instead: the device voices whose names show the kind, in a
 * fixed order. Browsers do not say which voices are female or male, so the kind comes from the voice's name (the names
 * the main systems ship with, and any name that says "Female" or "Male"); when the device has no voice of the kind it
 * can recognise, its usual voice is used a little higher (female) or lower (male), which only approximates it.
 *
 * Old projects are unchanged: '' is the device's usual voice and any other text a device voice's name, as before.
 */

export type VoiceKind = 'female' | 'male';

/** What the device says about one of its voices (SpeechSynthesisVoice has these). */
export interface DeviceVoice {
  name: string;
  lang: string;
  voiceURI?: string;
  default?: boolean;
  localService?: boolean;
}

/** How many voices of each kind the pickers offer ('@female', '@female:2', '@female:3'). */
export const VOICE_VARIANTS = 3;

const TYPE = /^@(female|male)(?::([1-9]))?$/;

/** The voice type a voice setting asks for ('@female:2': female, the second), or null for '' or a device voice's name. */
export function voiceTypeOf(spec: string): { kind: VoiceKind; n: number } | null {
  const m = TYPE.exec(spec ?? '');
  return m ? { kind: m[1] as VoiceKind, n: m[2] ? Number(m[2]) - 1 : 0 } : null;
}

/** The setting for a voice type: '@female' for the first, '@female:2' for the second… */
export function voiceSpec(kind: VoiceKind, n = 0): string {
  const k = ((Math.floor(n) % VOICE_VARIANTS) + VOICE_VARIANTS) % VOICE_VARIANTS;
  return k === 0 ? `@${kind}` : `@${kind}:${k + 1}`;
}

/** Plain words for a voice setting, for the editor ("Female voice 2"). */
export function voiceLabel(spec: string): string {
  const t = voiceTypeOf(spec);
  if (!t) return spec || "The device's usual voice";
  return `${t.kind === 'female' ? 'Female' : 'Male'} voice${t.n ? ` ${t.n + 1}` : ''} (any device)`;
}

// The first word of the names the main systems' voices have (Windows, Edge's natural voices, macOS and iOS, Chrome's,
// Android, Amazon Polly-style names some browsers list), by kind. Lower case.
const FEMALE = new Set(
  'zira hazel susan heera catherine linda eva hortense julie helena elsa hedda sabina paulina zuzana irina ayumi haruka yaoyao huihui hanhan tracy aria jenny michelle sonia libby natasha clara emma ana ava elizabeth jane nancy sara amber ashley cora monica maisie mia molly hollie abbi bella yan xiaoxiao xiaoyi nanami samantha victoria karen moira tessa fiona veena allison serena kate kathy vicki princess agnes alice alva amelie anna carmit damayanti ellen ioana joana kanya kyoko laura lekha luciana mariska melina milena nora paulina sara satu sin-ji tingting ting-ting yelda yuna zosia salli kimberly kendra joanna ivy nicole raveena aditi celine lea marlene vicki conchita lucia penelope mizuki seoyeon zhiyu'.split(
    ' ',
  ),
);
const MALE = new Set(
  'david mark george james richard ravi sean daniel alex fred tom oliver thomas guy ryan eric christopher roger steffan brian matthew joey justin russell geraint hans jorge diego paul pablo stefan claude ichiro kangkang yunyang yunxi yunjian andrew brandon davis jason tony william liam ethan noah aaron albert arthur bruce gordon ralph rishi xander yuri maged luca reed rocko grandpa junior jacques mathieu miguel giorgio carlos enrique hugo'.split(
    ' ',
  ),
);

/** A device voice's kind, from its name, or null when the name does not tell. */
export function voiceKind(v: Pick<DeviceVoice, 'name' | 'voiceURI'>): VoiceKind | null {
  const s = `${v.name} ${v.voiceURI ?? ''}`.toLowerCase();
  if (/\bfemale\b|\bwoman\b/.test(s)) return 'female';
  if (/\bmale\b|\bman\b/.test(s)) return 'male';
  // "Google US English" is a woman's voice; "Google UK English Female/Male" say so above.
  if (/^google (us|uk) english$/.test(v.name.toLowerCase().trim())) return 'female';
  // The first word after a maker's name: "Microsoft Zira - English (United States)", "Microsoft Aria Online (Natural)".
  const words = v.name
    .toLowerCase()
    .replace(/^(microsoft|google|apple|amazon)\s+/, '')
    .split(/[\s\-_(),]+/)
    .filter(Boolean);
  const first = words[0] ?? '';
  if (FEMALE.has(first)) return 'female';
  if (MALE.has(first)) return 'male';
  return null;
}

/** A voice the device has, for a voice setting: which one, and how much to raise or lower its pitch. */
export interface PickedVoice<V extends DeviceVoice = DeviceVoice> {
  /** The device voice to use, or null for the device's usual one. */
  voice: V | null;
  /** Multiply the pitch by this (1 but for a voice type the device has no recognisable voice of). */
  pitch: number;
}

/**
 * The device voice for a setting. '' : the usual one. A name: that voice where the device has it (else the usual one).
 * A voice type: the device's voices of that kind, in the game's language first, natural ones before the rest, then by
 * name (so the same setting gives the same voice on the same device); the n-th of them, round again when there are
 * fewer. None of the kind: the usual voice, pitched up or down (unless the usual voice is of that kind already).
 */
export function pickVoice<V extends DeviceVoice>(spec: string, voices: readonly V[], lang = 'en'): PickedVoice<V> {
  if (!spec) return { voice: null, pitch: 1 };
  const t = voiceTypeOf(spec);
  if (!t) return { voice: voices.find((v) => v.name === spec) ?? null, pitch: 1 };
  const ofKind = voices.filter((v) => voiceKind(v) === t.kind);
  const inLang = ofKind.filter((v) => v.lang?.toLowerCase().startsWith(lang));
  const pool = (inLang.length ? inLang : ofKind)
    .slice()
    .sort((a, b) => Number(!/natural|neural|online/i.test(a.name)) - Number(!/natural|neural|online/i.test(b.name)) || a.name.localeCompare(b.name));
  if (pool.length) return { voice: pool[t.n % pool.length], pitch: 1 };
  const usual = voices.find((v) => v.default) ?? null;
  if (usual && voiceKind(usual) === t.kind) return { voice: null, pitch: 1 };
  return { voice: null, pitch: t.kind === 'female' ? 1.25 : 0.85 };
}

/**
 * A generated character's voice: female or male and which of that kind, from a stable key (the character's own), so
 * the same person sounds the same in every mission and two people seldom share a voice. Only the setting is chosen
 * here; the device picks the voice when the line is spoken.
 */
export function characterVoice(key: string): string {
  let h = 2166136261;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  h >>>= 0;
  return voiceSpec(h % 2 === 0 ? 'female' : 'male', (h >>> 1) % VOICE_VARIANTS);
}
