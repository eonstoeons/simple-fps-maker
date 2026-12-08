/**
 * Character templates: temperaments with an inner life (what they want, what they fear, the contradiction that makes them
 * a person rather than a job, a habit you would notice, a secret with a clue that gives it away), and the arcs they can
 * travel. The plan gives each cast member a temperament that suits their role, a voice, and an arc with three marked
 * stages (where they start, where they turn, where they end up) placed in particular missions.
 */
import type { ArcPath, CastRole, VoiceId } from './types';

export interface Temperament {
  id: string;
  /** How they describe themselves when they meet you (first person, in their voice). */
  self: string;
  voice: VoiceId;
  roles: CastRole[];
  personality: string[];
  want: string;
  fear: string;
  contradiction: string;
  habit: string;
  /** Their life before, with slots. */
  history: string;
  /** A private secret (not the campaign's central one): what it is, a clue that shows it, and how they say it at last. */
  secret: { text: string; clue: string; admit: string };
  arcs: ArcPath[];
  /** How they talk: habits and words, for the bible's voice record. */
  habits: string[];
  words: string[];
}

// prettier-ignore
export const TEMPERAMENTS: Temperament[] = [
  { id: 'counter', self: "I count things. [Doors, steps, people|Windows, stairs, heads|Tins, keys, footsteps]. [It is not a habit; it is a method|My numbers have been right every day since this began|Somebody here has to know how many of us there are].", voice: 'formal', roles: ['handler', 'authority', 'witness'], personality: ['orderly', 'precise', 'quietly proud'],
    want: 'for the numbers to come out right, because then someone is in charge', fear: 'being the one whose figures were wrong', contradiction: 'keeps perfect records and has falsified exactly one of them',
    habit: 'counts things under the breath: steps, doors, people', history: 'Kept {record} for eleven years without a blot. Was promoted for it once, and passed over for it twice.',
    secret: { text: 'altered one entry in {record} on the night of {firstSign}', clue: 'One line in {record} is written over a scraped-off line, in the same careful hand.', admit: 'I changed one line. One. I told myself the rest being right made up for it.' },
    arcs: ['disillusion', 'redemption', 'unchanged'], habits: ['counts aloud', 'gives times to the minute', 'never guesses'], words: ['exactly', 'on record', 'as of'] },
  { id: 'joker', self: "[I'll make a joke about this in a minute|Give me a minute and I'll find the funny side|Somebody stop me before I make a joke of this|I\'m about to say something stupid, so brace]. Ignore it. [It's how I check I'm still here|Laughing is cheaper than crying, and we're short of everything|If I ever stop joking, then you can worry].", voice: 'wry', roles: ['companion', 'handler', 'rival', 'oldhand'], personality: ['quick', 'irreverent', 'loyal underneath'],
    want: 'to get everyone home and be thanked for it as little as possible', fear: 'the quiet after the jokes run out', contradiction: 'makes light of everything except the one thing that hurts',
    habit: 'answers serious questions with a joke, then answers them properly a minute later', history: 'Was a {job} before {disaster}, and told everyone it was temporary for nine years.',
    secret: { text: 'left someone behind at {source} on the first day', clue: 'Every joke stops dead whenever {source} comes up.', admit: 'There was someone at {source}. I said I would come back. I did not come back.' },
    arcs: ['acceptance', 'sacrifice', 'forgiveness'], habits: ['jokes at the worst moment', 'gives nicknames', 'goes quiet when it matters'], words: ['look', 'mate', 'honestly'] },
  { id: 'carer', self: "Have you eaten? That isn't small talk. [I ask everyone, and I'll ask you again later|Sit down for two minutes and I'll find you something|I keep a list of who has and who hasn't, and you're on the wrong half|There's a plate with your name on it in the back].", voice: 'warm', roles: ['companion', 'handler', 'witness', 'innocent'], personality: ['patient', 'stubborn', 'tired'],
    want: 'for nobody else to die on a shift of theirs', fear: 'that kindness is just slowness with a nicer name', contradiction: 'takes care of everyone and has not slept a full night since {disaster}',
    habit: 'asks if you have eaten', history: 'Worked at {workplace} for years, the one people asked for by name.',
    secret: { text: 'gave the last place on the way out to a stranger instead of a friend', clue: 'A name crossed off a list in their handwriting, then written again, then crossed off again.', admit: 'There was one place left. I gave it to the one nearer the door. That is the whole reason. That is the only reason.' },
    arcs: ['hardening', 'acceptance', 'sacrifice'], habits: ['uses first names', 'asks after people', 'apologises for things that are not their fault'], words: ['love', 'all right', 'come here'] },
  { id: 'soldier', self: "[I sit where I can see the door|I take the seat with the wall behind it|I like a room with one way in, and me facing it]. Don't take my chair.", voice: 'terse', roles: ['companion', 'handler', 'authority', 'rival'], personality: ['disciplined', 'blunt', 'more frightened than shown'],
    want: 'clear orders from someone who deserves to give them', fear: 'freezing when it counts, again', contradiction: 'demands obedience and is quietly disobeying an order of their own',
    habit: 'checks exits before sitting down', history: 'Served in {authority}\'s last emergency and came back with a commendation they keep in a drawer, face down.',
    secret: { text: 'froze at {source} on the first night, and someone else went in instead', clue: 'Their report of the first night skips four minutes.', admit: 'I froze. Four minutes. Somebody else went in during those four minutes and did not come out.' },
    arcs: ['redemption', 'hardening', 'disillusion'], habits: ['short sentences', 'reports, does not chat', 'calls people by surname'], words: ['copy', 'negative', 'move'] },
  { id: 'elder', self: "[I'll tell you a story later|Remind me to tell you about the winter of the long frost|There's a story about this place, and I'll tell it later|Ask me about the flood year some time]. It'll start in the middle. [You'll get the rest eventually|The ending changes with who's listening|Nobody has heard the end of it yet].", voice: 'weathered', roles: ['oldhand', 'witness', 'handler'], personality: ['slow to speak', 'unshockable', 'grieving something old'],
    want: 'to be listened to once before it is too late to matter', fear: 'dying as the last person who remembers', contradiction: 'warns everyone about the past and has never told the part about themselves',
    habit: 'starts stories in the middle and finishes them days later', history: 'Lived in {settlement} through the bad year before this one. Never left, though everyone else their age did.',
    secret: { text: 'was there the last time, and made the choice that sealed people in', clue: 'Knows the inside of {source} far too well for someone who says they never went in.', admit: 'I was the one who shut it. I was younger than you. There were people still knocking.' },
    arcs: ['forgiveness', 'sacrifice', 'acceptance'], habits: ['old sayings, half remembered', 'long pauses', 'calls everyone young'], words: ['in my day', 'mark me', 'well now'] },
  { id: 'climber', self: "[I make a point of remembering names|I never forget a name, or a favour|Names are the only money left, and I keep them all|I collect names the way other people collect stamps]. Yours, for instance. I'll remember it.", voice: 'formal', roles: ['authority', 'rival', 'antagonist'], personality: ['charming', 'ambitious', 'careful'],
    want: 'to come out of {disaster} with a better title than they went in with', fear: 'being seen to be afraid', contradiction: 'genuinely wants {settlement} saved, as long as they are the one seen saving it',
    habit: 'remembers everyone\'s name, and uses it a little too often', history: 'Rose fast in {authority}. Every promotion came after somebody else\'s mistake.',
    secret: { text: 'sent a report upward saying {source} was under control on a day it was not', clue: 'A copy of a report, dated the day of {firstSign}, describing everything as calm.', admit: 'I said it was under control. It would have been, if they had believed me a day longer.' },
    arcs: ['corruption', 'redemption', 'unchanged'], habits: ['uses your name', 'speaks in reassurances', 'never says sorry, says "regrettable"'], words: ['regrettable', 'in hand', 'between us'] },
  { id: 'kid', self: "I draw things. Everything. [It helps me remember what was real|I have filled two notebooks since it started|If I draw it, it can't change when I'm not looking].", voice: 'nervous', roles: ['innocent', 'witness', 'companion'], personality: ['curious', 'brave by accident', 'watchful'],
    want: 'to be useful, so nobody leaves them behind', fear: 'being the reason someone dies', contradiction: 'is scared of everything and goes anyway',
    habit: 'draws everything they see', history: 'Was a {job}\'s apprentice for half a year before {disaster}, and the youngest person on every list since.',
    secret: { text: 'saw something at {source} on the first night and told no one', clue: 'A drawing of {source} with a figure in the window that nobody else saw.', admit: 'I saw someone in the window. I thought if I said, they\'d send me home. There isn\'t a home.' },
    arcs: ['growth', 'hardening', 'acceptance'], habits: ['trails off', 'asks two questions at once', 'says sorry a lot'], words: ['um', 'I think', 'is that bad?'] },
  { id: 'cynic', self: "[Everything has a price. Even this conversation|Nothing's free, friend. Not even a chat|I deal in favours, and you look like a customer]. [I'll put it on your tab|First one's free, mind you|I'm keeping a running total in my head].", voice: 'wry', roles: ['rival', 'companion', 'witness'], personality: ['sharp', 'self-interested', 'honest about it'],
    want: 'a way out with enough to start again somewhere else', fear: 'mattering to someone, because then you can be used', contradiction: 'swears they look after only themselves, and keeps looking after people',
    habit: 'prices everything aloud', history: 'Ran {treat} and worse across {barrier} before it was against the rules, and after.',
    secret: { text: 'has a family on the other side of {barrier} they send everything to', clue: 'Every trade they make is for something small enough to post.', admit: 'It all goes over the wall. Every bit. Somebody over there thinks I am a much better person than I am.' },
    arcs: ['redemption', 'growth', 'unchanged'], habits: ['bargains', 'mocks speeches', 'keeps promises and denies it'], words: ['what\'s it worth', 'sweetheart', 'fair\'s fair'] },
  { id: 'believer', self: "I'll pray for you. [You don't have to want it|You can roll your eyes if you like|It costs you nothing, and I have the time]. [It isn't really for you|Somebody ought to, out here|It's the one thing I'm still sure works].", voice: 'warm', roles: ['authority', 'antagonist', 'oldhand', 'handler'], personality: ['devout', 'gentle', 'certain'],
    want: 'for all of this to mean something', fear: 'that it means nothing at all', contradiction: 'preaches mercy and has already decided who is beyond it',
    habit: 'touches a small token whenever they lie', history: 'Kept the faith of {settlement} when nobody else would, and was thanked for it in ways that made them proud.',
    secret: { text: 'believes {disaster} is deserved, and has been helping it along', clue: 'Their prayers name {threat} as if they were guests.', admit: 'You think it is a punishment. I think it is an answer. I only helped it find the door.' },
    arcs: ['corruption', 'disillusion', 'unchanged'], habits: ['blesses people', 'speaks in gentle questions', 'never raises the voice'], words: ['child', 'grace', 'surely'] },
  { id: 'engineer', self: "Hand me that. No, that. [Talk while I work; I can't do both, but I'll pretend|Talk if you like, but my hands are busy|Talk all you want, but don't touch anything on the bench].", voice: 'terse', roles: ['companion', 'witness', 'handler', 'oldhand'], personality: ['practical', 'impatient', 'secretly sentimental'],
    want: 'one machine in this place that does what it is told', fear: 'that the thing that failed was something they built', contradiction: 'trusts machines over people, and is right more often than is comfortable',
    habit: 'fixes things while talking, and stops talking when a thing will not be fixed', history: 'Built half of {workplace} and was let go before the other half was finished.',
    secret: { text: 'signed off {seal} as safe, knowing a part was missing', clue: 'An inspection tag on {seal} in their hand, dated, with one box left unticked.', admit: 'It needed a part we did not have. I signed it anyway. Everybody signs it anyway.' },
    arcs: ['redemption', 'acceptance', 'sacrifice'], habits: ['explains with their hands', 'swears at objects', 'calls machines "she"'], words: ['right', 'that\'ll hold', 'give it here'] },
  { id: 'scholar', self: "[Strictly speaking, I shouldn't be here|By rights I should be three hundred miles from here|I came to take notes and stayed to survive]. [Strictly speaking, none of us should|Then again, nobody planned to be here|Still, it has been instructive].", voice: 'formal', roles: ['witness', 'oldhand', 'companion', 'antagonist'], personality: ['brilliant', 'distracted', 'ruthless with ideas'],
    want: 'to understand {disaster} before it ends, even if it ends everyone', fear: 'that there is nothing to understand', contradiction: 'cares more about the question than the people it is killing, and knows it',
    habit: 'corrects small mistakes in the middle of large disasters', history: 'Studied {source} for years on a grant nobody renewed.',
    secret: { text: 'kept a sample from {source} after it was ordered destroyed', clue: 'A cold box in their room with a label in their writing and no number.', admit: 'I kept one. For study. If I had destroyed it there would be nothing left to learn from, and then what was it all for?' },
    arcs: ['corruption', 'growth', 'disillusion'], habits: ['lectures', 'uses precise words', 'forgets names'], words: ['strictly speaking', 'fascinating', 'consider'] },
  { id: 'runner', self: "[I'll sit by the door, if that's all right|I'd rather stand, near the way out|I don't sit with my back to a window, sorry|Mind if I keep my coat on? I might need to leave quickly]. [Habit. Bad one|Old habit|Don't mind me].", voice: 'nervous', roles: ['witness', 'companion', 'rival', 'innocent'], personality: ['restless', 'quick', 'ashamed'],
    want: 'to stop running for one whole day', fear: 'being caught by the people they owe', contradiction: 'has run from everything and keeps running toward the danger',
    habit: 'sits nearest the door, every time', history: 'Came to {settlement} a month before {disaster} with a different name.',
    secret: { text: 'is wanted by {authority} under their real name', clue: 'Answers to a name nobody has used, then pretends not to have.', admit: 'That is not my name. The real one has a warrant on it. I was going to start again here. Some start.' },
    arcs: ['growth', 'redemption', 'acceptance'], habits: ['talks fast', 'apologises then argues', 'changes the subject'], words: ['anyway', 'listen', 'it\'s fine, it\'s fine'] },
  { id: 'zealot', self: "I give an order once. Then I give it again. [After that I stop giving orders|After that, I do it myself and remember who didn't|The third time, I'm not asking].", voice: 'terse', roles: ['antagonist', 'rival', 'authority'], personality: ['driven', 'disciplined', 'lonely'],
    want: 'order, at any price, paid by anyone', fear: 'that without control there is only {disaster}', contradiction: 'despises cruelty in others and plans it carefully themselves',
    habit: 'gives every order twice', history: 'Survived the last emergency by obeying every order. Concluded that obedience is the only thing that works.',
    secret: { text: 'ordered {barrier} closed with people still on the wrong side', clue: 'An order to close {barrier} with a time on it and a headcount beside it.', admit: 'Eleven people. I counted them. I closed it anyway, because the twelfth thing on the other side was {disaster}.' },
    arcs: ['hardening', 'corruption', 'disillusion'], habits: ['repeats orders', 'never jokes', 'uses ranks and titles'], words: ['understood', 'necessary', 'again'] },
  { id: 'mender', self: "Kettle's on. It's always on. [That's the only thing I'm sure of any more|Sit, and nobody talks about the dead till it's poured|It has seen me through worse than this, and it'll see you through|A hot cup fixes most things, I find].", voice: 'weathered', roles: ['handler', 'oldhand', 'companion'], personality: ['steady', 'dry', 'kind in practice, not in words'],
    want: 'to keep the lights on one more night', fear: 'being the last one who knows how', contradiction: 'says they do not care, and has quietly fed half of {settlement}',
    habit: 'makes tea before bad news', history: 'Kept {workplace} running on spit and string for thirty years, through two owners and one flood.',
    secret: { text: 'is losing their sight, and has told no one', clue: 'Feels for the edge of every table before setting a cup down.', admit: 'I can\'t see the board any more. Haven\'t for a month. I\'ve been doing it by the sounds.' },
    arcs: ['acceptance', 'sacrifice', 'unchanged'], habits: ['says little', 'fixes instead of talking', 'calls everybody "you"'], words: ['steady', 'there now', 'that\'ll do'] },
];

