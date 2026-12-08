/**
 * Documents: how each kind is laid out (a log has times, a letter a greeting, a memo a header), what ordinary people
 * write as a disaster goes from strange to bad to normal, and routine entries that make a log feel kept by a person.
 *
 * A document carries at most one thing that matters (a clue, a herring, a warning, a planted detail) inside writing that
 * sounds like its author. Ordinary people's documents carry the feeling of the world: what it was like to be there.
 */
import type { DocKind } from '../../story';
import type { Era } from './types';

export type DocShape = 'log' | 'letter' | 'journal' | 'notice' | 'memo' | 'report' | 'transcript' | 'scrawl';

export const SHAPE_OF: Partial<Record<DocKind, DocShape>> = {
  note: 'scrawl',
  fragment: 'scrawl',
  journal: 'journal',
  diary: 'journal',
  field: 'journal',
  letter: 'letter',
  email: 'letter',
  medical: 'report',
  research: 'report',
  lab: 'report',
  incident: 'report',
  security: 'log',
  personnel: 'report',
  evidence: 'report',
  classified: 'memo',
  military: 'memo',
  briefing: 'memo',
  computer: 'log',
  logbook: 'log',
  radio: 'transcript',
  audio: 'transcript',
  video: 'transcript',
  footage: 'transcript',
  transcript: 'transcript',
  hologram: 'transcript',
  newspaper: 'notice',
  charter: 'notice',
  scroll: 'letter',
  tablet: 'notice',
  codex: 'journal',
  photo: 'scrawl',
  map: 'scrawl',
  schematic: 'report',
  blueprint: 'report',
};

/** Document kinds each era writes, by purpose. */
// prettier-ignore
export const KINDS: Record<Era, { personal: DocKind[]; official: DocKind[]; record: DocKind[]; voice: DocKind[] }> = {
  modern: { personal: ['journal', 'letter', 'note', 'diary', 'email'], official: ['incident', 'classified', 'medical', 'briefing', 'newspaper'], record: ['logbook', 'security', 'personnel', 'evidence'], voice: ['radio', 'audio', 'transcript'] },
  future: { personal: ['journal', 'email', 'note', 'computer'], official: ['incident', 'classified', 'research', 'briefing'], record: ['logbook', 'computer', 'personnel', 'lab'], voice: ['audio', 'hologram', 'video'] },
  frontier: { personal: ['letter', 'journal', 'diary', 'note'], official: ['newspaper', 'charter', 'evidence'], record: ['logbook', 'evidence'], voice: ['transcript'] },
  old: { personal: ['letter', 'journal', 'note', 'fragment'], official: ['charter', 'scroll'], record: ['logbook', 'codex'], voice: ['transcript'] },
  stone: { personal: ['fragment', 'tablet'], official: ['tablet', 'scroll'], record: ['tablet'], voice: ['fragment'] },
};

/** Routine entries for logs, by era: what the log-keeper writes when nothing matters (which is what makes the one entry that does stand out). */
// prettier-ignore
export const ROUTINE: Record<Era, string[]> = {
  modern: ['Gate checked. Locked. Checked again.', 'Generator fuel at half. Rationing the lights to the corridor.', 'Rain. Roof leaking over the east stairs again.', 'Radio check. Static. Logged it anyway.', 'Head count done. Same as this morning.', 'Someone left the back door on the latch. Not funny.', 'Water pressure down. Boiled a pan for the morning.', 'Changed the batteries in the hall torch.', 'Nothing happened. Nothing worth the ink, anyway.'],
  future: ['Pressure nominal. Ran the check twice because the first one was nominal too.', 'Recycler filter swapped. The old one smelled worse than usual.', 'Comm sweep: nothing on the short band.', 'Bulkhead seven sticking. Logged a ticket. Nobody is reading tickets.', 'Crew count matches roster.', 'Lights cycled to night mode. Nobody slept.', 'Ran the diagnostics. They ran back.', 'Hydroponics yield down again. Ate one of the tomatoes anyway.'],
  frontier: ['Horses watered. The grey is lame again.', 'Wind from the north. Shut the shutters.', 'Stage did not come. Wrote that down yesterday too.', 'Paid the boy for the wood. Too much.', 'Lamp oil low. Sent for more. Expect none.', 'Swept out the front. It is only dust again by noon.', 'Two strangers at the hotel. Paid in coin. Polite. Did not like them.', 'Checked the strongbox. All there.'],
  old: ['Bell rung for vespers. Fewer came.', 'Wall walked at dusk. All torches lit but the north one, which the wind takes.', 'Bread ration given out. Short by four loaves; the baker swears his count.', 'Rain. The ford is up.', 'The gate opened twice today, for carts going out. None came in.', 'Lamp oil low. Rushlights from tonight.', 'Snow on the hills. Early.', 'A dog barked all night at the wall and then stopped.'],
  stone: ['The river is low.', 'Grain measured. Less than the last measure.', 'The lamps were lit at dusk.', 'A dust storm from the west.', 'The gate was closed at dark.'],
};

