/**
 * Story structures and mission beats.
 *
 * A structure says where the fixed points of a story fall (the midpoint, the turns, the lowest point, the climax) as
 * fractions of the campaign, and which beats fill the rest. A beat is what a mission is for in the story; it decides the
 * kind of mission, how hard it pushes, the mood, and the words of its intro and ending. Every mission also carries a
 * payload (a clue, a meeting, a death, a choice, an arc stage…), so a hundred missions are a hundred steps, not filler.
 */
import type { Atmosphere, MissionPurpose, MissionType, TransitionKind } from '../types';
import type { GoalKind } from '../../story';
import type { Beat, EndingKind, StructureId } from './types';

export interface Structure {
  id: StructureId;
  name: string;
  /** What kind of story it is, in a sentence (bible). */
  shape: string;
  /** Act names for a campaign split in that many acts (3, 4, 5). Longer campaigns reuse them as chapter themes. */
  acts: Record<3 | 4 | 5, string[]>;
  /** Fixed points: a beat at a fraction of the campaign (0 = first mission, 1 = last). */
  anchors: [Beat, number][];
  /** Beats that fill the gaps, with weights. */
  fill: Partial<Record<Beat, number>>;
  endings: EndingKind[];
  /** Genres it suits best (others can still use it). */
  suits: string[];
}

// prettier-ignore
export const STRUCTURES: Structure[] = [
  { id: 'investigation', name: 'The investigation', shape: 'A question is asked at the start; each mission finds evidence; the answer changes what the question meant.',
    acts: { 3: ['The Question', 'The Evidence', 'The Answer'], 4: ['The Question', 'The Trail', 'The Wrong Answer', 'The Right One'], 5: ['The Question', 'The Trail', 'The Wrong Answer', 'The Right One', 'What It Costs'] },
    anchors: [['arrival', 0], ['herring', 0.33], ['midpoint', 0.5], ['turn', 0.66], ['reveal', 0.8], ['dark', 0.87], ['climax', 1]],
    fill: { investigate: 4, introduce: 2, quiet: 2, complication: 2, escalate: 1, consequence: 1, rescue: 1 }, endings: ['bittersweet', 'ironic', 'triumphant', 'ambiguous'], suits: ['urban', 'horror', 'western', 'military', 'industrial'] },
  { id: 'siege', name: 'The siege', shape: 'A place must be held; resources run down; the people inside change under pressure; the last defence decides everything.',
    acts: { 3: ['The Walls', 'The Long Nights', 'The Last Defence'], 4: ['The Walls', 'Rationing', 'The Breach', 'The Last Defence'], 5: ['The Walls', 'Rationing', 'The Breach', 'The Fall Back', 'The Last Defence'] },
    anchors: [['arrival', 0], ['escalate', 0.25], ['midpoint', 0.5], ['loss', 0.62], ['dark', 0.8], ['gather', 0.92], ['climax', 1]],
    fill: { escalate: 3, quiet: 2, rescue: 2, complication: 2, investigate: 1, introduce: 1, consequence: 1 }, endings: ['sacrificial', 'bittersweet', 'triumphant', 'tragic'], suits: ['zombie', 'military', 'western', 'fantasy', 'postapoc'] },
  { id: 'expedition', name: 'The expedition', shape: 'A group goes somewhere with a clear purpose; the place changes the purpose; they come back changed, or do not come back.',
    acts: { 3: ['Setting Out', 'Further In', 'The Bottom of It'], 4: ['Setting Out', 'Further In', 'What Was Found', 'The Way Back'], 5: ['Setting Out', 'Further In', 'What Was Found', 'The Way Back', 'Home, or Not'] },
    anchors: [['arrival', 0], ['complication', 0.3], ['midpoint', 0.5], ['reveal', 0.7], ['dark', 0.82], ['climax', 1]],
    fill: { investigate: 3, escalate: 2, quiet: 2, introduce: 1, loss: 1, complication: 2, rescue: 1 }, endings: ['bittersweet', 'ambiguous', 'tragic', 'hopeful'], suits: ['scifi', 'ancient', 'prehistoric', 'wilderness', 'hell'] },
  { id: 'journey', name: 'The survival journey', shape: 'Get from here to somewhere safer with too little of everything; each stop costs something; the destination is not what was promised.',
    acts: { 3: ['Leaving', 'The Road', 'Arriving'], 4: ['Leaving', 'The Road', 'The Stop', 'Arriving'], 5: ['Leaving', 'The Road', 'The Stop', 'The Last Mile', 'Arriving'] },
    anchors: [['arrival', 0], ['loss', 0.3], ['midpoint', 0.5], ['turn', 0.68], ['dark', 0.84], ['climax', 1]],
    fill: { escalate: 2, quiet: 2, rescue: 2, introduce: 2, complication: 2, investigate: 1, consequence: 1 }, endings: ['hopeful', 'bittersweet', 'ironic', 'tragic'], suits: ['zombie', 'postapoc', 'wilderness', 'western'] },
  { id: 'catastrophe', name: 'The catastrophe', shape: 'A disaster unfolds stage by stage; systems fail; people adapt or break; the cause turns out to be human.',
    acts: { 3: ['The First Day', 'The Spread', 'What Is Left'], 4: ['The First Day', 'The Spread', 'The Collapse', 'What Is Left'], 5: ['The First Day', 'The Spread', 'The Collapse', 'The Cause', 'What Is Left'] },
    anchors: [['arrival', 0], ['escalate', 0.2], ['midpoint', 0.5], ['loss', 0.6], ['reveal', 0.78], ['dark', 0.86], ['climax', 1]],
    fill: { escalate: 3, rescue: 2, investigate: 2, quiet: 1, introduce: 1, complication: 2, consequence: 1 }, endings: ['bittersweet', 'tragic', 'hopeful', 'ironic'], suits: ['zombie', 'industrial', 'scifi', 'prehistoric', 'horror'] },
  { id: 'intrigue', name: 'The political conflict', shape: 'Factions want different things; the player is useful to all of them; the truth decides who wins.',
    acts: { 3: ['Allies', 'Doubts', 'Sides'], 4: ['Allies', 'Doubts', 'The Betrayal', 'Sides'], 5: ['Allies', 'Doubts', 'The Betrayal', 'Sides', 'Terms'] },
    anchors: [['arrival', 0], ['introduce', 0.15], ['choice', 0.4], ['midpoint', 0.5], ['turn', 0.65], ['reveal', 0.8], ['climax', 1]],
    fill: { investigate: 3, introduce: 2, complication: 2, consequence: 2, quiet: 1, confront: 1, escalate: 1 }, endings: ['ironic', 'bittersweet', 'ambiguous', 'triumphant'], suits: ['fantasy', 'ancient', 'urban', 'military', 'postapoc'] },
  { id: 'tragedy', name: 'The tragedy', shape: 'Everything the player does is right and it is still not enough; the story is about what is saved from the loss.',
    acts: { 3: ['Hope', 'Cost', 'Loss'], 4: ['Hope', 'Cost', 'The Last Chance', 'Loss'], 5: ['Hope', 'Cost', 'The Last Chance', 'Loss', 'What Remains'] },
    anchors: [['arrival', 0], ['midpoint', 0.45], ['loss', 0.55], ['reveal', 0.72], ['dark', 0.86], ['climax', 1]],
    fill: { escalate: 2, rescue: 2, quiet: 2, investigate: 2, introduce: 1, complication: 2, consequence: 1 }, endings: ['tragic', 'bittersweet', 'sacrificial'], suits: ['horror', 'military', 'fantasy', 'zombie'] },
  { id: 'pursuit', name: 'The pursuit', shape: 'Someone has to be caught before they finish what they started; each mission closes the distance; catching them is not the end of it.',
    acts: { 3: ['The Trail', 'Closing In', 'The Catch'], 4: ['The Trail', 'Closing In', 'The Slip', 'The Catch'], 5: ['The Trail', 'Closing In', 'The Slip', 'The Catch', 'Afterwards'] },
    anchors: [['arrival', 0], ['confront', 0.35], ['midpoint', 0.5], ['complication', 0.6], ['reveal', 0.8], ['climax', 1]],
    fill: { investigate: 3, escalate: 2, quiet: 1, introduce: 1, rescue: 1, complication: 2, consequence: 1 }, endings: ['triumphant', 'ironic', 'bittersweet', 'ambiguous'], suits: ['western', 'urban', 'military', 'wilderness'] },
  { id: 'frontier', name: 'The frontier story', shape: 'A place is still being made; the land and the people pull different ways; whoever wins decides what the place becomes.',
    acts: { 3: ['Claim', 'Contest', 'Settlement'], 4: ['Claim', 'Contest', 'The Hard Winter', 'Settlement'], 5: ['Claim', 'Contest', 'The Hard Winter', 'Reckoning', 'Settlement'] },
    anchors: [['arrival', 0], ['introduce', 0.12], ['choice', 0.35], ['midpoint', 0.5], ['loss', 0.65], ['reveal', 0.8], ['climax', 1]],
    fill: { quiet: 2, escalate: 2, introduce: 2, investigate: 2, consequence: 2, rescue: 1, complication: 1 }, endings: ['hopeful', 'bittersweet', 'ironic', 'circular'], suits: ['western', 'postapoc', 'prehistoric', 'wilderness', 'scifi'] },
  { id: 'descent', name: 'The descent', shape: 'Each mission goes further down, physically and morally; the deepest place holds the oldest truth.',
    acts: { 3: ['The Top', 'Below', 'The Bottom'], 4: ['The Top', 'Below', 'Further Below', 'The Bottom'], 5: ['The Top', 'Below', 'Further Below', 'The Bottom', 'Climbing Out'] },
    anchors: [['arrival', 0], ['escalate', 0.25], ['midpoint', 0.5], ['reveal', 0.72], ['dark', 0.85], ['climax', 1]],
    fill: { investigate: 3, escalate: 2, quiet: 1, complication: 2, loss: 1, introduce: 1, rescue: 1 }, endings: ['ambiguous', 'sacrificial', 'tragic', 'circular'], suits: ['horror', 'hell', 'ancient', 'industrial', 'scifi'] },
];

