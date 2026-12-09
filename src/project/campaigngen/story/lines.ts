/**
 * What people say, by purpose and by voice. Six voices that should never be mistaken for one another:
 * - terse: short sentences, no softening, facts first;
 * - warm: names, food, asks after you, says the hard thing gently;
 * - wry: a joke first and the truth a beat later;
 * - formal: times, titles, the proper word, never a guess;
 * - nervous: starts again, asks two questions at once, apologises;
 * - weathered: slow, plain, sayings of its own, has seen this before.
 *
 * Slots: {call} how they address the player, {objective} the goal in plain words, {place} {nextPlace} {landmark},
 * {dead} the latest loss, {other} someone else in the scene, and the world's words ({threat}, {source}, {relief}…).
 * A leading "@m " marks a line for worlds with machines (modern and future); "@o " for older worlds only.
 */
import type { VoiceId } from './types';

export type Purpose =
  'open' | 'brief' | 'quiet' | 'dread' | 'react' | 'deflect' | 'grief' | 'levity' | 'meet' | 'push' | 'pushback' | 'confess' | 'farewell' | 'end' | 'hope';

// prettier-ignore
export const LINES: Record<Purpose, Record<VoiceId, string[]>> = {
  open: {
    terse: ['You\'re the one they sent. Good. I\'ll keep this short: {disaster}, {source}, nobody in charge. You\'re in charge of you.', '@m This channel\'s the only one still working. I\'m on it from {dawn} to whenever. Don\'t waste it.', 'Listen first, ask later. Things are worse than the reports.'],
    warm: ['Oh, thank goodness. You\'re real. I\'ve been talking to an empty {comms} for two days, I was starting to answer myself.', 'Have you eaten anything today? No? There\'s {comfort} when you get back. Get back.', 'I\'m {handler}. I\'ll be your voice in your ear, for what that\'s worth. It\'s worth something. I\'ll make sure.'],
    wry: ['Welcome to {settlement}. Lovely this time of year. Don\'t touch anything.', 'You came here on purpose? Brave. Or badly briefed. We\'ll find out which.', 'I\'d give you the tour, but the tour mostly involves running.'],
    formal: ['{handler}, {title}. I have you logged in at {dawn}. Everything from here is on record.', 'Before we begin: I will tell you only what I know, and I will tell you which parts I know for certain.', 'You have been assigned to {settlement}. Please note that the briefing you were given is out of date.'],
    nervous: ['Is this on? Is it — oh. Oh good. Hello. Sorry. Hello.', 'I\'m not really the person who should be doing this. Everyone who should be is... not here. So. Hi.', 'They said someone was coming. I didn\'t think — I mean, thank you for coming. Sorry. Go on.'],
    weathered: ['Well now. Another one come to fix us. Sit down a minute first. You\'ll want your legs later.', 'I\'ve seen {settlement} burn and flood and go hungry. This is new. That should tell you something.', 'Nobody\'s in charge, if that\'s what you\'re wondering. There\'s just us that stayed.'],
  },
  brief: {
    terse: ['{place}. {Objective}. [Don\'t stop for anything that isn\'t that|Everything else can wait|Nothing else on the way matters].', 'The job itself is simple: {objective}. Getting there isn\'t.', '{Objective}. In and out. [If it goes wrong, out first|Anything goes sideways, you leave|Trouble, and you walk away|Don\'t be a hero about it].', 'You know the drill. {Objective}, then the exit.', "{weather}. That doesn't change the job. {Objective}.", "Head for {landmark}. {Objective}. Talk when you're out.", "{prevPlace} is done. {place} isn't. One more push, then. {Objective}.", "Short version: {objective}. [Long version is the same, slower|There is no long version|The long version has more swearing in it]."],
    warm: ['I need you at {place}. I need you to {objective}. And I need you to come back, that bit isn\'t optional.', 'Here\'s what I\'m asking, and I\'m sorry to ask it: {objective}. Take your time. Not too much time.', '{place} next. {Objective}. I\'ll be here the whole way, talk to me if it gets bad.', 'One more for today, I promise. {Objective}. Then {comfort}.', "I looked at the map for a long time before I called you. It's {place}. {Objective}. Please be careful by {landmark}.", "{weather} where you are, I'm told. Keep warm if you can. {Objective}, and then come and tell me about it.", "You've earned a rest after {prevPlace}, and I can't give you one. {Objective}. I'm sorry. I'm here.", "Listen. {Objective}. If it feels wrong when you reach {landmark}, you call me first. Promise."],
    wry: ['Good news, you\'re going to {place}. Bad news, same as the good news. {Objective}.', 'Today\'s chore: {objective}. Try not to make it a whole thing.', '{Objective}. Easy. That\'s what I said about yesterday, so, you know.', 'They want you to {objective}. I\'d tell you why, but then we\'d both be depressed.', "{place}. Lovely this time of year, if you like {weather}. {Objective}.", "Remember {prevPlace}? This is that, but somewhere new. {Objective}.", "There's a {landmark} at {place}. I mention it because it's the only thing on the map that isn't a question mark. {Objective}.", "Big day. {Objective}. Bring back anything shiny, I'm keeping a collection."],
    formal: ['Objective, {place}: {objective}. Report to me on completion.', 'For the record: you are to {objective}. [Anything you find beyond that, bring it back intact|Any other material is to be returned unopened|Additional findings are to be logged, not handled|Do not open anything you are not asked to open].', 'Your task at {place} is to {objective}. [Please do not improvise unless the situation requires it, which it will|Improvisation is discouraged but expected|Departures from the plan are to be noted afterwards].', 'Instruction received from {authority} at {dawn}: {objective}. [I have added nothing to it|It is passed on word for word|The wording is theirs, not mine].', "Conditions at {place}: {weather}. Task: {objective}. The expected difficulty is considerable.", "[Following {prevPlace}, the next item is {place}|With {prevPlace} closed, we move to {place}|{prevPlace} is logged; {place} is next]. {Objective}. I will log your progress when you pass {landmark}.", "[The instruction is unchanged in substance|The order is the same as before|Nothing about the task has changed]: {objective}. Only the address is new.", "Please note {landmark} on your approach. It is the only fixed point I can give you. {Objective}."],
    nervous: ['So — {place}. What they need from you is to {objective}. I think. Yes. That\'s right. Sorry.', 'I wrote it down so I wouldn\'t mess it up: {objective}. At {place}. Okay. Okay, good.', 'Is it bad if I say I don\'t want you to go? You have to {objective}. Just — be careful? Is that stupid?', '{Objective}. That\'s the job. Do you need anything? I can find things. Probably.', "Okay, {place}. There's {weather}, which is — fine, that's fine. {Objective}. I'll be listening the whole time.", "I keep thinking about {prevPlace}. Sorry. That's not helpful at all. {Objective}, that's what matters now.", "There's something called {landmark} there? I don't like the sound of it. {Objective}. Sorry. Go.", "Right. Right. {Objective}. I checked it three times. It's still that."],
    weathered: ['{place}, is it. I used to know someone there. {Objective}, and mind the stairs.', 'You\'ll {objective}. You\'ll want to do it slow, and you\'ll want to do it once.', 'Same job as always, different place: {objective}. Nothing\'s different about dying in a new place, so don\'t.', 'Off you go to {place}. {Objective}. I\'ll keep the kettle warm.', "{weather} again. My knee told me this morning. {Objective}.", "Folk used to meet at {landmark}, back when {place} was somewhere you went on purpose. {Objective}.", "You came through in one piece at {prevPlace}. Do it again at {place}. {Objective}.", "Nothing fancy. {Objective}. Fancy is how people end up in the ground."],
  },
  quiet: {
    terse: ['Quiet day. Don\'t trust it one bit. {Objective} anyway.', 'Nothing on the reports from {place}. Nothing\'s also a report.'],
    warm: ['It\'s calm out there. Take a breath, a real one. Then {objective}, whenever you\'re ready.', 'No shouting today, for once. I almost don\'t know what to do with myself.'],
    wry: ['Nothing\'s tried to kill anyone in hours. I\'m suspicious. Go and {objective} before it notices.', 'Slow day. If you hear a band playing, that\'s just my imagination.'],
    formal: ['No incidents recorded since {dawn}. I note this without drawing conclusions.', 'A quiet interval. I would use it to {objective}, and to rest, in that order.'],
    nervous: ['It\'s really quiet. Is that good? It\'s probably good. It\'s probably — sorry. Go.', 'I keep listening for something. There\'s nothing. I don\'t like the nothing.'],
    weathered: ['Lull before, lull after. Never know which one you\'re in till later.', 'Days like this you remember after. Notice it while it\'s here.'],
  },
  dread: {
    terse: ['[Something\'s moving out there, at {place}|There\'s movement all over {place}|The ground\'s alive around {place}]. Lots of something.', '[Everyone we sent today stopped answering at {place}|Nobody I sent to {place} today has called back|Every team at {place} has gone silent]. You\'re next. Be better.', 'This is a bad one[. Watch your corners|, so watch your corners| — keep your back to a wall|. Don\'t trust the quiet bits].'],
    warm: ['I don\'t like this one. I don\'t like it at all. Please be careful, I mean it.', 'Promise me you\'ll turn round if it\'s too much. Promise me, out loud.', 'If you hear me go quiet, it\'s because I\'m listening. Not because I\'ve gone.'],
    wry: ['On a scale of one to ten, this is a "why did I get out of bed".', 'You know how I joke when I\'m scared? I\'ve got nothing.', 'I\'d say it can\'t get worse, but I\'ve met {threat}.'],
    formal: ['I must be clear: [the risk at {place} is beyond anything recorded so far|{place} is the most dangerous site on my list|nothing on file prepares you for {place}|I would not send anyone to {place} if there were a choice].', 'Reports from {place} have stopped. [The last one was incomplete. I will not read it to you|The final message stops mid-word|The last transmission was mostly breathing|I have the last report here, and I am keeping it to myself].', 'I have no guidance to give you on this one. I am sorry. I would prefer to have some.'],
    nervous: ['I can hear them from here. Can you hear them? I can hear them from here.', 'Okay. Okay. Okay. Don\'t mind me. Okay.', 'I don\'t want to be the last person you talk to. Sorry. That came out wrong.'],
    weathered: ['Last time it sounded like this, half of us didn\'t see the morning.', 'Go careful. Careful\'s all I\'ve got for you tonight.', 'Feel that? Air\'s wrong. Air goes wrong before the rest of it does.'],
  },
  react: {
    terse: ['Read it twice. [Then tell me what you think it means|Then tell me if it says what I think|Then we\'ll compare notes]. I know what I think.', 'That\'s not nothing. Hold on to it.', 'Keep that. Don\'t show it around.'],
    warm: ['Oh. Oh, that\'s... Keep it safe, will you? I need to think about that one.', 'Poor soul. Whoever wrote that was frightened, and still sat down to write it.', 'Read me that bit again. Slowly. No, I heard it. I just wanted to hear it again.'],
    wry: ['Well, that\'s not ominous at all.', 'Lovely. More questions. Just what we were short of.', 'Bet you wish you hadn\'t picked that up. I wish you hadn\'t picked that up.'],
    formal: ['[Write down where you found that|Note the exact spot you found it|Mark where that was lying]. [Where matters as much as what|Where it lay is half of the evidence|The place is part of the story].', 'I would keep that. [It may matter more than it appears to|Small things have mattered before|I have a feeling about it].', '[That is not consistent with what we were told|That does not match the official account|That contradicts every briefing I was given]. [Nothing is consistent with what we were told|None of it matches, now that I look|I am beginning to doubt the whole file].'],
    nervous: ['Wait, what does that mean? Does that mean what I think? Don\'t answer that.', 'Can you — can you bring that back? I want to look at it. I don\'t want to look at it.', 'I knew someone with writing like that. Never mind. It\'s nothing. It\'s probably nothing.'],
    weathered: ['Huh. Somebody knew more than they let on. Usually somebody does.', 'Put that in your pocket and don\'t take it out till you need it.', 'Old trick, that. Write it plain and hope the right person finds it.'],
  },
  deflect: {
    terse: ['Not now.', 'Ask me when it matters.', 'That\'s not your job. {Objective} is.'],
    warm: ['That\'s a long story, love, and you need to be moving.', 'Ask me when we\'re somewhere warm. I\'ll tell you then. I will.', 'Not everything I know is mine to tell. Can that be enough for now?'],
    wry: ['Ask me again after a drink. Or nine.', 'Me? I\'m an open book. Large print. Mostly pictures.', 'Nice try. Very subtle. Go and {objective}.'],
    formal: ['That is outside what I am able to discuss.', 'I would rather not speculate.', 'There is a record of that. I am not it.'],
    nervous: ['Why are you asking me? I don\'t — I wasn\'t — can we not?', 'I don\'t know anything about that. Who said I knew something about that?', 'It\'s not — it\'s complicated. Sorry. Can we do the job?'],
    weathered: ['Some doors you leave shut a while longer.', 'You\'ll hear it all. Not from me, and not today.', 'Long time ago. Doesn\'t matter now. Mostly doesn\'t.'],
  },
  grief: {
    terse: ['{dead}\'s gone. We keep going. That\'s all I\'ve got.', 'I\'m not going to talk about {dead}. Not yet.', 'Get it done. For {dead}. Then I\'ll stop.'],
    warm: ['I keep setting out a cup for {dead}. Daft. I keep doing it.', '{dead} would have hated all this fuss. So let\'s fuss a little, and then let\'s go.', 'Say something about {dead}. Anything. I don\'t want it to go quiet about them.'],
    wry: ['{dead} owed me money. Of course they did. Of course they bloody did.', 'Funny, I keep thinking of the next stupid thing to tell {dead}.', 'No jokes today. {dead} was the one who laughed at them.'],
    formal: ['I have entered {dead}\'s name in {record}. I wrote it carefully.', 'For the record: {dead} did everything that was asked, and more.', 'I find I do not have the proper words. I will use the plain ones. {dead} is dead, and I am sorry.'],
    nervous: ['I didn\'t even say goodbye to {dead}. I said "see you later". Who says that?', 'Is it bad that I keep expecting {dead} to come back on the line?', 'I\'m fine. I\'m fine. I\'m not fine. Sorry.'],
    weathered: ['Another name for the list. Never gets shorter, that list.', '{dead} was young. They\'re always young.', 'You don\'t get over it. You get used to carrying it.'],
  },
  levity: {
    terse: ['If you find {treat} out there, it\'s mine.', 'You look terrible. Good. Means you\'re awake.', 'I\'ve stopped counting days. The days have not stopped counting.'],
    warm: ['There\'s {treat} going spare. Well. Something next to {treat}.', 'You\'ve got something on your face. No, the other side. No — never mind, it suits you.', 'Somebody\'s been singing in the store room. Badly. It\'s the best thing I\'ve heard all week.'],
    wry: ['I\'ve worked out the secret to survival: be less delicious than the person next to you.', 'Morale is up. Morale is {treat}, found at the back of a cupboard. Long live morale.', 'If we live through this, I\'m writing a very angry letter.'],
    formal: ['I have checked the stores. We are rich in string and poor in everything else.', 'Someone has written a rude word on {record}. I have not corrected the spelling. It seemed petty.', 'I am told there will be {comfort} tonight. I have not verified this. I am choosing hope.'],
    nervous: ['I found a cat. Is that allowed? It\'s allowed. I\'ve named it. I shouldn\'t have named it.', 'I tried to share out {treat}. Something happened. Don\'t go in the kitchen.', 'Do you ever just — no. Never mind. Sorry. It was a joke. It was a bad joke.'],
    weathered: ['My grandmother said trouble keeps better than bread. She was right about bread.', 'Sit down. There\'s {treat}. The world will still be ending in ten minutes.', 'I\'ve outlived three doctors who told me to stop drinking. I\'m not stopping now.'],
  },
  meet: {
    terse: ['{name}. {Title}. You\'re late.', 'You\'re the one. Right. {name}. Stay behind me.', '{name}. Don\'t thank me. Don\'t need it.'],
    warm: ['Oh — hello! Sorry. I\'m {name}. I\'m the {title}. Are you hurt? You look hurt.', 'You must be the one {handler} keeps talking about. I\'m {name}. Come in out of the {weather}.', 'I\'m {name}. Don\'t mind the mess. Don\'t mind me. Mind the door.'],
    wry: ['{name}. {Title}, apparently, since nobody else wanted the job.', 'Oh good, a hero. I\'m {name}. We\'ve been running a bit low on heroes.', '{name}. Charmed, terrified, in that order.'],
    formal: ['{name}, {title}. [I have been expecting someone from {authority}|I asked {authority} for help a week ago|{authority} said someone would come]. You will do.', 'My name is {name}. I am the {title}. I can tell you exactly what happened here.', '{name}, {title}. [I would shake your hand, but mine are not steady today|Forgive me if I do not get up|Excuse the state of the place].'],
    nervous: ['[Sorry — you scared me|Oh! I thought you were — never mind|Don\'t shoot, please, it\'s only me]. I\'m {name}. The {title}. [One of them. The only one left. Sorry|What\'s left of the staff, anyway|Or I was, when there was a place to be it].', '[Are you — you\'re not one of them, are you? No. Sorry.|Please tell me you\'re real. You are. Sorry.|You\'re — you\'re a person. Thank goodness. Sorry.] I\'m {name}.', 'Hi. {name}. [I\'ve been hiding in here since — I don\'t know since when|I\'ve been under that desk for days, I think|I heard you and thought you were one of them]. What day is it?'],
    weathered: ['{name}. [Been the {title} here longer than you\'ve been alive, I\'d guess|Thirty winters in this job, and this is the worst|{title} here, from the year the bridge went up|I\'ve kept this place going for thirty years, give or take].', 'Took your time. I\'m {name}. Sit. Not there. There.', 'They call me {name}. Called me other things, once.'],
  },
  push: {
    terse: ['You knew. Say it.', 'Enough. What happened at {source}?'],
    warm: ['Please. I\'m asking nicely, and I\'m not going to ask nicely again.', 'Whatever it is, it can\'t be worse than not knowing. Tell me.'],
    wry: ['Go on, then. Surprise me. It\'s been a whole hour.', 'You\'ve got the face of someone holding a bad hand. Show us the cards.'],
    formal: ['I am asking you formally, with this on the record: what do you know?', 'Your account does not match the log. Explain it.'],
    nervous: ['You\'re lying. Aren\'t you? You are. Why are you lying?', 'I need you to tell me the truth. I really, really need that right now.'],
    weathered: ['Out with it. I\'m too old to wait for the polite version.', 'You\'ve been carrying something. Put it down.'],
  },
  pushback: {
    terse: ['You don\'t get to ask me that.', 'Drop it.'],
    warm: ['I\'ve done everything I could. Everything. Don\'t look at me like that.', '[You don\'t know what it was like|You weren\'t there for the worst of it|Nobody who wasn\'t there understands]. Not yet.'],
    wry: ['Oh, now it\'s an interrogation. Lovely. Do I get a lamp in my face?', 'Ask the dead. They\'re very chatty lately.'],
    formal: ['I acted within my instructions.', 'I will not be questioned by someone who was not there.'],
    nervous: ['It wasn\'t my fault. It wasn\'t. I didn\'t — it wasn\'t.', 'Why does everyone think I know things? I don\'t know things!'],
    weathered: ['You think you\'d have done better? Maybe. Maybe you would.', 'There\'s a lot you don\'t know, young one. Leave it there.'],
  },
  confess: {
    terse: ['Yes. Me. [I\'d do it again, and I\'d hate it again|Given the same night, I\'d choose the same|Don\'t ask me to be sorry; I\'m only tired].', '[It was me. No speech. It was me|Me. It was me. That is all you are getting|It was me, all of it. Write it down|You found it. It was me. Leave it there].'],
    warm: ['I thought I was protecting everyone. I thought — it doesn\'t matter what I thought, does it.', '[I\'m sorry. I\'ve been sorry every day. It didn\'t help anyone|I have been sorry since {disaster}, every single day. Sorry fixes nothing|I wanted to tell you so many times. I\'m so sorry].'],
    wry: ['[Well. You got me. Don\'t clap|Ah. There it is. Took you a while|So you worked it out. Gold star].', 'Yes, all right, it was me. I\'d hoped for a better audience.'],
    formal: ['I made a decision that was mine to make. I will not pretend otherwise.', '[Everything you have found is accurate|Every word of what you found is true|You have it right, all of it]. [I will sign it, if you like|Put my name to it|I won\'t deny any of it].'],
    nervous: ['I didn\'t know it would be like this. I swear I didn\'t know.', 'I wanted to tell someone. Every day. I just — I couldn\'t make my mouth do it.'],
    weathered: ['[Took you long enough. Took me longer|Aye. It was me. I wondered when you\'d see it|Sit down. Yes, it was me. Let me tell it properly].', 'I\'m old. I\'ve done worse things than that. Not many.'],
  },
  farewell: {
    terse: ['This is where I get off. Don\'t follow.', 'Go. I\'ll catch up, or I won\'t.'],
    warm: ['Look after yourself. Somebody has to, and I won\'t be there to nag.', 'Take {motif}. No, take it. I\'ll want it back.'],
    wry: ['Well, it\'s been horrible. Let\'s never do it again.', '[Don\'t get all sentimental on me|None of that soft stuff, now|Put that face away]. [I\'ll cry and then where will we be|One of us has to keep it together|You\'ll set me off].'],
    formal: ['I am leaving my post. Please record that I did so by choice.', 'It has been — I find the word is "an honour". I had not expected to mean it.'],
    nervous: ['I don\'t want to go. I have to go. I don\'t want to go.', 'Will you remember me? Sorry. That\'s a weird thing to ask. Will you, though?'],
    weathered: ['My road goes another way from here. Always knew it would.', 'Don\'t look back. [Nothing back there worth the time|It\'s only smoke and bad memories|There\'s nothing behind us but trouble].'],
  },
  end: {
    terse: ['Done. Next.', 'Good work. [Don\'t let it go to your head|Don\'t get used to the praise|Now do it again].', 'That\'s that. Rest if you can.'],
    warm: ['You did it. You\'re back. Both of those, at once.', 'Sit down before you fall down. There\'s {treat}.', 'I was holding my breath the whole time. I can breathe now.'],
    wry: ['Look at you, still alive. Very stylish.', 'Another day, another miracle. They\'re getting cheaper.', 'Well, that was a terrible idea that worked.'],
    formal: ['Objective complete. Entered in the log, {night}.', 'I have recorded it. [It reads better than it was|The page makes it sound tidier|On paper it looks almost orderly].', 'Done, and on record. Thank you.'],
    nervous: ['You\'re okay? You\'re okay. Oh, thank — okay.', 'I didn\'t think — I mean I did think — you did it!', 'I made a note of everything. I don\'t know why. It felt important.'],
    weathered: ['That\'ll do. That\'ll do nicely.', 'Another one survived. They add up.', 'Back in one piece. Most of the pieces.'],
  },
  hope: {
    terse: ['Last push. [Then it\'s over, one way or the other|After this, there\'s nothing left to push|One more and we can stop].', '[Everything we\'ve got goes in tomorrow|Tomorrow we spend all of it|Every last hand goes in tomorrow]. Including you.'],
    warm: ['Whatever happens tomorrow, I\'m glad it was you who came.', 'I\'m going to make a proper breakfast, after. You\'re invited. You\'re all invited.'],
    wry: ['If this works, I\'m taking a holiday. If it doesn\'t, also a holiday, sort of.', 'Big day tomorrow. [I\'d say get some sleep, but I know you won\'t, and neither will I|Sleep if you can; I can\'t|I\'ve laid out your kit for the morning|Eat something before you lie down].'],
    formal: ['I have written down what we know. If tomorrow goes badly, someone will still be able to read it.', '[Whatever the result, it will be recorded that you went|Your name goes in the log tonight, whatever happens|The record will show you volunteered].'],
    nervous: ['I\'m scared. Is that okay to say? I\'m saying it.', 'I think we can do it. I think. I really think. Okay.'],
    weathered: ['Seen a lot of last stands. Some of them were. Some of them weren\'t.', 'Get some sleep. The morning comes whether you\'re ready or not.'],
  },
};

