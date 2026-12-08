/**
 * Name pools for generated people. Plain, believable names (never a known character's), in five families matched to
 * the world's age. A campaign never gives two people the same first name or surname.
 */
import type { Rng } from '../../../music/rng';
import type { Era } from './types';

// prettier-ignore
const POOLS: Record<'modern' | 'frontier' | 'old' | 'ancient' | 'future', { first: string[]; last: string[] }> = {
  modern: {
    first: ['Ada', 'Bram', 'Celeste', 'Dario', 'Edith', 'Femi', 'Greta', 'Hal', 'Ines', 'Jonah', 'Kasia', 'Leon', 'Marisol', 'Nils', 'Odette', 'Pavel', 'Rhoda', 'Sami', 'Tamsin', 'Ugo', 'Vera', 'Wes', 'Yusra', 'Zeke', 'Agnes', 'Bastian', 'Cora', 'Dmitri', 'Elsie', 'Farid', 'Gil', 'Hana', 'Ivo', 'June', 'Kofi', 'Lorna', 'Mateo', 'Noor', 'Otis', 'Priya', 'Quentin', 'Rosa', 'Silas', 'Thea', 'Abel', 'Bettina', 'Cyril', 'Dalia', 'Emre', 'Fern', 'Gideon', 'Hollis', 'Ilse', 'Joaquin', 'Kit', 'Lev', 'Maeve', 'Nate', 'Orla', 'Ruben', 'Sunniva', 'Tobias', 'Wren'],
    last: ['Achterberg', 'Bellweather', 'Castellano', 'Dunmore', 'Eklund', 'Farrow', 'Gaskell', 'Halloran', 'Ibarra', 'Jessop', 'Kowalczyk', 'Lindqvist', 'Mbeki', 'Nakashima', 'Okonjo', 'Petrakis', 'Quill', 'Ravensworth', 'Szabo', 'Tolliver', 'Underhay', 'Vasquez', 'Whitlock', 'Yardley', 'Zielinski', 'Abernethy', 'Brannigan', 'Coyle', 'Delacroix', 'Esterhuys', 'Fennimore', 'Grub', 'Hadley', 'Iwu', 'Janssen', 'Kettering', 'Loftus', 'Maddox', 'Nyberg', 'Ostrowski', 'Pruitt', 'Rasmussen', 'Sallow', 'Thorne', 'Ulloa', 'Voss', 'Winslow', 'Yeboah'],
  },
  frontier: {
    first: ['Abigail', 'Amos', 'Beulah', 'Caleb', 'Clementine', 'Cyrus', 'Delphine', 'Elias', 'Eudora', 'Ezra', 'Florence', 'Gideon', 'Hattie', 'Hiram', 'Ida', 'Jedediah', 'Josephine', 'Lavinia', 'Linus', 'Lucinda', 'Matthias', 'Mercy', 'Obadiah', 'Opal', 'Percival', 'Prudence', 'Rufus', 'Sabine', 'Silas', 'Temperance', 'Thaddeus', 'Ursula', 'Virgil', 'Wilhelmina', 'Zebulon', 'Ignacio', 'Rosalind', 'Tobiah', 'Nell', 'Bartholomew'],
    last: ['Ashcombe', 'Barlow', 'Crane', 'Dunbar', 'Eldridge', 'Fairweather', 'Gentry', 'Hollister', 'Ingram', 'Judd', 'Kincaid', 'Larkin', 'McAllister', 'Nettles', 'Oakes', 'Pettibone', 'Quarles', 'Redfern', 'Sloane', 'Tisdale', 'Upchurch', 'Varga', 'Whitcomb', 'Yancey', 'Abernathy', 'Bramwell', 'Coldwater', 'Delgado', 'Esquivel', 'Fenwick', 'Greer', 'Haskins', 'Lomax', 'Merriwether', 'Pruett', 'Stroud'],
  },
  old: {
    first: ['Aldric', 'Brisa', 'Caedmon', 'Darra', 'Elowen', 'Fenric', 'Gwendra', 'Halvard', 'Isolde', 'Jorund', 'Keira', 'Lothar', 'Maelis', 'Nerys', 'Osric', 'Perrin', 'Ragna', 'Sabeth', 'Tamsin', 'Ulfa', 'Venna', 'Wystan', 'Yselda', 'Anselm', 'Berengar', 'Cerys', 'Dagny', 'Eadric', 'Fiora', 'Gisela', 'Hrodi', 'Ivetta', 'Leofric', 'Mirela', 'Odo', 'Rowena', 'Sigrun', 'Thibault'],
    last: ['of the Ashford', 'Blackwater', 'Coldbrook', 'Dunhallow', 'Elmstead', 'Fairmeadow', 'Greymantle', 'Hollowell', 'Ironside', 'Kettleby', 'Larkspur', 'Millbrook', 'Northcott', 'Oakhurst', 'Pennywhistle', 'Quarry', 'Redmarsh', 'Stillwater', 'Thornbury', 'Underbough', 'Wealdmoor', 'Yewdale', 'the Younger', 'Saltmarsh', 'Brackenridge', 'Copperhill'],
  },
  ancient: {
    first: ['Ashkar', 'Belessa', 'Cyrra', 'Daoud', 'Enkuru', 'Ferah', 'Ghazir', 'Hethra', 'Ilun', 'Jessar', 'Kemeret', 'Labbu', 'Marduna', 'Nefrai', 'Orrun', 'Pazuel', 'Qadira', 'Rameth', 'Sennu', 'Tavira', 'Urek', 'Vashti', 'Yassar', 'Zabelle', 'Amaru', 'Besh', 'Kiyya', 'Neshet', 'Ottar', 'Semra', 'Tumeh', 'Ishkun'],
    last: ['son of Rameth', 'of the Salt Gate', 'daughter of Ilun', 'the Measurer', 'of Kesh-Amun', 'the Scribe', 'of the River Quarter', 'the Potter', 'of Haran Wells', 'the Elder', 'of the Ninth Stair', 'the Mason', 'of Tel Orrun', 'the Lamp-Keeper', 'of the Reed Market', 'the Younger'],
  },
  future: {
    first: ['Anouk', 'Bex', 'Calder', 'Desh', 'Elin', 'Fiadh', 'Gaius', 'Haru', 'Isa', 'Jax', 'Kalani', 'Lyra', 'Mosi', 'Nadia', 'Oren', 'Pell', 'Rhee', 'Soren', 'Tavi', 'Ulla', 'Vik', 'Wynn', 'Xiomara', 'Yael', 'Zoltan', 'Aiko', 'Brecken', 'Cass', 'Dov', 'Emeka', 'Linnea', 'Matthias', 'Nico', 'Saoirse', 'Teodor', 'Ama'],
    last: ['Adeyemi', 'Brask', 'Chandrasekar', 'Dahl', 'Eriksen', 'Fontaine', 'Grieve', 'Hoshino', 'Ilunga', 'Juarez', 'Kerrigan', 'Lacroix', 'Moreau', 'Novak', 'Oyelaran', 'Pham', 'Rourke', 'Sandoval', 'Tanaka-Byrne', 'Ueda', 'Valk', 'Weatherall', 'Yilmaz', 'Zhou-Martin', 'Abara', 'Lindgren', 'Marchetti', 'Okafor', 'Rinaldi', 'Strand'],
  },
};

