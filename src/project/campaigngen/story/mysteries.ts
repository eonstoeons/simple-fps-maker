/**
 * Mystery patterns: what is really going on, who knows, and the trail of fair clues that lets a player work it out.
 *
 * Each pattern names its truth in slots ({culprit}, {source}, {seal}…) that the plan fills from the cast and the world's
 * words. Clues are written as they are met (a line in a log, a thing someone says), in three stages: early clues look
 * like ordinary detail, middle ones are odd, late ones point. The red herring is believable evidence against someone
 * else, with an innocent explanation given later. Nothing here is a copy of a known story: the patterns are built from
 * plain cause and effect (an order signed, a time that does not fit, a count that is one short).
 */
import type { CastRole, EndingKind } from './types';

/** Who carries a clue: a cast role, the pattern's culprit or suspect, or an ordinary person (a document's author). */
export type ClueBy = CastRole | 'culprit' | 'suspect' | 'ordinary';

export interface ClueTemplate {
  stage: 0 | 1 | 2;
  carrier: 'document' | 'dialogue';
  by: ClueBy;
  text: string;
}

export interface Pattern {
  id: string;
  /** Central (a whole campaign), chapter (one act) or both. */
  layers: ('central' | 'chapter')[];
  question: string[];
  truth: string;
  /** The cast role who hides the truth ('' when nobody does: the truth is simply not yet seen). */
  culprit: CastRole | '';
  /** Who the red herring points at. */
  suspect: CastRole;
  clues: ClueTemplate[];
  herring: { text: string; cleared: string };
  reveal: string;
  consequence: string;
  endings: EndingKind[];
  /** Genres it does not fit. */
  not?: string[];
  /** Words that identify the truth in text. */
  keywords: string[];
}

