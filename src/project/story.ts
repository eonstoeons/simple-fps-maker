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
import { flagName, normScope, normalizeDialogues, type Dialogue, type Speaker, type StoryScope } from './dialogue';
import { makeId } from './ids';
import { MAX_MAP_SIZE, type KeyColor } from './types';

// ---------------------------------------------------------------- documents

export type DocKind =
  | 'note'
  | 'journal'
  | 'diary'
  | 'letter'
  | 'medical'
  | 'research'
  | 'classified'
  | 'audio'
  | 'newspaper'
  | 'computer'
  | 'military'
  | 'security'
  | 'incident'
  | 'personnel'
  | 'briefing'
  | 'email'
  | 'radio'
  | 'video'
  | 'footage'
  | 'transcript'
  | 'photo'
  | 'map'
  | 'schematic'
  | 'blueprint'
  | 'lab'
  | 'logbook'
  | 'field'
  | 'evidence'
  | 'scroll'
  | 'tablet'
  | 'charter'
  | 'hologram'
  | 'codex'
  | 'fragment';
export type DocStyle =
  | 'paper'
  | 'aged'
  | 'typed'
  | 'medical'
  | 'classified'
  | 'newspaper'
  | 'screen'
  | 'military'
  | 'security'
  | 'incident'
  | 'personnel'
  | 'briefing'
  | 'email'
  | 'radio'
  | 'video'
  | 'cctv'
  | 'transcript'
  | 'photo'
  | 'map'
  | 'schematic'
  | 'blueprint'
  | 'lab'
  | 'ledger'
  | 'field'
  | 'evidence'
  | 'scroll'
  | 'stone'
  | 'charter'
  | 'hologram'
  | 'codex'
  | 'torn';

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
  /** Only one episode's maps show it (left out: every map, in every episode). */
  scope?: StoryScope;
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
  { id: 'military', name: 'Military report', style: 'military', art: 'doc_folder' },
  { id: 'security', name: 'Security report', style: 'security', art: 'doc_clipboard' },
  { id: 'incident', name: 'Incident report', style: 'incident', art: 'doc_clipboard' },
  { id: 'personnel', name: 'Personnel record', style: 'personnel', art: 'doc_folder' },
  { id: 'briefing', name: 'Mission briefing', style: 'briefing', art: 'doc_folder' },
  { id: 'email', name: 'Email', style: 'email', art: 'doc_tablet' },
  { id: 'radio', name: 'Radio transmission', style: 'radio', art: 'doc_recorder' },
  { id: 'video', name: 'Video recording', style: 'video', art: 'doc_tablet' },
  { id: 'footage', name: 'Security camera footage', style: 'cctv', art: 'doc_tablet' },
  { id: 'transcript', name: 'Transcript or testimony', style: 'transcript', art: 'doc_paper' },
  { id: 'photo', name: 'Photograph', style: 'photo', art: 'doc_paper' },
  { id: 'map', name: 'Map', style: 'map', art: 'doc_paper' },
  { id: 'schematic', name: 'Schematic', style: 'schematic', art: 'doc_folder' },
  { id: 'blueprint', name: 'Blueprint', style: 'blueprint', art: 'doc_paper' },
  { id: 'lab', name: 'Lab report or scientific log', style: 'lab', art: 'doc_clipboard' },
  { id: 'logbook', name: 'Log book (crew or ship)', style: 'ledger', art: 'doc_notebook' },
  { id: 'field', name: 'Field notebook', style: 'field', art: 'doc_notebook' },
  { id: 'evidence', name: 'Evidence file', style: 'evidence', art: 'doc_folder' },
  { id: 'scroll', name: 'Ancient scroll', style: 'scroll', art: 'doc_paper' },
  { id: 'tablet', name: 'Ancient tablet', style: 'stone', art: 'artifact_tablet' },
  { id: 'charter', name: 'Historical document', style: 'charter', art: 'doc_envelope' },
  { id: 'hologram', name: 'Holographic memory', style: 'hologram', art: 'artifact_device' },
  { id: 'codex', name: 'Codex entry (lore)', style: 'codex', art: 'doc_notebook' },
  { id: 'fragment', name: 'Lore fragment', style: 'torn', art: 'doc_paper' },
];