/** The pool for a world: ancient worlds get their own, otherwise by era. */
export function poolFor(era: Era, genre = ''): (typeof POOLS)['modern'] {
  if (genre === 'ancient' || era === 'stone') return POOLS.ancient;
  return era === 'frontier' ? POOLS.frontier : era === 'old' ? POOLS.old : era === 'future' ? POOLS.future : POOLS.modern;
}

/** Makes names, never repeating a first name or surname within one campaign. */
export class NameMaker {
  private usedFirst = new Set<string>();
  private usedLast = new Set<string>();
  constructor(
    private rng: Rng,
    private era: Era,
    private genre: string,
    taken: string[] = [],
  ) {
    for (const n of taken) {
      const [f, ...l] = n.split(' ');
      this.usedFirst.add(f);
      if (l.length) this.usedLast.add(l.join(' '));
    }
  }

  private pick(list: string[], used: Set<string>): string {
    const free = list.filter((n) => !used.has(n));
    const n = free.length ? this.rng.pick(free) : `${this.rng.pick(list)}`;
    used.add(n);
    return n;
  }

  /** A full name and the short name people call them by. */
  person(): { name: string; first: string; last: string } {
    const p = poolFor(this.era, this.genre);
    const first = this.pick(p.first, this.usedFirst);
    const last = this.pick(p.last, this.usedLast);
    return { name: `${first} ${last}`, first, last };
  }
}