/** Arc stages: where a character starts, where they turn, where they end. `{name}` is the character, `{dead}` the latest loss. */
// prettier-ignore
export const ARCS: Record<ArcPath, { outcome: string; stages: [string, string[]][] }> = {
  redemption: { outcome: 'makes good on the thing they did wrong, at a price', stages: [
    ['hides the wrong they did', ['[Not everything that went wrong here is somebody\'s fault|Some of what happened here was nobody\'s doing|You can\'t pin all of this on one person|Bad luck did most of it].', 'Leave it. [Some things are better as they are|Digging it up helps nobody now|What\'s buried since {disaster} can stay buried|Let {disaster} keep its secrets|Not everything needs saying out loud].']],
    ['admits it, to one person', ['[I was there when it started|I was in the room the night it began|I saw the first of it, up close|I was one of the first to know]. [I have been pretending I wasn\'t|I\'ve let you all think otherwise|I\'ve kept quiet about it ever since].', '[You should know what I did before you trust me with anything else|Before you hand me anything else, hear what I did|There\'s something you ought to know before we go on].']],
    ['pays for it in full', ['[This one\'s mine to do. I owe it|Let me take this one. I owe it|Stand aside. This debt is mine].', 'Let me do this. [Let me have done one thing properly|Let me put one thing right before the end|I want one thing on my account that I\'m proud of].']],
  ] },
  corruption: { outcome: 'becomes what they swore they never would', stages: [
    ['holds a line they believe in', ['[There are things we don\'t do|Some lines you don\'t cross|We don\'t leave people behind to buy ourselves time|Some things stay off the table]. Even now. Especially now.', '[If we start choosing who to save, we stop being worth saving|The day we pick who lives is the day we lose|Choose who gets saved, and see how well you sleep].']],
    ['crosses it once, for a good reason', ['It was one time. [It had to be done, and I was the one there|Somebody had to, and nobody else would|I\'d do it again, and I hate that I would].', '[You would have done the same|Anyone in my place would have done it|You\'d have done it too, in my boots|You\'d have done no different]. You would. Say you would.']],
    ['no longer sees the line', ['[Rules are for people who can afford them|Rules were for when there was enough to go round|Decent is a luxury, and we\'re out of it].', '[I don\'t need you to agree|You can hate it later|Agree with me or don\'t]. I need you to move.']],
  ] },
  growth: { outcome: 'becomes someone others lean on', stages: [
    ['follows, unsure', ['[Tell me what to do and I\'ll do it|Just say what you need and I\'ll do it|I\'m better with instructions; give me some]. Please.', '[I don\'t know how anyone decides anything|How do people decide things? I never could|Everyone else seems to know what to do].']],
    ['makes a choice alone', ['[Nobody told me to. I just did it. Was that right?|I didn\'t wait for orders this time. Was that all right?|I went ahead on my own. Did I get it wrong?]', '[I decided. It was horrible. I think it was right|I made the call myself. It felt awful. It was right|Nobody else chose, so I did. I\'d choose it again].']],
    ['leads', ['Everyone, listen. [Here is what we are going to do|I\'ve got a plan, and it\'s not a bad one|We do this my way, and we do it now].', '[I\'ve got this. Go. I\'ve got it|Leave it with me. Go|I can hold this. Get moving].']],
  ] },
  disillusion: { outcome: 'loses faith in what they served, and keeps their own', stages: [
    ['trusts the institution', ['{authority} will have a plan. [They always have a plan|They\'ve handled worse|Someone there will be on it].', '[Somebody up there knows what they\'re doing|Someone with a map and a desk is sorting this out|Help is coming; it has to be|There\'s a plan; there\'s always a plan].']],
    ['sees it fail them', ['They knew. [They knew and they let us find out like this|They knew for weeks and said nothing|They had the papers all along].', 'I gave them years. [They didn\'t even send a reply|Not one of them has written|And they can\'t even be bothered to answer].']],
    ['serves people instead', ['[I don\'t work for them any more|I\'m done taking their orders|They can find someone else to salute]. [I work for whoever\'s in front of me|The people here are who I answer to now|Whoever\'s hungry and in front of me, that\'s my boss].', 'Forget {authority}. [Who needs help? Start there|Look around: who\'s hungry?|We start with whoever\'s nearest].']],
  ] },
  acceptance: { outcome: 'lets go of what cannot be saved', stages: [
    ['refuses to accept a loss', ['[They\'re not gone. Not until I see it|Nobody\'s gone until I\'ve seen it myself|Don\'t you dare say gone].', 'Nobody says "were" about them. Not in front of me.']],
    ['sees the truth of it', ['I went back. [There was nothing to go back to|The door was open and the rooms were empty|Nobody was there, and nobody had been for days].', 'I think I knew. [I think I knew the first night|I knew when the letters stopped coming|Part of me knew from the start].']],
    ['carries it and goes on', ['I\'m going to keep their {motif}. [That\'s allowed|Nobody\'s taking it off me|It\'s what they\'d want].', '[All right. All right. Let\'s go|Right. Enough. Up we get|Fine. I\'m ready now. Let\'s move].']],
  ] },
  forgiveness: { outcome: 'forgives someone who does not deserve it, and is lighter for it', stages: [
    ['holds a grudge like a tool', ['[I haven\'t forgotten. I\'m not going to|I remember every word of it|Don\'t think I\'ve let that go].', '[Some debts get paid. That one will|That one goes on the slate|Somebody pays for that, one day].']],
    ['learns why it happened', ['[I didn\'t know that. Nobody told me that|Why did nobody tell me?|All this time, and nobody said].', '[So that\'s why. That doesn\'t make it right. It makes it different|That explains it. It doesn\'t excuse it|Now I understand. I don\'t forgive it, but I understand].']],
    ['lets it go', ['It\'s done. [I\'m not carrying it any more|I\'m putting it down, here, today|It can stay behind when we leave].', '[Tell them I said it\'s all right|If you see them, tell them we\'re square|Pass it on: I don\'t hold it against them]. They\'ll know what I mean.']],
  ] },
  hardening: { outcome: 'survives by becoming harder than they wanted to be', stages: [
    ['still soft', ['[If anyone gets left behind, we go back for them|Nobody gets left. Nobody|We all come back, or none of us do]. That\'s the rule. [That has to stay the rule|I don\'t care what it costs|Write it on the wall if you have to].', '[There\'s always another way. Isn\'t there?|We\'ll find a way round. We always do.|Nobody has to be left. Right?]']],
    ['learns the cost of softness', ['[I waited. I should not have waited|I held back too long|I hesitated, and it cost us].', '[That\'s on me. That one\'s on me|Put that one on my account|My fault. Mine].']],
    ['hard, and sad about it', ['[We go now. Whoever\'s left, we go now|No more waiting. We leave with who we\'ve got|Pack up. Whoever is here goes].', '[Don\'t look at me like that|Save that face for someone who cares|You can stare all you like]. [Somebody has to be like this|You\'ll thank me when you\'re still breathing|I didn\'t used to be this, and you know it].']],
  ] },
  unchanged: { outcome: 'stays exactly who they were, for better and for worse', stages: [
    ['is who they are', ['[I\'ve been like this a long time|I was like this before any of it|People have tried to change me before]. It\'s worked so far.', '[Don\'t try to fix me. Fix the door|I\'m not the thing that\'s broken|Spare me the talk; mend the gate].']],
    ['is tested', ['[You think this changes anything? It doesn\'t|This changes nothing|Nothing\'s different. Not for me].', '[I\'ve seen worse. I\'ve probably done worse|I\'ve had worse weeks|Worse has happened to better people].']],
    ['is still who they are', ['[Same as ever. Someone has to be|Still me. Somebody has to be|Unchanged, and glad of it].', '[I said on the first day I would not change. I have not|I told you at the start I\'d stay as I am, and I have|You met me like this and you\'ll leave me like this|Look at me: the same as the first day]. Somebody has to stay put.']],
  ] },
  sacrifice: { outcome: 'gives their life or their freedom for others, by choice', stages: [
    ['keeps themselves safe', ['I\'m not a hero. [Heroes are people who ran out of options|Heroes don\'t last, and I mean to|I leave the brave stuff to people with less sense].', '[I look after me. It\'s a full-time job|Me first. Always has been|I\'m the only one I can count on].']],
    ['finds something worth more', ['Funny. [I\'d have said I didn\'t care about anybody|A month ago I\'d have walked away from all of you|I used to be good at not caring].', '[I\'ve got a reason now. Don\'t laugh|Turns out I care about something. Don\'t|Something here matters to me now].']],
    ['chooses to stay', ['[Somebody has to hold it. I\'m the one who\'s here|Someone stays. It\'s me|I\'ll hold the line. Go].', '[Go on. I\'ll be right behind you. Go on|Run. I\'m coming. I\'m coming|Go. Don\'t wait for me].']],
  ] },
  reconciliation: { outcome: 'mends a relationship that was broken before the story began', stages: [
    ['will not speak to someone', ['[I don\'t talk about them. Ask me something else|Not that name. Anything else|We\'re not discussing them].', '[We were close once. Once|There was a time we\'d have died for each other|We used to share everything].']],
    ['is forced to work with them', ['[I\'m only doing this because there\'s nobody else|Don\'t read anything into this|This is necessity, nothing more].', '[Fine. Fine. For today|Today only|Just this once].']],
    ['chooses them', ['[I should have said this years ago|I\'ve owed you this for a long time|I\'m sorry. I should have said it sooner].', '[Whatever happens, I\'m glad it was you|If it had to be anyone, I\'m glad it\'s you|Of everyone, you].']],
  ] },
};