/** Kinds that are spoken: without a recording, the player can listen to the text read by the device voice. */
export const SPOKEN_DOC_KINDS: readonly DocKind[] = ['audio', 'radio', 'video', 'footage', 'hologram'];
/** Kinds the journal lists under Codex (lore) rather than Documents. */
export const CODEX_DOC_KINDS: readonly DocKind[] = ['codex', 'fragment'];

export const DOC_STYLES: readonly { id: DocStyle; name: string }[] = [
  { id: 'paper', name: 'White paper' },
  { id: 'aged', name: 'Old paper' },
  { id: 'typed', name: 'Typed report' },
  { id: 'medical', name: 'Medical form' },
  { id: 'classified', name: 'Classified' },
  { id: 'newspaper', name: 'Newspaper' },
  { id: 'screen', name: 'Computer screen' },
  { id: 'military', name: 'Military form' },
  { id: 'security', name: 'Security report form' },
  { id: 'incident', name: 'Incident report form' },
  { id: 'personnel', name: 'Personnel file' },
  { id: 'briefing', name: 'Mission briefing' },
  { id: 'email', name: 'Email window' },
  { id: 'radio', name: 'Radio log' },
  { id: 'video', name: 'Video player' },
  { id: 'cctv', name: 'Security camera' },
  { id: 'transcript', name: 'Transcript (numbered lines)' },
  { id: 'photo', name: 'Photograph' },
  { id: 'map', name: 'Folded map' },
  { id: 'schematic', name: 'Engineering grid' },
  { id: 'blueprint', name: 'Blueprint' },
  { id: 'lab', name: 'Graph paper' },
  { id: 'ledger', name: 'Log book' },
  { id: 'field', name: 'Field notebook' },
  { id: 'evidence', name: 'Evidence folder' },
  { id: 'scroll', name: 'Scroll' },
  { id: 'stone', name: 'Carved stone' },
  { id: 'charter', name: 'Old charter' },
  { id: 'hologram', name: 'Hologram' },
  { id: 'codex', name: 'Codex page' },
  { id: 'torn', name: 'Torn page' },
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
  /** Device voice name ('' = the device's default), or a voice type matched on the player's device: '@female', '@male', '@female:2'… (voices.ts). */
  voice: string;
  /** Speaking speed, 0.5 to 2. */
  rate: number;
  /** Players may skip it. */
  skippable: boolean;
  /** Only one episode's maps play it (left out: every map; an episode's own intro and ending play whatever it says). */
  scope?: StoryScope;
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

export type TriggerKind =
  'start' | 'enter' | 'use' | 'door' | 'kill' | 'all_killed' | 'pickup' | 'read' | 'artifact' | 'time' | 'finish' | 'flag' | 'checkpoint';

export interface Trigger {
  kind: TriggerKind;
  /** enter: where. */
  area?: Area;
  /** use, kill, pickup, read, artifact, checkpoint: which placed object (absent = any). */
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
  /** `level`: how dark, in % of the map's own light taken away (0: as built, 100: black but for the flashlight and lamps). */
  | { do: 'light'; level: number }
  | { do: 'give'; item: GiveItem }
  /** Start a dialogue (in a cutscene, the cutscene waits for it). */
  | { do: 'dialogue'; id: string }
  /** Turn a flag on or off (dialogues and events can check flags). */
  | { do: 'flag'; flag: string; on: boolean }
  | { do: 'end' }
  /**
   * Leave the map for another episode (its first map, or `level` in it) or another map (null: not picked). The map ends
   * as at its exit; then, when the episode changes, its ending, `transition` (a story sequence) and the next one's intro.
   */
  | { do: 'goto'; episode: string | null; level: string | null; transition: string | null };

/** Where a "go to" action leads. */
export type GotoTarget = Omit<Extract<EventAction, { do: 'goto' }>, 'do'>;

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

/** What finishes an objective. */
export type GoalKind = 'take' | 'kill' | 'kill_all' | 'reach' | 'read' | 'collect_all' | 'secrets' | 'flag' | 'event' | 'exit';

export const GOALS: readonly { id: GoalKind; name: string; needs?: 'thing' | 'flag' | 'event' }[] = [
  { id: 'take', name: 'Pick up or take an object', needs: 'thing' },
  { id: 'kill', name: 'Defeat an enemy', needs: 'thing' },
  { id: 'kill_all', name: 'Defeat every enemy' },
  { id: 'reach', name: 'Get to an object (within 2 cells)', needs: 'thing' },
  { id: 'read', name: 'Read a document or computer', needs: 'thing' },
  { id: 'collect_all', name: 'Collect every artifact' },
  { id: 'secrets', name: 'Find every secret area' },
  { id: 'flag', name: 'A flag is turned on (by a dialogue or an event)', needs: 'flag' },
  { id: 'event', name: 'An event on this map happens', needs: 'event' },
  { id: 'exit', name: 'Reach the exit (put it last)' },
];

/**
 * One thing to do on a map, shown on the HUD ("Find the red key"). Objectives
 * finish by themselves when their goal happens; the HUD then shows the next one.
 */
export interface Objective {
  id: string;
  /** What the player reads, in plain words. */
  text: string;
  goal: GoalKind;
  /** The placed object it is about (take, kill, reach, read). Other goals can name one too, for the marker. */
  thing: string | null;
  /** flag: the flag to wait for. */
  flag: string | null;
  /** event: the id of an event on this map. */
  event: string | null;
  /** A side objective: shown from the start, and the chain does not wait for it. */
  optional: boolean;
  /** Point a marker at its object (on screen and on the compass). */
  marker: boolean;
}

/** A map's story: what plays when it starts and ends, its events and cutscenes, its objectives. */
export interface LevelStory {
  /** Story sequence shown before the map starts. */
  intro: string | null;
  /** Story sequence shown when the map is finished. */
  outro: string | null;
  events: GameEvent[];
  cutscenes: Cutscene[];
  /** Things to do, in order (missing in older projects: none). */
  objectives?: Objective[];
  /** true (the default): a chain, one objective at a time in order. false: all of them at once. */
  chain?: boolean;
}

export function newObjective(text: string, goal: GoalKind = 'exit', patch: Partial<Omit<Objective, 'id'>> = {}): Objective {
  return { id: makeId('obj'), text, goal, thing: null, flag: null, event: null, optional: false, marker: true, ...patch };
}

/**
 * Which objectives show now: in a chain, those done, the first one not done
 * (and side objectives); otherwise all of them. `done` holds finished ids.
 */
export function visibleObjectives(list: readonly Objective[], chain: boolean, done: ReadonlySet<string>): Objective[] {
  if (!chain) return [...list];
  const out: Objective[] = [];
  let open = false;
  for (const o of list) {
    if (o.optional || done.has(o.id)) out.push(o);
    else if (!open) {
      out.push(o);
      open = true;
    }
  }
  return out;
}

/** The objective to point at next: the first visible required one not done (else a side one). */
export function currentObjective(list: readonly Objective[], chain: boolean, done: ReadonlySet<string>): Objective | null {
  const open = visibleObjectives(list, chain, done).filter((o) => !done.has(o.id));
  return open.find((o) => !o.optional) ?? open[0] ?? null;
}

/** The project's story library: sequences, documents, speakers and dialogues can be used on any map. */
export interface Story {
  sequences: StorySequence[];
  documents: StoryDocument[];
  speakers: Speaker[];
  dialogues: Dialogue[];
}

// ---------------------------------------------------------------- signs and artifacts (object props)

export type SignTemplate =
  | 'exit'
  | 'room'
  | 'warning'
  | 'danger'
  | 'restricted'
  | 'storage'
  | 'security'
  | 'floor'
  | 'arrow'
  | 'notice'
  | 'poster'
  | 'recruit'
  | 'wanted'
  | 'biohazard'
  | 'radiation'
  | 'voltage'
  | 'quarantine'
  | 'scrawl'
  | 'plaque'
  | 'street'
  | 'stone'
  | 'sector'
  | 'custom';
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
  { id: 'room', name: 'Room name (plain)', style: { text: 'OFFICE', fg: '#f1f4f7', bg: '#2d343c', border: true, font: 'block', icon: 'none' } },
  { id: 'warning', name: 'WARNING', style: { text: 'WARNING', fg: '#17140a', bg: '#f2c230', border: true, font: 'block', icon: 'warning' } },
  { id: 'danger', name: 'DANGER', style: { text: 'DANGER', fg: '#fff5f2', bg: '#b3221b', border: true, font: 'block', icon: 'skull' } },
  { id: 'restricted', name: 'RESTRICTED AREA', style: { text: 'RESTRICTED\nAREA', fg: '#fff5f2', bg: '#7d1d1a', border: true, font: 'block', icon: 'none' } },
  { id: 'storage', name: 'STORAGE', style: { text: 'STORAGE', fg: '#e9eef2', bg: '#3a4a5c', border: true, font: 'block', icon: 'none' } },
  { id: 'security', name: 'SECURITY', style: { text: 'SECURITY', fg: '#eaf2ff', bg: '#1d3f7a', border: true, font: 'block', icon: 'star' } },
  { id: 'floor', name: 'Floor number', style: { text: 'FLOOR 2', fg: '#121212', bg: '#e8e2d2', border: true, font: 'block', icon: 'none' } },
  { id: 'arrow', name: 'Direction', style: { text: 'THIS WAY', fg: '#f4f4f4', bg: '#2a2d33', border: true, font: 'block', icon: 'arrow_right' } },
  { id: 'notice', name: 'Notice', style: { text: 'NOTICE\nPASS HOLDERS ONLY', fg: '#7a1410', bg: '#f3f0e6', border: true, font: 'block', icon: 'warning' } },
  { id: 'poster', name: 'Poster', style: { text: 'HAVE YOU SEEN\nTHIS PERSON?', fg: '#1b1a17', bg: '#e6dcc3', border: false, font: 'serif', icon: 'none' } },
  { id: 'recruit', name: 'Recruitment poster', style: { text: 'ENLIST\nTODAY', fg: '#f6ecd2', bg: '#9b1d1b', border: true, font: 'block', icon: 'star' } },
  { id: 'wanted', name: 'Wanted poster', style: { text: 'WANTED\nDEAD OR ALIVE', fg: '#3a2312', bg: '#d9c18f', border: true, font: 'serif', icon: 'skull' } },
  { id: 'biohazard', name: 'BIOHAZARD', style: { text: 'BIOHAZARD', fg: '#121212', bg: '#ef7d1a', border: true, font: 'block', icon: 'warning' } },
  { id: 'radiation', name: 'RADIATION', style: { text: 'RADIATION\nAREA', fg: '#4a1238', bg: '#f4d70f', border: true, font: 'block', icon: 'warning' } },
  { id: 'voltage', name: 'HIGH VOLTAGE', style: { text: 'HIGH\nVOLTAGE', fg: '#f4d70f', bg: '#151515', border: true, font: 'block', icon: 'warning' } },
  { id: 'quarantine', name: 'QUARANTINE', style: { text: 'QUARANTINE\nKEEP OUT', fg: '#fff3ef', bg: '#5b1414', border: true, font: 'mono', icon: 'skull' } },
  { id: 'scrawl', name: 'Scrawled message', style: { text: 'GO BACK', fg: '#a3150f', bg: '#2a2622', border: false, font: 'hand', icon: 'none' } },
  { id: 'plaque', name: 'Brass plaque', style: { text: 'ROOM 101', fg: '#2b1d08', bg: '#c49a3c', border: true, font: 'serif', icon: 'none' } },
  { id: 'street', name: 'Street sign', style: { text: 'MAIN ST', fg: '#f4f7fb', bg: '#1d4f9c', border: true, font: 'block', icon: 'none' } },
  { id: 'stone', name: 'Carved stone', style: { text: 'HERE THE OLD\nKINGS SLEEP', fg: '#2e2b26', bg: '#8a857a', border: false, font: 'serif', icon: 'none' } },
  { id: 'sector', name: 'Sector marker', style: { text: 'SECTOR 7', fg: '#7ff3ff', bg: '#0d1a22', border: true, font: 'mono', icon: 'arrow_right' } },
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

/** Words that say "exit" (a few languages too). */
const EXIT_WORDS = /\b(exit|way out|salida|sortie|ausgang|uscita|uitgang|utgang)\b|sa[ií]da|wyj[sś]cie|выход|出口|非常口/i;

/**
 * The template a sign's look comes from: the kind picked for it; with none picked (a new sign starts so), EXIT while its
 * words say so (or it has none), else a plain board: "STORAGE" never wears the emergency exit's green and running figure.
 */
export function signTemplateOf(props: Record<string, string | number | boolean>): (typeof SIGN_TEMPLATES)[number] {
  const picked = SIGN_TEMPLATES.find((s) => s.id === props.template);
  if (picked) return picked;
  const text = typeof props.text === 'string' ? props.text : '';
  return !text.trim() || EXIT_WORDS.test(text) ? SIGN_TEMPLATES[0] : SIGN_TEMPLATES.find((s) => s.id === 'room')!;
}

/** A sign's look, from its object props (anything missing comes from its template). */
export function signStyle(props: Record<string, string | number | boolean>): SignStyle & { size: SignSize; image: string | null } {
  const t = signTemplateOf(props);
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
  return { intro: null, outro: null, events: [], cutscenes: [], objectives: [], chain: true };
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

/** A new document. The editor starts it with an empty page (`text` ''), the box showing a hint to write over. */
export function newDocument(name: string, kind: DocKind = 'note', text = 'Write the text here.'): StoryDocument {
  return {
    id: makeId('doc'),
    name,
    kind,
    title: name,
    author: '',
    date: '',
    pages: [{ text, image: null }],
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
  { id: 'checkpoint', name: 'A checkpoint is reached', needs: 'thing' },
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
  { id: 'goto', name: 'Go to another episode or map' },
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
      // STY-66: a new "Play a sound" starts on a chime that suits a story moment, not a weapon sound ("Changing weapon").
      return { do: 'sound', sound: 'game:secret' };
    case 'music':
      return { do: 'music', asset: null };
    case 'door':
      return { do: 'door', floor: '', x: 0, y: 0, open: true };
    case 'show':
    case 'hide':
      return { do: kind, thing: '' };
    case 'light':
      // "N% dark": half the map's light gone at first (0 brings it back).
      return { do: 'light', level: 50 };
    case 'give':
      return { do: 'give', item: 'health' };
    case 'dialogue':
      return { do: 'dialogue', id: '' };
    case 'flag':
      return { do: 'flag', flag: '', on: true };
    case 'end':
      return { do: 'end' };
    case 'goto':
      return { do: 'goto', episode: null, level: null, transition: null };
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
    ...scoped(raw.scope),
  };
}

/** `{ scope }` when a file gives one, else nothing (so older items read back exactly as they were). */
const scoped = (raw: unknown): { scope?: StoryScope } => {
  const scope = normScope(raw);
  return scope ? { scope } : {};
};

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
    ...scoped(raw.scope),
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
  const x = Math.round(num(raw.x, 0, MAX_MAP_SIZE - 1, 0));
  const y = Math.round(num(raw.y, 0, MAX_MAP_SIZE - 1, 0));
  return { floor: raw.floor, x, y, w: Math.round(num(raw.w, 1, MAX_MAP_SIZE, 1)), h: Math.round(num(raw.h, 1, MAX_MAP_SIZE, 1)) };
}

function normTrigger(raw: unknown): Trigger {
  const r = isObj(raw) ? raw : {};
  const kind = TRIGGER_KINDS.includes(r.kind as TriggerKind) ? (r.kind as TriggerKind) : 'start';
  const t: Trigger = { kind };
  if (kind === 'enter') {
    const a = normArea(r.area);
    if (a) t.area = a;
  }
  if (
    (kind === 'use' || kind === 'kill' || kind === 'pickup' || kind === 'read' || kind === 'artifact' || kind === 'checkpoint') &&
    typeof r.thing === 'string' &&
    r.thing
  )
    t.thing = r.thing;
  if (kind === 'door' && isObj(r.door) && typeof r.door.floor === 'string')
    t.door = { floor: r.door.floor, x: Math.round(num(r.door.x, 0, MAX_MAP_SIZE - 1, 0)), y: Math.round(num(r.door.y, 0, MAX_MAP_SIZE - 1, 0)) };
  if (kind === 'time') t.seconds = num(r.seconds, 0, 3600, 5);
  if (kind === 'flag') t.flag = flagName(text(r.flag, 80));
  return t;
}

/** One action or cutscene step; null when unreadable. Asset and story references are checked later by the caller. */
export function normStep(raw: unknown, allowSteps: boolean, asset: AssetCheck): CutsceneStep | null {
  if (!isObj(raw)) return null;
  const kind = raw.do as StepKind;
  // A cutscene step can start another cutscene (the editor does not offer it, but it plays, so it is kept).
  if (
    !(allowSteps
      ? STEP_KINDS.includes(kind) || kind === 'sequence' || kind === 'document' || kind === 'end' || kind === 'cutscene'
      : ACTION_KINDS.includes(kind as ActionKind))
  )
    return null;
  const s = text(raw.floor, 80);
  switch (kind) {
    case 'camera':
      return {
        do: 'camera',
        floor: s,
        x: num(raw.x, 0, MAX_MAP_SIZE, 0.5),
        y: num(raw.y, 0, MAX_MAP_SIZE, 0.5),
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
      return { do: 'walk', thing: text(raw.thing, 80), x: num(raw.x, 0, MAX_MAP_SIZE, 0.5), y: num(raw.y, 0, MAX_MAP_SIZE, 0.5) };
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
      return {
        do: 'door',
        floor: s,
        x: Math.round(num(raw.x, 0, MAX_MAP_SIZE - 1, 0)),
        y: Math.round(num(raw.y, 0, MAX_MAP_SIZE - 1, 0)),
        open: raw.open !== false,
      };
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
    case 'goto': {
      const ref = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 80) : null);
      return { do: 'goto', episode: ref(raw.episode), level: ref(raw.level), transition: ref(raw.transition) };
    }
  }
  return null;
}

/** Events read back from a file (up to `max`). */
function normEvents(raw: unknown, used: Set<string>, asset: AssetCheck, max: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const e of Array.isArray(raw) ? raw.slice(0, max) : []) {
    if (!isObj(e)) continue;
    events.push({
      id: idOr(e.id, 'evt', used),
      name: text(e.name, 80, 'Event') || 'Event',
      trigger: normTrigger(e.trigger),
      actions: (Array.isArray(e.actions) ? e.actions.slice(0, 50) : []).map((a) => normStep(a, false, asset)).filter((a): a is EventAction => !!a),
      once: e.once !== false,
    });
  }
  return events;
}

