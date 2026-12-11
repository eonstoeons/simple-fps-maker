/**
 * Environmental audio in the editor: Game settings → Sounds (the whole game: reverb, walls muffling sounds,
 * direction, footsteps, doors, ambience, quality, each kind of sound and each sound), Map properties → Sound of this
 * map (a kind of place, size, decay, reflections, absorption, what textures are made of), and a weapon's own sound
 * (Game settings → Weapons → Sound…). Everything can be heard in a typical place before playing.
 */
import { Headphones, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BUILTIN_TEXTURES } from '../../assets/builtin';
import {
  ACOUSTIC_MATERIALS,
  ACOUSTIC_ROOMS,
  AUDIO_DEFAULTS,
  AUDIO_LIMITS,
  AUDIO_QUALITIES,
  SOUND_CATEGORIES,
  audioOf,
  withAudio,
  withSoundTweak,
  type SoundCategory,
} from '../../project/audioSettings';
import { GAME_SOUNDS } from '../../project/media';
import {
  SKY,
  type AcousticMaterialId,
  type AcousticRoom,
  type AudioSettings,
  type GameSettings,
  type Level,
  type Project,
  type SoundTweak,
} from '../../project/types';
import { materialOf, type RoomType } from '../../runtime/acoustics';
import { SOUND_PRESETS } from '../../runtime/sound';
import { store } from '../store';
import { Field, Segmented, Slider, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

/** The kinds of sound with a reach of their own (explosions carry across the map). */
const REACH: Partial<Record<SoundCategory, number>> = { explosion: 48, heavy: 36 };

const TWEAK_NUMS: readonly { key: keyof typeof AUDIO_LIMITS.tweak; label: string; suffix: string; tip: string }[] = [
  { key: 'volume', label: 'Volume', suffix: '%', tip: 'How loud, 100: as it is made.' },
  { key: 'reverb', label: 'Reverb', suffix: '%', tip: 'How much the room answers it: reverb, reflections and echoes.' },
  { key: 'range', label: 'Reach', suffix: ' cells', tip: 'How far it is heard (the game: 24 cells; explosions further).' },
  { key: 'occlusion', label: 'Muffled by walls', suffix: '%', tip: 'How much walls, floors and closed doors muffle it when it is behind them.' },
  { key: 'pitchVar', label: 'Pitch change', suffix: '%', tip: 'A little random pitch change each time, so repeated sounds do not sound the same.' },
  { key: 'width', label: 'Width', suffix: '%', tip: 'How wide its reflections spread around the player.' },
];

/** A sound's tweak: the numbers, direction and room on or off, and back to as it comes. */
export function SoundTweakEditor({
  tweak,
  reach = 24,
  onChange,
  testId,
}: {
  tweak: SoundTweak | undefined;
  /** Its usual reach, in cells. */
  reach?: number;
  onChange: (next: SoundTweak | null, what: string) => void;
  testId: string;
}) {
  const t = tweak ?? {};
  const base: Record<keyof typeof AUDIO_LIMITS.tweak, number> = { volume: 100, reverb: 100, range: reach, occlusion: 100, pitchVar: 0, width: 100 };
  return (
    <div className="gs-audio-tweak" data-testid={testId}>
      <div className="gs-grid">
        {TWEAK_NUMS.map((f) => (
          <label key={f.key} className="gs-field" data-tip={f.tip}>
            <span>{f.label}</span>
            <NumBox
              value={t[f.key] ?? base[f.key]}
              min={AUDIO_LIMITS.tweak[f.key][0]}
              max={AUDIO_LIMITS.tweak[f.key][1]}
              suffix={f.suffix}
              testId={`${testId}-${f.key}`}
              onChange={(v) => onChange({ ...t, [f.key]: v }, f.label.toLowerCase())}
            />
          </label>
        ))}
      </div>
      <div className="gs-toggles">
        <Toggle
          checked={t.spatial !== false}
          label="Placed in the world (direction, walls, the room; off: plain distance and side)"
          testId={`${testId}-spatial`}
          onChange={(on) => onChange(on ? withoutKey(t, 'spatial') : { ...t, spatial: false }, 'direction')}
        />
        <Toggle
          checked={t.environment !== false}
          label="The room answers it (reverb and echoes)"
          testId={`${testId}-environment`}
          onChange={(on) => onChange(on ? withoutKey(t, 'environment') : { ...t, environment: false }, 'reverb')}
        />
      </div>
      {tweak && (
        <button className="mini-btn" data-testid={`${testId}-reset`} onClick={() => onChange(null, 'sound')}>
          <RotateCcw size={13} /> As it comes
        </button>
      )}
    </div>
  );
}

function withoutKey<T extends object>(o: T, k: keyof T): T {
  const { [k]: _was, ...rest } = o;
  void _was;
  return rest as T;
}

/** Listen to a sound in a typical place of a kind (the editor's preview of the environmental audio). */
export function ListenInRoom({ sound, own, testId, start = 'warehouse' }: { sound: string; own?: SoundTweak; testId: string; start?: RoomType }) {
  const [room, setRoom] = useState<RoomType>(start);
  return (
    <span className="gs-audio-listen" data-testid={testId}>
      <select className="select" value={room} aria-label="Kind of place" data-testid={`${testId}-room`} onChange={(e) => setRoom(e.target.value as RoomType)}>
        {ACOUSTIC_ROOMS.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
      <button
        className="btn btn-small"
        data-testid={`${testId}-play`}
        data-tip="Hear it as the player would in a place like this"
        onClick={() => store.previewSoundInRoom(sound, room, own)}
      >
        <Headphones size={14} /> Listen
      </button>
    </span>
  );
}

/** Game settings → Sounds: the environmental audio of the whole game. */
export function EnvironmentalAudio({ settings }: { settings: GameSettings }) {
  const a = audioOf(settings);
  const set = (label: string, patch: Partial<AudioSettings>) =>
    store.updateGameSettings(label, (s) => {
      const next = withAudio(s, patch);
      return JSON.stringify(next.audio) === JSON.stringify(s.audio) ? s : next;
    });
  const tweak = (key: string, t: SoundTweak | null, label: string) =>
    store.updateGameSettings(label, (s) => {
      const next = withSoundTweak(s, key, t);
      return JSON.stringify(next.audio) === JSON.stringify(s.audio) ? s : next;
    });
  const [cat, setCat] = useState<SoundCategory>('gunshot');
  const sounds = useMemo(
    () => [
      ...GAME_SOUNDS.map((s) => ({ id: s.id as string, name: s.name, group: s.group })),
      ...SOUND_PRESETS.map((p) => ({ id: p.id, name: p.name, group: `Library: ${p.group}` })),
    ],
    [],
  );
  const [one, setOne] = useState<string>(GAME_SOUNDS[0]?.id ?? 'pistol');
  const catInfo = SOUND_CATEGORIES.find((c) => c.id === cat)!;
  const catExample: Record<SoundCategory, string> = {
    gunshot: 'pistol',
    heavy: 'rocket',
    explosion: 'explosion',
    energy: 'plasma',
    bow: 'crossbow',
    melee: 'knife',
    impact: 'bullet-ricochet',
    casing: 'shell-eject',
    footstep: 'step-concrete',
    voice: 'zombie_sight',
    door: 'door-open',
    machine: 'switch',
    handling: 'reload',
    player: 'hurt',
    ambience: 'drone-swell',
    ui: 'pickup',
  };
  const exampleOf = (c: SoundCategory) => {
    const want = catExample[c];
    return sounds.some((s) => s.id === want) ? want : (sounds[0]?.id ?? 'pistol');
  };
  const tweaked = Object.keys(a.sounds).filter((k) => !k.startsWith('cat:'));
  return (
    <section className="gs-media-group gs-audio" data-testid="gs-audio">
      <h4>Environmental audio</h4>
      <p className="muted">
        Each map sounds like the place it is: the size of a room, what its walls are made of and how open it is give it its reverb, reflections and echoes.
        Sounds behind walls and closed doors are muffled (never silenced), sounds round a corner come from the opening, and the room changes as players walk
        from a corridor into a hall or out into the open.
      </p>
      <div className="gs-toggles">
        <Toggle
          checked={a.environment}
          label="Reverb, reflections and echoes from each map"
          testId="gs-audio-environment"
          onChange={(on) => set(on ? 'Turn on environmental reverb' : 'Turn off environmental reverb', { environment: on })}
        />
        <Toggle
          checked={a.occlusion}
          label="Walls, floors and closed doors muffle sounds behind them"
          testId="gs-audio-occlusion"
          onChange={(on) => set(on ? 'Walls muffle sounds' : 'Walls do not muffle sounds', { occlusion: on })}
        />
        <Toggle
          checked={a.spatial}
          label="3D sound: round corners, duller from behind, passing sounds change pitch"
          testId="gs-audio-spatial"
          onChange={(on) => set(on ? 'Turn on 3D sound' : 'Turn off 3D sound', { spatial: on })}
        />
        <Toggle
          checked={a.footsteps}
          label="The player's footsteps, by what the floor is made of"
          testId="gs-audio-footsteps"
          onChange={(on) => set(on ? 'Turn on footsteps' : 'Turn off footsteps', { footsteps: on })}
        />
        <Toggle
          checked={a.doors}
          label="Doors sound as they open and close"
          testId="gs-audio-doors"
          onChange={(on) => set(on ? 'Turn on door sounds' : 'Turn off door sounds', { doors: on })}
        />
      </div>
      <div className="gs-grid">
        <label className="gs-field" data-tip="How strong the reverb, reflections and echoes are (100: as worked out from the map).">
          <span>Reverb</span>
          <NumBox
            value={a.reverb}
            min={AUDIO_LIMITS.reverb[0]}
            max={AUDIO_LIMITS.reverb[1]}
            suffix="%"
            testId="gs-audio-reverb"
            onChange={(v) => set('Change the reverb', { reverb: v })}
          />
        </label>
        <label className="gs-field" data-tip="Rain, weather and other background sounds.">
          <span>Ambience</span>
          <NumBox
            value={a.ambience}
            min={AUDIO_LIMITS.ambience[0]}
            max={AUDIO_LIMITS.ambience[1]}
            suffix="%"
            testId="gs-audio-ambience"
            onChange={(v) => set('Change the ambience', { ambience: v })}
          />
        </label>
      </div>
      <div className="gs-row">
        <span className="gs-label">Quality</span>
        <Segmented
          value={a.quality}
          testId="gs-audio-quality"
          options={AUDIO_QUALITIES.map((q) => ({ value: q.id, label: q.name, tip: q.hint }))}
          onChange={(q) => set(`Audio quality: ${q}`, { quality: q })}
        />
      </div>
      <p className="muted">Players can turn the reverb down, 3D sound off and the quality down in their own options.</p>

      <h4 className="gs-sub">Kinds of sound</h4>
      <div className="gs-row">
        <select className="select" value={cat} data-testid="gs-audio-cat" aria-label="Kind of sound" onChange={(e) => setCat(e.target.value as SoundCategory)}>
          {SOUND_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {a.sounds[`cat:${c.id}`] ? ' (changed)' : ''}
            </option>
          ))}
        </select>
        <ListenInRoom sound={exampleOf(cat)} testId="gs-audio-cat-listen" />
      </div>
      <p className="muted">{catInfo.hint}</p>
      <SoundTweakEditor
        key={`cat:${cat}`}
        tweak={a.sounds[`cat:${cat}`]}
        reach={REACH[cat] ?? 24}
        testId="gs-audio-cat-tweak"
        onChange={(t, what) => tweak(`cat:${cat}`, t, `Change ${catInfo.name.toLowerCase()} ${what}`)}
      />

      <h4 className="gs-sub">One sound</h4>
      <div className="gs-row">
        <select className="select" value={one} data-testid="gs-audio-one" aria-label="Sound" onChange={(e) => setOne(e.target.value)}>
          {sounds.map((s) => (
            <option key={s.id} value={s.id}>
              {s.group}: {s.name}
              {a.sounds[s.id] ? ' (changed)' : ''}
            </option>
          ))}
        </select>
        <ListenInRoom sound={one} testId="gs-audio-one-listen" />
      </div>
      <SoundTweakEditor
        key={one}
        tweak={a.sounds[one]}
        testId="gs-audio-one-tweak"
        onChange={(t, what) => tweak(one, t, `Change how ${sounds.find((s) => s.id === one)?.name.toLowerCase() ?? one} plays: ${what}`)}
      />
      {tweaked.length > 0 && (
        <p className="muted" data-testid="gs-audio-tweaked">
          Changed: {tweaked.map((k) => sounds.find((s) => s.id === k)?.name ?? k).join(', ')}
        </p>
      )}
      <button
        className="mini-btn"
        data-testid="gs-audio-reset"
        onClick={() =>
          store.updateGameSettings('Reset the environmental audio', (s) => {
            if (!s.audio) return s;
            const { audio: _was, ...rest } = s;
            void _was;
            return rest as GameSettings;
          })
        }
      >
        <RotateCcw size={13} /> Reset the environmental audio ({AUDIO_DEFAULTS.reverb}% reverb, everything on)
      </button>
    </section>
  );
}

