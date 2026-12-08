/**
 * What makes a line someone's own. The line pools are shared by everyone of a temperament or a voice, so two campaigns
 * would put the same words in two different mouths. A line that carries nothing of this campaign is tied to the speaker's
 * own life: the job they did, the person they think of, the thing they carry, the disaster that ended their old life.
 *
 * Slots: {job} what they did (no article), {relation} someone of theirs who is not here (lower case, "sister"),
 * {thing} a small thing they keep, {disaster}, {home} where you met them. A leading "^" puts the anchor before the line.
 */
import type { Era } from './types';

export type AnchorGroup = 'who' | 'work' | 'feel' | 'enemy' | 'ask';

// prettier-ignore
export const ANCHORS: Record<AnchorGroup, string[]> = {
  who: [
    'I was the {job} here. Still am, on paper.',
    'I am a {job}, or I was, before all of it.',
    'Ask anyone at {home}: I am a decent {job}.',
    'My {relation} thought a {job} was a waste of me.',
    'I still carry {thing}. Do not ask me why.',
    'I travel light: {thing}, mostly.',
    'Before {disaster}, my worst day as a {job} was a dull one.',
    'I came to {home} for the {job} work. I stayed for the people.',
    '^Fair warning: I am a {job}, not a fighter.',
    '^You will have to forgive me; we {job}s are not used to company.',
    'I keep {thing} on me. Habit.',
    'My {relation} would laugh to see a {job} like me here.',
    'Most days I still feel like a {job} on a bad shift.',
    'Nothing about being a {job} prepared me for {disaster}.',
    '^Before you ask: yes, a {job}. No, I do not know why either.',
    '^My {relation} used to say I was born a {job}.',
  ],
  work: [
    'Any {job} could tell you that.',
    'I have been a {job} long enough to know that.',
    '{Disaster} or no {disaster}.',
    'Before {disaster} I would have laughed at that.',
    'My {relation} would have said the same.',
    'I learned that as a {job}, of all places.',
    'I keep {thing} close for days like this.',
    'It went that way for every {job} I knew.',
    '^Speaking as a {job}:',
    '^My {relation} had a saying for this.',
    'That is the {job} in me talking.',
    'My {relation} taught me that, of all people.',
    'Ten minutes with {thing} and I can think again.',
    'Even {disaster} has not changed that.',
    '^Take it from a {job}:',
    '^Old {job} habit:',
  ],
  feel: [
    'My {relation} would understand. I hope.',
    'I keep thinking about my {relation}.',
    'I still have {thing}. It helps less than it should.',
    'I was only ever a {job}. Nobody trained me for this.',
    'Since {disaster}, I hardly sleep.',
    'If you ever meet my {relation}, tell them that.',
    'A {job} is not supposed to carry this.',
    'What {disaster} took, it took. Not this.',
    '^As a {job}, I would never have said this.',
    '^I have been turning {thing} over in my hands all day.',
    'My {relation} never knew this part of me.',
    'I used to be a good {job}. I hope that still counts.',
    'I hold on to {thing} when it gets like this.',
    'Before {disaster} I never cried in front of anyone.',
    '^Do not tell my {relation} I said this.',
    '^Strange, the things a {job} thinks about at a time like this.',
  ],
  // Before a question that has to be answered (a choice): always first.
  ask: [
    '^I have been a {job} too long to decide this alone.',
    '^Before {disaster}, nobody had to ask this.',
    '^My {relation} would know. I do not.',
    '^As a {job}, I never made calls like this.',
    '^I keep turning {thing} over while I think about this.',
    '^I was only ever a {job}. This is beyond me.',
  ],
  enemy: [
    'Ask the people {disaster} left behind.',
    '{Disaster} made the rules; I am only the {job} who reads them.',
    'You were not at {home} when {disaster} started. I was.',
    'I was a {job} once, too. Then I learned.',
    '^Before {disaster} we might have liked each other.',
    '^Spare me. I was a {job}; I know every speech.',
  ],
};

/** Someone of theirs who is not here: who the speaker thinks of. */
export const RELATIONS_AWAY = [
  'sister',
  'brother',
  'mother',
  'father',
  'grandmother',
  'uncle',
  'aunt',
  'son',
  'daughter',
  'old foreman',
  'first teacher',
  'neighbour',
  'godson',
  'best friend',
  'landlady',
  'old sergeant',
  'eldest',
  'youngest',
];

/** Small things people keep, by the age of the world. */
// prettier-ignore
export const KEPT_THINGS: Record<'modern' | 'old' | 'future', string[]> = {
  modern: ['a biro with the lid chewed flat', 'a lanyard with no badge on it', 'a bus ticket from the last day', 'a photo-booth strip of four faces', 'a cracked phone that only shows the time', 'a pocket torch with a weak beam', 'a crossword folded to the one clue left', 'a spare key to a flat that is gone', 'a tin of travel sweets', "someone else's hospital wristband"],
  old: ['a whistle on a bootlace', 'a button off a good coat', 'a letter read soft at the folds', 'a tin cup with a name scratched in', 'a lock of hair in a twist of paper', 'a pocket knife with one blade left', 'a ribbon from a fair', 'a pressed flower in a prayer card', 'a brass token from the pithead', 'a bent nail kept for luck'],
  future: ['a dead data chip on a cord', 'a ration token from the first week', 'a hand-drawn map of the old decks', 'a cracked visor lens', 'a seed packet nobody has planted', 'a printed photograph, very rare now', 'a stylus with teeth marks', 'a tag from a pressure suit', 'a wristband from the last ship out', 'a paper book with half the pages'],
};

export function keptThingsFor(era: Era): string[] {
  return era === 'modern' ? KEPT_THINGS.modern : era === 'future' ? KEPT_THINGS.future : KEPT_THINGS.old;
}
