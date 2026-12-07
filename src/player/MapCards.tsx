/**
 * Map cards (spec 1 §6.7): the multiplayer setup picks its map from cards, not a list. Each card shows the map's own
 * picture (Map properties), else the picture the editor took of it with the game's renderer, else its first letter.
 */
import type { Level } from '../project/types';
import { isPixelArt, pictureUrl, type GameBundle } from './bundle';

export function mapCardPicture(bundle: GameBundle | null, level: Pick<Level, 'picture' | 'shot'>): { src: string; pixel: boolean } | null {
  const own = bundle ? pictureUrl(bundle, level.picture) : null;
  if (own) return { src: own, pixel: isPixelArt(bundle!, level.picture) };
  return level.shot ? { src: level.shot, pixel: false } : null;
}

export function MapCards({
  bundle,
  maps,
  value,
  disabled,
  onPick,
  testId = 'mp-map',
}: {
  bundle: GameBundle | null;
  maps: readonly Level[];
  value: string;
  disabled?: boolean;
  onPick: (id: string) => void;
  testId?: string;
}) {
  return (
    <div className="map-cards" role="radiogroup" aria-label="Map" data-testid={testId}>
      {maps.map((l) => {
        const pic = mapCardPicture(bundle, l);
        const on = l.id === value;
        return (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={l.name}
            className={`map-card${on ? ' on' : ''}`}
            data-testid={`${testId}-card`}
            data-map={l.id}
            disabled={disabled}
            onClick={() => onPick(l.id)}
          >
            {pic ? (
              <img className={`map-card-pic${pic.pixel ? ' pixel' : ''}`} src={pic.src} alt="" data-testid={`${testId}-pic`} />
            ) : (
              <span className="map-card-pic none" aria-hidden>
                {l.name.trim().charAt(0).toUpperCase() || '?'}
              </span>
            )}
            <span className="map-card-text">
              <strong>{l.name}</strong>
              {l.description && <small>{l.description}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