export interface BeatInfo {
  /** Mission kinds that suit it, best first. */
  modes: MissionType[];
  intensity: number;
  atmosphere: Atmosphere;
  purposes: MissionPurpose[];
  transition: TransitionKind[];
  gap: ('minutes' | 'hours' | 'day' | 'days' | 'weeks')[];
}

// prettier-ignore
export const BEATS: Record<Beat, BeatInfo> = {
  arrival: { modes: ['recon', 'exploration', 'investigation'], intensity: 0.3, atmosphere: 'tense', purposes: ['new-place', 'introduce-threat'], transition: ['briefing'], gap: ['hours'] },
  introduce: { modes: ['rescue', 'settlement', 'missing-person', 'escort'], intensity: 0.4, atmosphere: 'tense', purposes: ['introduce-character', 'new-place'], transition: ['radio', 'route'], gap: ['hours', 'day'] },
  investigate: { modes: ['investigation', 'abandoned-site', 'recovery', 'infiltration'], intensity: 0.45, atmosphere: 'dread', purposes: ['reveal', 'advance'], transition: ['route', 'objective', 'radio'], gap: ['hours', 'day'] },
  escalate: { modes: ['defense', 'survival', 'containment', 'assault'], intensity: 0.75, atmosphere: 'action', purposes: ['escalate'], transition: ['radio', 'consequence', 'chase'], gap: ['minutes', 'hours'] },
  quiet: { modes: ['exploration', 'settlement', 'recovery'], intensity: 0.2, atmosphere: 'calm', purposes: ['change-of-pace', 'develop-character'], transition: ['time-jump', 'vehicle'], gap: ['day', 'days'] },
  complication: { modes: ['escape', 'sabotage', 'pursuit', 'infiltration'], intensity: 0.6, atmosphere: 'tense', purposes: ['new-problem'], transition: ['consequence', 'chase'], gap: ['minutes', 'hours'] },
  rescue: { modes: ['rescue', 'evacuation', 'missing-person'], intensity: 0.6, atmosphere: 'tense', purposes: ['advance', 'develop-character'], transition: ['radio', 'route'], gap: ['hours'] },
  loss: { modes: ['defense', 'evacuation', 'escape'], intensity: 0.8, atmosphere: 'siege', purposes: ['escalate', 'consequence'], transition: ['consequence'], gap: ['minutes', 'hours'] },
  choice: { modes: ['settlement', 'rescue', 'recovery'], intensity: 0.45, atmosphere: 'tense', purposes: ['advance', 'new-problem'], transition: ['briefing', 'radio'], gap: ['hours', 'day'] },
  consequence: { modes: ['recovery', 'evacuation', 'abandoned-site'], intensity: 0.5, atmosphere: 'dread', purposes: ['consequence'], transition: ['consequence', 'time-jump'], gap: ['day', 'days'] },
  turn: { modes: ['infiltration', 'investigation', 'sabotage'], intensity: 0.65, atmosphere: 'tense', purposes: ['reveal', 'new-problem'], transition: ['objective', 'radio'], gap: ['hours'] },
  midpoint: { modes: ['assault', 'recovery', 'containment'], intensity: 0.7, atmosphere: 'action', purposes: ['reveal', 'advance'], transition: ['briefing'], gap: ['hours', 'day'] },
  herring: { modes: ['pursuit', 'infiltration', 'investigation'], intensity: 0.55, atmosphere: 'tense', purposes: ['advance', 'reveal'], transition: ['route', 'chase'], gap: ['hours'] },
  reveal: { modes: ['investigation', 'infiltration', 'abandoned-site'], intensity: 0.6, atmosphere: 'dread', purposes: ['resolve-mystery', 'reveal'], transition: ['route', 'perspective'], gap: ['hours'] },
  confront: { modes: ['assault', 'pursuit', 'siege'], intensity: 0.8, atmosphere: 'action', purposes: ['escalate', 'advance'], transition: ['chase', 'radio'], gap: ['minutes', 'hours'] },
  dark: { modes: ['escape', 'survival', 'evacuation'], intensity: 0.85, atmosphere: 'siege', purposes: ['consequence', 'escalate'], transition: ['consequence', 'evacuation'], gap: ['minutes'] },
  gather: { modes: ['recovery', 'settlement', 'sabotage'], intensity: 0.4, atmosphere: 'calm', purposes: ['prepare', 'develop-character'], transition: ['time-jump', 'briefing'], gap: ['day'] },
  climax: { modes: ['final', 'assault', 'siege'], intensity: 1, atmosphere: 'action', purposes: ['resolve-mystery', 'advance'], transition: ['briefing', 'continuation'], gap: ['hours'] },
  aftermath: { modes: ['exploration', 'settlement'], intensity: 0.2, atmosphere: 'calm', purposes: ['consequence', 'change-of-pace'], transition: ['time-jump'], gap: ['days', 'weeks'] },
};