/** What ordinary people write, by how far the trouble has gone. */
// prettier-ignore
export const PERSONAL: { early: string[]; middle: string[]; late: string[] } = {
  early: [
    '@m Everyone is being very calm about it, which is how I know it is serious. Mum rang twice to ask if I had heard anything. I hadn\'t, and then I had.',
    'They cancelled the market. They have never cancelled the market. Not for snow, not for the flood. People stood in the square anyway, out of habit.',
    'I bought too much bread today. Everyone did. The baker looked at us like we knew something he didn\'t.',
    '@m Work said come in as normal. Half of us did. The other half had the sense not to, or knew something.',
    'Strange how quickly you start listening for {alarm}. I hear it in the kettle now.',
    'Somebody has started writing the date on the board outside the shop. As if we might forget it. As if it matters which day this is.',
    'I keep meaning to write to you properly and then something happens. Tonight nothing has happened yet. So: hello. We are all right. For now that is all the news.',
    "Nobody slept much. We sat up and listened, and pretended we were not listening.",
    "Someone painted a number on every door in our row. Nobody will say who, or what the numbers are for.",
    "The dogs knew first. They have been strange for three nights. Now everyone is strange.",
    "I packed a bag and then unpacked it, because packing it felt like admitting something.",
    "We counted the candles. Then we counted them again, as if the number might change.",
    "People are being kind to each other in a careful, frightened way. I don't trust it and I love it.",
    "I wrote a list of things to take if we have to go. It is mostly photographs. That surprised me.",
    "There is a queue for everything now. People talk in it, which they never used to.",
  ],
  middle: [
    'We have stopped pretending it will be over by the weekend. Nobody says so. We just stopped saying it would.',
    'There are fewer of us at the table. We still set the same number of places. I think we will stop soon. I think that will be worse.',
    'I traded my good coat for {treat} today. I regret nothing. It is the first warm thing I have had in a week.',
    'The children play a game where one of them is {threatOne} and the others have to stay very still. I should stop it. I can\'t bring myself to. They are so good at it.',
    'I have learned the sounds now. The good creak on the stair. The bad creak. The sound that is the wind and the sound that pretends to be.',
    'Everyone has a plan. Nobody\'s plan has a second half.',
    '{relief} is coming. That is what they say every morning. I have started to hear it as a kind of weather report.',
    'I cut my hair off with the kitchen scissors. It was something I could decide.',
    "We take turns at the window. Mine is the hour before dawn. I have started to like it, which worries me.",
    "Someone asked me today what I did before all this. I had to think about it.",
    "We have a rule: nobody says 'when this is over'. We say 'after'. It is easier to say.",
    "I mended a coat today that belongs to someone who is not coming back. It seemed right to mend it.",
    "The youngest asked if we are brave. I said yes. I said it quickly, so it would sound true.",
    "There is a song everyone here knows the first verse of. Nobody knows the second. We hum that part.",
    "I found a letter I wrote before all this. I sound like a stranger. A lucky one.",
    "We ate well tonight, for no reason. Sometimes you have to.",
  ],
  late: [
    'I am writing this down because if someone finds it, at least someone will know we were here, and what we were like, which was mostly kind.',
    'We buried {treat} in the garden as a joke. It is not funny now. I might dig it up.',
    'I don\'t remember when I stopped being frightened. I think I just got tired, and tired took up all the room.',
    'There is a kind of quiet that comes when there is nobody left to argue with. I miss the arguing.',
    'If you are reading this and you are one of us, the water in the back is clean, and the door sticks but it holds.',
    '@m I have started talking to the house. It doesn\'t answer, which puts it ahead of the radio.',
    'I left {motif} on the shelf, where you will look first. You always looked there first for everything.',
    "I gave my boots to someone with smaller feet and worse luck. Mine will do for a while yet.",
    "We said the names tonight, all of them, slowly. It took longer than it used to.",
    "I am not frightened of the dark any more. I am frightened of what I have got used to.",
    "Whoever reads this: the stairs are safe as far as the landing. After that, I am sorry.",
    "If there is an after, I want a whole day with nothing in it. No list. No watch. Nothing.",
    "I tidied the room. It seemed important that whoever comes next finds it tidy.",
    "We are fewer, and kinder. I did not expect the kinder part.",
    "I have stopped counting days. The days have not stopped counting me.",
  ],
};

