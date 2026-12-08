// prettier-ignore
/**
 * A person's own life, said in a quiet moment: someone of theirs who is not here, a small thing they keep, the disaster
 * that ended their old life. Never their job title (people do not introduce themselves by it twice), and only now and
 * then: once per person per mission, in quiet talk, never on a confession, a choice, a goodbye or the last mission.
 * Every line carries {relation} or {thing}, which differ from person to person and from one campaign to the next.
 *
 * Slots: {relation} someone of theirs who is not here (lower case, "sister"), {thing} a small thing they keep (always
 * last in its clause: some are long), {disaster}, {home} where you met them. A leading "^" puts the line first.
 */
import type { Era } from './types';

export type AnchorGroup = 'who' | 'work' | 'feel';

// prettier-ignore
export const ANCHORS: Record<AnchorGroup, string[]> = {
  who: [
    'My {relation} is somewhere past {home}, and I have not heard a word since {disaster}.',
    'All I brought out with me was {thing}.',
    'I was on my way to see my {relation} the day it started.',
    'Everything I own fits in one pocket now, and most of the pocket is {thing}.',
    'I left a note for my {relation} on the kitchen table; I hope they found it.',
    'If you see my {relation} on the road, tell them where I am.',
    'The last thing my {relation} gave me was {thing}.',
    'People here call me lucky, because I still have {thing}.',
    'My {relation} wanted me to leave last spring, and I should have listened.',
    'I talk too much when I am nervous; my {relation} used to time me.',
    '^You will want to know about me: not much to tell but a bad knee and {thing}.',
    'I found {thing} on the floor the morning it began, and I have kept it since.',
    'Ask me about my {relation} some time, when there is a fire to sit by.',
    'I counted the days at first, the way my {relation} would have.',
    'I was meant to be somewhere else that week, with my {relation}.',
    'My {relation} would not believe half of what I have seen since {disaster}.',
  ],
  work: [
    'My {relation} would have said the same.',
    'My {relation} taught me that, of all people.',
    'Ten quiet minutes with {thing} and I can think again.',
    'I learned that from my {relation}, the hard way.',
    'My {relation} would have had a word for this, and not a polite one.',
    'I tapped my pocket for luck before I said that; I keep {thing} there.',
    'Do not laugh: it was my {relation} who taught me to think like that.',
    'My {relation} kept the books at home, so I know a bad sum when I see one.',
    'The only plan I trust is one my {relation} would have signed.',
    'Every time I doubt it, I check I still have {thing}.',
    'My {relation} worked nights, and I learned from them to listen for footsteps.',
    "[My {relation} would not believe half of this|My {relation} would laugh to see me now, then put the kettle on|My {relation} always said I'd end up somewhere like this|My {relation} would have something to say about {disaster}, and say it twice].",
    'My {relation} would never let me hear the end of it.',
    'I said much the same to my {relation} once, and they did not listen either.',
    'I would have asked my {relation}, before {disaster}.',
    'That is the sort of thing my {relation} used to say at the table.',
  ],
  feel: [
    'My {relation} would have known what to say here.',
    'I keep wondering where my {relation} is tonight.',
    'When it gets like this, I hold on to {thing}.',
    'I wrote to my {relation} again last night, with no way to send it.',
    'Some nights the only thing that helps is {thing}.',
    'If you ever meet my {relation}, tell them I was all right.',
    'My {relation} never knew this side of me.',
    'Do not tell my {relation} I said any of this.',
    'I have been turning over {thing} in my hands all day.',
    'My {relation} used to sing when things were bad; I never learned the words.',
    'I still dream about my {relation}, most nights.',
    'I would trade almost anything for an hour with my {relation}.',
    'Before {disaster}, my {relation} and I had not spoken in a year.',
    'I keep checking that I still have {thing}.',
    'My {relation} would laugh at me for crying over this.',
    'It was my {relation} who gave me {thing}, the week before it started.',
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
  modern: ['a biro with the lid chewed flat', 'a lanyard with no badge on it', 'a bus ticket from the last day', 'a photo-booth strip of four faces', 'a cracked phone that only shows the time', 'a pocket torch with a weak beam', 'a crossword folded to the one clue left', 'a spare key to a flat that is gone', 'a tin of travel sweets', "someone else's hospital wristband", 'a library card for a closed branch', 'a watch with a cracked face', 'a receipt for two coffees', 'a keyring from a seaside town', 'a guitar pick in a coin pocket', 'a laminated bus pass', 'a phone charger for a phone that is gone', 'a postcard never sent', 'a lighter that never worked', 'a ward visiting card'],
  old: ['a whistle on a bootlace', 'a button off a good coat', 'a letter read soft at the folds', 'a tin cup with a name scratched in', 'a lock of hair in a twist of paper', 'a pocket knife with one blade left', 'a ribbon from a fair', 'a pressed flower in a prayer card', 'a brass token from the pithead', 'a bent nail kept for luck', 'a horseshoe nail bent into a ring', 'a thimble with a dent in it', 'a page torn from a hymn book', 'a clay pipe with the stem snapped', 'a cracked pocket mirror', 'a wedding ring on a string', 'a dried bean from home', 'a lead soldier with no paint left', 'a bootlace braided with red thread', 'a pocket almanac from a good year'],
  future: ['a dead data chip on a cord', 'a ration token from the first week', 'a hand-drawn map of the old decks', 'a cracked visor lens', 'a seed packet nobody has planted', 'a printed photograph, very rare now', 'a stylus with teeth marks', 'a tag from a pressure suit', 'a wristband from the last ship out', 'a paper book with half the pages', 'a ration chit stamped twice', 'a loose screw from the first habitat', 'a strip of hull tape with a name on it', 'a sun lamp bulb that still glows', 'a recorded message nobody can play', 'a bead of real glass', 'a token from the hydroponics lottery', 'a dog tag from a dock worker', 'a blank star chart', 'a cloth patch from an old crew'],
};

export function keptThingsFor(era: Era): string[] {
  return era === 'modern' ? KEPT_THINGS.modern : era === 'future' ? KEPT_THINGS.future : KEPT_THINGS.old;
}