export const PATH_NAMES: Record<ArcPath, string> = {
  redemption: 'redemption',
  corruption: 'corruption',
  growth: 'growth',
  disillusion: 'disillusionment',
  acceptance: 'acceptance',
  forgiveness: 'forgiveness',
  hardening: 'hardening',
  unchanged: 'no change',
  sacrifice: 'sacrifice',
  reconciliation: 'reconciliation',
};

/** Personal stakes for the player, filled in by the plan. {kin} is a person the player cares about (the witness). */
// prettier-ignore
/** What brought the player here, and how the last mission answers it ({kin} {relation} as in the text). */
export const STAKES: { text: string; kin: boolean; payoff: string }[] = [
  { text: 'Your {relation}, {kin}, was on the last list from {workplace}. Nobody has crossed the name out yet.', kin: true, payoff: 'You came for {kin}, and {kin} is beside you at the end. Nobody gets to cross that name out now.' },
  { text: '{kin} is your {relation}, and the last letter you had from {settlement} was in {kin}\'s handwriting.', kin: true, payoff: '[{kin} writes another letter, after|{kin} sits down to write again, after|Afterwards, {kin} starts another letter|{kin} writes home again, the first letter since {disaster}]. [You are in it this time|It mentions you, twice|Half of it is about you|It ends with your name].' },
  { text: 'You signed the inspection that called {source} safe. You would like to know whether you were lied to or simply wrong.', kin: false, payoff: 'You came to learn whether you were lied to or simply wrong. Both, it turns out. You sign nothing on the way out.' },
  { text: 'You grew up within sight of {source}, and you are the only one they could find who still remembers the old way in.', kin: false, payoff: 'You knew the old way in. Now you know the way out, and you will not forget that either.' },
  { text: 'You are being paid, and well. That was supposed to be the whole reason.', kin: false, payoff: 'You were paid. It stopped being the reason a long time ago, and you are not sure when.' },
  { text: 'You were the last one out the first time. You told yourself you would never come back.', kin: false, payoff: 'You came back. This time you are not the last one out, and that is the whole difference.' },
  { text: '{kin}, your {relation}, owes you money and an apology, in that order, and is somewhere past {barrier}.', kin: true, payoff: '{kin} still owes you the money. The apology came first, which you did not expect.' },
];

