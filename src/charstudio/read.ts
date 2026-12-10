/**
 * Plain words to a character (owner, 2026-12-10: "A man", "A nurse", "A zombie", "a blood-covered scientist with red
 * hair and dark skin"…): the best template for the words, then everything else they say laid over it. Every short or
 * informal description gives a character; words it does not know are left out and said so. Shared by the Asset Studio's
 * built-in route and the Characters tab, so both read the same words the same way.
 */
import { SKINS } from '../project/hands';
import type { CharacterSpec, Extra, HairStyle } from './spec';
import { HAIR_COLOURS, SPECIES } from './spec';
import { BASE_SPEC, templateById, type CharacterTemplate } from './templates';

export interface CharacterReading {
  spec: CharacterSpec;
  template: CharacterTemplate;
  /** What was understood, in plain words, one line each. */
  understood: string[];
  /** Settings the words chose (variations leave these as they are). */
  fixed: (keyof CharacterSpec)[];
}

const COLOURS: Record<string, string> = {
  red: '#a8282a',
  crimson: '#8a1420',
  maroon: '#5a1418',
  orange: '#d0701c',
  yellow: '#d8b830',
  gold: '#c8a040',
  green: '#3a7a3a',
  olive: '#55603a',
  khaki: '#a8a070',
  teal: '#2c8a88',
  turquoise: '#30a8a0',
  blue: '#2c58b0',
  navy: '#1e2a40',
  purple: '#5a2a7a',
  violet: '#6a3a9a',
  pink: '#d0709c',
  white: '#e4e6e8',
  black: '#202022',
  grey: '#6a6c70',
  gray: '#6a6c70',
  silver: '#a8acb4',
  brown: '#6a4426',
  tan: '#b09070',
  beige: '#c8b898',
};

/** Words (and phrases) to a template, most specific first. */
const TEMPLATE_WORDS: [string, string[]][] = [
  ['infected-doctor', ['zombie doctor', 'zombie nurse', 'infected doctor', 'infected nurse', 'zombie scientist', 'undead doctor']],
  ['fast-zombie', ['fast zombie', 'running zombie', 'sprinter', 'runner zombie', 'fast infected', 'crazed infected']],
  ['mech-boss', ['mech boss', 'war machine', 'robot boss', 'giant robot', 'battle mech']],
  ['boss', ['boss', 'miniboss', 'brute', 'tyrant', 'overlord', 'behemoth']],
  ['zombie', ['zombie', 'undead', 'ghoul', 'infected', 'walker', 'rotting']],
  ['skeleton', ['skeleton', 'skeletal', 'bones']],
  ['ghost', ['ghost', 'spirit', 'phantom', 'wraith', 'spectre', 'specter', 'apparition', 'poltergeist']],
  ['drone', ['drone', 'flying robot', 'hover drone', 'sentry drone']],
  ['android', ['android', 'synth', 'humanoid robot']],
  ['robot', ['robot', 'mech', 'cyborg', 'automaton', 'machine', 'droid', 'bot']],
  ['alien', ['alien', 'extraterrestrial', 'xeno', 'martian', 'grey alien']],
  ['demon', ['demon', 'devil', 'imp', 'hellspawn', 'fiend', 'hell']],
  ['spider', ['spider', 'arachnid', 'insect', 'bug', 'beetle', 'scorpion', 'crawler', 'tick']],
  ['rat', ['rat', 'mouse', 'rodent', 'vermin']],
  ['dog', ['dog', 'wolf', 'hound', 'jackal', 'fox', 'coyote', 'werewolf', 'bear', 'beast', 'boar', 'lion', 'tiger', 'panther', 'cat', 'animal', 'wildlife']],
  ['orc', ['orc', 'troll', 'ogre']],
  ['wizard', ['wizard', 'witch', 'mage', 'sorcerer', 'sorceress', 'necromancer', 'warlock', 'magician']],
  ['mutant', ['mutant', 'mutated', 'abomination', 'specimen', 'experiment', 'monster', 'creature', 'freak', 'goblin', 'gremlin']],
  ['soldier', ['soldier', 'trooper', 'marine', 'commando', 'mercenary', 'merc', 'grunt', 'army', 'military', 'sniper', 'knight', 'warrior']],
  ['guard', ['security guard', 'guard', 'security', 'police', 'cop', 'officer', 'sheriff', 'warden', 'bouncer']],
  ['infected-doctor', ['bloody doctor']],
  ['scientist', ['scientist', 'researcher', 'doctor', 'professor', 'chemist', 'biologist', 'lab tech', 'technician', 'surgeon']],
  ['nurse', ['nurse', 'medic', 'paramedic', 'orderly']],
  ['worker', ['worker', 'engineer', 'mechanic', 'builder', 'miner', 'janitor', 'labourer', 'laborer', 'plumber', 'construction']],
  ['merchant', ['merchant', 'shopkeeper', 'vendor', 'trader', 'seller', 'quartermaster', 'bartender', 'cook', 'chef']],
  ['thug', ['thug', 'gangster', 'raider', 'bandit', 'punk', 'biker', 'criminal', 'looter', 'scavenger']],
  ['cultist', ['cultist', 'cult', 'priest', 'monk', 'acolyte', 'zealot', 'hooded']],
  ['player', ['player character', 'player', 'hero', 'heroine', 'protagonist', 'playable']],
  ['npc-woman', ['woman', 'lady', 'girl', 'female', 'mother', 'grandma', 'grandmother', 'she', 'her']],
  [
    'npc',
    [
      'man',
      'person',
      'people',
      'human',
      'npc',
      'civilian',
      'survivor',
      'villager',
      'citizen',
      'guy',
      'boy',
      'child',
      'kid',
      'character',
      'bystander',
      'townsperson',
      'male',
    ],
  ],
];