/** Letters and journals open and close like this. {to} is who it is for, {from} who wrote it. */
// prettier-ignore
export const OPEN_CLOSE = {
  letterOpen: ['Dear {to},', '{To} —', 'Dear {to}, if this reaches you,', 'To {to},', '{To},', 'My dear {to},', "{To}, it's me."],
  letterClose: ['Yours, as ever, {from}', '— {from}', 'Write back. Please. {from}', 'All my love, and some of my bad temper, {from}', 'Burn this after. {from}', 'Keep warm. {from}', 'Until I see you, {from}', 'More soon, if there is a soon. {from}', "Don't worry. (Worry a little.) {from}", 'Your {from}', 'Back when I can. {from}'],
  emailClose: ['{from}', 'Sent from the only machine still working. {from}', '— {from} (do not reply to this address)'],
  scrawlEnd: ['', '— {from}', '{from} WAS HERE', '(don\'t)'],
};

/** Who letters are written to, for ordinary letters. */
export const RECIPIENTS = [
  'Mum',
  'Dad',
  'love',
  'little brother',
  'whoever finds this',
  'Nell',
  'sis',
  'Gran',
  'Auntie Bee',
  'old friend',
  'Pip',
  'the neighbours',
];
export const RECIPIENTS_OLD = ['mother', 'brother', 'dearest', 'cousin', 'whoever comes after', 'good sister'];

/** Titles by shape. */
// prettier-ignore
export const TITLES: Record<DocShape, string[]> = {
  log: ['{record}, {place}', 'Night entries, {place}', 'Log kept at {place}', '{record} (last pages)'],
  letter: ['Letter from {from}', 'Unsent letter', 'A letter to {to}', 'Letter, never posted'],
  journal: ['{from}\'s journal', 'Journal, water-damaged', 'Notebook found at {place}', 'Pages from a diary'],
  notice: ['Notice from {authority}', 'Public notice', '{settlement} bulletin', 'Posted at {place}'],
  memo: ['From the desk of {from}', 'Internal: not for circulation', 'Order, {authority}', 'Memorandum'],
  report: ['Report: {place}', 'Incident report', 'Findings, {place}', 'File on {subject}'],
  transcript: ['Recording found at {place}', 'Transcript, {comms}', 'Last message from {place}', 'Recording, unlabelled'],
  scrawl: ['Note left at {place}', 'Scrawled note', 'Note pinned to a door', 'Scrap of paper'],
};

/** How the threat is described by people who have watched it. {can} and {limit} come from the world's threat. */
// prettier-ignore
export const WARNINGS: string[] = [
  'Things we have learned, so nobody has to learn them the hard way again. It {can}. It has one limit we know of: {limit}. Write down anything else you find out.',
  'For whoever comes next: it {can}. We found out the worst way. The one good thing, as far as we know: {limit}.',
  'RULES. 1. It {can}. 2. Its limit: {limit}. 3. Do not go alone. 4. If you are reading this alone, see rule 3.',
  'I watched it for an hour from the roof. What I saw: it {can}. The limit, as far as I can tell: {limit}. That is the first hopeful thing I have written in days.',
];

/** Recent events (days or weeks before day one), framed by someone who lived through them: a lead-in, the event, a reaction. */
// prettier-ignore
export const RECENT_LEAD: string[] = [
  'Writing this down while I still remember it properly.',
  'In case anyone asks later how it started, this is what I know.',
  'Put down plainly, because the rumours are already worse than the truth.',
  'Nobody will agree on this in a month, so here it is now.',
  'I am keeping a note of things. This is the one that matters.',
  'My hands are still not steady, so forgive the writing.',
  'Somebody should write down what happened. It looks like it is me.',
  'For the record, since nobody official is keeping one:',
  'Writing it now, while it is still fresh.',
  'I told it out loud twice today. Writing it is harder.',
];
export const RECENT_AFTER: string[] = [
  'Nobody here agrees yet on what it meant.',
  'I was there. I am still not sure what I saw.',
  'That is all of it. It does not feel like enough.',
  'People keep asking me if I am sure. I am sure.',
  'The rest you will hear from people who were not there.',
  'I have read this back twice. It sounds calmer than it was.',
  'If I find out more I will add it under this line.',
  'It seemed smaller at the time. Everything did.',
  '',
  '',
];

