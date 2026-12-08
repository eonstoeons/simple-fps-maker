/**
 * Notes for campaign and co-op places (no mission brief): written from the map itself, so each one is about this
 * place, its rooms and its people. A note can be a log of what happened, a warning about a real fight further on, a
 * hint at a real secret (the room it is in, the wall that does not match), a letter, or an official notice. Each has
 * an author and a date in the theme's manner. Deterministic: everything comes from the Rng it is given.
 */
import { Rng, hashString } from '../../music/rng';
import { originalName, seedFor } from '../originality';

export type NoteKind = 'log' | 'warning' | 'secret' | 'letter' | 'order';

export interface NoteContext {
  theme: string;
  /** The place's proper name ("Greywater") and what it is ("hospital"). */
  where: string;
  noun: string;
  /** The room the note lies in, and the room it is about (a secret's, a fight's, the way out), in lower case. */
  room: string;
  about?: string;
  /** Things worth naming (a landmark, an item). */
  landmark?: string;
}

export interface WrittenNote {
  title: string;
  author: string;
  date: string;
  text: string;
}

const FIRST = [
  'Ada',
  'Bram',
  'Cora',
  'Dov',
  'Edda',
  'Finn',
  'Greta',
  'Hal',
  'Ines',
  'Jonah',
  'Kit',
  'Lena',
  'Marek',
  'Nell',
  'Otto',
  'Pia',
  'Quill',
  'Rosa',
  'Sol',
  'Tamsin',
  'Ugo',
  'Vera',
  'Wes',
  'Yara',
  'Zeke',
  'Alma',
  'Ben',
  'Clem',
  'Dara',
  'Elias',
];
const LAST = [
  'Marsh',
  'Hale',
  'Okoro',
  'Lind',
  'Varga',
  'Pell',
  'Rowe',
  'Sato',
  'Brandt',
  'Quist',
  'Moreau',
  'Dunn',
  'Ferris',
  'Kade',
  'Novak',
  'Abara',
  'Wilde',
  'Stroud',
  'Ivers',
  'Teller',
];
const OLD = ['Aldo', 'Maelis', 'Corwen', 'Ysolde', 'Tamar', 'Benedek', 'Oriel', 'Hesk', 'Ilsa', 'Garran', 'Seren', 'Odo', 'Wenna', 'Thorne', 'Ilyas', 'Merrow'];

const ROLES: Record<string, string[]> = {
  zombie: ['nurse', 'porter', 'security guard', 'shop manager', 'teacher', 'bus driver', 'paramedic', 'volunteer'],
  horror: ['caretaker', 'orderly', 'novice', 'researcher', 'deckhand', 'groundskeeper'],
  military: ['Private', 'Corporal', 'Sergeant', 'Lieutenant', 'radio operator', 'quartermaster'],
  scifi: ['technician', 'botanist', 'pilot', 'systems engineer', 'medic', 'cargo handler'],
  fantasy: ['guard', 'scribe', 'cook', 'apprentice', 'squire', 'priest'],
  ancient: ['scribe', 'priest', 'stonecutter', 'guard', 'servant', 'merchant'],
  prehistoric: ['ranger', 'keeper', 'field researcher', 'guide', 'vet'],
  industrial: ['foreman', 'shift worker', 'engineer', 'welder', 'safety officer'],
  postapoc: ['scavenger', 'trader', 'guard', 'mechanic', 'medic'],
  urban: ['office worker', 'concierge', 'caretaker', 'courier', 'security guard', 'tenant'],
  western: ['deputy', 'barkeep', 'prospector', 'rancher', 'telegraph clerk', 'blacksmith'],
  hell: ['last of the garrison', 'acolyte', 'penitent', 'scribe', 'gatekeeper'],
  wilderness: ['ranger', 'hunter', 'hiker', 'surveyor', 'trapper'],
};
const AUTHORITY: Record<string, string> = {
  zombie: 'the emergency committee',
  horror: 'the director',
  military: 'Command',
  scifi: 'station control',
  fantasy: 'the steward',
  ancient: 'the high priest',
  prehistoric: 'park management',
  industrial: 'site management',
  postapoc: 'the council',
  urban: 'building management',
  western: 'the sheriff',
  hell: 'the gatekeeper',
  wilderness: 'the ranger service',
};
/** A line about how things stand, in the theme's manner. */
const MOOD: Record<string, string[]> = {
  zombie: ['They are slow, but they do not stop.', 'The radio has been playing the same message for two days.', 'Keep the noise down. Noise brings them.'],
  horror: ['The lights dim when it is near.', 'I keep hearing my name from the empty rooms.', 'Something walks the halls after midnight. It does not knock.'],
  military: ['Command has stopped answering.', 'We are down to half a magazine each.', 'The perimeter fell before the relief arrived.'],
  scifi: ['Life support is on reserve power.', 'The hull groans every time the shift changes.', 'Sensors show movement in sections that have no air.'],
  fantasy: ['The bells have not rung since the night it began.', 'The wards on the gate are fading.', 'Nobody sleeps in the lower halls any more.'],
  ancient: ['The old seals are broken.', 'The lamps of the inner court have gone out.', 'The priests say the dead are restless. The priests are gone.'],
  prehistoric: ['The fences went down in the storm.', 'The big ones hunt at dusk.', 'Tracks by the water again. Bigger than yesterday.'],
  industrial: ['The line is still running. Nobody is running it.', 'Pressure readings are off the scale.', 'The alarms stopped. That is worse.'],
  postapoc: ['Water is worth more than bullets now.', 'The raiders come at night, from the east.', 'Counters tick louder near the old road.'],
  urban: ['The lifts stopped at nine. The phones at ten.', 'Sirens all night, then nothing.', 'Nobody has come up the stairs in a day.'],
  western: ['The stage has not come in a week.', 'Something got the horses in the night.', 'The mine bell rang by itself again.'],
  hell: ['The walls breathe here.', 'The fire does not give light, only heat.', 'They do not die the first time.'],
  wilderness: ['The trail markers have been torn down.', 'Something circles the camp every night.', 'The river is up and the bridge is out.'],
};