const ITEM_TEMPLATE: Record<string, string> = {
  'A/player': 'player',
  'A/human': 'thug',
  'A/soldier': 'soldier',
  'A/zombie': 'zombie',
  'A/demon': 'demon',
  'A/alien': 'alien',
  'A/mutant': 'mutant',
  'A/robot': 'robot',
  'A/animal': 'dog',
  'A/boss': 'boss',
  'A/npc': 'npc',
  'A/merchant': 'merchant',
  'A/companion': 'player',
  'A/fantasy': 'orc',
  'A/skeleton': 'skeleton',
};

/** Whole-word (or whole-phrase) match, plurals too. */
function has(low: string, phrase: string): boolean {
  const p = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s-]+');
  return new RegExp(`(^|[^a-z])${p}(s|es)?($|[^a-z])`).test(low);
}
const firstOf = (low: string, words: readonly string[]) => words.find((w) => has(low, w));

/** The colour word right before `noun` ("red jacket", "dark brown hair") as #rrggbb. */
function colourBefore(low: string, nouns: readonly string[]): string | null {
  for (const n of nouns) {
    const m = new RegExp(`(?:^|[^a-z])((?:dark|light|bright|pale|deep)\\s+)?([a-z]+)[\\s-]+(?:coloured\\s+|colored\\s+)?${n}`).exec(low);
    if (m && COLOURS[m[2]]) {
      let hex = COLOURS[m[2]];
      if (m[1]?.startsWith('dark') || m[1]?.startsWith('deep')) hex = shadeHex(hex, 0.6);
      if (m[1]?.startsWith('light') || m[1]?.startsWith('pale') || m[1]?.startsWith('bright')) hex = shadeHex(hex, 1.35);
      return hex;
    }
  }
  return null;
}
function shadeHex(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v * k)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