export function normalizeLevelStory(raw: unknown, asset: AssetCheck): LevelStory {
  const r = isObj(raw) ? raw : {};
  const used = new Set<string>();
  const events = normEvents(r.events, used, asset, 500);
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
  const objectives: Objective[] = [];
  for (const o of Array.isArray(r.objectives) ? r.objectives.slice(0, 100) : []) {
    const n = normObjective(o, used);
    if (n) objectives.push(n);
  }
  // Event goals must name an event of this map.
  const eventIds = new Set(events.map((e) => e.id));
  for (const o of objectives) if (o.goal === 'event' && o.event && !eventIds.has(o.event)) o.event = null;
  return {
    intro: typeof r.intro === 'string' && r.intro ? r.intro : null,
    outro: typeof r.outro === 'string' && r.outro ? r.outro : null,
    events,
    cutscenes,
    objectives,
    chain: r.chain !== false,
  };
}

const GOAL_KINDS = GOALS.map((g) => g.id);

function normObjective(raw: unknown, used: Set<string>): Objective | null {
  if (!isObj(raw)) return null;
  const goal = GOAL_KINDS.includes(raw.goal as GoalKind) ? (raw.goal as GoalKind) : 'exit';
  const ref = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 80) : null);
  const flag = ref(raw.flag);
  return {
    id: idOr(raw.id, 'obj', used),
    text: text(raw.text, 200, 'Objective') || 'Objective',
    goal,
    thing: ref(raw.thing),
    flag: flag ? flagName(flag) || null : null,
    event: ref(raw.event),
    optional: raw.optional === true,
    marker: raw.marker !== false,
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
  for (const e of ls.events) e.actions = e.actions.filter(keep).map((a) => keptTransition(a, seqs));
  for (const c of ls.cutscenes) c.steps = c.steps.filter(keep).map((a) => keptTransition(a, seqs));
}

