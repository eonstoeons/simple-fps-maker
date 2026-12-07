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
  /** A dialogue started while a line of another was said (by the line, or an event it set off): that one's id. */
  private origin = new Map<string, string>();
  /** The dialogue whose line is being said (its flags set, its actions done) right now. */
  private saying: string | null = null;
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
      if (this.run.dialogue.id !== id && !this.queue.includes(id)) {
        this.queue.push(id);
        if (this.saying && this.saying !== id) this.origin.set(id, this.saying);
        else this.origin.delete(id);
      }
      return true;
    }
    this.origin.delete(id);
    // Kept before its first line is said: a dialogue that line starts waits behind it, and "end the map" waits for it.
    const run = new DialogueRun(d, this.world, false);
    this.run = run;
    this.say(run, () => run.begin());
    this.shown();
    return true;
  }

  /** Say lines of a dialogue (a dialogue they start is known to come from it). */
  private say<T>(run: DialogueRun, fn: () => T): T {
    const was = this.saying;
    this.saying = run.dialogue.id;
    try {
      return fn();
    } finally {
      this.saying = was;
    }
  }

  /** Is dialogue `x` the dialogue `id`, or one it led to (its line started it, or a line of one it led to)? */
  private ledFrom(x: string, id: string): boolean {
    let y: string | undefined = x;
    for (let n = 0; y && n < 100; n++, y = this.origin.get(y)) if (y === id) return true;
    return false;
  }

  /** Go on to the next line (nothing happens while choices wait for the player). */
  next(): void {
    const r = this.run;
    if (!r || r.choices.length) return;
    this.say(r, () => r.next());
    this.shown();
  }

  choose(i: number): boolean {
    const r = this.run;
    if (!r || !this.say(r, () => r.choose(i))) return false;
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
    this.say(r, () => r.rest());
    this.shown();
    return true;
  }

  /**
   * A skipped cutscene's dialogue: it is not shown, but its lines still set their flags and do their actions, and so
   * do the lines of the dialogues they start (however deep the chain).
   * - 'done': it has gone through (or was already over), and nothing is being said now.
   * - 'question': something is still being said: a line with choices (its own, or a chained dialogue's), now on
   *   screen, which only the player answers, or a dialogue that was waiting already. What comes after it in the
   *   cutscene waits until nothing is being said, as when watched.
   * - 'behind': another dialogue is being said first (its answers may change this one): nothing is done yet; it is
   *   hurried once that one is over.
   * `started`: the cutscene was waiting for it (it is being said, or waits behind another dialogue).
   */
  hurry(id: string, started: boolean): 'done' | 'question' | 'behind' {
    const current = this.run;
    if (current && this.ledFrom(current.dialogue.id, id)) {
      // It is being said, or a dialogue it led to is: on from there.
      if (current.choices.length) return 'question';
      this.say(current, () => current.rest());
    } else {
      const waiting = this.queue.indexOf(id);
      if (started && waiting < 0) return this.run ? 'question' : 'done'; // already over
      if (waiting >= 0) this.queue.splice(waiting, 1);
      if (current) return 'behind';
      const d = this.story().dialogues.find((x) => x.id === id);
      if (!d) return 'done';
      // As in start: kept before its first line, so a dialogue its lines start waits behind it.
      const run = new DialogueRun(d, this.world, false);
      this.run = run;
      this.say(run, () => {
        run.begin();
        run.rest();
      });
    }
    // The dialogues it led to (however deep) go through too, up to a line with choices; others are said in their turn.
    for (let n = 0; this.run && this.run.done && n < 100; n++) {
      const next = this.queue[0];
      if (next === undefined || !this.ledFrom(next, id)) break;
      this.queue.shift();
      const d = this.story().dialogues.find((x) => x.id === next);
      if (!d) continue;
      const run = new DialogueRun(d, this.world, false);
      this.run = run;
      this.say(run, () => {
        run.begin();
        run.rest();
      });
    }
    // Shown: a question, or what was waiting already.
    this.shown();
    return this.run ? 'question' : 'done';
  }

  /** Stop everything (the map restarts). */
  stopAll(): void {
    this.queue = [];
    this.origin.clear();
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
      this.say(run, () => run.begin());
    }
    if (this.run) this.n++;
    const v = this.view();
    if (v) this.log.push({ dialogue: v.id, line: v.line.id, text: v.line.text, speaker: v.speaker?.name ?? null });
    this.changed(v);
  }
}