/** Mission kinds as objectives: the goal kinds the game has, with plain words. {target} is a thing or person, {place} the place. */
// prettier-ignore
export const OBJECTIVES: Record<MissionType, { goal: GoalKind; text: string[] }[]> = {
  recon: [{ goal: 'reach', text: ['Get eyes on {landmark}', 'Scout {place} as far as {landmark}'] }, { goal: 'exit', text: ['Get back out and report', 'Get back and tell them what you saw', 'Report back'] }],
  rescue: [{ goal: 'reach', text: ['Find {target}', 'Reach {target} at {place}'] }, { goal: 'exit', text: ['Get {target} out', 'Bring {target} back'] }],
  investigation: [{ goal: 'read', text: ['Find out what happened at {place}', 'Find the {record} at {place}'] }, { goal: 'exit', text: ['Get out with what you found', 'Take what you learn back out', 'Leave with the answer'] }],
  evacuation: [{ goal: 'reach', text: ['Reach the people at {landmark}'] }, { goal: 'exit', text: ['Lead the way out', 'Get everyone to the exit', 'Bring them all out'] }],
  defense: [{ goal: 'kill_all', text: ['Hold {place}', 'Hold {landmark} until it is clear'] }, { goal: 'exit', text: ['Fall back to the exit', 'Pull out when it holds', 'Get out once it is quiet'] }],
  assault: [{ goal: 'kill_all', text: ['Take {place} back', 'Clear {place}'] }, { goal: 'exit', text: ['Get to the far side', 'Push through to the way out', 'Break out the other end'] }],
  infiltration: [{ goal: 'take', text: ['Get {target} without being stopped', 'Take {target} from {place}'] }, { goal: 'exit', text: ['Get out the way you came, or any way', 'Slip back out', 'Get clear before the alarm goes up'] }],
  exploration: [{ goal: 'reach', text: ['Find a way through {place}', 'Reach {landmark}'] }, { goal: 'secrets', text: ['Look around: there may be more here', 'Search the corners: something may be hidden', 'Look for anything worth keeping'] }, { goal: 'exit', text: ['Find the way on', 'Find a way through', 'Find where it goes next'] }],
  recovery: [{ goal: 'take', text: ['Recover {target}', 'Bring back {target}'] }, { goal: 'exit', text: ['Get it back safely', 'Carry it out', 'Bring it home in one piece'] }],
  escort: [{ goal: 'reach', text: ['Meet {target} at {landmark}'] }, { goal: 'exit', text: ['Clear the road out for {target}', 'See {target} out safely', 'Get {target} to the way out'] }],
  survival: [{ goal: 'kill_all', text: ['Survive until it is over', 'Last the night at {place}'] }, { goal: 'exit', text: ['Get clear when you can', 'Get out at first chance', 'Leave when it lets up'] }],
  sabotage: [{ goal: 'reach', text: ['Get to {landmark}', 'Reach {landmark} and wreck it'] }, { goal: 'exit', text: ['Get out before anyone works out what you did', 'Get away before they notice', 'Slip out before the smoke'] }],
  pursuit: [{ goal: 'reach', text: ['Catch up with {target}', 'Follow the trail to {landmark}'] }, { goal: 'exit', text: ['Keep going', 'Stay on the trail', 'Do not lose them now'] }],
  containment: [{ goal: 'reach', text: ['Close {seal}', 'Get to {landmark} and shut it'] }, { goal: 'kill_all', text: ['Clear whatever got out'] }, { goal: 'exit', text: ['Get out before it opens again', 'Leave before it gives way', 'Get clear of it'] }],
  escape: [{ goal: 'exit', text: ['Get out of {place}', 'Find any way out'] }],
  'abandoned-site': [{ goal: 'read', text: ['Find out where everyone went', 'Find the last {record} entry'] }, { goal: 'exit', text: ['Leave the way they did not', 'Get out while you still can', 'Find your own way out'] }],
  settlement: [{ goal: 'reach', text: ['Find the people in charge at {place}', 'Find out who still lives at {place}'] }, { goal: 'exit', text: ['Go on when you are ready', 'Move on', 'Head out on the road again'] }],
  'missing-person': [{ goal: 'read', text: ['Find a trace of {target}'] }, { goal: 'reach', text: ['Find {target}'] }, { goal: 'exit', text: ['Get out', 'Get back out', 'Get clear'] }],
  siege: [{ goal: 'kill_all', text: ['Break the siege at {place}'] }, { goal: 'exit', text: ['Get through to the other side', 'Break through', 'Cut a way out'] }],
  final: [{ goal: 'kill', text: ['End it at {landmark}', 'Face what is waiting at {landmark}'] }, { goal: 'exit', text: ['Walk out', 'Walk out of it', 'Leave it behind'] }],
};

/** How a mission follows the last one, as the first words of its intro. */
// prettier-ignore
export const TRANSITIONS: Record<TransitionKind, string[]> = {
  continuation: ['There is no time to stop. {Place} is right there.', 'You go straight on from {prevPlace} into {place}.', 'The door from {prevPlace} opens straight onto {place}.'],
  vehicle: ['The ride to {place} takes {gap} and nobody talks for most of it.', 'You get to {place} the slow way, packed in with everyone else who had a reason to go.', '@m The engine coughs all the way to {place}, and dies at the gate, as if it knew.'],
  briefing: ['{handler} lays it out before {dawn}: {place}, and why.', 'The plan for {place} is drawn on the back of something else.', 'You get the plan for {place} standing up, between two other jobs.', 'Somebody has drawn {place} from memory. It will have to do.', 'The briefing for {place} is three sentences long. Nobody asks for a fourth.'],
  radio: ['@m The call comes in on {comms} just as you sit down: {place}.', 'Word comes from {place}, by {comms}, broken in half.', '{handler}\'s voice, tired, over {comms}: {place} needs you.'],
  route: ['The way on from {prevPlace} leads to {place}. There is no other way on.', 'You follow what you found at {prevPlace} to {place}.', 'The map you took from {prevPlace} has {place} circled, twice.'],
  evacuation: ['Everyone runs for {place}. You are last out, because someone has to be.', 'The way out of {prevPlace} is through {place}. It is not a way out yet.', 'You fall back to {place}, carrying what you can.'],
  chase: ['You lose them at {prevPlace} and pick up the trail again at {place}.', 'Whoever ran from {prevPlace} ran to {place}. You are not far behind.', 'The tracks from {prevPlace} lead into {place}, fresh.'],
  'time-jump': ['Time passes, {gap} of it. It is not easy time.', 'It is {gap} before anyone thinks about {place} again.', 'Nobody counts the hours after {prevPlace}. Everybody feels them.'],
  perspective: ['You see it now from the other side: {place}, as the people there see it.', 'This time you come to {place} the way they did.', 'From {place}, {prevPlace} looks very small.'],
  objective: ['There is one more thing to do, and it is at {place}.', 'What you need is at {place}. What is in the way is also at {place}.', '{place}: the last piece, or the next one.'],
  consequence: ['What happened at {prevPlace} has a price, and it is paid at {place}.', 'Because of {prevPlace}, {place} is next.', 'Nobody planned on {place}. {prevPlace} planned it for you.'],
};