const SKIN_WORDS: [string, string, string][] = [
  ['very pale', 'skin1', 'very light'],
  ['very fair', 'skin1', 'very light'],
  ['very light', 'skin1', 'very light'],
  ['fair', 'skin1', 'very light'],
  ['pale', 'skin2', 'light'],
  ['light', 'skin2', 'light'],
  ['light brown', 'skin5', 'olive'],
  ['olive', 'skin5', 'olive'],
  ['tan', 'skin6', 'tan'],
  ['tanned', 'skin6', 'tan'],
  ['medium', 'skin4', 'medium'],
  ['brown', 'skin7', 'brown'],
  ['dark brown', 'skin8', 'dark brown'],
  ['dark', 'skin9', 'deep'],
  ['deep', 'skin9', 'deep'],
  ['black', 'skin9', 'deep'],
  ['green', 'alien_green', 'green'],
  ['grey', 'alien_grey', 'grey'],
  ['gray', 'alien_grey', 'grey'],
  ['blue', 'alien_blue', 'blue'],
  ['purple', 'alien_violet', 'violet'],
  ['violet', 'alien_violet', 'violet'],
  ['red', 'demon', 'demon red'],
  ['rotting', 'undead', 'undead'],
  ['metal', 'steel', 'steel'],
  ['chrome', 'chrome', 'chrome'],
  ['gold', 'brass', 'brass'],
  ['white', 'android', 'white'],
];

const HAIR_STYLE_WORDS: [HairStyle, string[]][] = [
  ['none', ['bald', 'shaved head', 'hairless', 'no hair']],
  ['buzz', ['buzz cut', 'buzzcut', 'crew cut', 'shaved', 'military haircut']],
  ['ponytail', ['ponytail', 'pony tail']],
  ['bun', ['bun', 'hair bun']],
  ['mohawk', ['mohawk', 'mohican']],
  ['afro', ['afro']],
  ['braids', ['braids', 'braided', 'dreadlocks', 'dreads', 'pigtails']],
  ['long', ['long hair', 'long-haired', 'flowing hair']],
  ['messy', ['messy hair', 'wild hair', 'unkempt', 'shaggy']],
  ['short', ['short hair', 'short-haired']],
];