/** What the antagonist says, by its kind: the first sign of it, its argument, its end. */
// prettier-ignore
export const ANTAGONIST_LINES: Record<'person' | 'group' | 'force', { first: string[]; argue: string[]; last: string[] }> = {
  person: {
    first: [
      '[So you are the one asking questions about {disaster}|You must be the one asking questions at {place}|They told me you ask a lot of questions]. Ask me, then.',
      'You\'re the one they sent? I thought they\'d send someone who could be bought. That would have been easier for both of us.', 'I know what you think I am. You\'ll find out what I\'m for.', 'Go home. I mean it kindly. It is the only kind thing anyone will say to you here.'],
    argue: [
      'Before {disaster} I [kept the books|signed the forms|did as I was told]. After it, somebody had to decide. I decided.',
      "You want me to be a monster. It would be easier for you. I am only someone who did the sums.",
      'Everybody in {settlement} is alive because of a decision someone made that they wouldn\'t like. I\'m only the someone.', 'You keep finding my mistakes. Count the people I kept alive. You won\'t; nobody does.', 'You think there was a clean way through this? Show me. I\'ll wait. I have been waiting.'],
    last: ['Write it down, then. Write all of it down. Someone ought to, and it was never going to be me.', 'I am not sorry. I want you to know I tried to be.', 'You won. Now you get to decide things. Let\'s see how clean your hands stay.'],
  },
  group: {
    first: [
      'A message for whoever is listening: {settlement} is ours now. Leave it to us and you can leave.',
      'We\'ve watched you. [You fight well. It doesn\'t matter|You are good at this. So are we|You came a long way to {place}. You can go back the same way].',
      'We\'re not monsters. Monsters don\'t have rules. We have nothing but rules.',
      '[You are standing on our road|This road is ours now|You are on our side of {place}]. [Turn round and nobody gets hurt.|Walk back the way you came.|Leave the way you came, and quickly.]',
      'We know your name. We knew it before you reached {place}.',
    ],
    argue: [
      'You call it a crime. [We call it the only plan anyone made|We call it getting on with it|We call it the work nobody else would do].', '[Every one of us lost someone to {disaster}|All of us buried someone after {disaster}|Not one of us came through {disaster} whole|Ask anyone here who they lost to {disaster}]. [What did you lose, that gives you the right?|And you come here to judge us?|Who did you lose, to talk to me like that?|Where were you when it mattered?]', 'Join us or go. There is no third road. [There used to be. It was called {authority}, and it ran|{authority} was the third road, and it fled|The third road was {authority}, and it left first].',
      'We kept {settlement} fed while {authority} kept minutes. [Ask who ate last winter.|Ask anyone who ate this week.|Ask who brought the water.]',
      '[You shoot at us and call it law|You fire on us and call it the law|You shoot at us and call it order]. [We shoot back and call it supper.|We call it the same thing you do.|We call it staying alive.]',
      '[You had {place} for a year and did nothing with it|{place} had its chance with your people|Your people had their chance at {place}]. Now it is ours.',
      'Every wall in {settlement} we built ourselves, after {disaster}. [You want them, climb them.|Come and take one.|You will not get them by asking.]',
    ],
    last: ['There\'ll be others after us. There always are.', 'Remember that we asked. We did ask.', 'Fine. Take it. [See how long you can hold it|You\'ll give it back sooner than you think|Enjoy it while it lasts].'],
  },
  force: {
    first: ['The {alarm} rang once, by itself, with nobody near it.', 'The {threat} turned their heads, all at once, toward you.', 'Every light in {place} dimmed for exactly as long as it took you to notice.'],
    argue: ['The walls are warm. They are warm the way a sleeping animal is warm.', 'You hear it now, under everything: a sound like a crowd a long way off, all saying the same word.', 'It does not want you dead. It does not want anything you have a word for.'],
    last: ['The sound stops. It does not stop the way a machine stops. It stops the way someone stops listening.', 'Silence, and then, very far away, something like a door.', 'It is over. Or it has finished with you. You may never know which.'],
  },
};