// prettier-ignore
export const PATTERNS: Pattern[] = [
  {
    id: 'early-call', layers: ['central', 'chapter'],
    question: ['Why was the call for help made before anything had gone wrong?', 'Who opened {seal}, and why that night?', 'What happened at {source} in the hour before {disaster}?'],
    truth: '{culprit} had {seal} opened to move {cargo} where no inspector would look, and called for help before anything had gone wrong, so as to be the one who called.',
    culprit: 'authority', suspect: 'rival',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Call from {culpritTitle} {culprit} asking for {relief} and for the line to be kept clear. Logged, passed on. ({firstSign} did not come in until forty minutes later. Clock may be fast again.)' },
      { stage: 1, carrier: 'dialogue', by: 'witness', text: '{culprit} came down to {source} the night before. Didn\'t sign the book. Took the keys to {seal} and had them back on the hook by {dawn}.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: 'Movement order: {cargo}, to {source}, by night, no inspection. Approved. The approval is stamped by {culprit}. Every other box on the form is empty.' },
      { stage: 2, carrier: 'document', by: 'witness', text: 'If anything happens to me, ask {culprit} why the call went out before the alarm did. I have the times written down twice, in case one of them goes missing.' },
      { stage: 2, carrier: 'dialogue', by: 'oldhand', text: 'Forty years I\'ve known {culprit}. Always first to the scene. Always. You\'d almost think the scene came to them.' },
    ],
    herring: { text: '{suspect}\'s pass was used at {source} the night before {disaster}. Twice: in at eleven, out at four.', cleared: '{suspect} was at {source} that night to sell {treat} to {workers} at a mark-up. Petty, and not what you thought.' },
    reveal: 'The call went out before the alarm. {culprit} had {seal} opened to hide {cargo}, rang for help the moment it went wrong, and has spent every day since making sure the first call is the only one anyone remembers.',
    consequence: 'With {culprit} exposed, {authority} loses the right to give orders here, and the people left start making their own.',
    endings: ['bittersweet', 'ironic', 'triumphant'], keywords: ['opened {seal}', 'before the alarm'],
  },
  {
    id: 'wrong-side', layers: ['central'],
    question: ['Who is {barrier} really for?', 'Why has nobody ever come back out through {barrier}?', 'When is {relief} actually coming?'],
    truth: '{barrier} faces inward: {authority} decided the people inside are what spreads {disaster}, and {relief} was a story to keep everyone waiting quietly until it burned out.',
    culprit: 'authority', suspect: 'handler',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'NOTICE by order of {authority}: persons crossing {barrier} toward {settlement} will be admitted. Persons crossing the other way will be turned back for their own safety.' },
      { stage: 0, carrier: 'dialogue', by: 'oldhand', text: 'Ever look at how {barrier} is built? You put up a fence to keep a thing out, the posts lean out. These lean in.' },
      { stage: 1, carrier: 'document', by: 'authority', text: 'Holding period: until {disaster} exhausts itself in the contained population. Do not give a date for {relief}. Give a day of the week. People wait better for a day of the week.' },
      { stage: 1, carrier: 'dialogue', by: 'witness', text: 'I\'ve seen the lists they keep at the gate. They\'re not lists of who gets out. They\'re lists of who\'s in.' },
      { stage: 2, carrier: 'document', by: 'ordinary', text: 'They let a supply truck in yesterday, and the driver with it. He\'s been asking everyone the way back out. Nobody has the heart.' },
    ],
    herring: { text: '{suspect} has been holding back messages from {comms}: half the night log is blank, and the blanks match the hours {relief} was due.', cleared: '{suspect} cut those messages because they were from {authority}, telling the gate crews to fire on anyone leaving. {suspect} thought you would panic. {suspect} was right.' },
    reveal: '{barrier} faces inward. {authority} never meant to rescue {settlement}; it meant to wait it out, and every promise about {relief} was a way to keep people still.',
    consequence: 'Nobody is coming, and everybody now knows it. The people left must decide whether to break out or hold on.',
    endings: ['bittersweet', 'hopeful', 'tragic'], keywords: ['faces inward', 'never meant to rescue'],
  },
  {
    id: 'missing-are-threat', layers: ['central', 'chapter'],
    question: ['Where did {workers} go?', 'Why do {threat} keep coming back to {workplace}?', 'Who signed up {workers} for the extra shift?'],
    truth: '{threat} at {source} are {workers} who went missing: whatever changed them happened during an extra shift at {workplace}, and {culprit} put their names on the rota.',
    culprit: 'authority', suspect: 'oldhand',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Extra shift, unpaid until further notice, names below. Thirty-one names. Someone has ticked every one of them, in green, as if they had been counted back in.' },
      { stage: 1, carrier: 'dialogue', by: 'companion', text: 'That one by the fence had a {workplace} badge on. Still clipped on straight. Somebody clipped it on straight, once.' },
      { stage: 1, carrier: 'document', by: 'witness', text: 'Count at {source} tonight: thirty, maybe thirty-one. Same as the rota. I keep telling myself that is a coincidence.' },
      { stage: 2, carrier: 'dialogue', by: 'innocent', text: 'They always go to {workplace} at the change of shift. Like they think they\'re late.' },
      { stage: 2, carrier: 'document', by: 'culprit', text: 'Rota approved. Volunteers to be told it is ordinary overtime. Under no circumstances to be told what is in {cargo}.' },
    ],
    herring: { text: '{suspect} was the last foreman to see {workers}, and told three different people three different stories about where they went.', cleared: '{suspect} lied because {suspect} sent them in early so they could go home early. It is the only thing {suspect} has ever been ashamed of, and it is not what killed them.' },
    reveal: 'The missing {workers} never left. They are {threat}. {culprit} signed them on for a shift with {cargo}, told them it was overtime, and has been reporting them as missing ever since.',
    consequence: 'Every one of {threat} has a name now, and fighting them stops being simple.',
    endings: ['tragic', 'bittersweet', 'ambiguous'], keywords: ['are {threat}', 'never left'], not: ['urban', 'western', 'military'],
  },
  {
    id: 'warning-not-call', layers: ['central', 'chapter'],
    question: ['Who is sending the signal from {source}?', 'What does {alarm} at {source} mean?', 'Why do people who follow the signal never report back?'],
    truth: 'The signal from {source} is a warning, not a call: {witness} set it to keep people away, and {culprit} has been telling everyone it means the opposite, to send them along the route to {source}.',
    culprit: 'authority', suspect: 'rival',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Heard it again tonight: three long, three short, then nothing for an hour. The radio says it means survivors. My grandmother would have said it means stay off the ice.' },
      { stage: 1, carrier: 'dialogue', by: 'oldhand', text: 'Three long, three short. [That was the old keep-away when I was young|My grandmother taught me that one: it means stay clear|When I was small, that pattern meant keep your distance|Old folk used it to say the road was closed]. Nobody uses it any more. [Somebody out there is old enough to remember it, or clever enough to look it up|Whoever is sending it learned it a long time ago|Someone out there still remembers the old codes].' },
      { stage: 1, carrier: 'document', by: 'witness', text: 'Set it running again before I lost the light. If one person turns back because of it, it was worth the climb.' },
      { stage: 2, carrier: 'document', by: 'culprit', text: 'Continue to describe the signal as a distress call. It moves people toward the {relief} route, which is the only route we can still police.' },
      { stage: 2, carrier: 'dialogue', by: 'witness', text: '[Everyone keeps asking me if I heard it|People keep stopping me to ask about the signal|All day it\'s been, did you hear it, did you hear it|The whole camp talks of nothing else]. Of course I heard it. [I hear it in my sleep|I counted every one|It\'s been going on and off all day]. [Why does everyone think it means come?|Who decided it was an invitation?|Nobody has asked what it actually says.]' },
    ],
    herring: { text: '{suspect}\'s crew were seen on the {source} road, and {suspect} has been telling anyone who listens that the signal is a trap.', cleared: '{suspect} [was right that it was dangerous and wrong about why|had the danger right and the reason wrong|was right to be afraid, for the wrong reason]. {suspect} has been turning people back for {span}, for a price.' },
    reveal: '[The signal never meant come here|It was never an invitation|Every pulse of that signal meant stay away]. {witness} has been warning everyone off for {span}, alone, and {culprit} has been translating it as an invitation.',
    consequence: '[Everyone who went to {source} went because they were told to, and {culprit} knew|Nobody chose {source}; they were sent, and {culprit} knew it|They were ordered into {source}, and {culprit} knew what was there|{culprit} signed every order that sent people to {source}|The list of people sent to {source} is in {culprit}\'s handwriting].',
    endings: ['bittersweet', 'hopeful', 'ironic'], keywords: ['a warning, not a call', 'keep away'],
  },
  {
    id: 'kind-lie', layers: ['central'],
    question: ['How far away is {relief}, really?', 'Who is {handler} talking to every night?', 'Why does the news on {comms} always arrive just in time?'],
    truth: '{relief} was cancelled on the first day. {handler} has been inventing its progress every night, because people with something to wait for keep going.',
    culprit: 'handler', suspect: 'authority',
    clues: [
      { stage: 0, carrier: 'dialogue', by: 'handler', text: 'Good news for once: {relief} made it past the river yesterday. Two days, maybe three.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: '{comms} has been dead since Tuesday. I checked it myself. {handler} still sits up by {comms} every night and comes out with news.' },
      { stage: 1, carrier: 'dialogue', by: 'oldhand', text: 'River crossing\'s been down since the second day. Whatever {relief} crossed, it wasn\'t that.' },
      { stage: 2, carrier: 'document', by: 'authority', text: 'Regret to confirm {relief} is stood down. No further resources available for {settlement}. Message acknowledged by {handler}, timed the morning of day one.' },
    ],
    herring: { text: '{suspect} is hoarding {cargo}, and {cargo} is the one thing {relief} would need on arrival.', cleared: '{suspect} hoarded {cargo} to have it ready, untouched, for the day {relief} arrived. {suspect} believed in {relief}. Of everyone, {suspect} believed hardest.' },
    reveal: 'Nobody was ever sending {relief}. {handler} knew from the first morning and has been making up every mile of it since, so that nobody would stop.',
    consequence: 'The lie kept people alive. Now it is gone, and they have to decide whether to forgive it.',
    endings: ['bittersweet', 'hopeful'], keywords: ['stood down', 'never coming'],
  },
  {
    id: 'two-disasters', layers: ['central', 'chapter'],
    question: ['What happened at {workplace} that night?', 'Why were the people at {workplace} dead before {disaster} reached it?', 'What is missing from {record}?'],
    truth: '{disaster} was real, but the deaths at {workplace} were not part of it: {culprit} used the chaos to bury what happened there the night before.',
    culprit: 'authority', suspect: 'companion',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Three pages of {record} are cut out. Cleanly, with a blade, close to the spine. Whoever did it took the time to do it neatly.' },
      { stage: 1, carrier: 'dialogue', by: 'witness', text: '{workplace} was quiet when {disaster} started. Quiet. I mean nobody in it was alive to be loud.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: 'Claim for losses at {workplace}, all attributed to {disaster}. Filed by {culprit} within the hour. I didn\'t know you could fill these in that fast.' },
      { stage: 2, carrier: 'document', by: 'witness', text: 'The cut pages: I copied them before they went. The night before {disaster}, {workplace}, eleven people, one argument with {culprit} about wages. Then nothing.' },
    ],
    herring: { text: '{suspect} was at {workplace} the night before and came back with blood on one sleeve.', cleared: 'The blood was {suspect}\'s own: {suspect} cut a hand breaking a window to get someone out. Nobody had told you there was a someone.' },
    reveal: 'There were two disasters. {disaster} came the next morning. The night before, at {workplace}, {culprit} settled an argument about wages for good, and filed the dead under the catastrophe before it had even arrived.',
    consequence: '{culprit}\'s crime is small next to {disaster}, and it matters more, because it was chosen.',
    endings: ['ironic', 'bittersweet', 'triumphant'], keywords: ['the night before', 'filed the dead'],
  },
  {
    id: 'the-bargain', layers: ['central', 'chapter'],
    question: ['Why does the evacuation route go through the worst of it?', 'Who withdrew the guards from {source}?', 'What did {authority} promise, and to whom?'],
    truth: '{culprit} made a bargain: leave {settlement}\'s poorest quarter to {threat}, and the rest would be spared. The evacuation route was drawn to fail.',
    culprit: 'authority', suspect: 'rival',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Evacuation route attached. Note: it goes straight through the lower quarter, the worst-hit part of {settlement}. Assume this is a misprint. Have asked. No answer.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: 'Guards withdrawn from {source} at sundown by order. Asked whose order. Was told it was the kind of order you do not ask about.' },
      { stage: 1, carrier: 'dialogue', by: 'oldhand', text: 'It\'s happened before, you know. Long time ago. A bad year, and somebody decided which street could be spared. Nobody wrote it down, so it never happened.' },
      { stage: 2, carrier: 'document', by: 'culprit', text: 'Terms accepted. The lower quarter will not be defended. I will answer for it myself, when there is anyone left to answer to.' },
    ],
    herring: { text: '{suspect} has been seen talking to {threat}\'s side, at night, at the edge of {barrier}.', cleared: '{suspect} was trying to buy back a cousin from the lower quarter. {suspect} paid, and got nothing. {suspect} found out about the bargain before you did.' },
    reveal: 'The route was meant to fail. {culprit} traded the lower quarter for everyone else and drew the evacuation map to make the trade look like an accident.',
    consequence: 'The people who were spared now have to live next to the people who were not.',
    endings: ['tragic', 'bittersweet', 'ambiguous'], keywords: ['terms accepted', 'the lower quarter'],
  },
  {
    id: 'cure-is-cause', layers: ['central', 'chapter'],
    question: ['Why do the treated fall sick first?', 'What is in {cure}?', 'Who knew {cure} was wrong, and when?'],
    truth: '{cure} spreads {disaster}: everyone treated first turned first, and {culprit} knew by the second week and kept handing it out to avoid a panic.',
    culprit: 'authority', suspect: 'companion',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Got {cure} today, first in line. The queue went round two streets. Felt lucky. Arm aches.' },
      { stage: 1, carrier: 'document', by: 'witness', text: 'The list of the treated and the list of the sick are the same list in a different order. I put them side by side twice.' },
      { stage: 1, carrier: 'dialogue', by: 'companion', text: 'The ones who never got {cure} are the ones still standing. I don\'t like what that sounds like either.' },
      { stage: 2, carrier: 'document', by: 'culprit', text: 'Distribution of {cure} to continue. Stopping now would be read as admission, and the panic would kill more than the treatment.' },
    ],
    herring: { text: '{suspect} has been stealing {cure} from the stores, a few doses at a time.', cleared: '{suspect} was stealing it to pour it away. {suspect} worked it out a week before anyone else and had no one to tell.' },
    reveal: '{cure} is the carrier. {culprit} saw the numbers by the second week and decided a quiet epidemic was better than a loud riot.',
    consequence: 'The only treatment there is has to be stopped, and the people who took it have to be told.',
    endings: ['tragic', 'bittersweet', 'ironic'], keywords: ['spreads {disaster}', 'the treated'], not: ['urban', 'western', 'military'],
  },
  {
    id: 'it-happened-before', layers: ['central', 'chapter'],
    question: ['Why does {oldhand} know the way through {source}?', 'What is missing from {record}?', 'Has this happened before?'],
    truth: '{disaster} has happened here before, two generations ago; {authority} sealed {source} then and struck it from {record}, and {culprit} reopened it knowing what was behind {seal}.',
    culprit: 'authority', suspect: 'oldhand',
    clues: [
      { stage: 0, carrier: 'dialogue', by: 'oldhand', text: 'My father wouldn\'t walk past {source}. Wouldn\'t say why. Went the long way round for forty years.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: '{record}, the old volumes: there are twelve years missing. Not damaged. Missing. The shelf has a gap the exact width of twelve years.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: 'Found under the floor of the old office: a notice, very old, warning that {source} is closed by order and must not be reopened in the lifetime of anyone who reads it.' },
      { stage: 2, carrier: 'document', by: 'culprit', text: 'Request for the original plans of {seal}, from the closed archive. Reason given: routine. Approved by {culprit}, who also wrote the request.' },
    ],
    herring: { text: '{suspect} knows the way through {source} far too well for someone who claims never to have been inside.', cleared: '{suspect} was inside once, as a child, the first time. {suspect} is the only one left who got out.' },
    reveal: 'It happened before. {source} was sealed two generations ago and wiped from {record}, and {culprit} went looking for the plans to {seal} knowing exactly what had been shut behind it.',
    consequence: 'The first time, {source} was sealed and forgotten. This time someone has to decide whether to seal it and remember.',
    endings: ['circular', 'bittersweet', 'sacrificial'], keywords: ['happened before', 'twelve years missing'],
  },
  {
    id: 'guarding', layers: ['central', 'chapter'],
    question: ['Why do {threat} never leave {source}?', 'What is behind {seal}?', 'Why does {culprit} want {seal} opened?'],
    truth: '{threat} are not trying to get out of {source}; they are keeping something else in, and {culprit} wants {seal} opened because of what is behind it.',
    culprit: 'rival', suspect: 'authority',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'Tracks round {source} go in, round and round, and stop at {seal}. Not one set comes out. I thought they were trying to get out. I think now they are standing guard.' },
      { stage: 1, carrier: 'dialogue', by: 'companion', text: 'Did you see that? It had a clear shot at us and it turned back to the door. Like the door mattered more.' },
      { stage: 1, carrier: 'document', by: 'oldhand', text: 'The old people said {seal} was not built to keep anyone out. It was built by people on this side who were afraid of the other.' },
      { stage: 2, carrier: 'dialogue', by: 'culprit', text: 'You think they\'re the danger? They\'re the lock. I\'m the one with the key.' },
    ],
    herring: { text: '{suspect} has posted guards on every road to {source}, and {suspect}\'s guards have orders to stop you.', cleared: '{suspect} posted them because {suspect} guessed what {threat} are for. {suspect} just never thought to explain it to anyone.' },
    reveal: '{threat} are the lock on {seal}. What they keep in is worse than they are, and {culprit} has been clearing a path to it.',
    consequence: 'Winning the fight at {source} would be the worst thing you could do.',
    endings: ['sacrificial', 'ambiguous', 'bittersweet'], keywords: ['the lock', 'keeping something in'],
  },
  {
    id: 'stolen-credit', layers: ['central', 'chapter'],
    question: ['Who really held {seal} the first time?', 'Why does {settlement} hate the name on the memorial?', 'What did {culprit} do to become a hero?'],
    truth: '{culprit} was praised for saving {settlement} the first time; it was the person {settlement} blames who held {seal}, and {culprit} let everyone believe the opposite.',
    culprit: 'oldhand', suspect: 'innocent',
    clues: [
      { stage: 0, carrier: 'document', by: 'ordinary', text: 'There\'s a plaque by {seal} with {culprit}\'s name on it. Someone scratches a second name next to it every year. Someone else scratches it off.' },
      { stage: 1, carrier: 'dialogue', by: 'witness', text: 'The story goes {culprit} held the line. Funny. My mother was there and she never once said that.' },
      { stage: 1, carrier: 'document', by: 'ordinary', text: 'Old account, never printed: "the one who stayed at {seal} sent the rest of us out and did not come after. Everyone says it was {culprit}. {culprit} was the first one out."' },
      { stage: 2, carrier: 'dialogue', by: 'culprit', text: 'They needed a hero who was still alive. I was still alive. That was all it took.' },
    ],
    herring: { text: '{suspect} carries the name everyone here spits on, and has been seen at {seal} at night.', cleared: '{suspect} goes there to scratch the true name back onto the plaque. It is {suspect}\'s grandmother\'s.' },
    reveal: 'The hero of the last disaster ran. The person {settlement} blames is the one who stayed at {seal}, and {culprit} has lived for years on a story they knew was the wrong way round.',
    consequence: 'This time, someone has to hold {seal} again, and everybody knows now what it costs.',
    endings: ['sacrificial', 'bittersweet', 'triumphant'], keywords: ['the first one out', 'the one who stayed'],
  },
];