const TOP_WORDS: [string, string[]][] = [
  ['labcoat', ['lab coat', 'labcoat', 'white coat']],
  ['scrubs', ['scrubs']],
  ['hazmat', ['hazmat', 'hazmat suit', 'biohazard suit']],
  ['camo', ['camo', 'camouflage', 'fatigues', 'combat uniform']],
  ['armour', ['armour', 'armor', 'armored', 'armoured', 'body armour', 'body armor', 'bulletproof vest', 'vest', 'plate']],
  ['uniform', ['uniform']],
  ['robe', ['robe', 'robes', 'cloak']],
  ['rags', ['rags', 'tattered', 'ragged clothes']],
  ['dress', ['dress', 'gown']],
  ['suit', ['suit', 'businessman', 'businesswoman', 'tuxedo']],
  ['hoodie', ['hoodie', 'sweatshirt']],
  ['jacket', ['jacket', 'coat']],
  ['tshirt', ['t-shirt', 'tshirt', 'tee']],
  ['shirt', ['shirt', 'blouse']],
  ['none', ['shirtless', 'topless', 'bare chested', 'bare-chested', 'naked']],
];
const BOTTOM_WORDS: [string, string[]][] = [
  ['jeans', ['jeans', 'denim']],
  ['shorts', ['shorts']],
  ['skirt', ['skirt']],
  ['cargo', ['cargo pants', 'cargo trousers', 'cargos']],
  ['trousers', ['trousers', 'pants', 'slacks']],
];
const HEAD_WORDS: [string, string[]][] = [
  ['gasmask', ['gas mask', 'gasmask', 'respirator']],
  ['surgical', ['surgical mask', 'face mask', 'surgical cap']],
  ['hardhat', ['hard hat', 'hardhat', 'safety helmet']],
  ['helmet', ['helmet', 'helmeted']],
  ['beret', ['beret']],
  ['cap', ['cap', 'baseball cap', 'police hat']],
  ['hood', ['hood', 'hooded']],
  ['wizard', ['pointed hat', 'wizard hat', 'witch hat']],
  ['crown', ['crown', 'king', 'queen']],
];
const EXTRA_WORDS: [Extra, string[]][] = [
  ['backpack', ['backpack', 'rucksack', 'pack']],
  ['belt', ['belt', 'utility belt']],
  ['glasses', ['glasses', 'spectacles']],
  ['goggles', ['goggles']],
  ['cape', ['cape', 'cloak']],
  ['badge', ['badge', 'id card', 'name tag']],
  ['shoulder-pads', ['shoulder pads', 'pauldrons']],
  ['tie', ['tie', 'necktie']],
  ['apron', ['apron']],
  ['bandolier', ['bandolier', 'ammo belt']],
];
const HELD_WORDS: [string, string[]][] = [
  ['launcher', ['rocket launcher', 'bazooka', 'launcher', 'rpg']],
  ['shotgun', ['shotgun']],
  ['smg', ['smg', 'submachine gun', 'sub-machine gun', 'uzi', 'machine pistol']],
  ['rifle', ['rifle', 'assault rifle', 'carbine', 'machine gun']],
  ['pistol', ['pistol', 'handgun', 'revolver', 'sidearm', 'gun']],
  ['sword', ['sword', 'katana', 'blade', 'sabre', 'saber']],
  ['machete', ['machete', 'cleaver']],
  ['axe', ['axe', 'hatchet', 'fire axe']],
  ['knife', ['knife', 'dagger', 'scalpel']],
  ['bat', ['bat', 'baseball bat', 'club']],
  ['pipe', ['pipe', 'crowbar', 'lead pipe']],
  ['staff', ['staff', 'wand', 'sceptre', 'scepter']],
  ['flashlight', ['flashlight', 'torch']],
  ['clipboard', ['clipboard', 'notebook', 'tablet']],
  ['wrench', ['wrench', 'spanner', 'tool']],
  ['syringe', ['syringe', 'needle']],
];
const ANIM_WORDS: [string, string[]][] = [
  ['idle', ['idle', 'standing']],
  ['walk', ['walk', 'walking']],
  ['run', ['run', 'running', 'sprint', 'sprinting']],
  ['attack', ['attack', 'attacking', 'melee', 'swing', 'punch', 'bite']],
  ['shoot', ['shoot', 'shooting', 'firing']],
  ['hurt', ['hurt', 'pain', 'taking damage', 'flinch']],
  ['stagger', ['stagger', 'staggering']],
  ['death', ['death', 'die', 'dying']],
  ['getup', ['get up', 'getting up', 'stand up']],
  ['jump', ['jump', 'jumping', 'leap']],
  ['talk', ['talk', 'talking', 'gesture', 'gesturing']],
  ['interact', ['interact', 'interacting', 'pressing buttons']],
  ['special', ['special', 'roar', 'roaring', 'charge', 'ability']],
];

