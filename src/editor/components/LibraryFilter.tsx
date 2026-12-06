/**
 * The search box and "Show" choice (everything, favourites or one of the
 * user's collections) above the texture and decoration lists, and the
 * right-click menu items that put things in favourites and collections.
 */
import { Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { addToCollection, deleteCollection, removeFromCollection, toggleFavourite, useCollections, useFavourites } from '../favourites';
import { PACKS, type LibraryFilter } from '../search';
import { store } from '../store';
import type { MenuItem } from './ContextMenu';

export { PACKS, libraryMatcher, passes, type LibraryFilter } from '../search';

/** Packs used by any of these items, in library order. */
export function packsOf(items: readonly { packs?: readonly string[] }[]): string[] {
  const used = new Set(items.flatMap((i) => i.packs ?? []));
  return PACKS.filter((p) => used.has(p.id)).map((p) => p.id);
}

/** Said above a list showing the closest matches. */
export function CloseNote({ testId }: { testId: string }) {
  return (
    <p className="panel-note lib-close" data-testid={`${testId}-close`}>
      Nothing has all of those words. These come closest.
    </p>
  );
}

export function useLibraryFilter(): [LibraryFilter, (f: LibraryFilter) => void] {
  const [f, setF] = useState<LibraryFilter>({ q: '', show: '' });
  return [f, setF];
}

export function FilterBar({
  value,
  onChange,
  testId,
  label,
  packs = [],
  showChoice = true,
}: {
  value: LibraryFilter;
  onChange: (f: LibraryFilter) => void;
  testId: string;
  label: string;
  /** Theme packs to offer as quick filters. */
  packs?: readonly string[];
  /** Offer "Show favourites / a collection" (lists whose items can be favourites). */
  showChoice?: boolean;
}) {
  const collections = useCollections();
  const [text, setText] = useState('');
  const shown = collections.find((c) => c.name === value.show);
  return (
    <div className="lib-filter">
      <label className="lib-search">
        <Search size={14} />
        <input
          type="search"
          placeholder="Search by name or kind"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChange({ ...value, q: e.target.value.trim().toLowerCase() });
          }}
          data-testid={`${testId}-search`}
          aria-label={`Search ${label}`}
        />
      </label>
      {showChoice && (
        <div className="lib-show">
          <select
            className="select"
            value={value.show}
            onChange={(e) => onChange({ ...value, show: e.target.value })}
            data-testid={`${testId}-show`}
            aria-label="Show"
          >
            <option value="">Show everything</option>
            <option value="*">Favourites only</option>
            {collections.map((c) => (
              <option key={c.name} value={c.name}>
                Collection: {c.name} ({c.items.length})
              </option>
            ))}
          </select>
          {shown && (
            <button
              className="icon-btn danger"
              aria-label="Delete this collection"
              data-tip="Delete this collection (the textures and props in it stay)"
              data-testid={`${testId}-delete-collection`}
              onClick={() => {
                deleteCollection(shown.name);
                onChange({ ...value, show: '' });
              }}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
      {packs.length > 1 && (
        <div className="lib-packs" role="radiogroup" aria-label="Theme pack" data-testid={`${testId}-packs`}>
          <button
            className={`lib-pack${!value.pack ? ' on' : ''}`}
            aria-pressed={!value.pack}
            onClick={() => onChange({ ...value, pack: '' })}
            data-testid={`${testId}-pack-all`}
          >
            All
          </button>
          {packs.map((id) => (
            <button
              key={id}
              className={`lib-pack${value.pack === id ? ' on' : ''}`}
              aria-pressed={value.pack === id}
              data-testid={`${testId}-pack-${id}`}
              onClick={() => onChange({ ...value, pack: value.pack === id ? '' : id })}
            >
              {PACKS.find((p) => p.id === id)?.name ?? id}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Right-click menu items: favourite, and add to or take out of collections. */
export function useCollectionItems(): (id: string) => MenuItem[] {
  const favs = useFavourites();
  const collections = useCollections();
  return (id) => [
    { label: favs.has(id) ? 'Remove from favourites' : 'Add to favourites', action: () => toggleFavourite(id) },
    {
      label: 'Add to a collection…',
      action: () =>
        store.openDialog({
          kind: 'prompt',
          title: 'Add to a collection',
          label: collections.length
            ? `Collection name (yours: ${collections.map((c) => c.name).join(', ')})`
            : 'Name of a new collection, for example "Hospital"',
          value: collections[collections.length - 1]?.name ?? '',
          confirmLabel: 'Add',
          onConfirm: (name) => {
            store.closeDialog();
            addToCollection(name, id);
          },
        }),
    },
    ...collections.filter((c) => c.items.includes(id)).map((c) => ({ label: `Take out of "${c.name}"`, action: () => removeFromCollection(c.name, id) })),
  ];
}
