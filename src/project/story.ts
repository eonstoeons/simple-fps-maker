/**
 * Story and interactions: what the creator writes and wires up without code.
 *
 * - Story sequences: full-screen slides (picture, title, text, portrait),
 *   with music, sounds and narration, played at the start or end of a map, by
 *   an event, or between episodes.
 * - Documents: notes, journals, letters, reports… with pages. A placed
 *   document object or a computer terminal opens one.
 * - Cutscenes (per map): a short list of steps (move the camera, wait, fade,
 *   text, open doors, show objects…) that plays in the game itself.
 * - Events (per map): "when this happens, do these things".
 * - Speakers and dialogues (dialogue.ts): lines said in a box during play,
 *   with choices, conditions and flags.
 *
 * Signs and artifacts are placed objects; their settings live in the object's
 * props (see SIGN_* and ARTIFACT_* below). Everything is plain JSON.
 */
import type { SoundId } from './media';
import { flagName, normalizeDialogues, type Dialogue, type Speaker } from './dialogue';
import { makeId } from './ids';
import type { KeyColor } from './types';

// ---------------------------------------------------------------- documents

export type DocKind = 'note' | 'journal' | 'diary' | 'letter' | 'medical' | 'research' | 'classified' | 'audio' | 'newspaper' | 'computer';
export type DocStyle = 'paper' | 'aged' | 'typed' | 'medical' | 'classified' | 'newspaper' | 'screen';

export interface DocPage {
  /** Simple formatting: "# " starts a heading, **bold**, *italic*, a blank line starts a new paragraph. */
  text: string;
  /** A picture on the page (own picture asset id). */
  image: string | null;
}

export interface StoryDocument {
  id: string;
  name: string;
  kind: DocKind;
  title: string;
  author: string;
  date: string;
  pages: DocPage[];
  style: DocStyle;
  /** Own picture shown behind the pages instead of the style's paper. */
  background: string | null;
  /** A recording that can be played while reading (an audio log). */
  audio: string | null;
}

export const DOC_KINDS: readonly { id: DocKind; name: string; style: DocStyle; art: string }[] = [
  { id: 'note', name: 'Note', style: 'paper', art: 'doc_paper' },
  { id: 'journal', name: 'Journal', style: 'aged', art: 'doc_notebook' },
  { id: 'diary', name: 'Diary', style: 'aged', art: 'doc_notebook' },
  { id: 'letter', name: 'Letter', style: 'paper', art: 'doc_envelope' },
  { id: 'medical', name: 'Medical record', style: 'medical', art: 'doc_clipboard' },
  { id: 'research', name: 'Research report', style: 'typed', art: 'doc_folder' },
  { id: 'classified', name: 'Classified document', style: 'classified', art: 'doc_classified' },
  { id: 'audio', name: 'Audio log transcript', style: 'typed', art: 'doc_recorder' },
  { id: 'newspaper', name: 'Newspaper clipping', style: 'newspaper', art: 'doc_newspaper' },
  { id: 'computer', name: 'Computer message', style: 'screen', art: 'doc_tablet' },
];

export const DOC_STYLES: readonly { id: DocStyle; name: string }[] = [
  { id: 'paper', name: 'White paper' },
  { id: 'aged', name: 'Old paper' },
  { id: 'typed', name: 'Typed report' },
  { id: 'medical', name: 'Medical form' },
  { id: 'classified', name: 'Classified' },
  { id: 'newspaper', name: 'Newspaper' },
  { id: 'screen', name: 'Computer screen' },
];

export function docKindInfo(kind: DocKind) {
  return DOC_KINDS.find((k) => k.id === kind) ?? DOC_KINDS[0];
}

// ---------------------------------------------------------------- story sequences

export interface Slide {
  id: string;
  /** Full-screen background picture (own picture asset id). */
  image: string | null;
  /** A character portrait shown beside the text. */
  portrait: string | null;
  title: string;
  text: string;
  /** Smaller second line (a place and date, a speaker's name…). */
  subtext: string;
  /** A sound effect when the slide appears. */
  sound: string | null;
  /** This slide's own narration recording (used instead of the sequence's one). */
  narration: string | null;
  /** Seconds on screen when the sequence advances by itself. */
  seconds: number;
  /** Fade in and out. */
  fade: boolean;
}