/** Notes are made of two parts (what happened, then what now), so few notes share a sentence. */
const LOG: [string[], string[]] = [
  [
    'Day {n}. We moved everything we could carry into the {room}.',
    '{other} has not come back from the {about}.',
    'Counted the supplies again. Not enough.',
    'The power failed at {time}.',
    'They told us the {noun} would be safe.',
    'Night {n}. Noises past the {about} again.',
    'Nobody goes into the {about} any more.',
    'We barricaded the {room} at {time}.',
    '{other} went for help at {time}, out through the {about}.',
    'Three of us left now. {other} keeps watch by the door of the {room}.',
    'Found {other}’s coat in the {about}. No sign of {other}.',
    'The {about} was quiet all day. Too quiet.',
    'Moved the wounded into the {room}. There is no more room.',
    'Someone has been through the {about} and taken the food.',
  ],
  [
    '{mood}',
    'I said I would wait until dark. It is dark.',
    'There is more in the {about}, for anyone brave enough.',
    'The {room} is the only place in {where} with any light now.',
    'They tell us a lot of things.',
    '{other} says it is the pipes. It is not the pipes.',
    'Not since what happened to {other}.',
    'Take what you need and keep going.',
    'Whatever is out there knows we are here.',
    'If I do not write again, check the {about}.',
    'We draw lots for the next watch.',
    'Nobody has slept in two days.',
  ],
];
const WARNING: [string[], string[]] = [
  [
    'Do not go into the {about}.',
    'Keep moving through the {about}.',
    'The {about} was the last place we held.',
    'If you have to cross the {about}, arm yourself first.',
    'Heard them gathering in the {about}.',
    'Something has made the {about} its own.',
  ],
  [
    'They are waiting in there.',
    'Do not let them box you in.',
    'We could not hold it.',
    'We did not, and {other} paid for it.',
    'Dozens of them.',
    'Take the long way round if there is one.',
    'Go in fast or not at all.',
  ],
];
const SECRET: [string[], string[]] = [
  [
    'There is a loose panel in the {about}.',
    'One stretch of wall in the {about} does not match the rest.',
    'The wall in the {about} sounds hollow.',
    'Light shows round one panel in the {about} at night.',
    '{other} kept going into the {about} and coming back with supplies.',
    'There is a draught from one wall of the {about}.',
  ],
  [
    'It opens.',
    '{other} hid something behind it before the end.',
    'We stashed the good things there. Do not tell {other}.',
    'Push on it.',
    'Whatever is behind it is ours now.',
    'Worth a look, if you get that far.',
  ],
];
const LETTER: [string[], string[]] = [
  [
    '{other}, if you find this, I went ahead to the {about}.',
    'Dear {other}, I am sorry I did not come home.',
    '{other}: I have the key you asked about.',
    '{other}, the children are safe. I am not.',
    'To {other}, if you are still alive:',
  ],
  [
    'Wait for me by the {landmark}.',
    'The {noun} is not what they told us.',
    'Meet me past the {about}. Come armed.',
    'Keep the doors shut and the lights low.',
    '{mood}',
    'Do not come looking for me.',
  ],
];
const ORDER: [string[], string[]] = [
  [
    'Notice. By order of {authority}, the {about} is closed until further notice.',
    'By order of {authority}: everyone to leave {where} by the {about}.',
    'Notice from {authority}. Rations are handed out in the {room} at {time}.',
    'From {authority}: the {about} is out of bounds after {time}.',
    'Notice. {Authority} thanks everyone for staying calm.',
  ],
  [
    'No exceptions.',
    'Do not go back for belongings.',
    'One share each.',
    'Report anyone acting strangely.',
    'Keep this notice where everyone can see it.',
    'Help is on the way.',
  ],
];