/** A "go to" whose story sequence in between was deleted: it goes on without one. */
function keptTransition<T extends CutsceneStep>(a: T, seqs: ReadonlySet<string>): T {
  return a.do === 'goto' && a.transition && !seqs.has(a.transition) ? { ...a, transition: null } : a;
}

/**
 * References in dialogue lines and choices (sequences, documents, other dialogues, cutscenes) that point at nothing:
 * cleared. A line's cutscene is one of a map's (`cutscenes`: every map's cutscene ids; without it, they are kept).
 */
export function dropMissingDialogueRefs(story: Story, cutscenes?: ReadonlySet<string>): void {
  const seqs = new Set(story.sequences.map((s) => s.id));
  const docs = new Set(story.documents.map((d) => d.id));
  const talks = new Set(story.dialogues.map((d) => d.id));
  const keep = (a: EventAction) =>
    a.do === 'sequence'
      ? seqs.has(a.id)
      : a.do === 'document'
        ? docs.has(a.id)
        : a.do === 'dialogue'
          ? talks.has(a.id)
          : a.do === 'cutscene'
            ? !cutscenes || cutscenes.has(a.id)
            : true;
  for (const d of story.dialogues)
    for (const l of d.lines) {
      l.actions = l.actions.filter(keep).map((a) => keptTransition(a, seqs));
      for (const c of l.choices) if (c.actions) c.actions = c.actions.filter(keep).map((a) => keptTransition(a, seqs));
    }
}