/** Kin to the player: words that fit anyone, whatever their name. */
export const RELATIONS = ['twin', 'oldest friend', 'cousin', 'old partner', 'former apprentice', 'childhood friend'];

/**
 * An arc shown, not told: `deed` is what the person does in the mission where the arc ends (the price, the turn, the
 * choice), `calm` the same on a quiet day (nothing burning, nobody fighting), `after` is how they are at the very end. Slots: {name}, {job}, {thing}, {relation}, {place}, {authority},
 * {dead}, {treat}.
 */
// prettier-ignore
export const ARC_SHOWN: Record<ArcPath, { deed: string[]; calm: string[]; after: string[] }> = {
  redemption: {
    calm: ['{name} [takes the worst job of the day, the one nobody wants, without being asked|spends the whole quiet day mending what {name} broke|goes round everyone {name} let down, one at a time, and says sorry].'],
    deed: ['{name} goes back into {place} alone to undo what {name} did, and comes out [with burned hands|grey with dust and silent|limping, and lighter somehow]. [{name} does not say what else it cost|Nobody asks what it cost|{name} never talks about it].', '{name} [gives up the one thing that would have kept {name} safe, so the others can go|hands over the last of what {name} had, so the others can go|trades {name}\'s own way out for everyone else\'s]. [Nobody asked {name} to|Nobody had to ask|It is not discussed].'],
    after: ['{name} [still takes the worst jobs first, without being asked|is first to the hardest work every morning, unasked|volunteers for every job nobody wants]. [Nobody asks why any more|Nobody has to ask why|Everyone knows why, and nobody says].', '[When people talk about what went wrong, {name} stays in the room now, and answers|{name} no longer leaves the room when {disaster} comes up|{name} answers now, whenever anyone asks about {disaster}].'],
  },
  corruption: {
    calm: ['{name} [counts the stores twice, and quietly moves the best of it to one side|takes the warm corner and the extra blanket, and nobody says a word|starts keeping a list of who is worth feeding|eats first now, and nobody mentions it|keeps the key to the stores on a string round the neck].'],
    deed: ['{name} shares out {treat} meant for everyone, to the ones who are useful, and keeps the rest.', '{name} [keeps the gate shut on the people outside and does not look back at them|bars the door against the ones outside, and does not flinch|turns the late ones away without a word].'],
    after: ['{name} [decides who eats now. Nobody remembers agreeing to it|holds the keys to the stores now, and nobody remembers handing them over|has the last say on rations now, and nobody quite knows how].', '[People step aside when {name} comes in, and {name} has stopped noticing|Conversations stop when {name} walks in|People lower their voices around {name} now].'],
  },
  growth: {
    calm: ['{name} [draws up the plan, and everyone listens|chalks the plan on the wall and talks everyone through it|sits the others down and gives everyone a job, and it works|settles the argument at supper with one sentence].'],
    deed: ['When it goes wrong, it is {name} who calls out where to go, and everyone goes.', '{name} [makes the call nobody else will make, out loud, and it holds|decides, in front of everyone, and nobody argues|takes the decision nobody wanted, and it stands].'],
    after: ['[People bring their questions to {name} now, and {name} answers every one, even the daft ones|{name} is who people ask now, about everything from {threat} to the stove|When something needs deciding, people look to {name} first].', '{name} [keeps a list of everyone who still needs something, and works down it every morning|goes door to door every evening, asking who needs what|knows who is short of what, and fixes it before anyone asks|has started a rota, and somehow everyone follows it|is the one people come to now, with every small trouble].'],
  },
  disillusion: {
    calm: ['{name} [burns the letter from {authority} in the stove, unread|stops wearing the badge, and nobody asks why|takes down the notice from {authority} and uses the back for a shopping list].'],
    deed: ['{name} tears up the orders from {authority} and starts handing out what is in the stores.', '{name} stops answering {authority} and starts answering the door instead.'],
    after: ['{name} [has not worn the badge since. It is in a drawer somewhere, face down|stopped wearing the uniform the day after|has put away every scrap of paper from {authority}, unread].', '{name} [works for whoever knocks now, and keeps no record of it|helps anyone who asks, and answers to nobody|has one rule now: people first, {authority} never].'],
  },
  acceptance: {
    calm: ['{name} [clears out a cupboard of things kept for people who are not coming back|sets one less place at supper, and says nothing|gives away a coat that belonged to somebody else].'],
    deed: ['{name} takes out {thing}, carried the whole way without a word to anyone, sits with it a long time, then puts it down and gets up.', '{name} stops saving a place by the fire for the ones who are not coming, and says nothing about it.'],
    after: ['{name} [talks about the ones who are gone now, out loud, and laughs at the right bits|says the names of the dead out loud now, at supper|tells stories about the ones lost to {disaster}, and laughs].', '{name} still has {thing}, carried all this way and never mentioned. [It is all {name} kept, and it is enough|It is the one thing {name} kept from before {disaster}|{name} turns it over sometimes, and smiles].'],
  },
  forgiveness: {
    calm: ['{name} [cooks for the one person {name} swore never to speak to again|mends the coat of the one person {name} had stopped speaking to|saves the one person {name} hated a seat by the fire].'],
    deed: ['{name} sits down beside the one person {name} swore never to speak to again, and passes them a cup.', '{name} tears a page out of the notebook, the one with the name on it, and lets the wind take it.'],
    after: ['{name} [has stopped keeping score. You can tell: {name} sleeps now|sleeps through the night now, for the first time since {disaster}|has let the old grudge go, and looks years younger for it].', '{name} [shares a table with someone {name} once would not share a road with|eats beside an old enemy now, and passes the salt|has made peace with someone nobody thought {name} would].'],
  },
  hardening: {
    calm: ['{name} [rations the water without asking anyone|sets the watch rota alone, and puts the weakest on the worst hours|locks the stores and keeps the only key|decides who stays and who goes, and writes it on the wall].'],
    deed: ['{name} [gives the order to go before the last of them are in|calls time before the stragglers are in|closes the line with people still outside it]. Nobody argues. [{name} does not look back|{name} does not watch them go|{name} keeps walking].', '{name} shuts the door on the ones still outside, and holds it shut.'],
    after: ['{name} [gives the orders now, and does not look up from the map while giving them|runs things now, and runs them hard|gives the orders now. Nobody argues twice].', '{name} [still checks the locks twice a night, and never says why|sleeps by the door now, with a weapon in reach|trusts nobody new, and says so].'],
  },
  unchanged: {
    calm: ['{name} [does the same rounds as on the first day, in the same order|cleans the same rifle the same way, and hums the same tune|keeps the same hours as ever, as if none of it happened].'],
    deed: ['{name} does exactly what {name} said on the first day, and nothing else.', 'Everyone else is shaken. {name} is already sorting through the wreckage like a {job} on an ordinary shift.'],
    after: ['{name} is the same as on the first day: [first up, last to sleep, a {job} to the bone|the same habits, the same jokes, the same {job}|still a {job} before anything else].', '{name} [has not changed a hair, and some days that is what holds the place together|is exactly who {name} was before {disaster}, which is a comfort|is the one fixed point left, and everyone leans on it].'],
  },
  sacrifice: {
    calm: ['{name} [quietly gives away everything {name} owns, one thing to each person|writes letters all afternoon, and gives them to someone to keep|spends the quiet day teaching someone else how to do {name}\'s job].'],
    deed: ['{name} [stays behind to hold {place} so the rest can get out|holds {place} while the rest get clear|keeps {place} shut behind the others, from the wrong side|takes the last post at {place}, and waves the others on|is the last one at {place}, by choice]. [Nobody sees the end of it|Nobody comes back with the end of the story|The noise stops a while later|Then it goes quiet at {place}|Nobody hears what happens next].', '{name} goes back for the others, alone, and the door closes behind {name}.'],
    after: ['[There is a space at the table where {name} sat. Nobody takes it|Nobody sits in {name}\'s chair|{name}\'s coat still hangs by the door].', '[People say {name}\'s name when they shut the gate at night|Someone has carved {name}\'s name by the gate|They tell the new ones about {name}, every time].'],
  },
  reconciliation: {
    calm: ['{name} [walks out to the one person {name} would not speak to, and they come back together|sits with an old enemy all afternoon, and they laugh once|says the thing that should have been said years ago, quietly, over supper].'],
    deed: ['{name} goes back for the one person {name} would not speak to, and they come out together.', '{name} says the thing that should have been said years ago, out loud, in front of everyone.'],
    after: ['{name} and the one {name} would not speak to [are hardly ever apart now|are seen together everywhere now|argue every day now, like old friends].', '{name} [writes every week to the one {name} fell out with, and gets an answer|has made it up with an old friend, and visits every week|and an old friend have started over].'],
  },
};
