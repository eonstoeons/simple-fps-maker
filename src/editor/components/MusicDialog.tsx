/**
 * The music window. "Built-in tunes": listen to the tunes that come with the app and use one
 * on the open map. "Make your own": pick a mood, a style and how much energy, listen, make
 * another one like it, and use it on the map or the title screen. Every tune is a small
 * recipe that the app turns into sound (src/music): no files, nothing online.
 */
import { Check, Dices, FolderPlus, LoaderCircle, Map as MapIcon, Monitor, Play, Search, Shuffle, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  MOODS,
  MUSIC_GENRES,
  MUSIC_LIBRARY,
  compose,
  freshSeed,
  recentPrints,
  rememberPrint,
  variation,
  type GenreId,
  type LibraryTrack,
  type MoodId,
  type MusicLayer,
  type MusicRecipe,
} from '../../music';
import { isMadeMusic } from '../../project/music';
import type { AssetMeta } from '../../project/types';
import { matchesSearch } from '../search';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented } from './controls';
import { PlainSelect } from './storyControls';

type Tab = 'library' | 'maker';

/**
 * Listen keys (store.previewing) for the maker's tune and the built-in ones. The key holds the
 * layer too, so hearing another layer starts a new preview rather than restarting the old one.
 */
const MAKER_KEY = 'music:maker';
const tuneKey = (id: string) => `music:tune:${id}`;
const listenKey = (base: string, layer: MusicLayer) => `${base}|${layer}`;

const LAYERS: { value: MusicLayer; label: string; tip: string }[] = [
  { value: 'full', label: 'Normal', tip: 'The tune as it is: its energy says how busy it gets' },
  { value: 'base', label: 'Calm', tip: 'What plays while the player explores' },
  { value: 'tension', label: 'Tension', tip: 'What plays when enemies are about' },
  { value: 'combat', label: 'Fight', tip: 'Everything at once, for a fight' },
];

const genreOf = (id: GenreId) => MUSIC_GENRES.find((g) => g.id === id) ?? MUSIC_GENRES[0];
const moodOf = (id: MoodId) => MOODS.find((m) => m.id === id) ?? MOODS[0];

/** A recipe as it sounds: everything but its name, in a fixed order. */
function soundOf(r: MusicRecipe): string {
  const rest: Record<string, unknown> = { ...r };
  delete rest.name;
  return JSON.stringify(
    Object.keys(rest)
      .filter((k) => rest[k] !== undefined)
      .sort()
      .map((k) => [k, rest[k]]),
  );
}

/** What the search looks at for each built-in tune: name, description, tags, mood and style. */
const SEARCH = new Map(
  MUSIC_LIBRARY.map((t) => [t.id, { name: t.name, tags: [t.description, ...t.tags, moodOf(t.recipe.mood).name, genreOf(t.recipe.genre).name] }]),
);
const LIB_SOUND = new Map(MUSIC_LIBRARY.map((t) => [t.id, soundOf(t.recipe)]));

/** The project's made tune with this name and sound, if it has one. */
function findTune(assets: readonly AssetMeta[], r: MusicRecipe): (AssetMeta & { recipe: MusicRecipe }) | undefined {
  const s = soundOf(r);
  return assets.find((a): a is AssetMeta & { recipe: MusicRecipe } => isMadeMusic(a) && a.recipe.name === r.name && soundOf(a.recipe) === s);
}

/** Words for a new tune's name: one from its mood, one from its style. */
const MOOD_WORDS: Record<MoodId, string[]> = {
  dread: ['Heavy', 'Sunken', 'Black'],
  tense: ['Uneasy', 'Restless', 'Narrow'],
  eerie: ['Strange', 'Hollow', 'Crooked'],
  sad: ['Lonely', 'Grey', 'Fading'],
  calm: ['Quiet', 'Still', 'Gentle'],
  heroic: ['Brave', 'Rising', 'Iron'],
  driving: ['Running', 'Rolling', 'Steady'],
  frantic: ['Wild', 'Burning', 'Breakneck'],
  mysterious: ['Hidden', 'Secret', 'Distant'],
  triumphant: ['Bright', 'Golden', 'Shining'],
};
const GENRE_WORDS: Record<GenreId, string[]> = {
  horror: ['Hallway', 'Cellar', 'Ward', 'Attic'],
  industrial: ['Furnace', 'Machine', 'Foundry', 'Piston'],
  action: ['Riff', 'Arena', 'Charge', 'Assault'],
  military: ['March', 'Bunker', 'Front', 'Parade'],
  scifi: ['Orbit', 'Signal', 'Station', 'Nebula'],
  retro: ['Base', 'Level', 'Sector', 'Arcade'],
  fantasy: ['Keep', 'Forest', 'Tower', 'Ballad'],
  survival: ['Outpost', 'Winter', 'Camp', 'Night'],
  menu: ['Theme', 'Title', 'Menu', 'Overture'],
};