/** Read plain words (and, from the Asset Studio, the item they were read as) into a character. */
export function readCharacter(text: string, itemId?: string): CharacterReading {
  const low = ` ${text.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()} `;
  const understood: string[] = [];
  const fixed = new Set<keyof CharacterSpec>();
  // The template.
  let template: CharacterTemplate | undefined;
  for (const [id, words] of TEMPLATE_WORDS) {
    const w = firstOf(low, words);
    if (w) {
      template = templateById(id);
      break;
    }
  }
  if (!template && itemId && ITEM_TEMPLATE[itemId]) template = templateById(ITEM_TEMPLATE[itemId]);
  template ??= templateById('npc')!;
  const sp: CharacterSpec = {
    ...template.spec,
    extras: [...template.spec.extras],
    animations: [...template.spec.animations],
  };
  understood.push(`Started from: ${template.name}.`);
  const set = <K extends keyof CharacterSpec>(k: K, v: CharacterSpec[K]) => {
    sp[k] = v;
    fixed.add(k);
  };

  // Species named outright (a "goblin", an "elf", a "bear") when the template is a near one.
  for (const s of SPECIES) {
    if (s.id === sp.species || s.id === 'human') continue;
    const w = s.words.find((x) => has(low, x));
    if (
      w &&
      (template.id === 'npc' ||
        template.id === 'npc-woman' ||
        template.id === 'mutant' ||
        template.id === 'dog' ||
        template.id === 'soldier' ||
        template.id === 'orc')
    ) {
      set('species', s.id);
      sp.skin = s.skin;
      if (s.id === 'goblin') sp.height = 0.7;
      if (!s.clothed) ((sp.top = 'none'), (sp.bottom = 'none'), (sp.shoes = 'none'));
      if (!s.hair) sp.hair = 'none';
      understood.push(`Body: ${s.name.toLowerCase()} ("${w}").`);
      break;
    }
  }

  // Who they are in the game.
  if (firstOf(low, ['friendly', 'ally', 'companion', 'helpful', 'kind'])) (set('role', 'friendly'), understood.push('Friendly to the player.'));
  else if (firstOf(low, ['neutral', 'civilian', 'bystander', 'innocent'])) (set('role', 'neutral'), understood.push('Neutral.'));
  else if (firstOf(low, ['elite', 'veteran', 'champion'])) (set('role', 'elite'), understood.push('An elite enemy.'));
  else if (firstOf(low, ['enemy', 'hostile', 'evil', 'villain', 'attacker'])) (set('role', 'hostile'), understood.push('Hostile.'));
  if (has(low, 'boss') && sp.role !== 'boss') set('role', 'boss');

  // Presentation, age, build, height.
  if (firstOf(low, ['androgynous', 'nonbinary', 'non-binary', 'enby'])) (set('presentation', 'neutral'), understood.push('Androgynous presentation.'));
  else if (
    firstOf(low, [
      'woman',
      'female',
      'girl',
      'lady',
      'she',
      'her',
      'heroine',
      'mother',
      'grandma',
      'grandmother',
      'witch',
      'queen',
      'businesswoman',
      'sorceress',
    ])
  ) {
    set('presentation', 'feminine');
    understood.push('Feminine presentation.');
  } else if (firstOf(low, ['man', 'male', 'guy', 'boy', 'he', 'his', 'gentleman', 'father', 'grandpa', 'grandfather', 'king', 'businessman'])) {
    set('presentation', 'masculine');
    understood.push('Masculine presentation.');
  }
  if (firstOf(low, ['child', 'kid', 'boy', 'girl', 'little girl', 'little boy'])) (set('age', 'child'), understood.push('A child.'));
  else if (firstOf(low, ['teen', 'teenager', 'young', 'youth'])) (set('age', 'young'), understood.push('Young.'));
  else if (firstOf(low, ['old', 'elderly', 'elder', 'aged', 'grandpa', 'grandma', 'grandfather', 'grandmother', 'senior'])) {
    set('age', 'elder');
    if (!fixed.has('hairColour')) sp.hairColour = '#8e8c88';
    understood.push('Older.');
  }
  if (firstOf(low, ['fat', 'heavy', 'heavyset', 'chubby', 'overweight', 'stocky', 'burly', 'portly', 'large']))
    (set('build', 'heavy'), understood.push('Heavy build.'));
  else if (firstOf(low, ['muscular', 'buff', 'strong', 'brawny', 'ripped', 'hulking', 'bulky'])) (set('build', 'muscular'), understood.push('Muscular build.'));
  else if (firstOf(low, ['thin', 'skinny', 'slim', 'slender', 'lanky', 'gaunt', 'emaciated', 'frail'])) (set('build', 'slim'), understood.push('Slim build.'));
  if (firstOf(low, ['giant', 'huge', 'enormous', 'massive', 'colossal'])) (set('height', Math.max(sp.height, 1.4)), understood.push('Very big.'));
  else if (firstOf(low, ['tall', 'towering'])) (set('height', Math.max(sp.height, 1.18)), understood.push('Tall.'));
  else if (firstOf(low, ['short', 'small', 'tiny', 'little', 'dwarf'])) (set('height', Math.min(sp.height, 0.85)), understood.push('Short.'));

  // Skin: only "<word> skin", "<word>-skinned", "skin <word>" (so "dark hair" is not skin).
  for (const [w, id, name] of [...SKIN_WORDS].sort((a, b) => b[0].length - a[0].length)) {
    const p = w.replace(/ /g, '[\\s-]+');
    if (new RegExp(`(^|[^a-z])${p}[\\s-]+(skin|skinned|complexion)`).test(low) || new RegExp(`skin[\\s-]+(tone[\\s-]+)?${p}($|[^a-z])`).test(low)) {
      set('skin', id);
      understood.push(`Skin: ${name}.`);
      break;
    }
  }
  const hex = /#([0-9a-f]{6})\s+skin|skin\s+#([0-9a-f]{6})/.exec(low);
  if (hex) set('skin', `#${hex[1] ?? hex[2]}`);

  // Hair.
  for (const [style, words] of HAIR_STYLE_WORDS) {
    // "long hair", and "long grey hair" or "long, messy hair" too.
    const w =
      firstOf(low, words) ??
      words.filter((x) => x.endsWith(' hair')).find((x) => new RegExp(`(^|[^a-z])${x.slice(0, -5)}(,?\\s+[a-z-]+){1,2}\\s+hair`).test(low));
    if (w) {
      set('hair', style);
      understood.push(style === 'none' ? 'Bald.' : `Hair: ${style}.`);
      break;
    }
  }
  if (firstOf(low, ['redhead', 'ginger']))
    (set('hairColour', '#a8401c'), fixed.has('hair') || sp.hair !== 'none' || set('hair', 'short'), understood.push('Red hair.'));
  else {
    const hc =
      HAIR_COLOURS.find((c) =>
        new RegExp(
          `(^|[^a-z])${c.name
            .toLowerCase()
            .replace(/^dyed /, '')
            .replace(/ /g, '[\\s-]+')}[\\s-]+(hair|haired)`,
        ).test(low),
      ) ?? (firstOf(low, ['blonde', 'blond']) ? HAIR_COLOURS.find((c) => c.id === 'blonde') : undefined);
    if (hc) {
      set('hairColour', hc.hex);
      if (sp.hair === 'none' && !fixed.has('hair')) sp.hair = 'short';
      understood.push(`Hair colour: ${hc.name.toLowerCase()}.`);
    }
  }
  if (firstOf(low, ['beard', 'bearded'])) (set('facialHair', 'beard'), understood.push('A beard.'));
  else if (firstOf(low, ['moustache', 'mustache', 'mustached', 'moustached'])) (set('facialHair', 'moustache'), understood.push('A moustache.'));
  else if (firstOf(low, ['stubble', 'unshaven'])) (set('facialHair', 'stubble'), understood.push('Stubble.'));

  // Clothes, and their colours.
  for (const [id, words] of TOP_WORDS) {
    const w = firstOf(low, words);
    if (w) {
      set('top', id);
      const top = {
        labcoat: '#e8eaec',
        scrubs: '#3c8c8a',
        hazmat: '#d8b830',
        camo: '#55603a',
        robe: '#4a2a5a',
        rags: '#6a604e',
        suit: '#262a32',
      } as Record<string, string>;
      if (top[id] && !fixed.has('topColour')) sp.topColour = top[id];
      const c = colourBefore(low, words);
      if (c) set('topColour', c);
      if (id === 'suit' && !fixed.has('bottom')) ((sp.bottom = 'trousers'), (sp.bottomColour = sp.topColour));
      understood.push(`Wearing: ${w}${c ? ' (that colour)' : ''}.`);
      break;
    }
  }
  for (const [id, words] of BOTTOM_WORDS) {
    const w = firstOf(low, words);
    if (w) {
      set('bottom', id);
      const c = colourBefore(low, words);
      if (c) set('bottomColour', c);
      understood.push(`Below: ${w}.`);
      break;
    }
  }
  if (firstOf(low, ['boots', 'boot'])) (set('shoes', 'boots'), understood.push('Boots.'));
  else if (firstOf(low, ['sneakers', 'trainers'])) (set('shoes', 'sneakers'), understood.push('Sneakers.'));
  else if (firstOf(low, ['barefoot', 'bare feet'])) (set('shoes', 'none'), understood.push('Barefoot.'));
  for (const [id, words] of HEAD_WORDS) {
    const w = firstOf(low, words);
    if (w) {
      set('head', id);
      const c = colourBefore(low, words);
      if (c) set('headColour', c);
      understood.push(`On the head: ${w}.`);
      break;
    }
  }
  for (const [id, words] of EXTRA_WORDS) {
    const w = firstOf(low, words);
    if (w && !sp.extras.includes(id)) {
      sp.extras.push(id);
      fixed.add('extras');
      understood.push(`With: ${w}.`);
    }
  }

  // What they hold.
  if (firstOf(low, ['unarmed', 'no weapon', 'empty handed', 'empty-handed', 'bare hands'])) (set('held', 'none'), understood.push('Holding nothing.'));
  else
    for (const [id, words] of HELD_WORDS) {
      const w = firstOf(low, words);
      if (w) {
        set('held', id);
        understood.push(`Holding: ${w}.`);
        if (['pistol', 'rifle', 'shotgun', 'smg', 'launcher', 'staff'].includes(id) && !sp.animations.includes('shoot')) sp.animations.push('shoot');
        if (
          !['flashlight', 'clipboard', 'syringe'].includes(id) &&
          !sp.animations.includes('attack') &&
          !['pistol', 'rifle', 'shotgun', 'smg', 'launcher'].includes(id)
        )
          sp.animations.push('attack');
        break;
      }
    }

  // A knight or warrior fights with a sword unless the words say otherwise; anything held that does not shoot has no firing animation.
  if (!fixed.has('held') && firstOf(low, ['knight', 'warrior', 'swordsman', 'samurai'])) ((sp.held = 'sword'), (sp.top = fixed.has('top') ? sp.top : 'armour'));
  if (
    (['knife', 'machete', 'axe', 'pipe', 'bat', 'sword', 'none', 'flashlight', 'clipboard', 'wrench', 'syringe'].includes(sp.held) && fixed.has('held')) ||
    ['sword'].includes(sp.held)
  ) {
    sp.animations = sp.animations.filter((a) => a !== 'shoot');
    if (sp.held !== 'none' && !sp.animations.includes('attack') && sp.role !== 'friendly' && sp.role !== 'neutral') sp.animations.push('attack');
  }

  // Eyes.
  const glow = /(?:^|[^a-z])(glowing\s+)?([a-z]+)\s+eyes/.exec(low);
  if (glow && COLOURS[glow[2]]) {
    set('eyes', glow[1] ? shadeHex(COLOURS[glow[2]], 1.5) : COLOURS[glow[2]]);
    understood.push(`${glow[1] ? 'Glowing ' : ''}${glow[2]} eyes.`);
  }

  // Condition.
  const lot = (words: string[]) =>
    firstOf(
      low,
      words.map((w) => `very ${w}`),
    ) ||
    firstOf(
      low,
      words.map((w) => `covered in ${w}`),
    ) ||
    firstOf(
      low,
      words.map((w) => `${w}-covered`),
    ) ||
    firstOf(
      low,
      words.map((w) => `${w} covered`),
    )
      ? 3
      : 2;
  if (firstOf(low, ['bloody', 'bloodied', 'blood', 'blood-soaked', 'gory', 'bleeding']))
    (set('blood', lot(['bloody', 'blood'])), understood.push('Blood on them.'));
  if (firstOf(low, ['dirty', 'filthy', 'grimy', 'muddy', 'dusty', 'grubby'])) (set('dirt', lot(['dirty', 'filthy', 'mud'])), understood.push('Dirty.'));
  if (firstOf(low, ['damaged', 'torn', 'ragged', 'battered', 'wounded', 'injured', 'scarred', 'burned', 'burnt']))
    (set('damage', 2), understood.push('Damaged and worn.'));
  if (firstOf(low, ['clean', 'spotless', 'pristine'])) (set('dirt', 0), set('blood', 0), set('damage', 0), understood.push('Clean.'));

  // Directions and animations.
  if (/(^|[^a-z])(8|eight)[\s-]+(direction|directional|way|view)/.test(low)) (set('directions', 8), understood.push('8 directions.'));
  else if (/(^|[^a-z])(4|four)[\s-]+(direction|directional|way|view)/.test(low)) (set('directions', 4), understood.push('4 directions.'));
  else if (firstOf(low, ['front only', 'one direction', 'single view', 'one view'])) (set('directions', 1), understood.push('Front view only.'));
  const asked = ANIM_WORDS.filter(([, words]) => firstOf(low, words)).map(([id]) => id);
  for (const id of asked) if (!sp.animations.includes(id)) sp.animations.push(id);
  if (asked.length) (fixed.add('animations'), understood.push(`Animations asked for: ${asked.join(', ')}.`));

  sp.template = template.id;
  return { spec: sp, template, understood, fixed: [...fixed] };
}