function fill(t: string, v: Record<string, string>): string {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
}

/** A note of a kind, for a place and a room. */
export function writeNote(kind: NoteKind, c: NoteContext, rng: Rng): WrittenNote {
  const old = c.theme === 'fantasy' || c.theme === 'ancient' || c.theme === 'hell';
  // People's names pass the originality check; one that does not is picked again from its own seed stream.
  const seed = `note|${rng.int(0, 1e9)}`;
  const person = (tag: string) =>
    originalName((a) => {
      const r = new Rng(hashString(seedFor(`${seed}|${tag}`, a)));
      return old ? r.pick(OLD) : `${r.pick(FIRST)} ${r.pick(LAST)}`;
    }).name;
  const author = person('author');
  let other = person('other');
  if (other === author) other = person('other2');
  const role = rng.pick(ROLES[c.theme] ?? ROLES.urban);
  const time = `${String(rng.int(0, 23)).padStart(2, '0')}:${String(rng.int(0, 5) * 10).padStart(2, '0')}`;
  const n = rng.int(2, 40);
  const date =
    c.theme === 'scifi'
      ? `Cycle ${rng.int(100, 999)}.${rng.int(1, 9)}`
      : old
        ? `${rng.pick(['First', 'Third', 'Ninth', 'Twelfth', 'Last'])} night of the ${rng.pick(['thaw', 'harvest', 'long dark', 'red moon', 'floods'])}`
        : c.theme === 'western'
          ? `${rng.pick(['March', 'April', 'June', 'August', 'October', 'November'])} ${rng.int(1, 28)}`
          : `Day ${n}, ${time}`;
  const v: Record<string, string> = {
    n: String(n),
    time,
    where: c.where,
    noun: c.noun,
    room: c.room,
    about: c.about ?? c.room,
    other,
    landmark: c.landmark ?? c.room,
    authority: AUTHORITY[c.theme] ?? 'the management',
    Authority: (AUTHORITY[c.theme] ?? 'the management').replace(/^the /, 'The '),
    mood: rng.pick(MOOD[c.theme] ?? MOOD.urban),
  };
  const list = kind === 'warning' ? WARNING : kind === 'secret' ? SECRET : kind === 'letter' ? LETTER : kind === 'order' ? ORDER : LOG;
  const text = `${fill(rng.pick(list[0]), v)} ${fill(rng.pick(list[1]), v)}`;
  const title =
    kind === 'order'
      ? 'Notice'
      : kind === 'letter'
        ? `A letter to ${other.split(' ')[0]}`
        : kind === 'secret'
          ? rng.pick(['A folded note', 'Scrawled on a scrap', `${author.split(' ')[0]}’s note`])
          : kind === 'warning'
            ? rng.pick(['Warning', 'A hurried note', `${author.split(' ')[0]}’s last page`])
            : rng.pick([`${author.split(' ')[0]}’s log`, 'Diary page', 'Torn page', `${role[0].toUpperCase()}${role.slice(1)}’s report`]);
  return { title, author: kind === 'order' ? (AUTHORITY[c.theme] ?? 'The management').replace(/^the /, 'The ') : `${author}, ${role}`, date, text };
}
