/**
 * Map properties → THIS MAP IS FOR (spec 1 §4) and the map's card in the game's menus (§6.7): its picture (the
 * automatic one, made with the game's renderer, or one of the project's own pictures) and a short description.
 */
import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MAP_TYPE_COLORS, MAP_TYPE_NAMES, MAP_TYPES, mapTypesOf, multiplayerOn, typesChosen } from '../../project/mapTypes';
import type { Level, Project } from '../../project/types';
import { cachedShot, mapShot } from '../mapShots';
import { replaceLevel, store, useEditor } from '../store';
import { Field } from './controls';
import { CommitText, PicturePick } from './storyControls';

const HINTS: Record<string, string> = {
  campaign: 'Played alone in order, and can go in an episode.',
  coop: 'Friends play it together (Co-op menu).',
  deathmatch: 'Everyone against everyone (Multiplayer menu).',
  team: 'Red against blue (Multiplayer menu).',
  horde: 'Waves of enemies (Horde menu).',
};

export function MapTypesSection({ level, project }: { level: Level; project: Project }) {
  const mp = multiplayerOn(project);
  const types = mapTypesOf(level);
  const hidden = !mp && MAP_TYPES.some((t) => t !== 'campaign' && types[t]);
  return (
    <section className="prop-section" data-testid="prop-map-types">
      <h3>This map is for</h3>
      <div className="chip-row">
        {MAP_TYPES.filter((t) => mp || t === 'campaign').map((t) => (
          <label key={t} className={`chip${types[t] ? ' on' : ''}`} data-tip={HINTS[t]} style={types[t] ? { borderColor: MAP_TYPE_COLORS[t] } : undefined}>
            <input type="checkbox" checked={types[t]} data-testid={`prop-map-type-${t}`} onChange={(e) => store.setMapTypes(level.id, { [t]: e.target.checked })} />
            {MAP_TYPE_NAMES[t]}
          </label>
        ))}
      </div>
      {!typesChosen(level) && <p className="panel-note tiny">Made before map types: every type is on, as it played before.</p>}
      {hidden && <p className="panel-note tiny">Its multiplayer types are kept while multiplayer is off.</p>}
      <MapCard level={level} />
    </section>
  );
}

const setCard = (id: string, patch: Partial<Pick<Level, 'picture' | 'description'>>, label: string) =>
  store.edit(
    label,
    (p) =>
      replaceLevel(p, id, (l) => {
        const next = { ...l, ...patch };
        if (!next.picture) delete next.picture;
        if (!next.description) delete next.description;
        return next;
      }),
    id,
  );

/** The map's card: its picture (own or automatic) and description. */
function MapCard({ level }: { level: Level }) {
  const assets = useEditor((s) => s.project?.assets ?? []);
  const [shot, setShot] = useState<string | null>(() => cachedShot(level));
  // FXA: not while a playtest runs (drawing one needs a graphics context and a whole map built beside the game's).
  const playing = useEditor((s) => !!s.play);
  useEffect(() => {
    if (level.picture) return;
    let live = true;
    setShot(cachedShot(level));
    if (playing) return;
    // A moment after the last change, so drawing does not slow editing down.
    const t = setTimeout(() => void mapShot(level, assets).then((u) => live && setShot(u)), 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [level, assets, level.picture, playing]);
  const own = level.picture ? store.art.get(level.picture) : null;
  const url = level.picture ? (own ? own.toDataURL() : null) : shot;
  return (
    <>
      <Field label="Picture in the game's menus" stacked hint="Players see it on the map's card when they choose a map. Automatic: a view from the player start.">
        <div className="map-card-edit">
          {url ? (
            <img className="map-card-pic" src={url} alt="" data-testid="prop-map-picture-img" />
          ) : (
            <div className="map-card-pic none">{level.name.slice(0, 1).toUpperCase()}</div>
          )}
          <PicturePick
            value={level.picture ?? null}
            none="Automatic picture"
            testId="prop-map-picture"
            onChange={(v) => setCard(level.id, { picture: v }, v ? 'Change map picture' : 'Use the automatic map picture')}
          />
          {level.picture && (
            <button className="btn btn-small" data-testid="prop-map-picture-auto" onClick={() => setCard(level.id, { picture: null }, 'Use the automatic map picture')}>
              <RotateCcw size={13} /> Use the automatic picture
            </button>
          )}
        </div>
      </Field>
      <Field label="Card description" stacked>
        <CommitText
          value={level.description ?? ''}
          maxLength={300}
          placeholder="One line about this map (optional)"
          testId="prop-map-description"
          onCommit={(v) => setCard(level.id, { description: v.trim() }, 'Change map description')}
        />
      </Field>
    </>
  );
}