/** Why this mission, by its type: what is lost if nobody goes. Told in the intro, after the situation. */
// prettier-ignore
export const REASONS: Record<MissionType, string[]> = {
  recon: ['Nobody knows what is at {place} now, and {handler} will not send anyone else in blind.', 'If {threat} [got as far as|made it to|turned up at] {place}, everyone needs to know before nightfall.'],
  rescue: ['{Target} has been asking for help, and nobody else is close enough.', 'Leave {target} there and nobody will ever go back for them.'],
  investigation: ['Whatever happened at {place} happened there first. The answer is there or nowhere.', 'The {record} at {place} is the one record nobody has read since.'],
  evacuation: ['The people at {place} have hours, not days.', 'Nobody at {place} will leave unless someone comes and shows them the way.'],
  defense: ['If {place} falls, there is nothing between {threat} and everyone else.', 'Everyone you have met so far is sleeping behind {place}.'],
  assault: ['{Place} is the one way through, and it has to be cleared before anyone else can use it.', 'While {place} is lost, the others are cut off.'],
  infiltration: ['Without {target}, [the people waiting on you go without|nobody back home lasts the month|the others go short, or worse].', 'Whoever has {target} decides who lasts. Better it is you.'],
  exploration: ['The only way on is through {place}, and nobody has mapped it since {disaster}.', 'Somewhere in {place} is the way on. Nobody else is going to find it.'],
  recovery: ['Everyone is short of {target}, and the last of it is at {place}.', 'Without {target}, everything else you have done comes undone.'],
  escort: ['{Target} cannot make the road alone.', '{Target} is the only one who knows the way, and the only one who cannot defend it.'],
  survival: ['There is no way out until it lets up. All you can do is last.', 'Nobody can reach you until morning. Until then, it is only you.'],
  sabotage: ['Left standing, {landmark} keeps {threat} coming. Wreck it and everyone gets time.', 'Whoever holds {landmark} holds the road. Better that nobody does.'],
  pursuit: ['{Target} knows something nobody else does, and is getting further away.', 'Lose {target} now and the trail goes cold for good.'],
  containment: ['As long as {seal} stays open, {threat} keeps coming out of it.', 'Close {seal} and everything after this gets easier. Leave it, and nothing does.'],
  escape: ['Staying at {place} is the only plan that certainly fails.', 'There is nothing left at {place} worth dying for.'],
  'abandoned-site': ['People do not leave a place like {place} all at once without a reason. You need the reason.', 'Whatever emptied {place} could empty the next place too.'],
  settlement: ['Whoever lives at {place} now decides whether anyone else gets through.', 'You need friends at {place}, or at least not enemies.'],
  'missing-person': ['{Target} was last seen near {place}, and somebody owes it to them to look.', 'Nobody else is looking for {target}. That is reason enough.'],
  siege: ['Everyone inside {place} is running out of everything at once.', 'Break the ring around {place} or watch it close.'],
  final: ['Everything you found points to {landmark}. It ends there or it does not end.', 'All of it comes back to {landmark}. So do you.'],
};

/** The situation at the start, by beat. */
// prettier-ignore
export const SITUATIONS: Record<Beat, string[]> = {
  arrival: ['{opening} [{place} is where it started, or where people think it did|Ask anyone and they will tell you it started at {place}|Every story about it begins at {place}|It began at {place}, if you believe what people say].', '{opening} Nobody from outside has come to {place} since {disaster}. You are the first stranger they have seen.', '{opening} You have been sent to {place} to find out what everyone else is too busy to ask.'],
  introduce: ['[Someone at {place} has been holding out alone|Someone has held out at {place}, alone, since {disaster}|There is one person left at {place}, and they have not given up].', '[There is a survivor at {place}, and survivors know things|Somebody lived through {disaster} at {place}. They will know things|A survivor at {place} has seen {threat} up close].', '[There is someone at {place} who says they will only talk to you|Someone at {place} will talk, but only to you|A voice from {place} asked for you by name].'],
  investigate: ['[There are papers at {place} that somebody did not have time to burn|Somebody at {place} left papers behind when {disaster} came|{place} still has its records. Nobody had time to burn them].', '[{place} was abandoned in a hurry. Hurry leaves things behind|Whoever ran {place} left in a hurry, and left things|{place} was emptied the day {disaster} came, and badly].', '[If anyone wrote down what happened, it was at {place}|If there is a record of {disaster}, it is at {place}|The records from before {disaster} ended up at {place}].'],
  escalate: ['[{threat} are coming in greater numbers now, and they are coming to {place}|More {threat} every day, and today they are heading for {place}|The numbers have changed. {place} is where {threat} are gathering].', '[It is getting worse. {place} is where worse arrives next|{disaster} is getting worse, and {place} is next|Worse is coming, and it is coming to {place}].', '[{place} has gone quiet. Quiet is never good any more|Nobody has heard from {place} since yesterday|{place} stopped answering. Since {disaster}, silence means trouble].'],
  quiet: ['[For once, nothing is on fire. {place} needs looking at, and you could use a slower day|No alarms today. {place} needs looking at, and you could use the rest|A slow day, for once since {disaster}. {place} still needs a visit].', '[A day with no alarms. {place} is close and calm, and there are things there you need|A calm day. {place} is near, and it has things you need|Nothing from {threat} today. {place} is close, and worth a look].', '[There is a lull. Everyone uses it differently|A lull in {disaster}. Everyone spends it differently|For a day, {threat} keep their distance].'],
  complication: ['[The plan was good. Then {place} happened|It was a good plan until {place}|Everything went to plan, right up to {place}].', '[Something has gone wrong at {place}, and it is your problem now|{place} has gone wrong, and you are the one sent to fix it|Trouble at {place}. It has landed on you].', '[It should have been simple. It is never simple at {place}|Nothing at {place} has been simple since {disaster}|Simple, they said. {place} has other ideas].'],
  rescue: ['[Someone is still alive at {place}. They will not be for long|Someone is alive at {place}, and running out of time|There is a survivor at {place}, and {threat} are closing in].', '[A call for help from {place}. It might be real|{place} is calling for help. It could be a trap|A cry for help from {place}, if it is what it sounds like].', '[People are trapped at {place}. Getting in is the easy part|People are stuck at {place}. Getting them out is the hard part|{threat} have people cornered at {place}].'],
  loss: ['[{place} will not hold. Everyone knows it. Not everyone will say it|{place} is going to fall. Nobody wants to say so|Everyone can see {place} will not last the day].', '[They are coming for {place}, and there are not enough of you|{threat} are coming for {place}, and you are too few|There are too few of you to hold {place}].', '[The last safe place was {place}. It was|{place} was the last safe place. Was|Since {disaster}, {place} was the one safe place left].'],
  choice: ['[{place} has two things worth saving and time for one|At {place} there are two things to save and time for one|Two things at {place} need saving. You will manage one].', '[There is a decision waiting at {place}, and nobody else wants it|Someone has to decide something at {place}. It will be you|A choice is waiting at {place} that nobody else will make].', '[At {place}, someone will ask you to choose|Someone at {place} is going to ask you to choose|{place} comes with a choice attached].'],
  consequence: ['[What you did is still happening at {place}|{place} is still living with what you did|What you decided is still playing out at {place}].', '[{place} remembers what happened last time|The people at {place} have not forgotten last time|Last time at {place} is not forgotten].', '[The cost of the last few days is waiting at {place}|The bill for the last few days is at {place}|{place} is where the last few days come due].'],
  turn: ['[What you have found means {place} matters more than anyone said|{place} matters more than anyone admitted|What you know now puts {place} at the centre of {disaster}].', '[Everything points to {place} now|All roads now run to {place}|{place} is where it has been leading].', '[At {place} you will find out whether you were right|{place} will show whether you were right|Whether you have it right about {disaster}, {place} will tell].'],
  midpoint: ['[{place} is the one everyone has been waiting for. Take it, and things change|{place} is the hinge everything turns on|Take {place}, and the rest follows].', '[If {place} falls, it changes everything. Either way|Everything changes at {place}, one way or the other|Win or lose {place}, nothing stays the same].', '[This is the day the story could go another way, and it starts at {place}|Today could change the way {disaster} ends, and it starts at {place}|It could all turn today, at {place}].'],
  herring: ['[Everything you have says the answer is at {place}. Everything you have might be wrong|Every clue points to {place}. Every clue could be wrong|The evidence leads to {place}. Evidence can lie].', '[You know who to blame. You are going to {place} to prove it|You think you know who is behind {disaster}. {place} should prove it|You have a name. {place} should settle it].', '[The trail leads to {place}, very neatly. Too neatly, maybe|The trail runs straight to {place}. Suspiciously straight|Somebody made the way to {place} very easy to follow].'],
  reveal: ['[The truth is at {place}. You may not want it|What really happened in {disaster} is at {place}|{place} has the truth. It will not be kind].', '[Somebody knew all along, and the proof is at {place}|The proof of who knew is at {place}|Somebody kept the truth, and kept it at {place}].', '[At {place}, the pieces will fit, whether you like the picture or not|At {place} it all comes together, like it or not|Everything you have found about {disaster} leads to {place}].'],
  confront: ['[The face behind it all is at {place}|Whoever is behind {disaster} is at {place}|The one behind it all is waiting at {place}].', '[You know who you are after. They are at {place}|You know who you want, and they are at {place}|Your quarry is at {place}].', '[It is time to stop finding traces and find the person|No more traces. Time to find the person behind {disaster}|Enough clues. Now the person].'],
  dark: ['[This is as bad as it gets. You hope|This is the worst of {disaster}. You hope|It cannot get worse than this. Probably].', '[Everything has gone wrong at once, and {place} is all that is left|Everything went wrong at once. {place} is what remains|It all fell apart at once, and {place} is all you have].', '[There is no plan. There is {place}, and getting through it|No plan now. Just {place}, and getting out the other side|Forget the plan. Get through {place}].'],
  gather: ['[Before the end, there is one quiet day. Use it|One quiet day before the end of {disaster}. Use it|A last calm day. Spend it well].', '[Everyone left is gathering at {place}. Everyone left is not many|The last of you are gathering at {place}. There are not many|{place} is where everyone left is meeting. It will not be crowded].', '[Tomorrow is the last push. Today is {place}, and the people in it|The last push comes soon. Today is {place}, and the people there|Before the end, {place}, and the people who are left].'],
  climax: ['[It ends at {place}|{disaster} ends at {place}|Everything ends at {place}].', '[Everything has led to {place}|Every step since {disaster} has led to {place}|It all leads to {place} in the end].', '[There is one more place to go: {place}. You knew it would be|One more place: {place}. You always knew|Last stop: {place}].'],
  aftermath: ['[Afterwards, someone has to walk through {place} and count|Afterwards, someone has to count what is left at {place}|Somebody has to walk {place} and take stock].', '[It is quiet now at {place}. A different quiet|{place} is quiet now, the after kind of quiet|Quiet at {place}, and not the frightening kind].', '[You go back to {place} because somebody has to see it|Somebody has to see {place} now. It is you|You go back to {place}, because someone should].'],
};

