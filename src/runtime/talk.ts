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
    this.run = new DialogueRun(d, this.world);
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

  /** Skip the rest of this dialogue (if it may be skipped). */
  skip(): boolean {
    if (!this.run || !this.run.dialogue.skippable) return false;
    this.run.stop();
    this.shown();
    return true;
  }

  /** Stop everything (the map restarts, a cutscene is skipped). */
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
      const d = next ? this.story().dialogues.find((x) => x.id === next) : undefined;
      this.run = d ? new DialogueRun(d, this.world) : null;
    }
    if (this.run) this.n++;
    const v = this.view();
    if (v) this.log.push({ dialogue: v.id, line: v.line.id, text: v.line.text, speaker: v.speaker?.name ?? null });
    this.changed(v);
  }
}
