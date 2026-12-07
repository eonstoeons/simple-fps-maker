/**
 * Dialogues in the game: the one being said, and the ones waiting for it.
 * The game owns a Talk; the screen (player/DialogueBox) shows its `view` and
 * calls `next`, `choose` and `skip`. A dialogue that pauses, or a line with
 * choices, holds the game until the player goes on.
 *
 * Online, the game never stops for a dialogue: every dialogue plays over the
 * action, the host's game sends each line to the other players, and only the
 * host answers choices.
 */
import { DialogueRun, type DialogueWorld, type Speaker } from '../project/dialogue';
import type { Story } from '../project/story';

export interface DialogueView {
  id: string;
  name: string;
  /** The game is frozen while it plays. */
  pause: boolean;
  skippable: boolean;
  line: { id: string; text: string; audio: string | null; voiced: boolean; index: number };
  speaker: Speaker | null;
  choices: string[];
  /** The game waits now (a pausing dialogue, or choices to make). */
  holds: boolean;
  /** Counts up with every line shown (the screen restarts its typewriter). */
  n: number;
  /** Shown on another player's screen (online): the host goes on and answers. */
  remote?: boolean;
}

export class Talk {
  private run: DialogueRun | null = null;
  private queue: string[] = [];
  private n = 0;
  /** Lines said in this map (dialogue id / line id), for tests and the log. */
  readonly log: { dialogue: string; line: string; text: string; speaker: string | null }[] = [];

  constructor(
    private story: () => Story,
    private world: DialogueWorld,
    private changed: (v: DialogueView | null) => void,
    /** An online game: dialogues never pause it. */
    private online: () => boolean = () => false,
  ) {}

  get active(): boolean {
    return this.run !== null;
  }

  /** Does the player have to go on (a dialogue that pauses, or choices to make)? */
  get holds(): boolean {
    const r = this.run;
    return !!r && ((r.dialogue.pause && !this.online()) || r.choices.length > 0);
  }

  /** Start a dialogue, or queue it behind the one being said. False if it does not exist. */
  start(id: string): boolean {
    const d = this.story().dialogues.find((x) => x.id === id);
    if (!d) return false;
    if (this.run) {
      if (this.run.dialogue.id !== id && !this.queue.includes(id)) this.queue.push(id);
      return true;
    }
    // Kept before its first line is said: a dialogue that line starts waits behind it, and "end the map" waits for it.
    const run = new DialogueRun(d, this.world, false);
    this.run = run;
    run.begin();
    this.shown();
    return true;
  }

  /** Go on to the next line (nothing happens while choices wait for the player). */
  next(): void {
    if (!this.run || this.run.choices.length) return;
    this.run.next();
    this.shown();
  }

  choose(i: number): boolean {
    if (!this.run || !this.run.choose(i)) return false;
    this.shown();
    return true;
  }

  /**
   * Skip the rest of this dialogue (if it may be skipped): its lines are not shown, but they still set their flags
   * and do their actions. A line with choices is still shown: only the player answers it (and it cannot be skipped).
   */
  skip(): boolean {
    const r = this.run;
    if (!r || !r.dialogue.skippable || r.choices.length) return false;
    r.rest();
    this.shown();
    return true;
  }

  /**
   * A skipped cutscene's dialogue: it is not shown, but its lines still set their flags and do their actions.
   * - 'done': it has gone through (or was already over).
   * - 'question': it stopped at a line with choices, now on screen: only the player answers it, and what comes after
   *   it in the cutscene waits for the answer.
   * - 'behind': another dialogue is being said first (its answers may change this one): nothing is done yet; it is
   *   hurried once that one is over.
   * `started`: the cutscene was waiting for it (it is being said, or waits behind another dialogue).
   */
  hurry(id: string, started: boolean): 'done' | 'question' | 'behind' {
    const current = this.run;
    if (current?.dialogue.id === id) {
      if (current.choices.length) return 'question';
      const over = current.rest();
      this.shown();
      return over ? 'done' : 'question';
    }
    const waiting = this.queue.indexOf(id);
    if (started && waiting < 0) return 'done'; // already over
    if (waiting >= 0) this.queue.splice(waiting, 1);
    if (current) return 'behind';
    const d = this.story().dialogues.find((x) => x.id === id);
    if (!d) return 'done';
    // As in start: kept before its first line, so a dialogue its lines start waits behind it.
    const run = new DialogueRun(d, this.world, false);
    this.run = run;
    run.begin();
    run.rest();
    // Over: on to a dialogue its lines started, if any. At a question: shown.
    this.shown();
    return run.done ? 'done' : 'question';
  }

  /** Stop everything (the map restarts). */
  stopAll(): void {
    this.queue = [];
    if (this.run) {
      this.run = null;
      this.changed(null);
    }
  }

  view(): DialogueView | null {
    const r = this.run;
    if (!r || !r.line) return null;
    const l = r.line;
    const story = this.story();
    return {
      id: r.dialogue.id,
      name: r.dialogue.name,
      pause: r.dialogue.pause && !this.online(),
      skippable: r.dialogue.skippable,
      line: { id: l.id, text: l.text, audio: l.audio, voiced: l.voiced, index: r.dialogue.lines.indexOf(l) },
      speaker: (l.speaker && story.speakers.find((s) => s.id === l.speaker)) || null,
      choices: r.choices.map((c) => c.text),
      holds: this.holds,
      n: this.n,
    };
  }

  /** After a change: log the new line, or move on to the next dialogue when this one is over. */
  private shown(): void {
    while (this.run && this.run.done) {
      const next = this.queue.shift();
      if (next === undefined) {
        this.run = null;
        break;
      }
      const d = this.story().dialogues.find((x) => x.id === next);
      if (!d) continue;
      // As in start: kept before its first line is said.
      const run = new DialogueRun(d, this.world, false);
      this.run = run;
      run.begin();
    }
    if (this.run) this.n++;
    const v = this.view();
    if (v) this.log.push({ dialogue: v.id, line: v.line.id, text: v.line.text, speaker: v.speaker?.name ?? null });
    this.changed(v);
  }
}