/** Said before the truth, to the person it is about: the accusation that makes them confess. */
// prettier-ignore
/** Said to the culprit's face once the truth has been found on paper: short, and no summary of what it says. */
export const CONFRONT: string[] = [
  'I read it. All of it.',
  'We found it. Look at me.',
  'It is all written down.',
  'Don\'t. I have read it.',
  'You know what we found.',
  'Sit down. We need to talk.',
  'Was any of it true?',
];

/** Why they did it: {want} is what the culprit always wanted ("to get everyone home", "for the numbers to come out right"). */
export const WHY: string[] = [
  'All I wanted was {want}.',
  'Do you know why? All I ever wanted was {want}.',
  'It started because all I wanted was {want}.',
  'You want a reason: all I ever wanted was {want}.',
];

export const ACCUSE: string[] = [
  'Here is what I think happened. Tell me where I am wrong.',
  'I have put it together, and I hate how it fits.',
  'No more stories. This is what you did.',
  'Everything we found points one way. Listen.',
  'I am going to say it out loud once, so we all hear it.',
  'Sit down. You know what this is about.',
];

/** Said by the handler when the answer comes in from elsewhere, before the truth itself. */
export const FOUND_OUT: string[] = [
  'I have it now. All of it.',
  'Listen. I finally understand what happened.',
  'It took until now, but here it is.',
  'I wish I did not know this. Here it is anyway.',
];