/** How a mission ends, by beat (the result). The plan's hook follows it. */
// prettier-ignore
export const RESULTS: Record<Beat, string[]> = {
  arrival: ['You came out of {place} knowing more than you went in with, and liking it less.', 'So that is {place}. Now you know what you are up against, or the start of it.', '{place} is behind you. [The questions about {disaster} came with you|What you saw there, so long after {disaster}, did not stay there|You carry what you saw out with you, one more thing to know about {disaster}|You will be turning over what you saw there for a long while|Whatever you expected of it, it was not that|You know more than you did this morning, and like it less].'],
  introduce: ['[There is one more person on your side against {threat}|Somebody new stands with you against {threat} now|One more pair of hands against {threat}]. You think.', 'You found someone. [Everyone found alive after {disaster} is a little more hope and a little more to lose|Every face you bring back after {disaster} is one more thing to protect|A new name to learn, and to keep away from {threat}].', 'Another name, another face to keep alive.'],
  investigate: ['It is a piece of something. You do not know yet what it is part of.', 'You have it now. You read it twice on the way back.', 'Paper is light to carry. What it says is not.'],
  escalate: ['You held. This time.', 'It is worse than yesterday. Tomorrow will be worse than today. That is how it goes now.', 'You beat them back. They will be back.'],
  quiet: ['[A good day, the first in a long time since {disaster}|Nothing chased you home, for once, not even {threat}|Some days, even after {disaster}, you get to sit down].', '[For a few hours {disaster} felt far away|For a few hours it was almost ordinary, as it was before {disaster}|Somebody hummed while they worked, as if {disaster} had never happened].', 'Nobody died today. Somebody laughed. Write it down.'],
  complication: ['You got out. The plan did not.', 'It went wrong, and you made it go less wrong. That counts.', '[Nothing about today went the way it should, and you are still here|Every part of the plan broke against {threat}, and you did not|It came apart in your hands, and you carried the pieces home past {threat}].'],
  rescue: ['Not everyone. But some.', 'You brought them out. They will not stop thanking you, and you wish they would.', 'Alive. Frightened, filthy, alive.'],
  loss: ['{place} is gone. Some of the people in it are gone with it.', 'You lost. Not everything. Enough.', 'There is no going back to {place}.'],
  choice: ['You chose. You will find out what it cost.', 'It was yours to decide. You decided.', '[Whatever you picked, someone will remember it long after {disaster}|Somebody will hold that choice against you, or thank you for it|People will be talking about that decision long after {disaster} is forgotten].'],
  consequence: ['So that is what it cost.', 'Everything has a price. That was this one\'s.', 'You did that. It is still happening.'],
  turn: ['[Nothing about {disaster} is going to look the same now|Every face looks different after this|You will not see {disaster} the same way again].', '[You were right about {disaster}, and you wish you were not|You guessed the truth about {disaster}, and it brings no pleasure|Being right about {disaster} has never felt this bad|So the worst guess about {disaster} was the true one|Nobody thanks you for being right about {disaster}].', '[Everything about {disaster} points one way now|Every road since {disaster} leads to the same place now|There is only one way left to look at {disaster}].'],
  midpoint: ['It changed. Everything changed. You were there when it did.', '[Halfway there, and everything you knew about {disaster} just turned|Half done, and nothing since {disaster} has been like this|Midway, and the ground has shifted again since {disaster}|The middle of it, and the story of {disaster} has just changed shape|Half the road behind you, and none of it means what you thought].', '[What you took for the whole of {disaster} was only part of it|The enemy you knew was only the near edge of {disaster}|What you fought was the shadow of {disaster}; something else cast it].'],
  herring: ['You were wrong about that. You were very sure, and you were wrong.', 'It was not them. Which means it was someone.', 'The answer was a lie told by the evidence, not by a person. Now you know the difference.'],
  reveal: ['Now you know. You cannot not know.', 'The truth, at last, and no one is happier for it.', '[Everything about {disaster} makes a different kind of sense now|Every earlier clue about {disaster} rearranges itself|You go back over every day since {disaster}, and they all fit].'],
  confront: ['You saw their face. They saw yours.', 'It was not the end of them. It was the start of the end.', 'Now it is personal, for both of you.'],
  dark: ['[You are still alive, and you have not seen the last of {threat}, and that will have to be enough|You survived. So did {threat}|Neither you nor {threat} won today|It was a draw at best, and {threat} can afford more draws than you|You walked away. So, unfortunately, did {threat}].', 'Lowest point, and you are standing on it.', '[It cannot get worse. Nobody has been right about that since {disaster}|Since {disaster}, nobody says it cannot get worse|Somebody said nothing could be worse than {disaster}. Nobody laughed].'],
  gather: ['Everyone is as ready as they will be.', '[Plans made against {threat}, goodbyes not quite said|The plan for {threat} is set; the goodbyes are not|Everyone knows their part against {threat}, and nobody says the rest].', 'Tomorrow.'],
  climax: ['It is done.', 'And then, at last, it stops.', 'It ends the way it had to.'],
  aftermath: ['You count. You write it down. That is the end of it, and the start of something else.', 'Afterwards is long. This is only the beginning of it.', 'You were here. You saw it through.'],
};