/** Smaller mysteries for one chapter of a long campaign (no culprit in the cast needed; carriers are ordinary people). */
// prettier-ignore
export const SMALL_MYSTERIES: { id: string; question: string; truth: string; clues: string[]; reveal: string; by: CastRole }[] = [
  { id: 'stores', question: 'Who is taking food from the stores?', truth: '{innocent} has been feeding someone hidden at {place}.',
    clues: ['Stores count: short again. Only the soft things: bread, fruit, the tins with the ring pulls. Whoever it is cannot work a tin opener.', 'Small footprints in the flour on the storeroom floor, going out. None coming in, which means they came in before the flour spilled.', 'A drawing pinned inside a cupboard: two people under a roof, one lying down, a bowl between them.'],
    reveal: '{innocent} has been carrying food to {place} every night, to someone too sick to come and ask for it.', by: 'innocent' },
  { id: 'night-visits', question: 'Who goes to {place} after dark?', truth: '{oldhand} visits the place where someone they failed is buried.',
    clues: ['Fresh boot prints at {place} every morning. One person, slow, the left foot dragging a little.', 'Somebody leaves {treat} at {place}. It is gone by noon. The birds do not take it all.', 'A name carved small into the wood at {place}, and under it a date from long before {disaster}.'],
    reveal: '{oldhand} goes to {place} every night to sit with someone they left behind a long time ago, and has never told anyone why.', by: 'oldhand' },
  { id: 'early-leavers', question: 'Why was {place} emptied a day early?', truth: 'The families of {authority}\'s people were warned the night before.',
    clues: ['At {place}, every door on one side is locked and tidy. Every door on the other side was left open, with dinner still on the table.', 'A list of families with a tick beside each. The ticked names all have someone working for {authority}.', 'A note pinned to a locked door: "Gone to my sister\'s. Told not to say. Sorry."'],
    reveal: '{place} was emptied a day early for the people who knew someone at {authority}. The rest found out with everyone else.', by: 'witness' },
  { id: 'extra-name', question: 'Why does {record} list one more person than there are?', truth: '{rival} is living under a dead person\'s name.',
    clues: ['The headcount is one over. It has been one over for a week. Nobody wants to be the one to say so.', 'The name in {record} belongs to someone the gravedigger swears he buried.', 'The handwriting on the dead person\'s ration slips changed in the middle of the month.'],
    reveal: '{rival} took a dead person\'s name to get past {barrier}. What {rival} left behind under the real name is still a question.', by: 'rival' },
  { id: 'answering', question: 'Who is answering on {comms} from {place}?', truth: 'Someone is trapped at {place} and has been answering every call for days.',
    clues: ['Every call on the old channel gets two clicks back. Always two. Never words.', 'The clicks come from the direction of {place}. They are getting slower.', 'A message scratched near {place}: TRAPPED. TWO CLICKS MEANS STILL HERE.'],
    reveal: 'The two clicks were a person at {place}, too hurt to speak, answering every call to say they were still alive.', by: 'witness' },
  { id: 'chalk-marks', question: 'What do the chalk marks mean?', truth: 'They are a code left by {workers} who got out: safe, danger, dead inside.',
    clues: ['Chalk marks on doors: a circle, a circle with a line through it, a cross. The crosses are on the doors that stay shut.', 'A circle on the door of a room with clean water and a bed made up for the next person.', 'Inside the cover of a {workers} notebook, the same three marks, with words beside them.'],
    reveal: 'The marks are the {workers}\' code: a circle for safe, a line for danger, a cross for dead inside. Somebody has been keeping it up for strangers.', by: 'companion' },
  { id: 'cut-line', question: 'Who cut {comms}?', truth: 'A frightened {workers} hand cut it so no one could order them back to {source}.',
    clues: ['The line was not broken. It was cut, cleanly, at a place you could only reach with the right ladder.', 'The ladder from the store is missing. So is the youngest of {workers}.', 'A note under a stone by the cut: "I am not going back. I am sorry about the line. Tell them I was brave about everything else."'],
    reveal: 'The youngest of {workers} cut {comms} so nobody could order the crew back to {source}. It saved them and stranded everyone else.', by: 'witness' },
  { id: 'old-map', question: 'Why does the old map show a {place} that is not there?', truth: 'It was buried and renamed after the last disaster.',
    clues: ['The old map shows a building at {place} where there is now a field.', 'The field at {place} is the only flat ground nobody farms.', 'Under the grass at {place}, a doorstep. Just a doorstep, scrubbed clean, with a fresh flower on it.'],
    reveal: '{place} was a whole street once. After the last disaster it was buried, renamed and left out of the new maps, and somebody still keeps the doorstep clean.', by: 'oldhand' },
];

