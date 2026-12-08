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
  ],
  middle: [
    'We have stopped pretending it will be over by the weekend. Nobody says so. We just stopped saying it would.',
    'There are fewer of us at the table. We still set the same number of places. I think we will stop soon. I think that will be worse.',
    'I traded my good coat for {comfort} today. I regret nothing. It is the first warm thing I have had in a week.',
    'The children play a game where one of them is {threatOne} and the others have to stay very still. I should stop it. I can\'t bring myself to. They are so good at it.',
    'I have learned the sounds now. The good creak on the stair. The bad creak. The sound that is the wind and the sound that pretends to be.',
    'Everyone has a plan. Nobody\'s plan has a second half.',
    '{relief} is coming. That is what they say every morning. I have started to hear it as a kind of weather report.',
    'I cut my hair off with the kitchen scissors. It was something I could decide.',
  ],
  late: [
    'I am writing this down because if someone finds it, at least someone will know we were here, and what we were like, which was mostly kind.',
    'We buried the last of the {comfort} in the garden as a joke. It is not funny now. I might dig it up.',
    'I don\'t remember when I stopped being frightened. I think I just got tired, and tired took up all the room.',
    'There is a kind of quiet that comes when there is nobody left to argue with. I miss the arguing.',
    'If you are reading this and you are one of us, the water in the back is clean, and the door sticks but it holds.',
    '@m I have started talking to the house. It doesn\'t answer, which puts it ahead of the radio.',
    'I left {motif} on the shelf, where you will look first. You always looked there first for everything.',
  ],
};

/** Letters and journals open and close like this. {to} is who it is for, {from} who wrote it. */
// prettier-ignore
export const OPEN_CLOSE = {
  letterOpen: ['Dear {to},', '{To} —', 'Dear {to}, if this reaches you,', 'To {to},'],
  letterClose: ['Yours, as ever, {from}', '— {from}', 'Write back. Please. {from}', 'All my love, and some of my bad temper, {from}', 'Burn this after. {from}'],
  emailClose: ['{from}', 'Sent from the only machine still working. {from}', '— {from} (do not reply to this address)'],
  journalHead: ['{day}.', '{day}. Late.', '{day}. Not much light left to write by.', 'Still {day}. Couldn\'t sleep.'],
  scrawlEnd: ['', '— {from}', '{from} WAS HERE', '(don\'t)'],
};

/** Who letters are written to, for ordinary letters. */
export const RECIPIENTS = ['Mum', 'Dad', 'love', 'little brother', 'whoever finds this', 'Nell', 'sis', 'Gran'];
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
  'Things we have learned, so nobody has to learn them the hard way again: {can}. But {limit}. Write down anything else you find out.',
  'For whoever comes next: {can}. We found out the worst way. The one good thing: {limit}.',
  'RULES. 1. {Can}. 2. {Limit}. 3. Do not go alone. 4. If you are reading this alone, see rule 3.',
  'I watched it for an hour from the roof. What I saw: {can}. The limit, as far as I can tell: {limit}. That is the first hopeful thing I have written in days.',
];

/** Older history, as the world remembers it. {event} is one line of the world's history. */
// prettier-ignore
export const HISTORY: string[] = [
  'They teach it in school as a single sentence: "{event}" Nobody who was there tells it that short.',
  'From the old account, copied out because the original is falling apart: "{event}" Someone has underlined it twice.',
  'My grandfather used to say the town was built on the back of one bad year. {event} He never said more than that.',
  'Every child here knows the story, the short version: {event} The long version is the one people whisper.',
];
