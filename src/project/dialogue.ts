/**
 * Dialogue and narration: people (speakers) say lines in a box at the bottom
 * of the game, with a typewriter, their name, a portrait or an intercom look,
 * and a voice (the device's speech, a recording, or none). A line can offer
 * the player choices; choices and lines jump to other lines, need conditions
 * (a flag, a key, an enemy defeated) and set flags. Events, cutscenes, people
 * standing in the map (NPCs) and scripts start dialogues.
 *
 * Speakers and dialogues belong to the project (every map can use them), next
 * to the story sequences and documents. Everything is plain JSON.
 */
import { makeId } from './ids';
import type { AssetCheck, EventAction } from './story';
import type { KeyColor } from './types';

// ---------------------------------------------------------------- speakers

/** box: a dialogue box with the speaker's portrait. radio: an intercom or radio voice with no face. */
export type SpeakerStyle = 'box' | 'radio';

export interface Speaker {
  id: string;
  name: string;
  /** The colour of the name. */
  color: string;
  /** Own picture (a sprite or texture) shown beside their lines. */
  portrait: string | null;
  style: SpeakerStyle;
  /** Read their lines aloud with the player's device voice (when a line has no recording). */
  speak: boolean;
  /** Device voice name ('' = the device's default), or a voice type matched on the player's device: '@female', '@male', '@female:2'… (voices.ts). */
  voice: string;
  /** 0 to 2 (1 = normal). */
  pitch: number;
  /** 0.5 to 2 (1 = normal). */
  rate: number;
  /** A gritty radio sound: static and clicks round the voice; recordings are filtered too. */
  radio: boolean;
}

export const SPEAKER_STYLES: readonly { id: SpeakerStyle; name: string }[] = [
  { id: 'box', name: 'Dialogue box (with a portrait)' },
  { id: 'radio', name: 'Radio or intercom (no face)' },
];

// ---------------------------------------------------------------- dialogues

/** Something that must be true for a line or a choice to be used. */
export type Condition =
  | { if: 'flag'; flag: string }
  | { if: 'no_flag'; flag: string }
  | { if: 'key'; key: KeyColor }
  /** A placed enemy has been defeated. */
  | { if: 'killed'; thing: string };

export type ConditionKind = Condition['if'];

export const CONDITIONS: readonly { id: ConditionKind; name: string }[] = [
  { id: 'flag', name: 'A flag is set' },
  { id: 'no_flag', name: 'A flag is not set' },
  { id: 'key', name: 'The player has a key' },
  { id: 'killed', name: 'An enemy has been defeated' },
];

/** Turn a flag on or off. Flags are names ("met_the_guard"); they last for the whole game. */
export interface FlagSet {
  flag: string;
  on: boolean;
}

export interface DialogueChoice {
  id: string;
  text: string;
  /** The line it goes to (null: the dialogue ends). */
  goto: string | null;
  /** Only offered when this is true. */
  when: Condition | null;
  set: FlagSet[];
  /** Things that happen when it is picked (after its flags): open a door, go to another episode… (missing in older projects: none). */
  actions?: EventAction[];
}

/** Where a line goes after it is said: the next line in the list, a line by id, or the end. */
export type LineNext = 'next' | 'end' | string;

export interface DialogueLine {
  id: string;
  /** Speaker id (null: a narrator, with no name). */
  speaker: string | null;
  text: string;
  /** A recording of this line (own sound), used instead of the device voice. */
  audio: string | null;
  /** Say it aloud (the recording, or the speaker's device voice). Off: text only. */
  voiced: boolean;
  /** Skipped when this is not true. */
  when: Condition | null;
  set: FlagSet[];
  /** Things that happen when the line appears (open a door, give an item…). */
  actions: EventAction[];
  /** The player picks one of these after the line. */
  choices: DialogueChoice[];
  next: LineNext;
}

export interface Dialogue {
  id: string;
  name: string;
  lines: DialogueLine[];
  /** Freeze the game while it plays (off: it plays over the action and goes on by itself). */
  pause: boolean;
  skippable: boolean;
  /** Only one episode's maps can start it (left out: every map, in every episode). */
  scope?: StoryScope;
}

/** Who a story item (dialogue, document, story sequence) is for: one episode's maps. Left out: every episode, as before. */
export interface StoryScope {
  episode: string;
}

/** A scope read back from a file (null: shared). The episode is checked later: a deleted one makes the item shared. */
export function normScope(raw: unknown): StoryScope | null {
  return typeof raw === 'object' && raw !== null && typeof (raw as { episode?: unknown }).episode === 'string' && (raw as { episode: string }).episode
    ? { episode: (raw as { episode: string }).episode.slice(0, 80) }
    : null;
}

// ---------------------------------------------------------------- defaults

export function newSpeaker(name: string, patch: Partial<Speaker> = {}): Speaker {
  return { id: makeId('spk'), name, color: '#ffcf5a', portrait: null, style: 'box', speak: true, voice: '', pitch: 1, rate: 1, radio: false, ...patch };
}