/** Older history, as the world remembers it: a lead-in, the event in its own sentences, a reaction. */
// prettier-ignore
export const HISTORY_LEAD: string[] = [
  'Copied from the old account, because the original is falling apart.',
  'The short version, as people here tell it to newcomers.',
  'From the board in the hall, word for word.',
  'My grandmother told it to me the way it was told to her.',
  'Found inside the cover of the register, in older handwriting than mine.',
  'There is a plaque about it by the door, worn almost smooth.',
  'This comes up every time someone new arrives.',
  'Everyone over a certain age has a version of this. Here is the plain one.',
  'From the parish notes, the year it happened.',
  'People still date things from it.',
];
/** Diary openings by the hour they were written: early morning, day, evening, night. */
// prettier-ignore
export const JOURNAL_HEAD: Record<'morning' | 'day' | 'evening' | 'night', string[]> = {
  morning: ['{day}, early.', '{day}. Up before anyone else.', '{day}. First light.', '{day}. Before breakfast, such as it is.'],
  day: ['{day}.', '{day}. Quiet, for once.', '{day}. A short one.', '{day}. Five minutes to myself.'],
  evening: ['{day}. Not much light left to write by.', '{day}. Writing by the stove.', '{day}. Evening.', '{day}. After supper.'],
  night: ['{day}. Late.', "{day}. Couldn't sleep.", '{day}. Everyone else is asleep.', '{day}. Small hours.'],
};

export const HISTORY_AFTER: string[] = [
  'Nobody who was there tells it that short.',
  'Someone has underlined it twice.',
  'The long version is the one people whisper.',
  'That is all the plaque says. It is not the whole of it.',
  'I have never heard anyone tell it differently, which makes me wonder.',
  'The old people still argue about who was to blame.',
  'It is the kind of thing a place never quite gets over.',
  'I mention it because nobody else will.',
  '',
  '',
];

/** How a faction's past is introduced, whatever its origin reads like ("the families who have always lived here"). */
// prettier-ignore
export const FACTION_INTRO: string[] = [
  'About {name}: they started as {origin}.',
  'Everyone here knows {name}. It started with {origin}.',
  '{Name}, then. Start with what they were: {origin}.',
  'Go back to the start of {name}, and you find {origin}.',
];

/** A rule about the threat that is already a sentence ({rule}), passed on as something known, not something seen. */
// prettier-ignore
export const KNOWN_RULES: string[] = [
  'Pinned by the door, in somebody else\'s writing: {rule} Under it, in pencil: {limit}.',
  'What the people who came before us worked out: {rule} The one thing in our favour: {limit}.',
  'Passed on by the last group through here, and I believe them: {rule} The limit, they said: {limit}.',
  'Learn this before anything else. {rule} And remember: {limit}.',
];

/** Which reactions suit which lead-in: a written source is underlined, a told story is argued over. */
// prettier-ignore
export const HISTORY_AFTER_FOR: Record<string, string[]> = {
  'Copied from the old account, because the original is falling apart.': ['Someone has underlined it twice.', 'The rest of the page is water-stained past reading.', ''],
  'The short version, as people here tell it to newcomers.': ['Nobody who was there tells it that short.', 'The long version is the one people whisper.', ''],
  'From the board in the hall, word for word.': ['Someone has underlined it twice.', 'Somebody has scratched a line under the last part.', ''],
  'My grandmother told it to me the way it was told to her.': ['I have never heard anyone tell it differently, which makes me wonder.', 'The old people still argue about who was to blame.', ''],
  'Found inside the cover of the register, in older handwriting than mine.': ['Someone has underlined it twice.', 'I mention it because nobody else will.', ''],
  'There is a plaque about it by the door, worn almost smooth.': ['That is all the plaque says. It is not the whole of it.', ''],
  'This comes up every time someone new arrives.': ['The old people still argue about who was to blame.', 'It is the kind of thing a place never quite gets over.', ''],
  'Everyone over a certain age has a version of this. Here is the plain one.': ['The long version is the one people whisper.', 'I mention it because nobody else will.', ''],
  'From the parish notes, the year it happened.': ['Someone has underlined it twice.', 'It is the kind of thing a place never quite gets over.', ''],
  'People still date things from it.': ['It is the kind of thing a place never quite gets over.', 'I mention it because nobody else will.', ''],
};