/** The truth on paper, when nobody is left to say it: how the page begins. */
// prettier-ignore
export const TRUTH_LEADS: string[] = [
  'This is the true account. I have written it three times and burned two.',
  'If you are reading this, I could not say it to your face.',
  'I am writing it down so it cannot be taken back.',
  'Nobody asked me. I am telling it anyway.',
  'For whoever finds this, the part they left out.',
];
/** How the writer of a found account knows: said in the same sentence as what they know (each ends in a colon). */
export const KNEW_HOW: string[] = [
  '[I was in the room when it was decided, so I can say it plainly|I saw it with my own eyes, and I let it go on|I was there at the start, and kept quiet]:',
  '[I helped at the start, before I understood, so I know|My hands were in it too, early on, so believe me|I carried the messages, and I read them]:',
  '[I copied the pages before they went missing, and they show it|I kept the copies, and I have read them every night since|I saw the papers before they were burned]:',
  '[I heard it said out loud, once, when they thought the room was empty|I was told, because they were sure I would never repeat it|It was said in front of me as if I were furniture]:',
];
/** The same, from someone who will not sign their name. */
export const KNEW_HOW_UNSIGNED: string[] = [
  '[I will not sign this, but I was there, and I saw it|My name does not matter; I kept the books, and the books show it|Do not look for me; I carried the orders, and I read them]:',
  '[Whoever finds this: I was close enough to know|I am leaving this where it will be found, because I was there|I heard it from the one who did it]:',
];
/** Orders from someone who has confessed: they step back, and say why ({objective} is the job). */
export const AFTER_CONFESSION: string[] = [
  "[You don't have to take this from me|Take it or leave it, after what I told you|I know what my word is worth to you now]. {Objective}. [Your call, not mine.|I won't push.|That's all I'll say.]",
  '[No orders. A suggestion, from someone you have no reason to trust|I am not giving orders any more. I am asking|From me, this is a request, nothing more]: {objective}.',
  "[The others decide now, not me|You and the others call it from here|It's not my call any more]. If it helps, {place} is where I'd go. {Objective}.",
  "[I'll keep this short. You know why|Short, because you've heard enough from me|Briefly, since mine is the last voice you want]. {Objective}, at {place}.",
];
/** The first time someone who confessed speaks again. */
export const STEP_BACK: string[] = [
  "[After what I told you, I won't pretend I'm still in charge|I know what I am to you now. I won't give orders|You know the truth now. I'm not going to talk to you as if nothing happened]. [If you'd rather not hear from me, say so.|I'll be here if you want me, quiet if you don't.|Tell me to stop and I will.]",
];
/** After the reveal, about a liar who is still the one giving orders. */
export const LIE_AFTER_HANDLER: string[] = [
  "[We're still taking orders from {culprit}. I don't know how I feel about that.|Funny, still doing what {culprit} says. Old habits.|{culprit} is still on {comms}. Nobody has told {culprit} to stop.]",
];
/** The antagonist's last words in the last mission, built from what they themselves wanted ({want}). */
export const ANTAGONIST_LAST: Record<'person' | 'group', string[]> = {
  person: [
    '[Write it down, then|Tell it however you like|You won, so you get to tell it]. Since {disaster}, all I ever wanted was {want}.',
    "[I am not sorry|Don't wait for an apology|I won't pretend otherwise]. I wanted {want}, and at {place} I nearly had it.",
    '{why}. [Remember that, when you tell it|Put that in, when you tell it|Nobody will say it but me]. I only ever wanted {want}.',
    '[So this is how it ends|This is where it stops, then|Here, of all places]. At {place}. [And all I wanted was {want}.|I only wanted {want}.|Funny. I only wanted {want}.]',
    'Ask anyone who knew me before {disaster}. [They will tell you I wanted {want}|They will say I only ever wanted {want}]. They will tell you I meant it.',
  ],
  group: [
    '[Write it down, then|Tell it however you like|You won, so you get to tell it]. Since {disaster}, all I ever wanted was {want}.',
    "[I am not sorry|Don't wait for an apology|I won't pretend otherwise]. I wanted {want}, and at {place} I nearly had it.",
    '{why}. [We were not monsters|We were people, once|Most of us still are]. And me? I only wanted {want}.',
    '[So this is how it ends|This is where it stops, then|Here, of all places]. At {place}. [And all I wanted was {want}.|I only wanted {want}.|Funny. I only wanted {want}.]',
    "[The others followed me|They came because I asked them|Every one of them chose to be here]. [Don't punish them for what I wanted|What I wanted was {want}. Blame me for that]. That is all.",
  ],
};
/** The culprit, when nobody is there to put it to them, knowing you have found the account. */
export const YOU_FOUND_IT: string[] = ["[So you found it|You've read it, then|I can hear you turning the pages|I know what you're holding]."];
/** Why they did it, when the truth itself says why ({why}: "so that nobody would stop"). */
export const WHY_TRUTH: string[] = ['I did it {why}.', 'Why? {why}. That is all.', 'All of it was {why}. I would do it again.'];
/** The next mission, from someone who heard the truth: the lie is not forgotten ({culprit}). */
export const LIE_AFTER: string[] = [
  "[I keep going over everything {culprit} told us since {disaster}|I keep turning over every word {culprit} said since {disaster}|Everything {culprit} told us since {disaster}, I keep going back over it]. [I don't know what's true any more.|Some of it kept us alive. That's the worst part.]",
  "[Every word {culprit} said about {disaster}, I'm checking again|I can't hear {culprit} say anything about {disaster} now without checking it]. I don't know whether to be angry or grateful.",
];
/** The same, when the liar travelled with the group. */
export const LIE_AFTER_NEAR: string[] = [
  "[{culprit} sat with us every night and talked about {disaster}, and knew|{culprit} ate at our table and looked us in the eye about {disaster}|We shared a fire with {culprit}, and all that time {culprit} knew]. [I can't stop thinking about it.|I'd like to be angry. Mostly I'm tired.|I keep seeing that face.]",
];
/** The same, when the group met the liar face to face but never travelled together. */
export const LIE_AFTER_MET: string[] = [
  "[{culprit} stood in front of us and talked about {disaster}, and knew|{culprit} told us to our faces about {disaster}, and knew better|We took {culprit}'s word about {disaster}, face to face]. [I can't stop thinking about it.|I'd like to be angry. Mostly I'm tired.|I should have looked harder.]",
];
/** The same, when the liar was only ever a voice on the radio (or a letter). */
export const LIE_AFTER_RADIO: string[] = [
  "[Every time {culprit} came on {comms}, {culprit} already knew about {disaster}|{culprit} talked to us over {comms} about {disaster}, and knew all along|All those calls on {comms}, and {culprit} knew the whole time]. [I can't listen to {comms} the same way now.|I keep hearing it, every word.|I want to switch the thing off, and I can't.]",
];