export function newLine(patch: Partial<DialogueLine> = {}): DialogueLine {
  return { id: makeId('lin'), speaker: null, text: '', audio: null, voiced: true, when: null, set: [], actions: [], choices: [], next: 'next', ...patch };
}

export function newChoice(text: string, patch: Partial<DialogueChoice> = {}): DialogueChoice {
  return { id: makeId('chc'), text, goto: null, when: null, set: [], actions: [], ...patch };
}

export function newDialogue(name: string, patch: Partial<Dialogue> = {}): Dialogue {
  return { id: makeId('dlg'), name, lines: [], pause: true, skippable: true, ...patch };
}

/** A flag name as stored: lower case, letters, digits and underscores. */
export function flagName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

// ---------------------------------------------------------------- playing a dialogue

/** What the game knows when a dialogue asks. */
export interface DialogueWorld {
  flag(name: string): boolean;
  hasKey(k: KeyColor): boolean;
  killed(thing: string): boolean;
  setFlag(name: string, on: boolean): void;
  act(a: EventAction): void;
}

export function conditionMet(c: Condition | null, w: DialogueWorld): boolean {
  if (!c) return true;
  switch (c.if) {
    case 'flag':
      return w.flag(c.flag);
    case 'no_flag':
      return !w.flag(c.flag);
    case 'key':
      return w.hasKey(c.key);
    case 'killed':
      return w.killed(c.thing);
  }
}

/** The most lines passed over in a row (their conditions not met) before a dialogue is stopped: a loop with no way out. */
const MAX_STEPS = 500;

/**
 * One dialogue being played: which line is up, and which choices it offers.
 * The game owns one while a dialogue runs; the screen shows `line` and calls
 * `next()` or `choose(i)`.
 */
export class DialogueRun {
  line: DialogueLine | null = null;
  /** The choices offered with the current line (their conditions met). */
  choices: DialogueChoice[] = [];
  /** Lines said so far (ids), in order. */
  readonly said: string[] = [];

  /** `start` false: nothing is said until `begin()` (the game keeps the run first, so what its first line starts waits for it). */
  constructor(
    readonly dialogue: Dialogue,
    private world: DialogueWorld,
    start = true,
  ) {
    if (start) this.enter(0);
  }

  /** Say the first line (for a run made with `start` false). */
  begin(): void {
    this.enter(0);
  }

  /**
   * Go through the rest without showing it: each line still sets its flags and does its actions. It stops at a line
   * with choices, which is still shown (only the player answers it). Returns whether the dialogue is over.
   */
  rest(): boolean {
    for (let n = 0; this.line && !this.choices.length && n < MAX_STEPS; n++) this.next();
    if (!this.choices.length) this.stop();
    return this.done;
  }

  get done(): boolean {
    return this.line === null;
  }

  private indexOf(id: string): number {
    return this.dialogue.lines.findIndex((l) => l.id === id);
  }

  /** Show line i, or the first after it whose condition is met. */
  private enter(i: number): void {
    const lines = this.dialogue.lines;
    let steps = 0;
    while (i >= 0 && i < lines.length && steps++ < MAX_STEPS) {
      const l = lines[i];
      if (!conditionMet(l.when, this.world)) {
        // A line that is not said goes where it would have gone.
        i = this.after(i);
        continue;
      }
      this.line = l;
      this.said.push(l.id);
      for (const s of l.set) this.world.setFlag(s.flag, s.on);
      for (const a of l.actions) this.world.act(a);
      this.choices = l.choices.filter((c) => conditionMet(c.when, this.world));
      return;
    }
    this.line = null;
    this.choices = [];
  }

  /** The index of the line after line i (-1: the end). */
  private after(i: number): number {
    const n = this.dialogue.lines[i].next;
    if (n === 'end') return -1;
    if (n === 'next') return i + 1;
    return this.indexOf(n);
  }

  /** Go on from a line with no choices (with choices, `choose` goes on). */
  next(): void {
    if (!this.line) return;
    if (this.choices.length) return;
    this.enter(this.after(this.indexOf(this.line.id)));
  }

  /** Pick choice i of those offered. */
  choose(i: number): boolean {
    const c = this.choices[i];
    if (!this.line || !c) return false;
    for (const s of c.set) this.world.setFlag(s.flag, s.on);
    for (const a of c.actions ?? []) this.world.act(a);
    this.enter(c.goto ? this.indexOf(c.goto) : -1);
    return true;
  }

  /** End it now. */
  stop(): void {
    this.line = null;
    this.choices = [];
  }
}

// ---------------------------------------------------------------- reading from files

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const HEX = /^#[0-9a-fA-F]{6}$/;
const idOr = (v: unknown, prefix: string, used: Set<string>) => {
  let id = typeof v === 'string' && v ? v : '';
  if (!id || used.has(id)) id = makeId(prefix);
  used.add(id);
  return id;
};

export function normCondition(raw: unknown): Condition | null {
  if (!isObj(raw)) return null;
  if ((raw.if === 'flag' || raw.if === 'no_flag') && typeof raw.flag === 'string' && flagName(raw.flag)) return { if: raw.if, flag: flagName(raw.flag) };
  if (raw.if === 'key' && (raw.key === 'red' || raw.key === 'blue' || raw.key === 'yellow')) return { if: 'key', key: raw.key };
  if (raw.if === 'killed' && typeof raw.thing === 'string' && raw.thing) return { if: 'killed', thing: raw.thing.slice(0, 80) };
  return null;
}