/** What has events (a map, an episode) and maybe cutscenes (a map). */
export type StoryHolder = { story: { events: readonly GameEvent[]; cutscenes?: readonly Cutscene[] } };

/** Every action of a project's story: its maps' (and episodes') events and cutscene steps, and its dialogue lines and choices. */
export function* storyActions(levels: readonly StoryHolder[], story: Story): Generator<CutsceneStep> {
  for (const l of levels) {
    for (const e of l.story.events) yield* e.actions;
    for (const c of l.story.cutscenes ?? []) yield* c.steps;
  }
  for (const d of story.dialogues)
    for (const line of d.lines) {
      yield* line.actions;
      for (const c of line.choices) yield* c.actions ?? [];
    }
}

/**
 * "Go to" actions that name an episode or a map no longer in the project: that part is cleared (the checker then
 * says the action goes nowhere). The action itself is kept, so nothing the creator made goes without a word.
 */
export function dropMissingGotos(levels: readonly StoryHolder[], story: Story, episodes: ReadonlySet<string>, maps: ReadonlySet<string>): void {
  for (const a of storyActions(levels, story)) {
    if (a.do !== 'goto') continue;
    if (a.episode && !episodes.has(a.episode)) a.episode = null;
    if (a.level && !maps.has(a.level)) a.level = null;
  }
}