function autoName(mood: MoodId, genre: GenreId, seed: number): string {
  const a = MOOD_WORDS[mood] ?? ['New'];
  const b = GENRE_WORDS[genre] ?? ['Tune'];
  return `${a[seed % a.length]} ${b[Math.floor(seed / 7) % b.length]}`;
}

const newSeed = () => 1 + Math.floor(Math.random() * 2147483646);

/** Details that belong to a mood and style: changing either lets the new style choose them again. */
const STYLE_KEYS = ['key', 'scale', 'tempo', 'instruments', 'layers', 'swing'] as const;

/** The tune in the maker. */
interface Maker {
  mood: MoodId;
  genre: GenreId;
  /** 0 (gentle) … 100 (all-out): the recipe's intensity. */
  energy: number;
  seed: number;
  /** Details from the tune it was made from, or set under More: key, speed, length, echo… */
  extra: Partial<MusicRecipe>;
  name: string;
  /** The creator typed the name (it stays when the tune changes). */
  typed: boolean;
}

function freshMaker(): Maker {
  const seed = newSeed();
  // VARY: a tune made here is its own piece (form, chords, groove, instruments, arrangement), not only a new melody.
  return { mood: 'eerie', genre: 'horror', energy: 40, seed, extra: { vary: 1 }, name: autoName('eerie', 'horror', seed), typed: false };
}

function makerFrom(r: MusicRecipe, name = r.name): Maker {
  const extra: Partial<MusicRecipe> = { ...r };
  for (const k of ['v', 'name', 'seed', 'mood', 'genre', 'intensity'] as const) delete extra[k];
  return { mood: r.mood, genre: r.genre, energy: Math.round(r.intensity * 100), seed: r.seed, extra, name, typed: false };
}

function recipeOf(m: Maker): MusicRecipe {
  return {
    ...m.extra,
    v: 1,
    name: m.name.trim() || autoName(m.mood, m.genre, m.seed),
    seed: m.seed,
    mood: m.mood,
    genre: m.genre,
    intensity: m.energy / 100,
  };
}

function withoutStyle(extra: Partial<MusicRecipe>): Partial<MusicRecipe> {
  const out = { ...extra };
  for (const k of STYLE_KEYS) delete out[k];
  return out;
}

const ECHO: { value: string; label: string; reverb?: number; tip: string }[] = [
  { value: 'auto', label: 'Automatic', tip: 'The style chooses' },
  { value: 'room', label: 'Small room', reverb: 0.15, tip: 'Close and dry' },
  { value: 'hall', label: 'Big hall', reverb: 0.5, tip: 'Some echo' },
  { value: 'cathedral', label: 'Cathedral', reverb: 0.9, tip: 'A long, deep echo' },
];

const LENGTHS = [
  { value: 8, label: 'Short' },
  { value: 16, label: 'Medium' },
  { value: 24, label: 'Long' },
  { value: 32, label: 'Longest' },
];

/** Listen / Making… / Stop for one tune. */
function ListenButton({ id, onListen, testId, wide }: { id: string; onListen: () => void; testId: string; wide?: boolean }) {
  const on = useEditor((s) => s.previewing === id);
  const busy = useEditor((s) => s.previewing === id && s.previewBusy);
  return (
    <button
      className={`btn ${wide ? '' : 'btn-small '}music-listen${on ? ' music-on' : ''}`}
      aria-pressed={on}
      data-tip={busy ? 'The tune is being made. Press again to stop.' : undefined}
      data-testid={testId}
      onClick={onListen}
    >
      {busy ? (
        <>
          <LoaderCircle size={14} className="music-spin" /> Making…
        </>
      ) : on ? (
        <>
          <Square size={13} /> Stop
        </>
      ) : (
        <>
          <Play size={14} /> Listen
        </>
      )}
    </button>
  );
}