/** Hooks: the reason to go on, by what the next mission is for. {nextPlace} is where it happens. */
// prettier-ignore
/** Hooks for a mission whose next one stays in the same place. */
export const SAME_PLACE_HOOKS: string[] = [
  '[You are not done with {place}, or with {threat} in it|{place} still has something to show you about {disaster}|There is unfinished business with {threat} at {place}].',
  '[Nobody moves on yet. Whatever {threat} left at {place}, you will meet here|You stay. Whatever is left of {threat} at {place} comes to you|{place} keeps you a while longer, with {threat} still about].',
  '[You rest in shifts at {place}, listening for {threat}|You take turns keeping watch for {threat} at {place}|You stay put at {place}, and listen for {threat}].',
  '[There is more of {place} than you thought, and more of {threat} in it|{place} goes further down than anyone said, and {threat} with it|Below {place} there is more of {place}, and more of {threat}].',
];

export const HOOKS: Record<Beat, string[]> = {
  arrival: ['Somebody has to go and look.'],
  introduce: [
    'There is someone at {nextPlace}, and they have been waiting a long time to talk to someone.',
    '{comms} crackles: a voice from {nextPlace} asking if anyone is left.',
    "[Someone left a name and {nextPlace} scratched by the door, out of reach of {threat}. Someone wants to be found|A note pinned to the gate gives a name and {nextPlace}|Somebody has painted {nextPlace} on a door, with an arrow and a name|A child\'s drawing by the gate shows {nextPlace}, and a name under it|There's a chalk mark on the wall: a name, {nextPlace}, and a warning about {threat}].",
  ],
  investigate: [
    'The papers mention {nextPlace}. Whatever was moved, was moved there.',
    'There is a gap in the story, and it is shaped like {nextPlace}.',
    'If anyone wrote it down, it was at {nextPlace}.',
  ],
  escalate: [
    'From {nextPlace}, the sound of {alarm}, and then nothing.',
    'They are massing near {nextPlace}. By morning they will be through.',
    '[The lights at {nextPlace} go out, one by one|{nextPlace} goes dark in pieces|One by one, the windows at {nextPlace} stop showing light].',
  ],
  quiet: [
    '[For now, at least, nothing is burning. {nextPlace} can wait until you have slept|Nothing needs you this minute. {nextPlace} can wait|{nextPlace} is next, after a rest|For an hour or two, {nextPlace} will keep|You eat something hot before {nextPlace}].',
    'Rest, then {nextPlace}. In that order, for once.',
    '[There is time to catch your breath. {nextPlace} has supplies and, for once, no alarms|{nextPlace} is quiet and stocked, they say|Word is that {nextPlace} has food and a roof|Somebody swears {nextPlace} still has a working stove|{nextPlace} is meant to be safe, for a night or so].',
  ],
  complication: [
    'Then, at {nextPlace}, the one thing nobody planned for.',
    'It would be a good plan, if not for {nextPlace}.',
    'Word from {nextPlace}: the way through is gone.',
  ],
  rescue: [
    'There are people alive at {nextPlace}. Not many. Not for long.',
    'A light in a window at {nextPlace}, flashing, slow, on purpose.',
    "A child's voice on {comms}, from {nextPlace}, reading out an address.",
  ],
  loss: [
    'Everyone is falling back to {nextPlace}. It will have to hold.',
    '{nextPlace} is the last good place. For now.',
    'They know about {nextPlace}. They are coming.',
  ],
  choice: [
    'At {nextPlace}, someone will need an answer from you.',
    '{nextPlace} has two things worth saving. You will not get both.',
    'Tomorrow someone at {nextPlace} will ask you to decide. Sleep on it, if you can.',
  ],
  consequence: [
    'What happened will reach {nextPlace} by morning.',
    'Somebody at {nextPlace} heard what you did.',
    'At {nextPlace}, you will see what it cost.',
  ],
  turn: [
    '[Everything points to {nextPlace} now|All roads now run to {nextPlace}|{nextPlace} is where it has been leading].',
    '[If you are right, the proof is at {nextPlace}|Whatever settles it is at {nextPlace}|{nextPlace} will tell you whether you are right].',
    'There is one place nobody has looked: {nextPlace}.',
  ],
  midpoint: [
    '[{nextPlace} is the one that matters. Take it and things change|Everything turns on {nextPlace}|Hold {nextPlace}, and the rest follows].',
    '[Everyone is talking about {nextPlace}. Everyone is frightened of it|Nobody wants to say {nextPlace} out loud|{nextPlace} is the name people whisper].',
    'All of it turns on {nextPlace}.',
  ],
  herring: [
    'And the evidence points straight at {nextPlace}.',
    'It all points one way: {nextPlace}.',
    'You know who did it. You think. They were last seen at {nextPlace}.',
  ],
  reveal: [
    "[The last piece of the truth about {disaster} is at {nextPlace}. Somebody has been making sure you never got there|The last piece of the truth about {disaster} is at {nextPlace}, and someone has kept you away from it|What you are missing about {disaster} is at {nextPlace}, behind someone's careful work].",
    'At {nextPlace}, someone is going to have to tell the truth.',
    'The answer is at {nextPlace}, and it has been there all along.',
  ],
  confront: [
    'They are at {nextPlace}. This time you know their face.',
    'The one behind it is at {nextPlace}, and they know you are coming.',
    'No more traces. {nextPlace}.',
  ],
  dark: [
    'And then {nextPlace} falls, all at once.',
    '[Then the worst news since {disaster}, from {nextPlace}|Then word comes from {nextPlace}, worse than anything since {disaster}|Then {nextPlace} calls for help against {threat}|Then a runner from {nextPlace}, out of breath and out of hope|Then {nextPlace} stops answering, all at once].',
    'It is about to get very bad at {nextPlace}.',
  ],
  gather: [
    '[One day before the end, and everyone still standing goes to {nextPlace}|What is left of everyone goes to {nextPlace}|The last of you head for {nextPlace}|All the roads you have left run to {nextPlace}|There is time for one more place before the end, and it is {nextPlace}].',
    'Before the last push, a quiet day at {nextPlace}.',
    'Everyone you have saved is waiting at {nextPlace}.',
  ],
  climax: ['It ends at {nextPlace}.', 'Only {nextPlace} is left.', 'Everything has been leading to {nextPlace}.'],
  aftermath: [
    'Afterwards, someone has to walk through {nextPlace}.',
    'When it is over, {nextPlace} will still be there.',
    'There is one more thing to see, at {nextPlace}.',
  ],
};

