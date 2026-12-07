/**
 * A person's conversation, written in their Properties panel: the lines they
 * say, one after another, then the player's answers. An answer can have them
 * say something back, and do one thing (give an item, turn a flag on, go to
 * another map or episode). Underneath it is an ordinary dialogue: the full
 * Dialogues window edits the same one, and a dialogue it has given more
 * (conditions, jumps between lines, answers part way through) is shown there
 * instead.
 *
 * Who can talk: a "Person to talk to", a friendly creature from the library
 * (a scientist, a villager, a nurse…), and any enemy or creature made
 * friendly in its Properties (a zombie that remembers), once it has
 * something to say.
 */
import { PLAYER_COLORS } from './multiplayer';
import { newChoice, newLine, newSpeaker, type Dialogue, type DialogueChoice, type DialogueLine, type Speaker } from './dialogue';
import type { EventAction } from './story';
import { isFriendly } from './rules';
import { creatureOf, isThingType, thingInfo } from './things';
import type { Thing } from './types';

/** One answer the player can pick, as the Properties panel shows it. */
export interface TalkAnswer {
  id: string;
  text: string;
  /** What they say back ('' : nothing). */
  reply: string;
  /** The line that says the reply (null: none yet). */
  replyId: string | null;
  /** What picking it does (none, or one: give an item, turn a flag on, go to another map or episode). */
  actions: EventAction[];
}

/** A conversation the Properties panel can show: lines one after another, then answers. */
export interface SimpleTalk {
  lines: { id: string; text: string }[];
  answers: TalkAnswer[];
}

/** What an answer can do besides a reply, in the Properties panel. */
export const ANSWER_DOES = ['give', 'flag', 'goto'] as const;

/**
 * Can the player talk to this object: a person to talk to, a friendly creature from the library, or an enemy or
 * creature made friendly in its Properties. Every check of this kind (the game, the map check, the file check,
 * the Story tab, objectives) goes through here.
 */
export function canTalk(t: Pick<Thing, 'type' | 'props'>): boolean {
  return t.type === 'npc' || isFriendly(t) || creatureOf(t.type)?.temper === 'friendly';
}

/** The name the game shows for someone to talk to ("Talk to …"): their own, else the creature's or enemy's, else "Someone". */
export function talkerName(t: Pick<Thing, 'type' | 'props'>): string {
  const own = typeof t.props.name === 'string' ? t.props.name.trim() : '';
  if (own) return own.slice(0, 40);
  const kind = creatureOf(t.type)?.name ?? (isFriendly(t) && isThingType(t.type) ? thingInfo(t.type).name : null);
  return kind?.slice(0, 40) ?? 'Someone';
}

/** A speaker for someone to talk to: their name, the colour of their clothes, their own picture as the portrait. */
export function speakerFor(t: Pick<Thing, 'type' | 'props'>): Speaker {
  const color = typeof t.props.color === 'number' ? PLAYER_COLORS[t.props.color] : undefined;
  const art = typeof t.props.art === 'string' && t.props.art && !t.props.art.startsWith('creature:') ? t.props.art : null;
  return newSpeaker(talkerName(t), { ...(color ? { color } : {}), portrait: art });
}

const simpleAction = (a: EventAction) => (ANSWER_DOES as readonly string[]).includes(a.do);

/** The dialogue as lines then answers, or null when it has more than the Properties panel shows (edit it in the full window). */
export function readSimple(d: Dialogue): SimpleTalk | null {
  const replyOf = new Map<string, DialogueChoice>();
  for (const l of d.lines)
    for (const c of l.choices) {
      if (c.goto === null) continue;
      if (replyOf.has(c.goto)) return null;
      replyOf.set(c.goto, c);
    }
  const main = d.lines.filter((l) => !replyOf.has(l.id));
  const replies = d.lines.filter((l) => replyOf.has(l.id));
  // The said lines first, then the replies.
  if (d.lines.slice(0, main.length).some((l) => replyOf.has(l.id))) return null;
  for (const [i, l] of main.entries()) {
    const last = i === main.length - 1;
    if (l.when || (!last && (l.choices.length || l.next !== 'next')) || (last && l.next !== 'next' && l.next !== 'end')) return null;
  }
  for (const r of replies) if (r.when || r.choices.length || r.next !== 'end' || r.set.length || r.actions.length) return null;
  const asked = main.at(-1)?.choices ?? [];
  for (const c of asked) if (c.when || c.set.length || (c.actions ?? []).length > 1 || !(c.actions ?? []).every(simpleAction)) return null;
  if (asked.filter((c) => c.goto !== null).length !== replies.length) return null;
  const byId = new Map(d.lines.map((l) => [l.id, l]));
  return {
    lines: main.map((l) => ({ id: l.id, text: l.text })),
    answers: asked.map((c) => ({
      id: c.id,
      text: c.text,
      reply: c.goto ? (byId.get(c.goto)?.text ?? '') : '',
      replyId: c.goto,
      actions: c.actions ?? [],
    })),
  };
}

/**
 * The dialogue with these lines and answers. Lines and answers it had keep their other settings (a recording,
 * flags a line sets); new ones are said by `speaker`. An answer with no reply ends the conversation.
 */
export function writeSimple(d: Dialogue, s: SimpleTalk, speaker: string | null): Dialogue {
  const old = new Map(d.lines.map((l) => [l.id, l]));
  const oldChoices = new Map(d.lines.flatMap((l) => l.choices.map((c) => [c.id, c] as const)));
  const replies: DialogueLine[] = [];
  const answers = s.lines.length ? s.answers : [];
  const choices = answers.map((a): DialogueChoice => {
    let goto: string | null = null;
    if (a.reply.trim()) {
      const was = a.replyId ? old.get(a.replyId) : undefined;
      const line: DialogueLine = { ...(was ?? newLine({ speaker })), text: a.reply, next: 'end', choices: [] };
      replies.push(line);
      goto = line.id;
    }
    return { ...(oldChoices.get(a.id) ?? newChoice(a.text)), id: a.id, text: a.text, goto, actions: a.actions };
  });
  const lines = s.lines.map((x, i): DialogueLine => {
    const last = i === s.lines.length - 1;
    const was = old.get(x.id);
    const base = was ?? newLine({ speaker });
    return {
      ...base,
      id: x.id,
      text: x.text,
      choices: last ? choices : [],
      next: last && (replies.length || base.next === 'end') ? 'end' : 'next',
    };
  });
  return { ...d, lines: [...lines, ...replies] };
}