/** The antagonist's end, as someone with you sees it in the last mission ({name} is the antagonist). */
export const FATE_SEEN: Record<'dies' | 'gone', string[]> = {
  dies: [
    '[{name} went back inside as the roof came down|{name} walked into the dark and did not come back out|The last I saw of {name}, they were still giving orders to nobody|{name} was standing in the doorway when it all came down|I saw {name} go under. There was nothing to grab hold of]. [I did not go after them|Nobody went after them|I let them go|That is the end of {name}|Nobody could have reached them].',
  ],
  gone: [
    "[{name} is gone. The side door is standing open|{name} slipped out while we were busy|There are tracks leading away from here, and they are {name}'s]. [Let them run|We are not chasing them|Somebody else can find them].",
  ],
};

/** The antagonist's end as the voice on the radio hears it, when nobody is there to see it ({name}). */
export const FATE_HEARD: Record<'dies' | 'gone', string[]> = {
  dies: [
    "[I had {name} on the channel a moment ago. Then the roof went, and then nothing|{name}'s signal just stopped. Not faded. Stopped|That was {name}'s last transmission. There won't be another]. [I'm not going to pretend I'm sorry|Let it be over|Mark the time].",
  ],
  gone: [
    "[{name} has left the channel. Gone dark, on purpose|I just heard a door, and {name}'s voice going away from it|{name} is off the air and moving]. [Let them go. We have our own to bring home|Nobody follows. Not tonight|Somebody else's problem now].",
  ],
};