/** Mission titles by beat. {Place} is the place, {Motif} a planted object, {Name} a character's short name, {Day} the day number. */
// prettier-ignore
export const TITLES: Record<Beat, string[]> = {
  arrival: ['{Place}', 'First Light at {Place}', 'The Way In', 'Day One', 'Into {Place}', 'Strangers at {Place}', 'The First Morning'],
  introduce: ['{Name}', 'The One Who Stayed', 'Someone at {Place}', 'Holding Out', 'The Survivor at {Place}', 'A Voice at {Place}', 'Company'],
  investigate: ['The Paper Trail', 'What Was Left at {Place}', 'Burn Nothing', 'The Missing Pages', 'Ink and Ash', 'A Careful Hand', 'The Records at {Place}', 'Read Everything', 'Handwriting at {Place}'],
  escalate: ['More of Them', 'The Long Night at {Place}', 'Worse', 'Hold the Line', 'No Quiet at {Place}', 'Rising', 'Closing In on {Place}', 'Thicker Every Hour', 'Numbers at {Place}'],
  quiet: ['A Slow Day', 'Breathing Room', 'The Kettle', 'Small Mercies', 'An Ordinary Afternoon', 'Rest', 'Nothing on Fire', 'A Day Off at {Place}', 'Tea and Mending'],
  complication: ['Plan B', 'It Was Supposed to Be Simple', 'The Wrong Door', 'Detour', 'Nothing Goes Right', 'Sideways at {Place}', 'Not to Plan', 'The Snag at {Place}'],
  rescue: ['Still Alive', 'Get Them Out', 'Somebody Answer', 'The Light in the Window', 'Survivors', 'Hold On', 'The Ones at {Place}', 'Come and Get Us'],
  loss: ['The Fall of {Place}', 'Not Enough', 'What We Lost', 'The Last of {Place}', 'Leaving {Place}', 'Too Few', 'The End of {Place}'],
  choice: ['Two Doors', 'One of Them', 'The Choice at {Place}', 'Your Call', 'Either Way', 'Decide at {Place}', 'The Fork at {Place}'],
  consequence: ['The Bill', 'What It Cost', 'Afterwards, at {Place}', 'Echoes', 'Paying for It', 'Still Paying at {Place}', 'Ripples'],
  turn: ['Everything Points Here', 'The Proof', 'Turning', 'The Thread at {Place}', 'All Roads to {Place}', 'The Pattern', 'Closer at {Place}'],
  midpoint: ['Halfway', 'The Hinge', '{Place}', 'The Day It Changed', 'The Turn at {Place}', 'Midway at {Place}', 'Pivot'],
  herring: ['The Wrong Man', 'All the Evidence', 'Too Neat', 'Certainty', 'The Easy Answer', 'Framed', 'Wrong Turn at {Place}'],
  reveal: ['What {Name} Knew', 'The Truth About {Place}', 'Plainly Written', 'The Last Page', 'What Happened at {Place}', 'Signed and Dated', 'Plain Truth at {Place}'],
  confront: ['Face to Face', 'The One Behind It', 'Close Enough to Speak', 'At Last', 'Across the Table', 'Eye to Eye at {Place}', 'Showdown at {Place}'],
  dark: ['The Lowest Point', 'Everything at Once', 'No Way Out', 'Night', 'Darkest at {Place}', 'The Worst Night at {Place}', 'Bottom of the Well'],
  gather: ['The Night Before', 'Last Supper at {Place}', 'Everyone Left', 'Tomorrow', 'Last Light at {Place}', 'Gathering', 'One More Evening at {Place}'],
  climax: ['{Place}', 'The End of It', 'The Last Door', '{Motif}', 'The Last of It', 'Everything at {Place}', 'The Final Push'],
  aftermath: ['Afterwards', 'Counting', 'What Remains', 'Morning', 'After {Place}', 'Quiet Again', 'Taking Stock at {Place}'],
};