/** click: the player clicks or taps on; timed: each slide's seconds; narration: when its narration ends. */
export type Advance = 'click' | 'timed' | 'narration';

export interface StorySequence {
  id: string;
  name: string;
  slides: Slide[];
  music: string | null;
  /** One recording for the whole sequence (slides can have their own instead). */
  narration: string | null;
  advance: Advance;
  /** Read slide text aloud with the player's device voice where there is no recording. */
  speak: boolean;
  /** Device voice name ('' = the device's default). */
  voice: string;
  /** Speaking speed, 0.5 to 2. */
  rate: number;
  /** Players may skip it. */
  skippable: boolean;
}

// ---------------------------------------------------------------- events and cutscenes

export interface Area {
  /** Floor id. */
  floor: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type TriggerKind = 'start' | 'enter' | 'use' | 'door' | 'kill' | 'all_killed' | 'pickup' | 'read' | 'artifact' | 'time' | 'finish' | 'flag';

export interface Trigger {
  kind: TriggerKind;
  /** enter: where. */
  area?: Area;
  /** use, kill, pickup, read, artifact: which placed object (absent = any). */
  thing?: string;
  /** door: which door cell. */
  door?: { floor: string; x: number; y: number };
  /** time: seconds after the map starts. */
  seconds?: number;
  /** flag: the flag that was turned on. */
  flag?: string;
}

/** What the "give" action can hand the player. */
export type GiveItem =
  | 'health'
  | 'armor'
  | `key_${KeyColor}`
  | 'weapon_knife'
  | 'weapon_pistol'
  | 'weapon_shotgun'
  | 'weapon_rifle'
  | 'weapon_minigun'
  | 'weapon_rocket'
  | 'ammo_bullets'
  | 'ammo_shells'
  | 'ammo_rockets';

export const GIVE_ITEMS: readonly { id: GiveItem; name: string }[] = [
  { id: 'health', name: 'Health pack' },
  { id: 'armor', name: 'Armor' },
  { id: 'key_red', name: 'Red key' },
  { id: 'key_blue', name: 'Blue key' },
  { id: 'key_yellow', name: 'Yellow key' },
  { id: 'weapon_knife', name: 'Knife' },
  { id: 'weapon_pistol', name: 'Pistol' },
  { id: 'weapon_shotgun', name: 'Shotgun' },
  { id: 'weapon_rifle', name: 'Assault rifle' },
  { id: 'weapon_minigun', name: 'Minigun' },
  { id: 'weapon_rocket', name: 'Rocket launcher' },
  { id: 'ammo_bullets', name: 'Bullets' },
  { id: 'ammo_shells', name: 'Shells' },
  { id: 'ammo_rockets', name: 'Rockets' },
];

export type EventAction =
  | { do: 'sequence'; id: string }
  | { do: 'cutscene'; id: string }
  | { do: 'document'; id: string }
  | { do: 'message'; text: string }
  /** An own sound asset id, or "game:<SoundId>" for one of the game's sounds. */
  | { do: 'sound'; sound: string }
  | { do: 'music'; asset: string | null }
  | { do: 'door'; floor: string; x: number; y: number; open: boolean }
  /** Show a hidden object (an enemy appears with a flash) or hide one. */
  | { do: 'show'; thing: string }
  | { do: 'hide'; thing: string }
  /** The darkest the map gets, 0 to 100 (its Darkness setting). */
  | { do: 'light'; level: number }
  | { do: 'give'; item: GiveItem }
  /** Start a dialogue (in a cutscene, the cutscene waits for it). */
  | { do: 'dialogue'; id: string }
  /** Turn a flag on or off (dialogues and events can check flags). */
  | { do: 'flag'; flag: string; on: boolean }
  | { do: 'end' };

export type ActionKind = EventAction['do'];

export interface GameEvent {
  id: string;
  name: string;
  trigger: Trigger;
  actions: EventAction[];
  /** Happens only the first time (otherwise every time the trigger happens). */
  once: boolean;
}

export type CutsceneStep =
  | EventAction
  /** Glide the camera to a place, looking a direction (degrees, 0 = east), over some seconds. */
  | { do: 'camera'; floor: string; x: number; y: number; angle: number; pitch: number; seconds: number }
  | { do: 'wait'; seconds: number }
  | { do: 'fade'; out: boolean; seconds: number }
  /** A caption across the bottom of the screen. */
  | { do: 'text'; text: string; seconds: number }
  /** An enemy walks to a place. */
  | { do: 'walk'; thing: string; x: number; y: number };

export type StepKind = CutsceneStep['do'];

export interface Cutscene {
  id: string;
  name: string;
  steps: CutsceneStep[];
  skippable: boolean;
}

/** A map's story: what plays when it starts and ends, its events and cutscenes. */
export interface LevelStory {
  /** Story sequence shown before the map starts. */
  intro: string | null;
  /** Story sequence shown when the map is finished. */
  outro: string | null;
  events: GameEvent[];
  cutscenes: Cutscene[];
}

/** The project's story library: sequences, documents, speakers and dialogues can be used on any map. */
export interface Story {
  sequences: StorySequence[];
  documents: StoryDocument[];
  speakers: Speaker[];
  dialogues: Dialogue[];
}

// ---------------------------------------------------------------- signs and artifacts (object props)

export type SignTemplate = 'exit' | 'warning' | 'danger' | 'restricted' | 'storage' | 'security' | 'floor' | 'arrow' | 'custom';
export type SignFont = 'block' | 'serif' | 'mono' | 'hand';
export type SignIcon = 'none' | 'arrow_left' | 'arrow_right' | 'arrow_up' | 'arrow_down' | 'warning' | 'skull' | 'exit' | 'star';

export interface SignStyle {
  text: string;
  fg: string;
  bg: string;
  border: boolean;
  font: SignFont;
  icon: SignIcon;
}

export const SIGN_TEMPLATES: readonly { id: SignTemplate; name: string; style: SignStyle }[] = [
  { id: 'exit', name: 'EXIT', style: { text: 'EXIT', fg: '#f4fff4', bg: '#1f8a3a', border: true, font: 'block', icon: 'exit' } },
  { id: 'warning', name: 'WARNING', style: { text: 'WARNING', fg: '#17140a', bg: '#f2c230', border: true, font: 'block', icon: 'warning' } },
  { id: 'danger', name: 'DANGER', style: { text: 'DANGER', fg: '#fff5f2', bg: '#b3221b', border: true, font: 'block', icon: 'skull' } },
  { id: 'restricted', name: 'RESTRICTED AREA', style: { text: 'RESTRICTED\nAREA', fg: '#fff5f2', bg: '#7d1d1a', border: true, font: 'block', icon: 'none' } },
  { id: 'storage', name: 'STORAGE', style: { text: 'STORAGE', fg: '#e9eef2', bg: '#3a4a5c', border: true, font: 'block', icon: 'none' } },
  { id: 'security', name: 'SECURITY', style: { text: 'SECURITY', fg: '#eaf2ff', bg: '#1d3f7a', border: true, font: 'block', icon: 'star' } },
  { id: 'floor', name: 'Floor number', style: { text: 'FLOOR 2', fg: '#121212', bg: '#e8e2d2', border: true, font: 'block', icon: 'none' } },
  { id: 'arrow', name: 'Direction', style: { text: 'THIS WAY', fg: '#f4f4f4', bg: '#2a2d33', border: true, font: 'block', icon: 'arrow_right' } },
  { id: 'custom', name: 'Custom label', style: { text: 'YOUR TEXT', fg: '#efe7d6', bg: '#4a3527', border: false, font: 'serif', icon: 'none' } },
];

export const SIGN_FONTS: readonly { id: SignFont; name: string; css: string }[] = [
  { id: 'block', name: 'Block letters', css: '800 {px}px "Big Shoulders Display", "Arial Narrow", sans-serif' },
  { id: 'serif', name: 'Old style', css: 'bold {px}px Georgia, "Times New Roman", serif' },
  { id: 'mono', name: 'Typewriter', css: '600 {px}px "JetBrains Mono", "Courier New", monospace' },
  { id: 'hand', name: 'Handwritten', css: 'bold italic {px}px "Segoe Print", "Comic Sans MS", cursive' },
];

export const SIGN_ICONS: readonly { id: SignIcon; name: string }[] = [
  { id: 'none', name: 'No icon' },
  { id: 'arrow_left', name: 'Arrow left' },
  { id: 'arrow_right', name: 'Arrow right' },
  { id: 'arrow_up', name: 'Arrow up' },
  { id: 'arrow_down', name: 'Arrow down' },
  { id: 'warning', name: 'Warning triangle' },
  { id: 'skull', name: 'Skull' },
  { id: 'exit', name: 'Running figure' },
  { id: 'star', name: 'Badge' },
];

/** Sign sizes: width of the board in map units (a cell is 1). Boards are twice as wide as tall. */
export const SIGN_SIZES = { small: 0.5, medium: 0.8, large: 1 } as const;
export type SignSize = keyof typeof SIGN_SIZES;

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const HEX = /^#[0-9a-fA-F]{6}$/;

/** A sign's look, from its object props (anything missing comes from its template). */
export function signStyle(props: Record<string, string | number | boolean>): SignStyle & { size: SignSize; image: string | null } {
  const t = SIGN_TEMPLATES.find((s) => s.id === props.template) ?? SIGN_TEMPLATES[0];
  const font = SIGN_FONTS.some((f) => f.id === props.font) ? (props.font as SignFont) : t.style.font;
  const icon = SIGN_ICONS.some((f) => f.id === props.icon) ? (props.icon as SignIcon) : t.style.icon;
  const size = (props.size as string) in SIGN_SIZES ? (props.size as SignSize) : 'medium';
  return {
    text: str(props.text, t.style.text).slice(0, 80),
    fg: HEX.test(str(props.fg, '')) ? (props.fg as string) : t.style.fg,
    bg: HEX.test(str(props.bg, '')) ? (props.bg as string) : t.style.bg,
    border: typeof props.border === 'boolean' ? props.border : t.style.border,
    font,
    icon,
    size,
    image: typeof props.image === 'string' && props.image ? props.image : null,
  };
}

export const ARTIFACT_ARTS: readonly { id: string; name: string }[] = [
  { id: 'artifact_idol', name: 'Golden idol' },
  { id: 'artifact_orb', name: 'Glowing orb' },
  { id: 'artifact_crystal', name: 'Crystal' },
  { id: 'artifact_tablet', name: 'Stone tablet' },
  { id: 'artifact_skull', name: 'Horned skull' },
  { id: 'artifact_amulet', name: 'Amulet' },
  { id: 'artifact_chip', name: 'Data chip' },
  { id: 'artifact_device', name: 'Strange device' },
];

/** What an artifact is and does, from its object props. */
export interface ArtifactInfo {
  name: string;
  /** One or two lines shown when looking at it. */
  text: string;
  /** Longer text in the inspection window. */
  detail: string;
  /** The sprite in the world (built-in artifact_* or an own sprite). */
  art: string;
  /** A bigger picture for the inspection window (own picture), or null to use the sprite. */
  image: string | null;
  /** It can be taken (otherwise only inspected). */
  collect: boolean;
  /** Taking it gives this key (it unlocks those doors). */
  key: KeyColor | null;
  /** Story sequence shown when it is taken. */
  sequence: string | null;
  /** Own sound played when it is taken. */
  sound: string | null;
}

export function artifactInfo(props: Record<string, string | number | boolean>): ArtifactInfo {
  const key = props.key === 'red' || props.key === 'blue' || props.key === 'yellow' ? props.key : null;
  const s = (k: string) => (typeof props[k] === 'string' && props[k] ? (props[k] as string) : null);
  return {
    name: str(props.name, 'Strange artifact').slice(0, 60) || 'Strange artifact',
    text: str(props.text, '').slice(0, 400),
    detail: str(props.detail, '').slice(0, 4000),
    art: s('art') ?? 'artifact_idol',
    image: s('image'),
    collect: props.collect !== false,
    key,
    sequence: s('sequence'),
    sound: s('sound'),
  };
}

// ---------------------------------------------------------------- defaults

export function emptyStory(): Story {
  return { sequences: [], documents: [], speakers: [], dialogues: [] };
}

export function emptyLevelStory(): LevelStory {
  return { intro: null, outro: null, events: [], cutscenes: [] };
}

export function newSlide(patch: Partial<Slide> = {}): Slide {
  return { id: makeId('sld'), image: null, portrait: null, title: '', text: '', subtext: '', sound: null, narration: null, seconds: 5, fade: true, ...patch };
}

export function newSequence(name: string): StorySequence {
  return {
    id: makeId('seq'),
    name,
    slides: [newSlide({ title: name, text: 'Write what happens here.' })],
    music: null,
    narration: null,
    advance: 'click',
    speak: false,
    voice: '',
    rate: 1,
    skippable: true,
  };
}

export function newDocument(name: string, kind: DocKind = 'note'): StoryDocument {
  return {
    id: makeId('doc'),
    name,
    kind,
    title: name,
    author: '',
    date: '',
    pages: [{ text: 'Write the text here.', image: null }],
    style: docKindInfo(kind).style,
    background: null,
    audio: null,
  };
}

export function newEvent(name: string, kind: TriggerKind = 'start'): GameEvent {
  return { id: makeId('evt'), name, trigger: { kind }, actions: [], once: true };
}

export function newCutscene(name: string): Cutscene {
  return { id: makeId('cut'), name, steps: [], skippable: true };
}

// ---------------------------------------------------------------- descriptions for the editor

export const TRIGGERS: readonly { id: TriggerKind; name: string; needs?: 'area' | 'thing' | 'door' | 'seconds' | 'flag' }[] = [
  { id: 'start', name: 'The map starts' },
  { id: 'enter', name: 'The player walks into an area', needs: 'area' },
  { id: 'use', name: 'The player uses an object (switch, button, computer…)', needs: 'thing' },
  { id: 'door', name: 'A door opens', needs: 'door' },
  { id: 'kill', name: 'An enemy is defeated', needs: 'thing' },
  { id: 'all_killed', name: 'Every enemy is defeated' },
  { id: 'pickup', name: 'An item is picked up', needs: 'thing' },
  { id: 'read', name: 'A document or computer is read', needs: 'thing' },
  { id: 'artifact', name: 'An artifact is collected', needs: 'thing' },
  { id: 'time', name: 'Some seconds after the map starts', needs: 'seconds' },
  { id: 'finish', name: 'The player reaches the exit (before the map ends)' },
  { id: 'flag', name: 'A flag is turned on (by a dialogue or an event)', needs: 'flag' },
];

export const ACTIONS: readonly { id: ActionKind; name: string }[] = [
  { id: 'message', name: 'Show a message' },
  { id: 'dialogue', name: 'Start a dialogue' },
  { id: 'sequence', name: 'Play a story sequence' },
  { id: 'cutscene', name: 'Play a cutscene' },
  { id: 'document', name: 'Show a document' },
  { id: 'door', name: 'Open or close a door' },
  { id: 'show', name: 'Show (spawn) a hidden object or enemy' },
  { id: 'hide', name: 'Hide an object' },
  { id: 'sound', name: 'Play a sound' },
  { id: 'music', name: 'Change the music' },
  { id: 'light', name: 'Change the darkness' },
  { id: 'give', name: 'Give the player an item' },
  { id: 'flag', name: 'Turn a flag on or off' },
  { id: 'end', name: 'Finish the map' },
];

export const STEPS: readonly { id: StepKind; name: string }[] = [
  { id: 'camera', name: 'Move the camera' },
  { id: 'wait', name: 'Wait' },
  { id: 'fade', name: 'Fade to black or back' },
  { id: 'text', name: 'Show a caption' },
  { id: 'walk', name: 'An enemy walks somewhere' },
  ...ACTIONS.filter((a) => a.id !== 'cutscene' && a.id !== 'end' && a.id !== 'sequence' && a.id !== 'document'),
];

/** A new action or step of a kind, with sensible blanks. */
export function blankStep(kind: StepKind): CutsceneStep {
  switch (kind) {
    case 'camera':
      return { do: 'camera', floor: '', x: 0.5, y: 0.5, angle: 0, pitch: 0, seconds: 2 };
    case 'wait':
      return { do: 'wait', seconds: 1 };
    case 'fade':
      return { do: 'fade', out: true, seconds: 1 };
    case 'text':
      return { do: 'text', text: '', seconds: 3 };
    case 'walk':
      return { do: 'walk', thing: '', x: 0.5, y: 0.5 };
    case 'sequence':
    case 'cutscene':
    case 'document':
      return { do: kind, id: '' };
    case 'message':
      return { do: 'message', text: '' };
    case 'sound':
      return { do: 'sound', sound: 'game:switch' };
    case 'music':
      return { do: 'music', asset: null };
    case 'door':
      return { do: 'door', floor: '', x: 0, y: 0, open: true };
    case 'show':
    case 'hide':
      return { do: kind, thing: '' };
    case 'light':
      return { do: 'light', level: 10 };
    case 'give':
      return { do: 'give', item: 'health' };
    case 'dialogue':
      return { do: 'dialogue', id: '' };
    case 'flag':
      return { do: 'flag', flag: '', on: true };
    case 'end':
      return { do: 'end' };
  }
}

// ---------------------------------------------------------------- reading from files

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const idOr = (v: unknown, prefix: string, used: Set<string>) => {
  let id = typeof v === 'string' && v ? v : '';
  if (!id || used.has(id)) id = makeId(prefix);
  used.add(id);
  return id;
};

/** Normalise one asset reference: kept only if `ok` says the asset is the right kind. */
export type AssetCheck = (id: unknown, kind: 'picture' | 'sound') => string | null;

function normPage(raw: unknown, asset: AssetCheck): DocPage {
  const r = isObj(raw) ? raw : {};
  return { text: text(r.text, 20000), image: asset(r.image, 'picture') };
}

function normDocument(raw: unknown, used: Set<string>, asset: AssetCheck): StoryDocument | null {
  if (!isObj(raw)) return null;
  const kind = DOC_KINDS.some((k) => k.id === raw.kind) ? (raw.kind as DocKind) : 'note';
  const pages = Array.isArray(raw.pages) ? raw.pages.slice(0, 100).map((p) => normPage(p, asset)) : [];
  if (!pages.length) pages.push({ text: '', image: null });
  return {
    id: idOr(raw.id, 'doc', used),
    name: text(raw.name, 80, 'Document') || 'Document',
    kind,
    title: text(raw.title, 120),
    author: text(raw.author, 120),
    date: text(raw.date, 80),
    pages,
    style: DOC_STYLES.some((s) => s.id === raw.style) ? (raw.style as DocStyle) : docKindInfo(kind).style,
    background: asset(raw.background, 'picture'),
    audio: asset(raw.audio, 'sound'),
  };
}

function normSlide(raw: unknown, used: Set<string>, asset: AssetCheck): Slide | null {
  if (!isObj(raw)) return null;
  return {
    id: idOr(raw.id, 'sld', used),
    image: asset(raw.image, 'picture'),
    portrait: asset(raw.portrait, 'picture'),
    title: text(raw.title, 200),
    text: text(raw.text, 4000),
    subtext: text(raw.subtext, 400),
    sound: asset(raw.sound, 'sound'),
    narration: asset(raw.narration, 'sound'),
    seconds: num(raw.seconds, 1, 120, 5),
    fade: raw.fade !== false,
  };
}

function normSequence(raw: unknown, used: Set<string>, asset: AssetCheck): StorySequence | null {
  if (!isObj(raw)) return null;
  const slides = Array.isArray(raw.slides)
    ? raw.slides
        .slice(0, 200)
        .map((s) => normSlide(s, used, asset))
        .filter((s): s is Slide => !!s)
    : [];
  if (!slides.length) slides.push(newSlide());
  return {
    id: idOr(raw.id, 'seq', used),
    name: text(raw.name, 80, 'Story') || 'Story',
    slides,
    music: asset(raw.music, 'sound'),
    narration: asset(raw.narration, 'sound'),
    advance: raw.advance === 'timed' || raw.advance === 'narration' ? raw.advance : 'click',
    speak: raw.speak === true,
    voice: text(raw.voice, 200),
    rate: num(raw.rate, 0.5, 2, 1),
    skippable: raw.skippable !== false,
  };
}

export function normalizeStory(raw: unknown, asset: AssetCheck): Story {
  const r = isObj(raw) ? raw : {};
  const used = new Set<string>();
  const sequences = (Array.isArray(r.sequences) ? r.sequences : []).map((s) => normSequence(s, used, asset)).filter((s): s is StorySequence => !!s);
  const documents = (Array.isArray(r.documents) ? r.documents : []).map((d) => normDocument(d, used, asset)).filter((d): d is StoryDocument => !!d);
  const { speakers, dialogues } = normalizeDialogues(r.speakers, r.dialogues, used, asset, (a) => normStep(a, false, asset) as EventAction | null);
  return { sequences, documents, speakers, dialogues };
}

const TRIGGER_KINDS = TRIGGERS.map((t) => t.id);
const ACTION_KINDS = ACTIONS.map((a) => a.id);
const STEP_KINDS = STEPS.map((s) => s.id);

function normArea(raw: unknown): Area | undefined {
  if (!isObj(raw) || typeof raw.floor !== 'string') return undefined;
  const x = Math.round(num(raw.x, 0, 255, 0));
  const y = Math.round(num(raw.y, 0, 255, 0));
  return { floor: raw.floor, x, y, w: Math.round(num(raw.w, 1, 256, 1)), h: Math.round(num(raw.h, 1, 256, 1)) };
}

function normTrigger(raw: unknown): Trigger {
  const r = isObj(raw) ? raw : {};
  const kind = TRIGGER_KINDS.includes(r.kind as TriggerKind) ? (r.kind as TriggerKind) : 'start';
  const t: Trigger = { kind };
  if (kind === 'enter') {
    const a = normArea(r.area);
    if (a) t.area = a;
  }
  if ((kind === 'use' || kind === 'kill' || kind === 'pickup' || kind === 'read' || kind === 'artifact') && typeof r.thing === 'string' && r.thing)
    t.thing = r.thing;
  if (kind === 'door' && isObj(r.door) && typeof r.door.floor === 'string')
    t.door = { floor: r.door.floor, x: Math.round(num(r.door.x, 0, 255, 0)), y: Math.round(num(r.door.y, 0, 255, 0)) };
  if (kind === 'time') t.seconds = num(r.seconds, 0, 3600, 5);
  if (kind === 'flag') t.flag = flagName(text(r.flag, 80));
  return t;
}

/** One action or cutscene step; null when unreadable. Asset and story references are checked later by the caller. */
export function normStep(raw: unknown, allowSteps: boolean, asset: AssetCheck): CutsceneStep | null {
  if (!isObj(raw)) return null;
  const kind = raw.do as StepKind;
  if (!(allowSteps ? STEP_KINDS.includes(kind) || kind === 'sequence' || kind === 'document' || kind === 'end' : ACTION_KINDS.includes(kind as ActionKind)))
    return null;
  const s = text(raw.floor, 80);
  switch (kind) {
    case 'camera':
      return {
        do: 'camera',
        floor: s,
        x: num(raw.x, 0, 256, 0.5),
        y: num(raw.y, 0, 256, 0.5),
        angle: num(raw.angle, -720, 720, 0),
        pitch: num(raw.pitch, -80, 80, 0),
        seconds: num(raw.seconds, 0, 60, 2),
      };
    case 'wait':
      return { do: 'wait', seconds: num(raw.seconds, 0, 60, 1) };
    case 'fade':
      return { do: 'fade', out: raw.out !== false, seconds: num(raw.seconds, 0, 10, 1) };
    case 'text':
      return { do: 'text', text: text(raw.text, 600), seconds: num(raw.seconds, 0.5, 60, 3) };
    case 'walk':
      return { do: 'walk', thing: text(raw.thing, 80), x: num(raw.x, 0, 256, 0.5), y: num(raw.y, 0, 256, 0.5) };
    case 'sequence':
    case 'cutscene':
    case 'document':
      return { do: kind, id: text(raw.id, 80) };
    case 'message':
      return { do: 'message', text: text(raw.text, 600) };
    case 'sound': {
      const v = text(raw.sound, 120);
      return { do: 'sound', sound: v.startsWith('game:') ? v : (asset(v, 'sound') ?? 'game:switch') };
    }
    case 'music':
      return { do: 'music', asset: asset(raw.asset, 'sound') };
    case 'door':
      return { do: 'door', floor: s, x: Math.round(num(raw.x, 0, 255, 0)), y: Math.round(num(raw.y, 0, 255, 0)), open: raw.open !== false };
    case 'show':
    case 'hide':
      return { do: kind, thing: text(raw.thing, 80) };
    case 'light':
      return { do: 'light', level: Math.round(num(raw.level, 0, 100, 10)) };
    case 'give':
      return { do: 'give', item: GIVE_ITEMS.some((g) => g.id === raw.item) ? (raw.item as GiveItem) : 'health' };
    case 'dialogue':
      return { do: 'dialogue', id: text(raw.id, 80) };
    case 'flag':
      return { do: 'flag', flag: flagName(text(raw.flag, 80)), on: raw.on !== false };
    case 'end':
      return { do: 'end' };
  }
  return null;
}

export function normalizeLevelStory(raw: unknown, asset: AssetCheck): LevelStory {
  const r = isObj(raw) ? raw : {};
  const used = new Set<string>();
  const events: GameEvent[] = [];
  for (const e of Array.isArray(r.events) ? r.events.slice(0, 500) : []) {
    if (!isObj(e)) continue;
    events.push({
      id: idOr(e.id, 'evt', used),
      name: text(e.name, 80, 'Event') || 'Event',
      trigger: normTrigger(e.trigger),
      actions: (Array.isArray(e.actions) ? e.actions.slice(0, 50) : []).map((a) => normStep(a, false, asset)).filter((a): a is EventAction => !!a),
      once: e.once !== false,
    });
  }
  const cutscenes: Cutscene[] = [];
  for (const c of Array.isArray(r.cutscenes) ? r.cutscenes.slice(0, 200) : []) {
    if (!isObj(c)) continue;
    cutscenes.push({
      id: idOr(c.id, 'cut', used),
      name: text(c.name, 80, 'Cutscene') || 'Cutscene',
      steps: (Array.isArray(c.steps) ? c.steps.slice(0, 200) : []).map((a) => normStep(a, true, asset)).filter((a): a is CutsceneStep => !!a),
      skippable: c.skippable !== false,
    });
  }
  return {
    intro: typeof r.intro === 'string' && r.intro ? r.intro : null,
    outro: typeof r.outro === 'string' && r.outro ? r.outro : null,
    events,
    cutscenes,
  };
}

/** Story references (sequences, documents) in a map's story that point at nothing: cleared. */
export function dropMissingStoryRefs(ls: LevelStory, story: Story): void {
  const seqs = new Set(story.sequences.map((s) => s.id));
  const docs = new Set(story.documents.map((d) => d.id));
  const cuts = new Set(ls.cutscenes.map((c) => c.id));
  const talks = new Set(story.dialogues.map((d) => d.id));
  if (ls.intro && !seqs.has(ls.intro)) ls.intro = null;
  if (ls.outro && !seqs.has(ls.outro)) ls.outro = null;
  const keep = (a: CutsceneStep) =>
    a.do === 'sequence'
      ? seqs.has(a.id)
      : a.do === 'document'
        ? docs.has(a.id)
        : a.do === 'cutscene'
          ? cuts.has(a.id)
          : a.do === 'dialogue'
            ? talks.has(a.id)
            : true;
  for (const e of ls.events) e.actions = e.actions.filter(keep);
  for (const c of ls.cutscenes) c.steps = c.steps.filter(keep);
}

/** References in dialogue lines (sequences, documents, other dialogues) that point at nothing: cleared. Cutscenes cannot be started from a line. */
export function dropMissingDialogueRefs(story: Story): void {
  const seqs = new Set(story.sequences.map((s) => s.id));
  const docs = new Set(story.documents.map((d) => d.id));
  const talks = new Set(story.dialogues.map((d) => d.id));
  for (const d of story.dialogues)
    for (const l of d.lines)
      l.actions = l.actions.filter((a) =>
        a.do === 'sequence' ? seqs.has(a.id) : a.do === 'document' ? docs.has(a.id) : a.do === 'dialogue' ? talks.has(a.id) : a.do !== 'cutscene',
      );
}

/** A sound id an action refers to, if it is one of the game's own: "game:pistol" → "pistol". */
export function gameSoundOf(sound: string): SoundId | null {
  return sound.startsWith('game:') ? (sound.slice(5) as SoundId) : null;
}
