/**
 * Character Studio (owner, 2026-12-10: "generate a man, woman, NPC, enemy, monster… customize its appearance and skin
 * tone… generate multiple directions and animations… use them in an actual game"): what a character is, as settings.
 * The built-in drawer (draw.ts) turns one of these into the same figure from every direction and in every animation,
 * so identity holds by construction: one model, turned and posed. Skin tones are the hands' palette (project/hands.ts),
 * so the player's hands and a character can match. Kept with the picture (its gen info), so it can be drawn again with
 * one thing changed (another skin tone, one more animation) and everything else exactly as it was.
 */
import { SKINS, rgbToHex } from '../project/hands';

export const CHARACTER_SPEC_VERSION = 1;

/** How the body is built. */
export type BodyPlan = 'biped' | 'quadruped' | 'spider' | 'floater';

export interface Species {
  id: string;
  name: string;
  plan: BodyPlan;
  /** Skin (or hull, hide) by default: a hands palette id. */
  skin: string;
  /** Wears clothes, has hair, has a face drawn as a person's. */
  clothed: boolean;
  hair: boolean;
  /** Eyes that glow (robots, demons…): their colour by default. */
  glow?: string;
  /** Extra parts the drawer adds. */
  traits: readonly ('horns' | 'tail' | 'antennae' | 'big-head' | 'claws' | 'ribs' | 'visor' | 'hunch' | 'tusks' | 'ears' | 'wings' | 'bones')[];
  words: readonly string[];
}

export const SPECIES: readonly Species[] = [
  {
    id: 'human',
    name: 'Human',
    plan: 'biped',
    skin: 'skin4',
    clothed: true,
    hair: true,
    traits: [],
    words: ['human', 'person', 'man', 'woman', 'people'],
  },
  {
    id: 'zombie',
    name: 'Zombie',
    plan: 'biped',
    skin: 'undead',
    clothed: true,
    hair: true,
    traits: ['hunch'],
    words: ['zombie', 'undead', 'ghoul', 'infected', 'walker', 'rotting'],
  },
  {
    id: 'skeleton',
    name: 'Skeleton',
    plan: 'biped',
    skin: 'bone',
    clothed: false,
    hair: false,
    traits: ['bones'],
    words: ['skeleton', 'skeletal', 'bones'],
  },
  {
    id: 'robot',
    name: 'Robot',
    plan: 'biped',
    skin: 'steel',
    clothed: false,
    hair: false,
    glow: '#ff3030',
    traits: ['visor'],
    words: ['robot', 'android', 'mech', 'cyborg', 'automaton', 'machine man'],
  },
  {
    id: 'alien',
    name: 'Alien',
    plan: 'biped',
    skin: 'alien_grey',
    clothed: false,
    hair: false,
    glow: '#101010',
    traits: ['big-head'],
    words: ['alien', 'extraterrestrial', 'xeno', 'martian', 'grey'],
  },
  {
    id: 'mutant',
    name: 'Mutant',
    plan: 'biped',
    skin: 'skin3',
    clothed: true,
    hair: false,
    traits: ['hunch', 'claws'],
    words: ['mutant', 'mutated', 'abomination', 'specimen', 'experiment', 'monster', 'creature', 'freak'],
  },
  {
    id: 'demon',
    name: 'Demon',
    plan: 'biped',
    skin: 'demon',
    clothed: false,
    hair: false,
    glow: '#ffb020',
    traits: ['horns', 'tail', 'claws'],
    words: ['demon', 'devil', 'imp', 'hellspawn', 'fiend'],
  },
  {
    id: 'ghost',
    name: 'Ghost',
    plan: 'floater',
    skin: 'ice',
    clothed: false,
    hair: true,
    glow: '#d8f4ff',
    traits: [],
    words: ['ghost', 'spirit', 'phantom', 'wraith', 'spectre', 'specter', 'apparition'],
  },
  {
    id: 'orc',
    name: 'Orc',
    plan: 'biped',
    skin: 'orc',
    clothed: true,
    hair: true,
    traits: ['tusks', 'ears'],
    words: ['orc', 'troll', 'ogre', 'brute'],
  },
  {
    id: 'goblin',
    name: 'Goblin',
    plan: 'biped',
    skin: 'lizard',
    clothed: true,
    hair: false,
    traits: ['ears', 'big-head'],
    words: ['goblin', 'gremlin', 'kobold'],
  },
  {
    id: 'elf',
    name: 'Elf',
    plan: 'biped',
    skin: 'skin2',
    clothed: true,
    hair: true,
    traits: ['ears'],
    words: ['elf', 'elven', 'fairy'],
  },
  {
    id: 'dog',
    name: 'Dog or wolf',
    plan: 'quadruped',
    skin: 'fur_grey',
    clothed: false,
    hair: false,
    traits: ['tail', 'ears'],
    words: ['dog', 'wolf', 'hound', 'jackal', 'fox', 'coyote', 'werewolf'],
  },
  {
    id: 'rat',
    name: 'Rat',
    plan: 'quadruped',
    skin: 'fur_brown',
    clothed: false,
    hair: false,
    traits: ['tail', 'ears'],
    words: ['rat', 'mouse', 'rodent', 'vermin'],
  },
  {
    id: 'bear',
    name: 'Bear or beast',
    plan: 'quadruped',
    skin: 'fur_brown',
    clothed: false,
    hair: false,
    traits: ['ears', 'claws'],
    words: ['bear', 'beast', 'boar', 'lion', 'tiger', 'panther', 'big cat', 'cat'],
  },
  {
    id: 'spider',
    name: 'Spider or insect',
    plan: 'spider',
    skin: 'shadow',
    clothed: false,
    hair: false,
    glow: '#e03030',
    traits: [],
    words: ['spider', 'insect', 'bug', 'beetle', 'scorpion', 'crawler', 'arachnid', 'tick', 'ant'],
  },
  {
    id: 'drone',
    name: 'Flying drone',
    plan: 'floater',
    skin: 'gunmetal',
    clothed: false,
    hair: false,
    glow: '#30d0ff',
    traits: ['visor'],
    words: ['drone', 'flying robot', 'sentry drone', 'hover'],
  },
];