/** Choice dilemmas: a speaker asks, two answers, each with what it means later. {target} and {other} are people or things. */
// prettier-ignore
export const DILEMMAS: { prompt: string; a: [string, string, string]; b: [string, string, string]; echoA: string; echoB: string; culprit?: boolean }[] = [
  { prompt: '[There\'s room for the supplies or for the wounded|We can carry the stores or the wounded|The cart takes the supplies or the injured, one or the other]. Not both. Your call.',
    a: ['Take the wounded.', 'Then we go hungry. All right. All right.', 'The wounded were carried out; the stores were left behind.'],
    b: ['Take the supplies.', 'Then we leave them. I\'ll tell them. No — you tell them.', 'The supplies came out; the wounded did not.'],
    echoA: '[We\'re short on everything since you chose the wounded|Rations are thin since you chose the wounded|The stores are half what they were, since you chose the wounded]. Nobody\'s complaining. Well. Nobody who was carried out.', echoB: '[We\'ve got enough to eat, because of what you chose|Nobody here is hungry, thanks to what you chose|The stores are full, because of your call]. [I try not to think about who we left to get it|I don\'t let myself count who we left behind|Some nights I can\'t eat it].' },
  { prompt: '{target} wants to come with you. {target} will slow you down. Do you take {target}?',
    a: ['{target} comes.', 'I\'ll tell {target}. You\'ve made someone very happy and very frightened.', '{target} came along.'],
    b: ['{target} stays. It\'s safer.', 'Safer. Right. I\'ll be the one to tell {target}, then.', '{target} stayed behind.'],
    echoA: '{target} [has been asking after you|keeps saving you a seat|talks about you to anyone who\'ll listen]. [Says you\'re the only one who didn\'t treat them like luggage|Says you were the only one who didn\'t sigh|Says you made them feel useful].', echoB: '{target} [stopped asking when you\'d be back|doesn\'t ask about you any more|has stopped waiting at the window]. [That was worse than the asking|I almost miss the questions|Somehow that\'s worse].' },
  { prompt: '[We can tell everyone what we found, or keep it quiet until we\'re sure|Either everyone hears what we found, or we sit on it until we\'re certain|We tell them all now, or we hold it back until we\'re sure]. [If we\'re wrong, it\'ll start a panic|Get it wrong and there\'s a stampede|If it\'s a mistake, we\'ll have frightened everyone for nothing|A false alarm would cost us their trust]. [If we\'re right and we wait, people die|If it\'s true and we wait, it costs lives|Wait too long and we\'ll be burying people].',
    a: ['Tell everyone.', 'Then it\'s out, and it\'s ours to deal with. God help us.', '[What was found was told to everyone|Everyone was told what was found|The news went round, all of it].'],
    b: ['Keep it quiet for now.', 'Quiet, then. I hope you\'re right. I hope we\'re both right.', '[What was found was kept quiet|What was found stayed between a few of you|Nobody else was told what was found|What was found went into a drawer].'],
    echoA: '[Since you told everyone, half of them won\'t look at me and the other half won\'t stop asking questions|Since everyone knows, the mess hall has gone very quiet|Since you told them, people whisper when I walk past]. Better than lies, I suppose.', echoB: 'You kept it quiet. [People keep asking me what we know|Every day somebody asks me what\'s going on|They can tell something\'s wrong; they keep asking]. I keep lying. [I\'m getting good at it, and I hate that|It gets easier, which is the worst part|I don\'t sleep much any more|I lie better than I used to].' },
  { prompt: 'The {seal} can be sealed now, with people still on the other side, or held open until they get through. Held open, it might not close at all.',
    a: ['Hold it open.', 'Open it is. Come on, come on, come on...', '{seal} was held open for the stragglers.'],
    b: ['Seal it.', 'Sealing. Don\'t listen. Don\'t listen to the knocking.', '{seal} was sealed with people still outside.'],
    echoA: 'Some of the ones who got through when you held {seal} have been asking to meet you. I told them you were busy. You\'re always busy.', echoB: 'I still hear it sometimes, from {seal}. The knocking. I know it stopped. I still hear it.' },
  { culprit: true, prompt: '[It is your decision what happens to {target} now|What happens to {target} is down to you|{target}\'s fate is yours to settle]. [We can hand {target} over to {authority} and let them decide, or open the back door and look the other way|{authority} can have {target}, or the back door can be left unlocked tonight|Either {authority} takes {target}, or somebody forgets to lock the back door].',
    a: ['Hand them over.', 'Then that is that. I will walk them over myself.', '{target} was handed to {authority}, and you watched it done.'],
    b: ['Open the door.', 'Quickly, then. Before anyone else wakes up.', '{target} went out the back door, and nobody followed.'],
    echoA: 'I saw {target} once more, through a window at {authority}. They did not see me. I was glad.', echoB: 'Nobody has heard from {target}. Some days I think that was mercy. Some days I think it was cowardice. Mine.' },
  { culprit: true, prompt: '[You heard it from {target} yourself|You heard it from {target}\'s own mouth|{target} said it to you, nobody else]. [Now {target} is asking for a head start|Now {target} wants a night\'s start on the road|And now {target} wants to leave before morning|Now {target} wants to go quietly]. [We can hand {target} over to {authority}, or let {target} go|It\'s {authority} for {target}, or the open road|{target} goes to {authority}, or goes free].',
    a: ['Hand them over.', 'That\'s the law, then. What\'s left of it.', '{target} was handed to {authority}.'],
    b: ['Let them go.', 'Go on, then. Run. And don\'t let me see you again.', '{target} was let go.'],
    echoA: '{authority} has {target} now. I hear things about how they\'re treated. I try not to hear them.', echoB: 'Someone saw {target} on the road, heading away. Alive. I don\'t know how I feel about that.' },
  { prompt: '[We can burn {place} so nothing follows us, or leave it standing for anyone who comes after|{place} can burn behind us, or stay standing for whoever comes next|Burn {place} and nothing follows; leave it and someone else gets a roof|We torch {place} behind us, or we leave it for whoever comes next].',
    a: ['Leave it standing.', 'Standing, then. Somebody might need a roof.', '{place} was left standing.'],
    b: ['Burn it.', 'Then nothing follows. Nothing. Nobody.', '{place} was burned.'],
    echoA: '[Somebody\'s been living at {place}, since you left it standing|There are people at {place} now, because you left it standing|A family moved into {place} after you spared it|There\'s smoke from a cooking fire at {place} most evenings now]. [They light a lamp at night. It\'s a nice thing to see|Someone has planted a row of beans by the door|There\'s washing on a line there now|Somebody has patched the roof].', echoB: '[You can see the smoke from {place} still, if you know where to look|There\'s still a black smudge where {place} was|The ash from {place} came down for two days]. Nothing followed us. [You were right about that|I\'ll give you that much|That part worked].' },
  // Choices about the culprit, once the truth is out (marked culprit: asked of the person you heard it from).
  { culprit: true, prompt: '{target} [could tell everyone what happened, in front of them all, or leave quietly tonight|can stand up and say it to everyone, or slip away before dawn|could own up in front of the whole place, or just go tonight]. {target} [has asked me to let you decide|wants you to choose|says it\'s your call, not theirs|will do whatever you say].',
    a: ['Everyone hears it.', 'Then I will gather them. All of them. It will be a long night.', '{target} told everyone, [standing on a chair so the back could hear|in a voice that never once shook|with both hands flat on the table].'],
    b: ['Let them leave quietly.', 'Quietly, then. Some things do not get better for being shouted.', '{target} left before morning, [with one bag and no goodbyes|by the back way, without a lamp|and took nothing that wasn\'t theirs].'],
    echoA: '[People still argue about what {target} told them that night|Nobody has stopped talking about what {target} said|What {target} said that night is all anyone talks about|{target}\'s words that night are still going round]. [At least they argue with the truth now|Better the truth than the old story|It\'s ugly, but it\'s true|The truth sits badly, but it sits].', echoB: '[Some people think {target} just ran|Half the place thinks {target} simply ran|There\'s a story going round that {target} ran off]. I let them think it. [I am not sure that was kind|I don\'t know if that\'s mercy or cowardice|It\'s easier than the truth|Maybe that was wrong of me].' },
  // Everyday choices with a cost either way.
  { prompt: 'There is enough {cargo} for us, or for the people at {place} as well, if we go short. Not both, and not for long.',
    a: ['Share it.', 'Short it is. I will tell people to tighten their belts.', 'The {cargo} was shared with the people at {place}.'],
    b: ['Keep it for us.', 'Ours, then. I will not be the one who tells them.', 'The {cargo} was kept, and the people at {place} went without.'],
    echoA: '[The people at {place} sent a message|A runner came from {place} with a note|Word came from {place} today]. Two words: thank you. [I have read it about forty times|I keep it in my pocket|I\'ve pinned it up by the door].', echoB: '[Nobody from {place} comes by any more|The people from {place} stopped visiting|We don\'t see anyone from {place} now]. I do not blame them. I would not either.' },
  { prompt: 'If we ring the {alarm}, everyone near {place} gets a warning, and so does {threat}. If we stay quiet, we get through and they do not get warned.',
    a: ['Ring it.', 'Ringing. Now we run, and we run fast.', 'The {alarm} was rung, and half the district heard it.'],
    b: ['Stay quiet.', 'Quiet. All right. Quiet. I hate this.', 'Nobody rang the {alarm}. You got through, and nobody else was warned.'],
    echoA: 'People who heard the {alarm} that night keep turning up. Some of them brought {threat} with them. Most of them did not.', echoB: '[There is a family who came through yesterday|Some people came through yesterday from up the valley|An old couple came through this morning]. [They asked why nobody warned them|They wanted to know why no warning came|They asked what happened to the warning]. I did not answer.' },
  { prompt: 'The {record} names everyone who was at {place} that night. [We can keep it, and the truth with it, or burn it, and keep a few people safe|Keep it and the truth survives; burn it and some people sleep easier|It can be kept, truth and all, or burned to protect a few].',
    a: ['Keep it.', 'Kept. Somebody will hate us for it, and somebody will thank us.', 'The {record} was kept, names and all.'],
    b: ['Burn it.', 'Burning. There. Now it is only what people remember.', 'The {record} was burned, and the names with it.'],
    echoA: 'Somebody found their own name in the {record}. [They have not spoken to anyone since|They went very quiet after that|They have kept to themselves since|Nobody has heard them laugh since]. But they know.', echoB: 'People keep asking what was in the {record}. [I tell them I never read it|I say I only saw the cover|I tell them it was mostly smudged]. That is almost true.' },
  { prompt: '{target} knows a quicker way, through ground nobody else will touch. Or we take the long road everyone knows. Your call.',
    a: ['Follow {target}.', 'Right behind {target}, then. Mind your feet.', 'You went the quick way, behind {target}.'],
    b: ['Take the long road.', 'The long road. {target} will sulk. Let them.', 'You took the long road, and {target} came along, sulking.'],
    echoA: '{target} still talks about the quick way as if it was their idea. It was. Let them have it.', echoB: '{target} has stopped offering shortcuts. [I think that was the last one|We take the long way everywhere now|Nobody asks them for one either].' },
  { prompt: '[Some of the people who call themselves {enemyGroup} want to come over to us|A few from the crowd who call themselves {enemyGroup} are asking to join us|There are people at the gate from a band called {enemyGroup}, asking to come in|Deserters from the crowd called {enemyGroup} are waiting by the fence]. [They could be telling the truth|Maybe they mean it|They might be honest]. [They could be the knife in the night|Or they could be the knife in the night|Or they are the reason we stop sleeping].',
    a: ['Let them in.', 'In they come. I will be sleeping with one eye open.', '[Three of {enemyGroup} came over, and were let in|The ones from {enemyGroup} were let in|You opened the gate to the ones from {enemyGroup}].'],
    b: ['Turn them away.', 'Away, then. I hope they find somewhere. I do not mean that.', '[The ones from {enemyGroup} were turned away at the gate|The gate stayed shut to the ones from {enemyGroup}|Nobody from {enemyGroup} got past the gate].'],
    echoA: '[The ones from {enemyGroup} pull their weight|The newcomers from {enemyGroup} work harder than some of ours|Nobody can fault the ones from {enemyGroup} for effort]. One of them made {treat} last night. I am almost won over.', echoB: '[We found one of the ones we turned away, on the road|One of the ones we sent off turned up in a ditch|A scout found one of the ones we turned away]. Too late. I keep thinking about it.' },
];