// ---------------------------------------------------------------- episodes: their own story, and story items for one episode

/** An episode's own story: events that run on every one of its maps, as each map's own do (missing in older projects: none). */
export interface EpisodeStory {
  events: GameEvent[];
}

/** What an episode's events can wait for: nothing that belongs to one map. */
export const EPISODE_TRIGGERS: readonly TriggerKind[] = ['start', 'time', 'all_killed', 'finish', 'flag'];
/** What they can do: nothing that needs a place, an object or a cutscene of one map. */
export const EPISODE_ACTIONS: readonly ActionKind[] = ['message', 'dialogue', 'sequence', 'document', 'sound', 'music', 'light', 'give', 'flag', 'end', 'goto'];

/** An episode's story read back from a file; undefined when it has no events (as in older projects). */
export function normalizeEpisodeStory(raw: unknown, asset: AssetCheck): EpisodeStory | undefined {
  const r = isObj(raw) ? raw : {};
  const events = normEvents(r.events, new Set(), asset, 200)
    .filter((e) => EPISODE_TRIGGERS.includes(e.trigger.kind))
    .map((e) => ({ ...e, actions: e.actions.filter((a) => EPISODE_ACTIONS.includes(a.do)) }));
  return events.length ? { events } : undefined;
}

/** An episode's events as a map's story, for the checks and clean-ups made for maps' stories. */
export function episodeStoryAsLevel(es: EpisodeStory): LevelStory {
  return { intro: null, outro: null, events: es.events, cutscenes: [], objectives: [], chain: true };
}