/** Extra colours for creatures the hands palette has no word for (kept here so the hands palette stays as it was). */
export const EXTRA_SKINS: readonly {
  id: string;
  name: string;
  color: [number, number, number];
}[] = [
  { id: 'bone', name: 'Bone', color: [222, 214, 190] },
  { id: 'fur_grey', name: 'Grey fur', color: [118, 114, 110] },
  { id: 'fur_brown', name: 'Brown fur', color: [112, 80, 52] },
  { id: 'fur_black', name: 'Black fur', color: [44, 40, 38] },
  { id: 'fur_white', name: 'White fur', color: [222, 220, 212] },
];

/** A skin palette id or a #rrggbb colour, as #rrggbb (people's medium tone when unknown). */
export function skinHex(id: string): string {
  if (/^#[0-9a-f]{6}$/i.test(id)) return id.toLowerCase();
  const s = SKINS.find((k) => k.id === id) ?? EXTRA_SKINS.find((k) => k.id === id);
  return s ? rgbToHex(s.color) : '#b27c5d';
}

export const HAIR_STYLES = ['none', 'buzz', 'short', 'messy', 'long', 'ponytail', 'bun', 'mohawk', 'afro', 'braids'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const HAIR_COLOURS: readonly {
  id: string;
  name: string;
  hex: string;
}[] = [
  { id: 'black', name: 'Black', hex: '#1c1a19' },
  { id: 'dark-brown', name: 'Dark brown', hex: '#3b2618' },
  { id: 'brown', name: 'Brown', hex: '#6a4426' },
  { id: 'auburn', name: 'Auburn', hex: '#7c3518' },
  { id: 'red', name: 'Red', hex: '#a8401c' },
  { id: 'blonde', name: 'Blonde', hex: '#d0aa62' },
  { id: 'platinum', name: 'Platinum', hex: '#e6dcc0' },
  { id: 'grey', name: 'Grey', hex: '#8e8c88' },
  { id: 'white', name: 'White', hex: '#e8e6e0' },
  { id: 'blue', name: 'Dyed blue', hex: '#2c58b0' },
  { id: 'green', name: 'Dyed green', hex: '#2e8a3c' },
  { id: 'pink', name: 'Dyed pink', hex: '#d0508c' },
];
export const FACIAL_HAIR = ['none', 'stubble', 'moustache', 'beard'] as const;

/** Clothes: what is worn on top (with its usual colour), below, on the feet and on the head. */
export const TOPS: readonly {
  id: string;
  name: string;
  hex: string;
  long?: boolean;
  coat?: boolean;
  armour?: boolean;
}[] = [
  { id: 'none', name: 'Nothing', hex: '#000000' },
  { id: 'tshirt', name: 'T-shirt', hex: '#5a6a7a' },
  { id: 'shirt', name: 'Shirt', hex: '#c8ccd0', long: true },
  { id: 'hoodie', name: 'Hoodie', hex: '#3a3f46', long: true },
  { id: 'jacket', name: 'Jacket', hex: '#4a3424', long: true },
  { id: 'suit', name: 'Suit jacket', hex: '#262a32', long: true },
  { id: 'labcoat', name: 'Lab coat', hex: '#e8eaec', long: true, coat: true },
  { id: 'scrubs', name: 'Scrubs', hex: '#3c8c8a' },
  { id: 'uniform', name: 'Uniform', hex: '#2c3e5c', long: true },
  { id: 'camo', name: 'Combat uniform', hex: '#55603a', long: true },
  {
    id: 'armour',
    name: 'Body armour',
    hex: '#3a3e42',
    long: true,
    armour: true,
  },
  { id: 'hazmat', name: 'Hazmat suit', hex: '#d8b830', long: true },
  { id: 'robe', name: 'Robe', hex: '#4a2a5a', long: true, coat: true },
  { id: 'rags', name: 'Torn rags', hex: '#6a604e' },
  { id: 'dress', name: 'Dress', hex: '#7a2a3a', coat: true },
];
export const BOTTOMS: readonly {
  id: string;
  name: string;
  hex: string;
  short?: boolean;
}[] = [
  { id: 'trousers', name: 'Trousers', hex: '#2e3440' },
  { id: 'jeans', name: 'Jeans', hex: '#34507a' },
  { id: 'cargo', name: 'Cargo trousers', hex: '#4c5236' },
  { id: 'shorts', name: 'Shorts', hex: '#5a5040', short: true },
  { id: 'skirt', name: 'Skirt', hex: '#2a2a34', short: true },
  { id: 'none', name: 'Nothing', hex: '#000000', short: true },
];
export const SHOES = ['none', 'shoes', 'boots', 'sneakers'] as const;
export const HEADWEAR: readonly { id: string; name: string; hex: string }[] = [
  { id: 'none', name: 'Nothing', hex: '#000000' },
  { id: 'cap', name: 'Cap', hex: '#2c3e5c' },
  { id: 'helmet', name: 'Combat helmet', hex: '#4c5236' },
  { id: 'hardhat', name: 'Hard hat', hex: '#e0b020' },
  { id: 'beret', name: 'Beret', hex: '#6a1c1c' },
  { id: 'hood', name: 'Hood', hex: '#3a3f46' },
  { id: 'gasmask', name: 'Gas mask', hex: '#2a2c2e' },
  { id: 'surgical', name: 'Surgical mask and cap', hex: '#8cc8c0' },
  { id: 'wizard', name: 'Pointed hat', hex: '#3a2a6a' },
  { id: 'crown', name: 'Crown', hex: '#d8b040' },
];
export const EXTRAS = ['backpack', 'belt', 'glasses', 'goggles', 'cape', 'badge', 'shoulder-pads', 'tie', 'apron', 'bandolier'] as const;
export type Extra = (typeof EXTRAS)[number];
export const HELD: readonly {
  id: string;
  name: string;
  two?: boolean;
  ranged?: boolean;
}[] = [
  { id: 'none', name: 'Nothing' },
  { id: 'pistol', name: 'Pistol', ranged: true },
  { id: 'rifle', name: 'Rifle', two: true, ranged: true },
  { id: 'shotgun', name: 'Shotgun', two: true, ranged: true },
  { id: 'smg', name: 'Submachine gun', two: true, ranged: true },
  { id: 'launcher', name: 'Launcher', two: true, ranged: true },
  { id: 'knife', name: 'Knife' },
  { id: 'machete', name: 'Machete' },
  { id: 'axe', name: 'Axe' },
  { id: 'pipe', name: 'Pipe' },
  { id: 'bat', name: 'Bat' },
  { id: 'sword', name: 'Sword' },
  { id: 'staff', name: 'Staff', two: true, ranged: true },
  { id: 'flashlight', name: 'Flashlight' },
  { id: 'clipboard', name: 'Clipboard' },
  { id: 'wrench', name: 'Wrench' },
  { id: 'syringe', name: 'Syringe' },
];

/** Who it is in the game. */
export const ROLES = ['player', 'friendly', 'neutral', 'hostile', 'elite', 'boss'] as const;
export type Role = (typeof ROLES)[number];

/** The animations the drawer can make, and which bodies have them. */
export const ANIMATIONS: readonly {
  id: string;
  name: string;
  loop: boolean;
  frames: number;
  fps: number;
  for: 'all' | 'people' | 'fighters';
}[] = [
  { id: 'idle', name: 'Idle', loop: true, frames: 4, fps: 4, for: 'all' },
  { id: 'walk', name: 'Walking', loop: true, frames: 8, fps: 10, for: 'all' },
  { id: 'run', name: 'Running', loop: true, frames: 8, fps: 14, for: 'all' },
  {
    id: 'attack',
    name: 'Attacking (melee)',
    loop: false,
    frames: 6,
    fps: 12,
    for: 'fighters',
  },
  {
    id: 'shoot',
    name: 'Firing a weapon',
    loop: false,
    frames: 4,
    fps: 12,
    for: 'fighters',
  },
  {
    id: 'hurt',
    name: 'Taking damage',
    loop: false,
    frames: 3,
    fps: 10,
    for: 'all',
  },
  {
    id: 'stagger',
    name: 'Staggering',
    loop: false,
    frames: 6,
    fps: 10,
    for: 'all',
  },
  { id: 'death', name: 'Dying', loop: false, frames: 8, fps: 10, for: 'all' },
  {
    id: 'getup',
    name: 'Getting up',
    loop: false,
    frames: 6,
    fps: 8,
    for: 'all',
  },
  { id: 'jump', name: 'Jumping', loop: false, frames: 6, fps: 10, for: 'all' },
  {
    id: 'talk',
    name: 'Talking and gesturing',
    loop: true,
    frames: 6,
    fps: 6,
    for: 'people',
  },
  {
    id: 'interact',
    name: 'Using something',
    loop: false,
    frames: 6,
    fps: 8,
    for: 'people',
  },
  {
    id: 'special',
    name: 'Special ability (roar, charge up)',
    loop: false,
    frames: 8,
    fps: 10,
    for: 'fighters',
  },
];

export type Directions = 1 | 4 | 8;

export interface CharacterSpec {
  v: number;
  /** The template it started from (templates.ts). */
  template: string;
  role: Role;
  species: string;
  presentation: 'masculine' | 'feminine' | 'neutral';
  build: 'slim' | 'average' | 'heavy' | 'muscular';
  /** Height against an average adult, 0.6 to 1.6 (a boss is often 1.4). */
  height: number;
  age: 'child' | 'young' | 'adult' | 'elder';
  /** A palette id (hands' SKINS or EXTRA_SKINS) or #rrggbb. */
  skin: string;
  hair: HairStyle;
  hairColour: string;
  facialHair: (typeof FACIAL_HAIR)[number];
  top: string;
  topColour: string;
  bottom: string;
  bottomColour: string;
  shoes: (typeof SHOES)[number];
  head: string;
  headColour: string;
  extras: Extra[];
  held: string;
  /** Eye colour; for glowing eyes (robots, demons) a bright one. */
  eyes: string;
  /** 0 to 3 each. */
  dirt: number;
  blood: number;
  damage: number;
  /** Directions drawn: 1 (front only), 4 or 8. */
  directions: Directions;
  animations: string[];
  /** Frame size in pixels (square), 32 to 256. */
  size: number;
  /** A dark one-pixel outline round the figure (reads better small, as retro sprites do). */
  outline: boolean;
  /** Picks small differences (shades, scuffs). */
  seed: string;
}