const MAP_NUMS: readonly { key: keyof typeof AUDIO_LIMITS.map; label: string; hint: string }[] = [
  { key: 'size', label: 'Size', hint: 'Make the rooms sound bigger or smaller than they are (100: as built).' },
  { key: 'decay', label: 'Decay', hint: 'How long the reverb lasts (100: as worked out from the rooms).' },
  { key: 'reflections', label: 'Reflections', hint: 'How strong the early reflections and echoes from the walls are.' },
  { key: 'absorption', label: 'Absorption', hint: 'How much the surfaces soak up: more is deader, less is brighter and longer.' },
];

/** The textures a map uses most, for their materials. */
function mapTextures(level: Level): { id: string; n: number }[] {
  const count = new Map<string, number>();
  for (const f of level.floors)
    for (const c of f.cells) {
      if (c.kind === 'empty') continue;
      for (const t of c.kind === 'wall' ? [c.wall] : [c.floor, c.ceiling, c.wall]) if (t && t !== SKY) count.set(t, (count.get(t) ?? 0) + 1);
    }
  return [...count.entries()]
    .map(([id, n]) => ({ id, n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 40);
}

/** Map properties → Sound of this map: the map's acoustics on top of what is worked out from it. */
export function MapSoundSection({ level, project }: { level: Level; project: Project }) {
  const ac = level.environment.acoustics;
  const [open, setOpen] = useState(false);
  const names = useMemo(() => {
    const out: Record<string, string> = {};
    for (const t of BUILTIN_TEXTURES) out[t.id] = t.name;
    for (const a of project.assets) if (a.kind === 'texture') out[a.id] = a.name;
    return out;
  }, [project.assets]);
  const used = useMemo(() => (open ? mapTextures(level) : []), [open, level]);
  const own = useMemo(() => {
    const out: Record<string, string> = {};
    for (const a of project.assets) if (a.kind === 'texture' && a.name) out[a.id] = a.name;
    return out;
  }, [project.assets]);
  return (
    <section className="prop-section" data-testid="map-sound">
      <h3>Sound of this map</h3>
      <Field label="Kind of place" hint="Worked out from the rooms (automatic), or one kind for the whole map: a warehouse, a tunnel, outdoors…">
        <select
          className="select"
          value={ac?.room ?? ''}
          data-testid="prop-acoustic-room"
          onChange={(e) => store.setMapAcoustics({ room: (e.target.value || undefined) as AcousticRoom | undefined })}
        >
          <option value="">Automatic (from the rooms)</option>
          {ACOUSTIC_ROOMS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      {MAP_NUMS.map((f) => (
        <Field key={f.key} label={`${f.label} (%)`} hint={f.hint}>
          <Slider
            value={ac?.[f.key] ?? 100}
            min={AUDIO_LIMITS.map[f.key][0]}
            max={AUDIO_LIMITS.map[f.key][1]}
            onChange={(v) => store.setMapAcoustics({ [f.key]: v })}
            testId={`prop-acoustic-${f.key}`}
          />
        </Field>
      ))}
      <div className="map-sound-actions">
        <ListenInRoom key={ac?.room ?? 'auto'} sound="pistol" start={ac?.room ?? 'room'} testId="prop-acoustic-listen" />
        {ac && (
          <button className="mini-btn" data-testid="prop-acoustic-reset" onClick={() => store.setMapAcoustics(null, 'The map sounds as it is built')}>
            <RotateCcw size={13} /> Automatic
          </button>
        )}
      </div>
      <button className="link-btn" data-testid="prop-acoustic-materials" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide what the textures are made of' : `What the textures are made of${ac?.materials ? ' (changed)' : ''}…`}
      </button>
      {open && (
        <div className="map-sound-materials" data-testid="prop-acoustic-material-list">
          {used.length === 0 && <p className="muted">No walls or floors yet.</p>}
          {used.map(({ id }) => {
            const auto = materialOf(id, undefined, own);
            const set = ac?.materials?.[id];
            return (
              <Field key={id} label={names[id] ?? id} hint="Footsteps, impacts and the room's sound follow what a surface is made of.">
                <select
                  className="select"
                  value={set ?? ''}
                  data-testid={`prop-acoustic-material-${id}`}
                  onChange={(e) => {
                    const m = { ...ac?.materials };
                    if (e.target.value) m[id] = e.target.value as AcousticMaterialId;
                    else delete m[id];
                    store.setMapAcoustics(
                      { materials: Object.keys(m).length ? m : undefined },
                      `${names[id] ?? id} sounds like ${e.target.value || 'it looks'}`,
                    );
                  }}
                >
                  <option value="">Automatic ({ACOUSTIC_MATERIALS.find((x) => x.id === auto)?.name ?? auto})</option>
                  {ACOUSTIC_MATERIALS.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
            );
          })}
        </div>
      )}
    </section>
  );
}