/** Wording for each kind of ending, planned before the first mission is written. */
// prettier-ignore
export const ENDINGS: Record<EndingKind, { summary: string; image: string[]; close: string[] }> = {
  triumphant: { summary: 'The threat is broken and the truth is out; it costs, but the people who paid it are remembered.',
    image: ['[{settlement} with its lights on again, one window at a time|{settlement}, loud again, the way it was before {disaster}|Smoke from every chimney in {settlement}, for once].', '[The first morning nobody has to stand watch|The first night since {disaster} without a watch on the wall|A morning with no {alarm} in it].', '[{alarm} rung once, for the end of it, and then left alone|{alarm}, silent, with a rope tied round it|Somebody takes down {alarm} and nobody puts it back].'],
    close: ['[It is over. Not fixed, not forgotten, but over|{disaster} is behind you, mended badly but behind you|Over. Not fixed, not forgotten, and nobody pretends otherwise].', '[You won. It does not feel the way you thought it would, and that is how you know it was real|Winning against {threat} feels smaller than you imagined, and heavier|It is a win. It will take a while to feel like one].'] },
  bittersweet: { summary: 'The truth comes out and the worst is stopped, but not everyone is saved and some things cannot be put back.',
    image: ['[{motif}, left where the last of them can see it|{motif} on a shelf, where everyone passes it|{motif}, kept, and nobody asks why].', '[Two places set at a table, and one of them is a memory|A second cup, poured out of habit|A coat still on its peg by the door|A pair of boots nobody will wear, still by the step|Someone\'s chair, which nobody sits in].', '[The road out, open, and nobody quite ready to take it|The road out of {settlement}, clear at last, and nobody on it|An open road, and everyone still finding reasons to stay].'],
    close: ['[Some of it was worth it. You will spend a long time working out which parts|Parts of it were worth it. Which parts, you will argue about for years|You will sort out what was worth it later, after {disaster} has settled].', '[It ends the way most true things end: unfinished, and enough|Unfinished, like everything after {disaster}, and enough|It stops more than it ends, and that will do].'] },
  tragic: { summary: 'The truth comes too late to save what mattered, but the truth itself is saved, and someone will know.',
    image: ['[{source}, quiet at last, and nobody left who wanted it to be|{source}, still, and the people who would have cheered gone|Quiet at {source}, too late for most of them].', '[A name written in {record} by the last person able to write it|The last page of {record}, and a name on it|{record}, closed on one more name].', '[{motif}, in your pocket, the only thing you carried out|{motif}, the one thing you brought out of {disaster}|All you carry out is {motif}].'],
    close: ['[It did not have to end like this. That is the part you will keep|It did not have to go this way, and you will not forget that|There was another way out of {disaster}. You will keep looking for it].', '[You could not save them. You can make sure it is known that they were here|They are gone. Somebody has to say they were here, and it will be you|You will tell people they were here. It is what is left to do].'] },
  hopeful: { summary: 'The disaster is not over, but the people left have chosen each other over the lies, and that is a beginning.',
    image: ['[Someone planting something at the edge of {settlement}, just to see if it will grow|Seedlings in a row by the gate, where {threat} used to come through|A child chalking a hopscotch grid where the barricade stood].', '[{comms} switched on, and a voice that is not afraid|A voice on {comms} that sounds, for once, like it is smiling|{comms} crackling with ordinary news].', '[People asleep in a room where nobody has to keep a light on|A whole room asleep, and nobody on watch|Somebody snoring, and nobody minding].'],
    close: ['[It is not over. But for the first time, it is ours|Nothing about {disaster} is finished, but now it belongs to you|It goes on, but now you know what you are carrying|There is more to do, and it is yours to do now|The rest is up to the people who are left].', '[Tomorrow will be hard. It will also be tomorrow|What comes next will be hard, and it will come anyway|There is more to do, and there will be time to do it].'] },
  ambiguous: { summary: 'The threat stops; the reason why is understood by some and doubted by others, and the player is left to decide.',
    image: ['[{seal}, closed, and a sound behind it that might be the wind|{seal}, shut, and something on the other side that might be nothing|A sound behind {seal}, once, and then not again].', '[{alarm} silent, which is either very good or very bad|{alarm}, quiet, and nobody sure what that means|No {alarm} tonight. Nobody knows why].', '[A last entry in {record} in a hand you do not recognise|One more line in {record}, unsigned|Someone else has written the last page of {record}].'],
    close: ['[You know what you saw. You are less sure what it meant|What you saw is clear. What it meant is not|You saw the end of it. Whether it was the end of {disaster}, nobody can say].', '[Ask the others what happened and you will get three answers. Yours is only one of them|Everyone has their own story of the end. Yours is one|Three people, three accounts of the end of {disaster}].'] },
  ironic: { summary: 'Everyone gets what they wanted, and none of them wanted it once they had it.',
    image: ['{authority}\'s new notice, pinned over the old one, saying nearly the same thing.', 'A medal, given to the wrong person, in front of the right one.', '{relief} arriving at last, to a place that no longer needs it.'],
    close: ['[It worked. That is the worst thing you can say about it|It worked, which is the problem|Everything went to plan, and that is what you will regret].', '[Nothing changed, except everyone who was there|{settlement} is the same. The people in it are not|Nothing is different, and nobody is the same].'] },
  circular: { summary: 'The story ends where it began, with the same place and the same words, and now both mean something else.',
    image: ['{place0} again, at {dawn}, the way you first saw it.', '{motif}, back where you found it.', 'The first line of {record}, read again, by someone who finally understands it.'],
    close: ['[You are back where you started. It is not the same place|Back at the start, and it is not the place you left|The same place, and none of you the same people].', '[The first time, you did not know what you were looking at|The first time you came here, you saw nothing. Now you see all of it|You know now what you were looking at, that first day].'] },
  sacrificial: { summary: 'Someone stays behind so the rest can go, and the story makes sure the choice is understood.',
    image: ['One light left on at {source}, for as long as it lasts.', '{motif}, handed over without a word.', 'Footprints going in, and the rest of them going the other way.'],
    close: ['[Somebody had to stay. Somebody did|Someone stayed behind, so you could leave|One stayed, and the rest of you walked out].', '[They knew what it would cost. That is what makes it a gift and not a loss|They chose it, knowing the price. Call it a gift|It was given, not taken. Remember it that way].'] },
};
