/**
 * Original names from syllables and small word lists: people, places, regions and groups, in a style per world
 * (modern, frontier, old-world, ancient, future, wild, infernal). Family names, place roots and invented words are
 * built from syllables, so they are new; the originality check turns away anything that is or respells a known game,
 * film, book or brand name, and every name is unique within a campaign.
 */
import { Rng } from '../../music/rng';
import { checkName, checkText } from '../originality/check';
import { originalName } from '../originality';

const ORDINALS = ['Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

export type NameStyle = 'modern' | 'frontier' | 'old' | 'ancient' | 'future' | 'wild' | 'infernal';

/**
 * The first well-known name (or famous phrase) from another work in a text, or null. This is the shared originality
 * check (src/project/originality: hashed lists, light respellings too), so no such names are written in this code.
 */
export function forbiddenInText(text: string): string | null {
  const f = checkText(text).find((x) => x.severity !== 'low');
  return f ? f.why : null;
}

/**
 * Why a name may not be used (it is, contains or respells a well-known name), or null when it is original. A list of
 * names (a JSON array, lines, commas) is checked a name at a time, so two names side by side are never read as one.
 */
export function hasForbidden(text: string): string | null {
  const parts = text
    .split(/["[\]{};,\r\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  for (const name of parts.length ? parts : [text]) {
    const f = checkName(name)[0];
    if (f) return f.why;
  }
  return null;
}

// ---------------------------------------------------------------- syllables

const SYL: Record<NameStyle, { a: string[]; b: string[]; c: string[] }> = {
  modern: {
    a: [
      'Ar',
      'Bel',
      'Cal',
      'Dor',
      'Ev',
      'Fen',
      'Gar',
      'Hal',
      'Ives',
      'Kel',
      'Lan',
      'Mar',
      'Nor',
      'Orr',
      'Pell',
      'Quin',
      'Ros',
      'Sel',
      'Tal',
      'Ul',
      'Var',
      'Wen',
      'Yar',
      'Bram',
      'Cor',
      'Dun',
      'Esk',
      'Hask',
      'Lov',
      'Mosk',
      'Pran',
      'Stav',
      'Thorn',
      'Wick',
      'Brann',
      'Holt',
    ],
    b: ['a', 'e', 'i', 'o', 'en', 'er', 'an', 'el', 'ar', 'is', 'ow', 'ett', 'ick', 'ard', 'ing', 'ley', 'by', 'ton', 'man', 'well'],
    c: [
      'son',
      'ley',
      'ford',
      'well',
      'ski',
      'ova',
      'ez',
      'ard',
      'ton',
      'man',
      'er',
      'ett',
      'ick',
      'ham',
      'by',
      'stead',
      'wood',
      'ridge',
      'mont',
      'ani',
      'ura',
      'ade',
      'ine',
    ],
  },
  frontier: {
    a: [
      'Abb',
      'Bar',
      'Cal',
      'Dell',
      'Ev',
      'Hol',
      'Jess',
      'Kin',
      'Lark',
      'Mead',
      'Nash',
      'Ott',
      'Pratt',
      'Rook',
      'Sab',
      'Tull',
      'Wade',
      'Yance',
      'Crane',
      'Fitch',
      'Gage',
      'Holt',
      'Lowe',
      'Pike',
    ],
    b: ['a', 'e', 'i', 'o', 'er', 'en', 'ing', 'ley', 'ard', 'ow'],
    c: ['ett', 'ley', 'ford', 'son', 'well', 'ard', 'er', 'by', 'wick', 'ham', 'ridge', 'stone', 'field', 'lock', 'more'],
  },
  old: {
    a: [
      'Ald',
      'Bran',
      'Cael',
      'Dra',
      'Ed',
      'Fen',
      'Gal',
      'Hal',
      'Isen',
      'Jor',
      'Kae',
      'Lor',
      'Mor',
      'Ned',
      'Os',
      'Per',
      'Ros',
      'Ser',
      'Tam',
      'Ul',
      'Vey',
      'Wyn',
      'Yse',
      'Thal',
      'Bel',
      'Cor',
      'Ess',
      'Rhun',
    ],
    b: ['a', 'e', 'i', 'o', 'ae', 'en', 'ar', 'el', 'or', 'ith', 'ow', 'ry', 'an'],
    c: ['ric', 'wen', 'mar', 'dred', 'ys', 'ain', 'eth', 'ion', 'wyn', 'ard', 'ast', 'iel', 'ora', 'is', 'ane', 'old', 'mund', 'ra', 'el', 'ith'],
  },
  ancient: {
    a: ['Ash', 'Ba', 'Ka', 'Da', 'Ne', 'Ish', 'Ma', 'Ta', 'Sa', 'Ur', 'Ze', 'Hu', 'Pe', 'Ar', 'Ke', 'Oro', 'Ixa', 'Tla', 'Qe', 'Nab', 'Sen', 'Iri'],
    b: ['a', 'e', 'i', 'u', 'ra', 'shi', 'ne', 'ka', 'tu', 'me', 'lo', 'ze', 'ha', 'ri'],
    c: ['net', 'ar', 'eph', 'ash', 'ul', 'tes', 'ion', 'ra', 'kan', 'tal', 'mos', 'ek', 'ia', 'on', 'uk', 'ith', 'ec', 'otl', 'ani'],
  },
  future: {
    a: [
      'Ax',
      'Cyr',
      'Dex',
      'Ez',
      'Ky',
      'Lio',
      'Mira',
      'Nyx',
      'Ory',
      'Pax',
      'Rho',
      'Sol',
      'Tav',
      'Vex',
      'Xan',
      'Yel',
      'Zev',
      'Ari',
      'Cas',
      'Ilo',
      'Juno',
      'Kes',
    ],
    b: ['a', 'e', 'i', 'o', 'en', 'ar', 'is', 'el', 'on', 'ix'],
    c: ['ra', 'on', 'is', 'ex', 'ane', 'ova', 'ett', 'ian', 'ari', 'ux', 'el', 'ine', 'ko', 'ren', 'vos'],
  },
  wild: {
    a: ['Ak', 'Bo', 'Da', 'Gu', 'Ha', 'Ka', 'Lu', 'Mo', 'Na', 'Ru', 'Ta', 'Wu', 'Yo', 'Sha', 'Tok', 'Um'],
    b: ['a', 'o', 'u', 'e', 'ka', 'ro', 'na', 'ti'],
    c: ['k', 'ru', 'na', 'ok', 'ta', 'um', 'ai', 'ek', 'ho', 'ri'],
  },
  infernal: {
    a: ['Az', 'Bel', 'Gor', 'Kar', 'Mal', 'Mor', 'Nar', 'Os', 'Ruk', 'Sar', 'Thul', 'Vor', 'Xul', 'Zag', 'Ghar', 'Uth'],
    b: ['a', 'e', 'o', 'u', 'ag', 'ok', 'ul', 'ir', 'ax', 'oth'],
    c: ['oth', 'ax', 'ul', 'gor', 'mesh', 'rath', 'zul', 'ek', 'naar', 'gath', 'ith', 'orn'],
  },
};

const GIVEN: Record<NameStyle, string[]> = {
  modern: [
    'Ada',
    'Amir',
    'Ana',
    'Ben',
    'Bea',
    'Caleb',
    'Chen',
    'Dara',
    'Dev',
    'Elena',
    'Emeka',
    'Farah',
    'Felix',
    'Greta',
    'Hana',
    'Hugo',
    'Ines',
    'Ivan',
    'Jonah',
    'Jun',
    'Kai',
    'Kira',
    'Leon',
    'Lina',
    'Malik',
    'Mara',
    'Nadia',
    'Noor',
    'Omar',
    'Orla',
    'Pavel',
    'Priya',
    'Rafael',
    'Rhea',
    'Sam',
    'Sana',
    'Tariq',
    'Tess',
    'Uma',
    'Vera',
    'Wes',
    'Yusuf',
    'Zoe',
    'Alma',
    'Bo',
    'Cass',
    'Dmitri',
    'Esme',
    'Gil',
    'Idris',
    'June',
    'Kofi',
    'Lucia',
    'Mateo',
    'Nell',
    'Otto',
    'Paz',
    'Ruth',
    'Silas',
    'Tomas',
    'Vida',
    'Wren',
    'Ximena',
    'Yara',
    'Abe',
    'Bryn',
    'Della',
    'Eli',
    'Fen',
    'Hollis',
    'Ike',
    'Joss',
  ],
  frontier: [
    'Abigail',
    'Amos',
    'Augusta',
    'Bess',
    'Calvin',
    'Clara',
    'Cyrus',
    'Delia',
    'Ezra',
    'Flora',
    'Gideon',
    'Hattie',
    'Hiram',
    'Ida',
    'Josiah',
    'Lettie',
    'Lucius',
    'Mabel',
    'Mercy',
    'Nathaniel',
    'Obadiah',
    'Opal',
    'Prudence',
    'Rufus',
    'Ruth',
    'Silas',
    'Tobias',
    'Verna',
    'Wiley',
    'Zeb',
    'Alma',
    'Booker',
    'Cora',
    'Elias',
    'Esther',
    'Harlan',
    'Inez',
    'Jubal',
    'Leora',
    'Moses',
    'Nettie',
    'Orrin',
    'Pearl',
    'Quincy',
    'Rosa',
    'Thaddeus',
    'Viola',
    'Walt',
  ],
  old: [],
  ancient: [],
  future: [
    'Ada',
    'Ari',
    'Bex',
    'Cato',
    'Dax',
    'Edda',
    'Faye',
    'Ilse',
    'Ivo',
    'Juno',
    'Kenji',
    'Lark',
    'Mika',
    'Nova',
    'Odile',
    'Pell',
    'Quill',
    'Rasa',
    'Sol',
    'Tamsin',
    'Ugo',
    'Vash',
    'Wynn',
    'Yuki',
    'Zara',
    'Oren',
    'Sela',
    'Teo',
    'Imre',
    'Neve',
    'Aksel',
    'Bren',
    'Cyra',
    'Dagny',
    'Eero',
    'Hale',
  ],
  wild: [],
  infernal: [],
};

const ROLE_TITLES_MODERN = ['Dr.', 'Sgt.', 'Cpl.', 'Lt.', 'Capt.', 'Nurse', 'Officer', 'Deputy', 'Prof.', 'Chief'];

/** Modern endings that make a surname ("Kowalski", "Morales"), not a town or a gang. */
const SURNAME_END = /(ski|ova|ez|ani|ura|ade|ine)$/i;
/** Famous real towns a root can spell by chance ("Nash" + "ville"): an invented world never lands in one. */
const FAMOUS_TOWNS = new Set(
  'nashville margate bradford ashford oxford guildford hartford stratford watford salford boston preston brighton kingston swindon durham ramsgate stockport bridgeport hollywood springfield sheffield wakefield chesterfield knoxville louisville lancaster halifax dover'.split(
    ' ',
  ),
);

/** A name generator for one campaign: every name it gives is new in that campaign and passes the blocklist. */
export class Namer {
  private used = new Set<string>();
  private usedGiven = new Set<string>();
  private usedFamily = new Set<string>();
  constructor(private rng: Rng) {}

  /** Mark names as taken (kept characters and places when regenerating). */
  reserve(names: string[]): void {
    for (const n of names) {
      this.used.add(n.toLowerCase());
      const parts = n.split(' ');
      if (parts.length > 1) {
        this.usedGiven.add(parts[0].toLowerCase());
        this.usedFamily.add(parts[parts.length - 1].toLowerCase());
      }
    }
  }

  private ok(name: string): boolean {
    return !!name && !this.used.has(name.toLowerCase()) && !hasForbidden(name);
  }

  /**
   * A name `make` makes that is free and passes the originality check; else (all taken) one `other` makes: a real
   * name of another shape, never a placeholder with a number ("Place 2" must not reach the story).
   */
  private take(make: () => string, other: (attempt: number) => string, longer?: () => string): string {
    for (let k = 0; k < 80; k++) {
      const n = longer && k >= 40 ? longer() : make();
      if (this.ok(n)) {
        this.used.add(n.toLowerCase());
        return n;
      }
    }
    const r = originalName((a) => {
      for (let k = 0; k < 40; k++) {
        const n = other(a * 40 + k);
        if (n && !this.used.has(n.toLowerCase())) return n;
      }
      return '';
    }, 40);
    // Never in practice (thousands of invented words); still a name, its number in words.
    const n = r.ok && r.name ? r.name : `${other(0)} the ${ORDINALS[this.used.size % ORDINALS.length]}`;
    this.used.add(n.toLowerCase());
    return n;
  }

  /** An invented word in a style: 2 or 3 syllables. */
  word(style: NameStyle, syllables = 2): string {
    const s = SYL[style];
    const r = this.rng;
    let w = r.pick(s.a);
    if (syllables >= 3) w += r.pick(s.b);
    w += r.pick(s.c);
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }

  family(style: NameStyle): string {
    const st: NameStyle = style === 'wild' || style === 'infernal' ? 'modern' : style;
    for (let k = 0; k < 40; k++) {
      const f = this.word(st, this.rng.chance(0.3) ? 3 : 2);
      if (f.length >= 4 && !this.usedFamily.has(f.toLowerCase()) && !hasForbidden(f)) {
        this.usedFamily.add(f.toLowerCase());
        return f;
      }
    }
    return this.word(st, 3);
  }

  given(style: NameStyle): string {
    const list = GIVEN[style];
    if (!list.length) return this.word(style, this.rng.chance(0.4) ? 3 : 2);
    const free = list.filter((g) => !this.usedGiven.has(g.toLowerCase()));
    const g = this.rng.pick(free.length ? free : list);
    this.usedGiven.add(g.toLowerCase());
    return g;
  }

  /** A person: "Mara Kellett"; old and ancient styles: "Aldric of Venmar", "Ishara Tulkan". */
  person(style: NameStyle): string {
    return this.take(
      () => {
        if (style === 'old') return this.rng.chance(0.5) ? `${this.given('old')} ${this.family('old')}` : `${this.given('old')} of ${this.word('old', 2)}`;
        if (style === 'ancient') return `${this.given('ancient')} ${this.word('ancient', 2)}`;
        if (style === 'wild') return this.given('wild');
        if (style === 'infernal') return this.word('infernal', 3);
        return `${this.given(style)} ${this.family(style)}`;
      },
      (a) => (style === 'wild' || style === 'infernal' ? this.word(style, 3) : `${this.word(style, a < 20 ? 2 : 3)} ${this.word(style, 3)}`),
    );
  }

  /** An ordinary person's signature: "Nurse R. Okafor"-like, with a role title when one fits. */
  signature(style: NameStyle, title?: string): string {
    const fam = this.family(style);
    const initial = this.given(style).charAt(0);
    const t = title ?? (style === 'modern' || style === 'future' ? this.rng.pick(ROLE_TITLES_MODERN) : '');
    const st: NameStyle = style === 'wild' || style === 'infernal' ? 'modern' : style;
    return this.take(
      () => `${t ? `${t} ` : ''}${initial}. ${fam}`,
      (a) => `${t ? `${t} ` : ''}${this.word(st, 2).charAt(0)}. ${this.word(st, a < 20 ? 2 : 3)}`,
    );
  }

  /** A place root: "Pellbrook", "Tullwick". */
  placeRoot(style: NameStyle, beforeNoun = false): string {
    const st: NameStyle = style === 'wild' ? 'modern' : style;
    return this.take(
      () => this.rootTry(style, beforeNoun),
      () => this.word(st, 3),
    );
  }

  /** One try at a place root, not yet taken; '' when it doubles a part ("Wickwick"). */
  private rootTry(style: NameStyle, beforeNoun: boolean): string {
    const SUFFIX: Record<NameStyle, string[]> = {
      modern: ['brook', 'ford', 'field', 'haven', 'wick', 'ridge', 'mouth', 'ton', 'dale', 'mere', 'gate', 'port', 'stead', 'more', 'bury'],
      // A landform stands as its own word after a two-part root ("Calford Springs"), a town ending is joined on.
      frontier: ['ford', 'ton', 'ville', 'wick', ' Gulch', ' Creek', ' Springs', ' Flat', ' Butte', ' Rock', ' Wells', ' Bend', ' Crossing', ' Gap'],
      old: ['holm', 'mere', 'wald', 'march', 'dun', 'fell', 'keep', 'hollow', 'stow', 'garth', 'mor'],
      ancient: ['', 'ar', 'eph', 'ul', 'esh', 'an', 'is'],
      future: ['', ' Prime', ' Reach', ' Deep', ' Station', ' Gate', ' Verge'],
      wild: ['', 'ka', 'ru'],
      infernal: ['', 'oth', 'gul'],
    };
    // Before a noun of its own ("… Gulch", "… County"): a town ending, never a second landform.
    const TOWN: Partial<Record<NameStyle, string[]>> = {
      modern: ['ford', 'ton', 'wick', 'field', 'stead', 'bury', 'ham', 'by', 'well'],
      frontier: ['ford', 'ton', 'ville', 'field', 'wick', 'burg', 'ham', 'well'],
      old: ['holm', 'wald', 'dun', 'stow', 'garth', 'by', 'ford'],
      future: [''],
    };
    const st: NameStyle = style === 'wild' ? 'modern' : style;
    // Two parts at most: a first syllable and an ending that fits the genre ("Pell" + "brook", "Abb" + "creek").
    const suf = this.rng.pick((beforeNoun && TOWN[style]) || SUFFIX[style]);
    if (!suf) return this.word(st, 2);
    if (suf.startsWith(' ')) return `${this.plainWord(st, 2)}${suf}`;
    const a = this.rng.pick(SYL[st].a);
    if (a.toLowerCase().endsWith(suf) || suf.startsWith(a.toLowerCase())) return '';
    const r = (a + suf).replace(/(.)\1\1/g, '$1$1');
    return FAMOUS_TOWNS.has(r.toLowerCase()) ? '' : r;
  }

  /** A word for a place or a group ("the {word} Crew"): a modern one keeps to English endings, not a surname's. */
  private plainWord(style: NameStyle, syllables: number): string {
    let w = this.word(style, syllables);
    for (let k = 0; style === 'modern' && SURNAME_END.test(w) && k < 12; k++) w = this.word(style, syllables);
    return w;
  }

  /** A unique name from a template: `{root}` is replaced by a new place root. */
  from(template: string, style: NameStyle): string {
    // A root is taken only together with its name. A name that was all root ("{root}", a town by itself) used to be
    // turned away by its own root, 40 times, and became a three-part blend ("Stavoez"; STORY, CMP-12).
    let roots: string[] = [];
    const root = (beforeNoun: boolean): string => {
      for (let k = 0; k < 30; k++) {
        const r = this.rootTry(style, beforeNoun);
        if (this.ok(r) && !roots.includes(r)) {
          roots.push(r);
          return r;
        }
      }
      return this.word(style === 'wild' ? 'modern' : style, 3);
    };
    const make = (syl: number) => {
      roots = [];
      return template
        .replace(/\{root\}(?= [A-Z])/g, () => (syl > 2 ? this.word(style, syl) : root(true)))
        .replace(/\{root\}/g, () => (syl > 2 ? this.word(style, syl) : root(false)))
        .replace(/\{word\}/g, () => this.plainWord(style, syl));
    };
    // Many tries with two parts, then three.
    // All taken (a name with no {root}, like "North Gate"): the same name at a new place, "North Gate at Tullwick".
    const place: NameStyle = style === 'wild' ? 'modern' : style;
    const at = style === 'ancient' || style === 'infernal' ? 'of' : 'at';
    const name = this.take(
      () => make(2),
      (a) => `${make(3)} ${at} ${this.word(place, a < 20 ? 2 : 3).replace(/(.)\1\1/g, '$1$1')}`,
      () => make(3),
    );
    for (const r of roots) this.used.add(r.toLowerCase());
    return name;
  }

  /** A name picked from a list (unique in the campaign), or made from it when all are taken. */
  pick(list: readonly string[], style: NameStyle): string {
    const free = list.filter((n) => this.ok(n.replace(/\{root\}|\{word\}/g, '')) || /\{root\}|\{word\}/.test(n));
    const t = this.rng.pick(free.length ? free : list);
    return this.from(t, style);
  }
}
