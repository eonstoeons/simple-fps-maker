/**
 * What parts of a project use: the story items (dialogues, the dialogues they lead to, their speakers, story
 * sequences, documents) and the own pictures and sounds that some maps, episodes and campaigns refer to.
 *
 * References are ids inside the parts' data, so they are found by looking for each id, quoted, in the parts written
 * as text: a map's walls, objects, events, cutscenes and checkpoints; an episode's pictures, intro and own story; a
 * campaign's pictures and music. Followed until nothing new turns up (a dialogue that starts another, a speaker's
 * portrait). Importing (importing.ts) and exporting part of a project (release.ts) both use it, so what a map needs
 * always goes with it.
 */
import type { Dialogue, Speaker } from './dialogue';
import type { StoryDocument, StorySequence, Story } from './story';
import type { AssetMeta } from './types';

export interface UsedStory {
  sequences: StorySequence[];
  documents: StoryDocument[];
  dialogues: Dialogue[];
  speakers: Speaker[];
}

/** Is the id written (quoted) in the text? */
export const mentions = (text: string, id: string): boolean => text.includes(`"${id}"`);

/**
 * The story items the parts (written as text) use, and what those use in turn. `alsoSequences` and `alsoDocuments`
 * are ids picked on their own (they come too, with what they use).
 */
export function usedStory(story: Story, roots: string, also: { sequences?: Iterable<string>; documents?: Iterable<string> } = {}): UsedStory {
  const wantSeq = new Set(also.sequences ?? []);
  const wantDoc = new Set(also.documents ?? []);
  const dialogues: Dialogue[] = [];
  const sequences: StorySequence[] = [];
  const documents: StoryDocument[] = [];
  let text = roots;
  for (let grew = true; grew; ) {
    grew = false;
    for (const d of story.dialogues)
      if (!dialogues.includes(d) && mentions(text, d.id)) {
        dialogues.push(d);
        text += JSON.stringify(d);
        grew = true;
      }
    for (const q of story.sequences)
      if (!sequences.includes(q) && (wantSeq.has(q.id) || mentions(text, q.id))) {
        sequences.push(q);
        text += JSON.stringify(q);
        grew = true;
      }
    for (const d of story.documents)
      if (!documents.includes(d) && (wantDoc.has(d.id) || mentions(text, d.id))) {
        documents.push(d);
        text += JSON.stringify(d);
        grew = true;
      }
  }
  const talk = JSON.stringify(dialogues);
  const speakers = story.speakers.filter((sp) => mentions(talk, sp.id));
  // Keep the library's own order.
  const order = <T>(all: readonly T[], some: T[]) => all.filter((x) => some.includes(x));
  return {
    sequences: order(story.sequences, sequences),
    documents: order(story.documents, documents),
    dialogues: order(story.dialogues, dialogues),
    speakers,
  };
}

/** The own pictures and sounds the text refers to. */
export function usedAssets(assets: readonly AssetMeta[], text: string): AssetMeta[] {
  return assets.filter((a) => mentions(text, a.id));
}