function normSets(raw: unknown): FlagSet[] {
  return (Array.isArray(raw) ? raw.slice(0, 20) : [])
    .filter(isObj)
    .map((s) => ({ flag: flagName(text(s.flag, 80)), on: s.on !== false }))
    .filter((s) => s.flag);
}

function normSpeaker(raw: unknown, used: Set<string>, asset: AssetCheck): Speaker | null {
  if (!isObj(raw)) return null;
  return {
    id: idOr(raw.id, 'spk', used),
    name: text(raw.name, 60, 'Someone').trim() || 'Someone',
    color: HEX.test(text(raw.color, 7)) ? (raw.color as string) : '#ffcf5a',
    portrait: asset(raw.portrait, 'picture'),
    style: raw.style === 'radio' ? 'radio' : 'box',
    speak: raw.speak !== false,
    voice: text(raw.voice, 200),
    pitch: num(raw.pitch, 0, 2, 1),
    rate: num(raw.rate, 0.5, 2, 1),
    radio: raw.radio === true,
  };
}

/**
 * Dialogues read from a file. `step` reads a line's actions (story.ts normStep, so the same
 * checks apply); references to lines that do not exist become "the next line".
 */
function normDialogue(raw: unknown, used: Set<string>, asset: AssetCheck, speakers: Set<string>, step: (a: unknown) => EventAction | null): Dialogue | null {
  if (!isObj(raw)) return null;
  const lines: DialogueLine[] = [];
  for (const l of Array.isArray(raw.lines) ? raw.lines.slice(0, 400) : []) {
    if (!isObj(l)) continue;
    const choices: DialogueChoice[] = (Array.isArray(l.choices) ? l.choices.slice(0, 6) : []).filter(isObj).map((c) => ({
      id: idOr(c.id, 'chc', used),
      text: text(c.text, 200),
      goto: typeof c.goto === 'string' && c.goto ? c.goto : null,
      when: normCondition(c.when),
      set: normSets(c.set),
      actions: (Array.isArray(c.actions) ? c.actions.slice(0, 20) : []).map(step).filter((a): a is EventAction => !!a),
    }));
    const speaker = typeof l.speaker === 'string' && speakers.has(l.speaker) ? l.speaker : null;
    lines.push({
      id: idOr(l.id, 'lin', used),
      speaker,
      text: text(l.text, 2000),
      audio: asset(l.audio, 'sound'),
      voiced: l.voiced !== false,
      when: normCondition(l.when),
      set: normSets(l.set),
      actions: (Array.isArray(l.actions) ? l.actions.slice(0, 20) : []).map(step).filter((a): a is EventAction => !!a),
      choices,
      next: l.next === 'end' ? 'end' : typeof l.next === 'string' && l.next && l.next !== 'next' ? l.next : 'next',
    });
  }
  // Jumps to lines that are not in this dialogue.
  const ids = new Set(lines.map((l) => l.id));
  for (const l of lines) {
    if (l.next !== 'next' && l.next !== 'end' && !ids.has(l.next)) l.next = 'next';
    for (const c of l.choices) if (c.goto && !ids.has(c.goto)) c.goto = null;
  }
  const scope = normScope(raw.scope);
  return {
    id: idOr(raw.id, 'dlg', used),
    name: text(raw.name, 80, 'Dialogue').trim() || 'Dialogue',
    lines,
    pause: raw.pause !== false,
    skippable: raw.skippable !== false,
    ...(scope ? { scope } : {}),
  };
}

export function normalizeDialogues(
  rawSpeakers: unknown,
  rawDialogues: unknown,
  used: Set<string>,
  asset: AssetCheck,
  step: (a: unknown) => EventAction | null,
): { speakers: Speaker[]; dialogues: Dialogue[] } {
  const speakers = (Array.isArray(rawSpeakers) ? rawSpeakers.slice(0, 200) : []).map((s) => normSpeaker(s, used, asset)).filter((s): s is Speaker => !!s);
  const ids = new Set(speakers.map((s) => s.id));
  const dialogues = (Array.isArray(rawDialogues) ? rawDialogues.slice(0, 500) : [])
    .map((d) => normDialogue(d, used, asset, ids, step))
    .filter((d): d is Dialogue => !!d);
  return { speakers, dialogues };
}

// ---------------------------------------------------------------- checks

/** What is wrong with a dialogue (plain words; empty when nothing is). */
export function dialogueProblems(d: Dialogue): string[] {
  const out: string[] = [];
  if (!d.lines.length) out.push(`The dialogue "${d.name}" has no lines.`);
  d.lines.forEach((l, i) => {
    if (!l.text.trim()) out.push(`Line ${i + 1} of "${d.name}" has no words.`);
    l.choices.forEach((c, j) => {
      if (!c.text.trim()) out.push(`Choice ${j + 1} of line ${i + 1} in "${d.name}" has no words.`);
    });
  });
  return out;
}