/** The map's or the title screen's music, in the strip at the top. */
function NowPlaying({
  label,
  icon,
  id,
  asset,
  testId,
  layer,
  onListen,
  onChange,
}: {
  label: string;
  icon: ReactNode;
  layer: MusicLayer;
  id: string | null | undefined;
  asset: AssetMeta | undefined;
  testId: string;
  onListen: (a: AssetMeta & { recipe: MusicRecipe }) => void;
  onChange: (a: AssetMeta & { recipe: MusicRecipe }) => void;
}) {
  const playing = useEditor((s) => !!asset && s.previewing === listenKey(asset.id, layer));
  return (
    <div className="music-now-item" data-testid={testId}>
      <span className="music-now-icon">{icon}</span>
      <span className="music-now-label">{label}</span>
      {!id ? (
        <span className="music-now-none">No music</span>
      ) : !asset ? (
        <span className="music-now-none">A missing sound</span>
      ) : (
        <>
          <b className="music-now-name" title={asset.name}>
            {asset.name}
          </b>
          {isMadeMusic(asset) ? (
            <>
              <button
                className={`icon-btn${playing ? ' on' : ''}`}
                aria-label={playing ? 'Stop' : 'Listen'}
                data-tip={playing ? 'Stop' : 'Listen'}
                data-testid={`${testId}-listen`}
                onClick={() => onListen(asset)}
              >
                {playing ? <Square size={13} /> : <Play size={14} />}
              </button>
              <button className="link-btn music-now-change" data-testid={`${testId}-change`} onClick={() => onChange(asset)}>
                Change it
              </button>
            </>
          ) : (
            <span className="music-now-none">(a sound file)</span>
          )}
        </>
      )}
    </div>
  );
}

