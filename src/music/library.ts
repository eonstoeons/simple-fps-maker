/**
 * Built-in tracks: ready-made recipes covering every mood and genre, plus
 * tracks for the game's usual places (hospital, demon base, bunker, station,
 * keep, frozen outpost, title screen, boss fight). Each is only a recipe, so
 * the whole library is a few kilobytes.
 */
import type { GenreId, MoodId, MusicRecipe } from './types';

export interface LibraryTrack {
  id: string;
  name: string;
  description: string;
  tags: string[];
  recipe: MusicRecipe;
}

function t(
  id: string,
  name: string,
  description: string,
  tags: string[],
  genre: GenreId,
  mood: MoodId,
  intensity: number,
  seed: number,
  extra: Partial<MusicRecipe> = {},
): LibraryTrack {
  return { id, name, description, tags: [genre, mood, ...tags], recipe: { v: 1, name, seed, mood, genre, intensity, ...extra } };
}

export const MUSIC_LIBRARY: readonly LibraryTrack[] = [
  // Places the game's templates use.
  t(
    'hospital-ward',
    'Ward 13',
    'Abandoned hospital: a hum under everything, a broken music box, a choir that arrives when danger does.',
    ['hospital', 'explore'],
    'horror',
    'dread',
    0.3,
    1301,
    {
      key: 'C#',
      scale: 'phrygian',
    },
  ),
  t(
    'demon-base',
    'Furnace Below',
    'Demon base: grinding industrial rhythm, distorted bass, clanking metal.',
    ['demon base', 'hell', 'combat'],
    'industrial',
    'driving',
    0.75,
    6660,
    {
      key: 'E',
      scale: 'phrygian',
    },
  ),
  t(
    'military-bunker',
    'Bunker Nine',
    'Military bunker: a quiet march that tightens into snare and brass.',
    ['bunker', 'military base'],
    'military',
    'tense',
    0.5,
    909,
    { key: 'D' },
  ),
  t(
    'scifi-station',
    'Orbital Drift',
    'Space station: glassy pads and bubbling arpeggios, electronic drums in the top layer.',
    ['space station', 'explore'],
    'scifi',
    'mysterious',
    0.4,
    4242,
    {
      scale: 'dorian',
    },
  ),
  t(
    'fantasy-keep',
    'The Old Keep',
    'Castle keep: harp and flute over a drone, horns and drums when blades come out.',
    ['castle', 'keep', 'explore'],
    'fantasy',
    'mysterious',
    0.4,
    1066,
    {
      key: 'D',
      scale: 'dorian',
    },
  ),
  t(
    'frozen-outpost',
    'Whiteout',
    'Frozen outpost: wind, a low drone, a lonely electric piano, a clock ticking.',
    ['snow', 'outpost', 'survival'],
    'survival',
    'eerie',
    0.35,
    3131,
  ),
  t('title-theme', 'Title Screen', 'A title theme: warm pad and piano tune, building to drums and brass.', ['title', 'menu'], 'menu', 'heroic', 0.5, 2024),
  t(
    'boss-fight',
    'The Gatekeeper',
    'Boss fight: fast metal chugs, double kick, a screaming synth-guitar lead.',
    ['boss', 'combat'],
    'action',
    'frantic',
    0.95,
    13,
    { key: 'C#' },
  ),

  // Retro 90s FPS.
  t(
    'blast-radius',
    'Blast Radius',
    'Tracker-style shooter music: crunchy drums, chip arpeggios, chugging guitar.',
    ['combat', 'classic'],
    'retro',
    'driving',
    0.8,
    1993,
    { key: 'E' },
  ),
  t('tech-base', 'Tech Base', 'Tracker-style tension for corridors and computer rooms.', ['base', 'explore'], 'retro', 'tense', 0.55, 1994),
  t('sewer-crawl', 'Sewer Crawl', 'A shuffling tracker groove for drains and tunnels.', ['sewer', 'explore'], 'retro', 'mysterious', 0.4, 1995, {
    swing: 0.35,
  }),
  t('last-stand', 'Last Stand', 'Flat-out tracker metal for the final fight.', ['combat', 'boss'], 'retro', 'frantic', 0.95, 1996),

  // Action rock / metal.
  t('arena-of-ash', 'Arena of Ash', 'Heroic synth metal for big open fights.', ['arena', 'combat'], 'action', 'heroic', 0.85, 777, { scale: 'mixolydian' }),
  t('steel-rain', 'Steel Rain', 'Driving rock for running and gunning.', ['combat'], 'action', 'driving', 0.8, 2112),
  t('hell-gate', 'Hell Gate', 'Slow, heavy Phrygian riffs for the gates of hell.', ['hell', 'combat'], 'action', 'dread', 0.7, 666, {
    scale: 'phrygian',
    tempo: 126,
  }),

  // Military.
  t('march-of-iron', 'March of Iron', 'A proud march: snare, timpani and brass.', ['military', 'combat'], 'military', 'heroic', 0.7, 1812),
  t('victory-parade', 'Victory Parade', 'Bright major march for winning.', ['victory', 'military'], 'military', 'triumphant', 0.7, 1945, { scale: 'major' }),
  t('beachhead', 'Beachhead', 'A frantic battle march.', ['military', 'combat'], 'military', 'frantic', 0.9, 1944),
  t('fallen-comrades', 'Fallen Comrades', 'A slow lament with flute and strings.', ['military', 'sad'], 'military', 'sad', 0.2, 1918),

  // Sci-fi.
  t('neon-corridor', 'Neon Corridor', 'Driving synth arpeggios and electronic drums.', ['space', 'combat'], 'scifi', 'driving', 0.75, 2077),
  t('lost-signal', 'Lost Signal', 'A drifting, eerie transmission from deep space.', ['space', 'explore'], 'scifi', 'eerie', 0.3, 1977),
  t('reactor-breach', 'Reactor Breach', 'Alarm-paced synth action.', ['space', 'combat', 'escape'], 'scifi', 'frantic', 0.9, 3000),
  t('starfall', 'Starfall', 'Bright Lydian synths for a triumphant moment.', ['space', 'victory'], 'scifi', 'triumphant', 0.6, 4000, { scale: 'lydian' }),
  t('hydroponics-bay', 'Hydroponics Bay', 'Calm glassy pads and slow bells.', ['space', 'safe room'], 'scifi', 'calm', 0.15, 5000),

  // Fantasy.
  t('the-hearth', 'The Hearth', 'A calm tavern tune for safe places.', ['tavern', 'safe room'], 'fantasy', 'calm', 0.2, 1200, { scale: 'major' }),
  t('dragon-pass', 'Dragon Pass', 'A heroic Mixolydian charge.', ['mountain', 'combat'], 'fantasy', 'heroic', 0.75, 1350, { scale: 'mixolydian' }),
  t('the-crypt', 'The Crypt', 'Dread in the catacombs: drone, choir and slow drums.', ['crypt', 'dungeon'], 'fantasy', 'dread', 0.35, 1347),
  t('ruins-in-rain', 'Ruins in the Rain', 'A sad modal tune on harp and flute.', ['ruins', 'sad'], 'fantasy', 'sad', 0.2, 1415),

  // Horror.
  t('the-basement', 'The Basement', 'Eerie: an out-of-tune music box and a metal howl.', ['house', 'explore'], 'horror', 'eerie', 0.25, 1408),
  t('something-follows', 'Something Follows', 'A horror chase: pounding drums and rushing strings.', ['chase', 'combat'], 'horror', 'frantic', 0.8, 1666),
  t('requiem', 'Requiem', 'A sad, slow horror lament with choir.', ['church', 'sad'], 'horror', 'sad', 0.3, 1791),

  // Industrial.
  t('assembly-line', 'Assembly Line', 'Machines working in a rhythm: tense industrial.', ['factory', 'explore'], 'industrial', 'tense', 0.55, 1913),
  t('blood-forge', 'Blood Forge', 'Slow, heavy industrial dread.', ['forge', 'hell'], 'industrial', 'dread', 0.5, 1666 + 1),

  // Survival.
  t('last-light', 'Last Light', 'Sad and sparse, for the end of a long night.', ['survival', 'sad'], 'survival', 'sad', 0.25, 2001),
  t('the-hunt', 'The Hunt', 'Being tracked: ticking, heartbeat, a low pulse.', ['survival', 'stealth'], 'survival', 'tense', 0.6, 2002),

  // Menus.
  t('quiet-menu', 'Quiet Menu', 'A calm pause or options screen.', ['menu', 'pause'], 'menu', 'calm', 0.2, 100),
  t('dark-menu', 'Dark Menu', 'A mysterious title screen for a darker game.', ['menu', 'title'], 'menu', 'mysterious', 0.3, 101),
  t('end-credits', 'End Credits', 'A triumphant theme to roll the credits.', ['credits', 'victory'], 'menu', 'triumphant', 0.6, 102),

  // Wild country and prehistoric adventure.
  t(
    'wild-country',
    'Wild Country',
    'Wildlife and open land: a gentle flute over a harp and hand drums.',
    ['wildlife', 'jungle', 'nature', 'explore'],
    'fantasy',
    'calm',
    0.35,
    1859,
    { scale: 'pentatonic-major', instruments: { melody: 'flute', arp: 'harp' } },
  ),
  t(
    'first-hunters',
    'First Hunters',
    'Prehistoric adventure: pounding hand drums and a bold horn tune across a wide valley.',
    ['prehistoric', 'dinosaur', 'adventure', 'combat'],
    'fantasy',
    'driving',
    0.7,
    65000,
    { key: 'E', scale: 'pentatonic-minor', instruments: { lead: 'brass', drums: 'kit-folk' } },
  ),
];