/** The last thing said by someone who dies in this mission, by voice: never a joke, never "see you later". */
// prettier-ignore
export const DYING: Record<VoiceId, string[]> = {
  terse: ["[Go. Don't wait for me|Leave me the rifle and go|I'll hold them. Move]. [That's an order|Don't make me say it twice|Now]."],
  warm: ["[Tell them I wasn't scared|Tell them I was thinking of them|Somebody tell my people where I am]. [It's all right. It's all right|Don't cry. Go on|Keep each other warm]."],
  wry: ["[Well. This isn't how I pictured it|Funny. I always thought I'd be the one who ran|Don't make that face. I'm the one bleeding]. [Go on, before I say something sincere|Take care of the others for me|Get out of here]."],
  formal: ["[Record that I chose this|Please note the time|Write down that I stayed]. [Then go, all of you|It has been an honour, and I mean it|Do not come back for me]."],
  nervous: ["[I'm not scared. I'm not. Go|I can hold it. I can. Just go|Don't wait. Please don't wait for me]. [Will you remember me?|Tell them I helped.|I did all right, didn't I?]"],
  weathered: ["[My road ends here. I always knew where it would|I've had a long run. Longer than most|Leave me. I've done my walking]. [Go on, now|Mind the ones who are left|Don't look back]."],
};