/** May a story item (dialogue, document, sequence) play in `episode` (null: a map played outside any episode)? */
export function inScope(item: { scope?: StoryScope }, episode: string | null): boolean {
  return !item.scope || item.scope.episode === episode;
}

/** The story library a map sees when it is played in `episode`: shared items and that episode's own (the same object when none is scoped). */
export function scopedStory(story: Story, episode: string | null): Story {
  const all = [...story.dialogues, ...story.documents, ...story.sequences];
  if (!all.some((x) => x.scope)) return story;
  const ok = (x: { scope?: StoryScope }) => inScope(x, episode);
  return { ...story, dialogues: story.dialogues.filter(ok), documents: story.documents.filter(ok), sequences: story.sequences.filter(ok) };
}

/** Story items for an episode that is no longer in the project: shared again (nothing is lost). */
export function dropMissingScopes(story: Story, episodes: ReadonlySet<string>): void {
  for (const x of [...story.dialogues, ...story.documents, ...story.sequences]) if (x.scope && !episodes.has(x.scope.episode)) delete x.scope;
}

/** A sound id an action refers to, if it is one of the game's own: "game:pistol" → "pistol". */
export function gameSoundOf(sound: string): SoundId | null {
  return sound.startsWith('game:') ? (sound.slice(5) as SoundId) : null;
}