/**
 * A variation: the same character described, with what the words left open picked differently (another skin tone,
 * hair, colours), so "a man" made four times gives four different men. Variation 0 is the template as read.
 */
export function varySpec(sp: CharacterSpec, fixed: readonly (keyof CharacterSpec)[], variation: number): CharacterSpec {
  if (variation <= 0) return sp;
  const out: CharacterSpec = {
    ...sp,
    extras: [...sp.extras],
    animations: [...sp.animations],
    seed: `${sp.seed}|v${variation}`,
  };
  let h = 2166136261;
  for (const ch of `${sp.template}|${variation}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 10000) / 10000;
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const species = SPECIES.find((s) => s.id === out.species);
  const people = SKINS.filter((s) => s.group === 'people').map((s) => s.id);
  if (!fixed.includes('skin') && species?.id === 'human') out.skin = pick(people);
  if (!fixed.includes('hairColour') && species?.hair) out.hairColour = pick(HAIR_COLOURS.slice(0, 9)).hex;
  if (!fixed.includes('hair') && species?.hair && out.hair !== 'none')
    out.hair = pick(
      out.presentation === 'feminine'
        ? (['long', 'ponytail', 'bun', 'braids', 'short', 'afro'] as const)
        : (['short', 'buzz', 'messy', 'afro', 'short', 'none'] as const),
    );
  if (!fixed.includes('facialHair') && species?.hair && out.presentation === 'masculine' && out.age !== 'child')
    out.facialHair = pick(['none', 'none', 'stubble', 'beard', 'moustache'] as const);
  if (!fixed.includes('presentation') && (sp.template === 'npc' || sp.template === 'npc-woman') && r() < 0.3) out.presentation = 'neutral';
  if (!fixed.includes('build')) out.build = pick(['average', 'average', 'slim', 'heavy', 'muscular'] as const);
  const cloth = ['#5a6a7a', '#7a2a2a', '#2a4a7a', '#3a5a3a', '#6a5a3a', '#2a2a2e', '#8a7a5a', '#5a3a6a', '#a86a2a', '#c8ccd0'];
  if (!fixed.includes('topColour') && ['tshirt', 'shirt', 'hoodie', 'jacket'].includes(out.top)) out.topColour = pick(cloth);
  if (!fixed.includes('bottomColour') && ['jeans', 'trousers', 'shorts', 'skirt'].includes(out.bottom))
    out.bottomColour = pick(['#34507a', '#2e3440', '#4c5236', '#3a2a1c', '#5a5040']);
  if (!fixed.includes('top') && (sp.template === 'npc' || sp.template === 'npc-woman')) out.top = pick(['tshirt', 'shirt', 'hoodie', 'jacket'] as const);
  return out;
}

export { BASE_SPEC };