export const TRUTH_TITLES = ['The true account', 'What really happened', 'Last entry', 'For whoever finds this', 'The page they left out'];

/** The last words of the last mission, by voice: said when it is over, at {place}. */
// prettier-ignore
export const LAST_WORDS: Record<VoiceId, string[]> = {
  terse: ['[It\'s done|That\'s it|Finished]. {Place} is quiet. [Let\'s not be here when it stops being quiet|Let\'s be gone before that changes|Move before it remembers we\'re here].', '[That\'s the last of it|That\'s the end of {threat}, for today|No more {threat} in sight]. [Count heads. Then we go|Get the wounded up. We leave in five|Check your ammunition and walk].'],
  warm: ['[Come here. No, really, come here. We\'re still here, both of us|After {disaster}, after all of it, we\'re still here|Look at you. Filthy, and alive. Come here].', '[Is everyone... are we all? Oh. Oh, thank goodness|Who\'s missing? Nobody? Nobody. Oh, thank goodness|Count with me. All of us? All of us].'],
  wry: ['[So that was the end of the world. Smaller than I expected|So that was {disaster}, finished. I thought there\'d be music|Well. {Place}. Two stars. Would not come back].', '[Somebody write this down. Nobody will believe the middle part|Someone get this on paper before we start improving it|If anyone asks, I was brave throughout. Especially the bit with {threat}].'],
  formal: ['Let the record show it ended at {place}. [I will write the rest when my hands are steady|The report can wait until morning|Casualties and so on to follow].', '[It is finished. I am not sure what we are, now, but it is finished|For the record: {threat}, no longer a factor. I need a moment|That concludes it. I would like to sit down now].'],
  nervous: ['[Is it over? It\'s over. Say it\'s over. Okay. Okay.|Is that it? After all of {disaster}, is that really it?|Somebody say something. Please. Is it done?|I keep waiting for {threat} to come back. They\'re not coming back, are they?]', '[I can\'t stop shaking. That\'s fine. That\'s allowed now, isn\'t it?|My hands won\'t keep still. Give them a minute.|I think I\'m going to be sick. No. No, I\'m all right.]'],
  weathered: ['[Seen a lot of endings. This one we earned|I\'ve walked out of worse than {place}. Not many, mind|Long road. Good company. That\'s the most you get].', '[Sit a minute. The road out will still be there. It always is|Rest your legs. {Place} isn\'t going anywhere, and neither are we|No hurry now. First time since {disaster} I can say that].'],
};

/** Lines that bring a planted detail back. {motif} is the detail, {who} the person tied to it. */
// prettier-ignore
export const CALLBACKS: string[] = [
  'You still have {motif}? {who}\'s? Good. Keep it. [I don\'t know why I said that|Don\'t ask me why|Call it a feeling]. Keep it anyway.',
  '{motif}. That was {who}\'s. I\'d know it anywhere. Hold on to it.',
  'Funny, the things that last. [{motif}, of all things|Of everything, {motif}|{motif} made it, when half of us didn\'t]. [{who} would laugh|{who} would have liked that|{who} would want it kept].',
  'That\'s {who}\'s. That\'s {motif}. [They never went anywhere without it|They had it with them every day I knew them|They\'d have gone back into a fire for it|I never once saw them without it].',
  'Put {motif} somewhere safe. It was {who}\'s, and {who} would want it looked after.',
  'I remember the first time I saw {motif}, in {who}\'s hands. Feels like years. It\'s been days.',
];

/** How a character addresses the player when the world gives no word for it. */
export const DEFAULT_CALL = 'you';