export function MusicDialog() {
  const project = useEditor((s) => s.project);
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId) ?? null);
  const [tab, setTab] = useState<Tab>('library');
  const [layer, setLayer] = useState<MusicLayer>('full');
  const [query, setQuery] = useState('');
  const [maker, setMaker] = useState<Maker>(freshMaker);
  const [note, setNote] = useState('');
  /** Where "Another like this" goes on from: the tune it started from, how many so far, and the last one. */
  const like = useRef<{ base: MusicRecipe; n: number; last: string } | null>(null);
  /** The last tune Listen started here, so changing the layer can play it again. */
  const heard = useRef<{ base: string; recipe: MusicRecipe } | null>(null);
  const recipe = useMemo(() => recipeOf(maker), [maker]);
  const sound = soundOf(recipe);
  const score = useMemo(() => compose(recipe), [recipe]);

  // A changed tune is a different tune: stop the old one (Listen plays the new one).
  const lastSound = useRef(sound);
  useEffect(() => {
    if (lastSound.current === sound) return;
    lastSound.current = sound;
    if (store.getState().previewing?.startsWith(`${MAKER_KEY}|`)) store.previewSound(null);
  }, [sound]);

  // Stop listening when the window closes.
  useEffect(
    () => () => {
      if (store.getState().previewing) store.previewSound(null);
    },
    [],
  );

  const groups = useMemo(() => {
    const q = query.trim();
    const shown = MUSIC_LIBRARY.filter((t) => !q || matchesSearch(q, SEARCH.get(t.id)!));
    return MUSIC_GENRES.map((genre) => ({ genre, tracks: shown.filter((t) => t.recipe.genre === genre.id) })).filter((g) => g.tracks.length > 0);
  }, [query]);
  const count = groups.reduce((n, g) => n + g.tracks.length, 0);

  if (!project || !level) return null;
  const close = () => store.closeDialog();
  const env = level.environment;
  const mapAsset = env.music ? project.assets.find((a) => a.id === env.music) : undefined;
  const titleId = project.settings.titleMusic;
  const titleAsset = titleId ? project.assets.find((a) => a.id === titleId) : undefined;
  const mapSound = isMadeMusic(mapAsset) ? soundOf(mapAsset.recipe) : null;
  const made = findTune(project.assets, recipe);
  const makerOnMap = !!made && made.id === env.music;
  const makerOnTitle = !!made && made.id === titleId;

  const listen = (base: string, r: MusicRecipe) => {
    heard.current = { base, recipe: r };
    setNote('');
    store.previewTune(listenKey(base, layer), r, layer);
  };
  /** Another layer: what is playing plays again, in that layer. */
  const pickLayer = (l: MusicLayer) => {
    const h = heard.current;
    if (h && store.getState().previewing === listenKey(h.base, layer)) store.previewTune(listenKey(h.base, l), h.recipe, l);
    setLayer(l);
  };

  /** Add the tune to the project and use it: one undo step. */
  const put = (where: 'map' | 'title' | 'keep', r: MusicRecipe) => {
    const p = store.getState().project;
    if (!p) return;
    const name = r.name;
    const had = findTune(p.assets, r);
    if (where === 'keep') {
      if (had) return setNote(`"${had.name}" is already in your files (Files / Creation Studio).`);
      if (store.addMadeMusic(r, name)) setNote(`"${name}" is in your files now (Files / Creation Studio), with your sounds.`);
      return;
    }
    store.beginBatch(where === 'map' ? `Music: ${name}` : `Title music: ${name}`);
    let id: string | null = null;
    try {
      id = had?.id ?? store.addMadeMusic(r, name);
      if (id && where === 'map') store.setMusic(id);
      if (id && where === 'title') store.setTitleMusic(id);
    } finally {
      store.endBatch(true);
    }
    if (!id) return;
    store.log('success', where === 'map' ? `Music for this map: ${name}.` : `Title screen music: ${name}.`);
    setNote(where === 'map' ? `"${name}" now plays on this map.` : `"${name}" now plays on the title screen.`);
  };

  const load = (m: Maker) => {
    setMaker(m);
    setTab('maker');
  };
  const likeTrack = (t: LibraryTrack) => {
    const v = variation(t.recipe, 1);
    like.current = { base: t.recipe, n: 1, last: soundOf(v) };
    load(makerFrom(v));
    setNote(`A new tune like "${t.name}". Press Listen to hear it.`);
  };
  const another = () => {
    const from = like.current && like.current.last === sound ? like.current : { base: recipe, n: 0 };
    const n = from.n + 1;
    const v = variation(from.base, n);
    like.current = { base: from.base, n, last: soundOf(v) };
    setMaker(makerFrom(v));
    setNote(`A new tune like "${from.base.name}". Press Listen to hear it.`);
  };
  const newTune = () => {
    // VARY (owner, 2026-12-11): the same mood and style, a new piece: a seed whose music (form, chords, groove, opening
    // melody, instruments, speed) is unlike the tunes made on this computer lately, not only a new number.
    const extra: Partial<MusicRecipe> = { ...withoutStyle(maker.extra), vary: 1 };
    const got = freshSeed(recipeOf({ ...maker, extra }), recentPrints(), compose, newSeed);
    rememberPrint(got.print);
    like.current = null;
    setMaker((m) => ({ ...m, seed: got.seed, extra: { ...withoutStyle(m.extra), vary: 1 }, name: m.typed ? m.name : autoName(m.mood, m.genre, got.seed) }));
    setNote(`A new tune: sections ${got.print.form.split('').join('-')}, chords ${[...new Set(got.print.chords)].slice(0, 4).join(' ')}. Press Listen to hear it.`);
  };
  const change = (patch: Partial<Pick<Maker, 'mood' | 'genre'>>) =>
    setMaker((m) => {
      const next = { ...m, ...patch, extra: withoutStyle(m.extra) };
      return m.typed ? next : { ...next, name: autoName(next.mood, next.genre, next.seed) };
    });
  const setExtra = (patch: Partial<MusicRecipe>) =>
    setMaker((m) => {
      const extra: Partial<MusicRecipe> = { ...m.extra, ...patch };
      for (const k of Object.keys(extra) as (keyof MusicRecipe)[]) if (extra[k] === undefined) delete extra[k];
      return { ...m, extra };
    });
  const editCurrent = (a: AssetMeta & { recipe: MusicRecipe }) => {
    like.current = null;
    load(makerFrom(a.recipe, a.name));
    setNote(`"${a.name}" is in the maker. Change it, then use it again.`);
  };

  const genre = genreOf(maker.genre);
  const seconds = Math.round((score.bars * score.beatsPerBar * 60) / score.bpm);
  const echo = ECHO.find((e) => e.reverb === maker.extra.reverb)?.value ?? (maker.extra.reverb === undefined ? 'auto' : '');

  return (
    <Modal
      title="Music"
      onClose={close}
      wide
      testId="music-dialog"
      footer={
        <>
          <span className="music-note" role="status" data-testid="music-note">
            {note && (
              <>
                <Check size={14} /> {note}
              </>
            )}
          </span>
          <button className="btn btn-primary" data-testid="music-done" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="music-now" data-testid="music-now">
        <NowPlaying
          label="This map"
          icon={<MapIcon size={14} />}
          id={env.music}
          asset={mapAsset}
          testId="music-now-map"
          layer={layer}
          onListen={(a) => listen(a.id, a.recipe)}
          onChange={editCurrent}
        />
        <NowPlaying
          label="Title screen"
          icon={<Monitor size={14} />}
          id={titleId}
          asset={titleAsset}
          testId="music-now-title"
          layer={layer}
          onListen={(a) => listen(a.id, a.recipe)}
          onChange={editCurrent}
        />
      </div>

      <div className="music-bar">
        <Segmented
          value={tab}
          testId="music-tabs"
          options={[
            { value: 'library' as Tab, label: 'Built-in tunes' },
            { value: 'maker' as Tab, label: 'Make your own' },
          ]}
          onChange={setTab}
        />
        <div className="music-layers">
          <span className="music-layers-label">Hear the layers</span>
          <Segmented value={layer} testId="music-layer" options={LAYERS} onChange={pickLayer} />
        </div>
      </div>
      <p className="music-layers-note">In the game the music follows the action: calm while exploring, tense when enemies are about, full in a fight.</p>

      {tab === 'library' && (
        <div className="music-library" data-testid="music-library">
          <label className="music-search">
            <Search size={15} />
            <input
              className="text-input"
              placeholder="Search: horror, calm, boss, space…"
              value={query}
              aria-label="Search the built-in tunes"
              data-testid="music-search"
              onChange={(e) => setQuery(e.target.value)}
            />
            <span className="music-count">
              {count} {count === 1 ? 'tune' : 'tunes'}
            </span>
          </label>
          <div className="music-list" data-testid="music-list">
            {groups.map(({ genre: g, tracks }) => (
              <section key={g.id} className="music-group" data-testid={`music-group-${g.id}`}>
                <h3 className="music-group-head">{g.name}</h3>
                <p className="music-group-note">{g.description}</p>
                <ul className="music-tunes">
                  {tracks.map((t) => {
                    const onMap = mapSound !== null && LIB_SOUND.get(t.id) === mapSound;
                    return (
                      <li key={t.id} className={`music-tune${onMap ? ' music-on' : ''}`} data-testid={`music-tune-${t.id}`}>
                        <span className="music-tune-text">
                          <span className="music-tune-name">{t.name}</span>
                          <span className="music-tune-desc">{t.description}</span>
                        </span>
                        <span className="music-tune-actions">
                          <ListenButton id={listenKey(tuneKey(t.id), layer)} testId={`music-listen-${t.id}`} onListen={() => listen(tuneKey(t.id), t.recipe)} />
                          <button
                            className="btn btn-small"
                            data-tip="Make a new tune in the same style, to change as you like"
                            data-testid={`music-like-${t.id}`}
                            onClick={() => likeTrack(t)}
                          >
                            <Shuffle size={14} /> Another like this
                          </button>
                          <button
                            className={`btn btn-small music-use${onMap ? ' music-on' : ''}`}
                            disabled={onMap}
                            data-testid={`music-use-${t.id}`}
                            onClick={() => put('map', t.recipe)}
                          >
                            {onMap ? (
                              <>
                                <Check size={14} /> On this map
                              </>
                            ) : (
                              'Use on this map'
                            )}
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {count === 0 && (
              <p className="music-empty">
                No tune matches. Try another word, or{' '}
                <button className="link-btn" onClick={() => setTab('maker')}>
                  make your own
                </button>
                .
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'maker' && (
        <div className="music-maker" data-testid="music-maker">
          <p className="music-intro">Pick a mood and a style. Every press of New tune makes a different one.</p>
          <Field label="Mood" hint={moodOf(maker.mood).description}>
            <PlainSelect value={maker.mood} options={MOODS} onChange={(mood) => change({ mood })} testId="music-mood" />
          </Field>
          <Field label="Style">
            <PlainSelect value={maker.genre} options={MUSIC_GENRES} onChange={(g) => change({ genre: g })} testId="music-genre" />
          </Field>
          <p className="music-style-note" data-testid="music-genre-note">
            {genre.description}
          </p>
          <Field label="Energy">
            <span className="music-energy">
              <span className="music-end">Gentle</span>
              <input
                type="range"
                className="music-range"
                min={0}
                max={100}
                value={maker.energy}
                aria-label="Energy"
                data-testid="music-energy"
                onChange={(e) => setMaker((m) => ({ ...m, energy: Number(e.target.value) }))}
              />
              <span className="music-end">All-out</span>
            </span>
          </Field>

          <div className="music-row">
            <button className="btn" data-testid="music-new" data-tip="The same mood and style, a different tune" onClick={newTune}>
              <Dices size={15} /> New tune
            </button>
            <button className="btn" data-testid="music-variation" data-tip="A new tune close to this one" onClick={another}>
              <Shuffle size={15} /> Another like this
            </button>
            <ListenButton id={listenKey(MAKER_KEY, layer)} wide testId="music-maker-listen" onListen={() => listen(MAKER_KEY, recipe)} />
          </div>

          <Field label="Name">
            <input
              className="text-input"
              value={maker.name}
              maxLength={80}
              placeholder={autoName(maker.mood, maker.genre, maker.seed)}
              data-testid="music-name"
              onChange={(e) => {
                const name = e.target.value;
                setMaker((m) => ({ ...m, name, typed: name.trim() !== '' }));
              }}
            />
          </Field>

          <div className="music-row">
            <button
              className={`btn btn-primary${makerOnMap ? ' music-on' : ''}`}
              disabled={makerOnMap}
              data-testid="music-maker-use"
              onClick={() => put('map', recipe)}
            >
              {makerOnMap ? <Check size={15} /> : <MapIcon size={15} />} {makerOnMap ? 'On this map' : 'Use on this map'}
            </button>
            <button
              className={`btn${makerOnTitle ? ' music-on' : ''}`}
              disabled={makerOnTitle}
              data-testid="music-maker-title"
              onClick={() => put('title', recipe)}
            >
              {makerOnTitle ? <Check size={15} /> : <Monitor size={15} />} {makerOnTitle ? 'On the title screen' : 'Use for the title screen'}
            </button>
            <button
              className="btn"
              disabled={!!made}
              data-tip="Add it to your sounds without using it yet"
              data-testid="music-maker-keep"
              onClick={() => put('keep', recipe)}
            >
              {made ? <Check size={15} /> : <FolderPlus size={15} />} {made ? 'In your files' : 'Keep in your files'}
            </button>
          </div>

          <details className="music-more">
            <summary data-testid="music-more">More: speed, length and echo</summary>
            <Field label="Speed">
              <span className="music-energy">
                <input
                  type="range"
                  className="music-range"
                  min={40}
                  max={220}
                  value={score.bpm}
                  aria-label="Speed"
                  data-testid="music-speed"
                  onChange={(e) => setExtra({ tempo: Number(e.target.value) })}
                />
                <span className="music-value">{score.bpm} beats a minute</span>
                {maker.extra.tempo === undefined ? (
                  <span className="music-end">(automatic)</span>
                ) : (
                  <button className="link-btn" data-testid="music-speed-auto" onClick={() => setExtra({ tempo: undefined })}>
                    Back to automatic
                  </button>
                )}
              </span>
            </Field>
            <Field label="Length" plain>
              <Segmented value={score.bars} testId="music-length" options={LENGTHS} onChange={(bars) => setExtra({ bars })} />
            </Field>
            <p className="music-style-note">About {seconds} seconds, then it starts again from the top, with no gap.</p>
            <Field label="Echo" plain>
              <Segmented value={echo} testId="music-echo" options={ECHO} onChange={(v) => setExtra({ reverb: ECHO.find((e) => e.value === v)?.reverb })} />
            </Field>
          </details>
        </div>
      )}
    </Modal>
  );
}
