/**
 * The Weapons tab's weapon library: the pack weapons of src/assets/weaponPacks.ts as cards to
 * place, found by search, theme, kind and group (one line each, like the texture tabs' filters),
 * after the game's own weapons.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { getSprite } from '../../assets/builtin';
import { PACK_WEAPON_LIST, findPackWeapons, type PackWeapon, type PackWeaponKind } from '../../assets/weaponPacks';
import { BOWS, CROSSBOWS, isMelee } from '../../project/rules';
import { PACK_WEAPON_THINGS } from '../../project/things';
import type { ThingType, WeaponId } from '../../project/types';
import { setTextureDrag, TEXTURE_DRAG_TYPE } from '../map/MapCanvas';
import { store, useEditor } from '../store';
import type { LibraryFilter } from './LibraryFilter';

/** The kinds of weapon the Kind row offers, in the order shown. */
export const WEAPON_KINDS: readonly { id: PackWeaponKind; name: string }[] = [
  { id: 'firearm', name: 'Guns' },
  { id: 'shotgun', name: 'Shotguns' },
  { id: 'launcher', name: 'Launchers' },
  { id: 'energy', name: 'Energy' },
  { id: 'magic', name: 'Magic' },
  { id: 'melee', name: 'Close combat' },
  { id: 'bow', name: 'Bows' },
  { id: 'crossbow', name: 'Crossbows' },
  { id: 'thrown', name: 'Thrown' },
];

/** The weapon library's groups ("Pistols", "Swords"…), in the packs' order, with how many weapons each has. */
export const WEAPON_GROUPS: readonly { name: string; count: number }[] = [...new Set(PACK_WEAPON_LIST.map((w) => w.group))].map((name) => ({
  name,
  count: PACK_WEAPON_LIST.filter((w) => w.group === name).length,
}));

/** The kind of one of the game's own weapons, as the Kind row names them. */
export function ownWeaponKind(w: WeaponId): PackWeaponKind {
  if (isMelee(w)) return 'melee';
  if (BOWS.includes(w)) return 'bow';
  if (CROSSBOWS.includes(w)) return 'crossbow';
  if (w === 'shotgun' || w === 'double') return 'shotgun';
  if (w === 'rocket' || w === 'grenade') return 'launcher';
  if (w === 'plasma') return 'energy';
  return 'firearm';
}

/** Filter rows that are one line each scroll sideways under the mouse wheel. */
export function useStripWheel(): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('.lib-packs');
      if (!row || row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const before = row.scrollLeft;
      row.scrollLeft += e.deltaY;
      if (row.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return ref;
}

/** The Kind and Group rows under the Weapons tab's search. */
export function WeaponFilters({
  kind,
  group,
  onKind,
  onGroup,
}: {
  kind: PackWeaponKind | '';
  group: string;
  onKind: (k: PackWeaponKind | '') => void;
  onGroup: (g: string) => void;
}) {
  return (
    <>
      <div className="lib-packs" role="group" aria-label="Kind of weapon" data-testid="weapon-kinds">
        <span className="lib-kind-label" aria-hidden>
          Kind
        </span>
        {WEAPON_KINDS.map((k) => (
          <button
            key={k.id}
            className={`lib-pack${kind === k.id ? ' on' : ''}`}
            aria-pressed={kind === k.id}
            data-testid={`weapon-kind-${k.id}`}
            onClick={() => onKind(kind === k.id ? '' : k.id)}
          >
            {k.name}
          </button>
        ))}
      </div>
      <label className="weapon-group-pick">
        <span className="lib-kind-label">Group</span>
        <select className="select" value={group} onChange={(e) => onGroup(e.target.value)} data-testid="weapon-group" aria-label="Weapon library group">
          <option value="">Every group</option>
          {WEAPON_GROUPS.map((g) => (
            <option key={g.name} value={g.name}>
              {g.name} ({g.count})
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

const HINTS = new Map(PACK_WEAPON_THINGS.map((t) => [t.type, t.hint]));

function PackWeaponCard({ w, on }: { w: PackWeapon; on: boolean }) {
  const type = `weapon_${w.id}` as ThingType;
  return (
    <button
      className={`thing-card${on ? ' on' : ''}`}
      data-testid={`thing-${type}`}
      data-tip={`${w.name}: click, then click the map. Or drag it onto the map.`}
      data-tip-pic={`sprite:${type}`}
      data-tip-side="right"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TEXTURE_DRAG_TYPE, JSON.stringify({ use: 'thing', id: type }));
        e.dataTransfer.effectAllowed = 'copy';
        setTextureDrag({ use: 'thing', id: type });
      }}
      onDragEnd={() => setTextureDrag(null)}
      onClick={() => {
        store.setBrush({ thing: type as Exclude<ThingType, 'player_start'> });
        store.setTool('thing');
        store.closeOverlays();
      }}
    >
      <span className="thing-card-pic">
        {/* Over two hundred cards: each picture loads when its card scrolls into view. */}
        <img className="sprite-thumb" src={getSprite(type)?.url} loading="lazy" width={64} height={64} alt="" draggable={false} />
      </span>
      <span className="thing-card-text">
        <span className="thing-card-name">{w.name}</span>
        <span className="thing-card-hint">{HINTS.get(type)}</span>
      </span>
    </button>
  );
}

/** The library weapons the tab's search and theme and the Kind and Group rows let through. */
export const packWeaponsFound = (filter: LibraryFilter, kind: PackWeaponKind | '', group: string): PackWeapon[] =>
  findPackWeapons({ search: filter.q, pack: filter.pack || undefined, kind: kind || undefined, group: group || undefined });

/** The weapon library's cards matching the tab's search and theme and the Kind and Group rows, under group headings. */
export function PackWeaponList({ filter, kind, group }: { filter: LibraryFilter; kind: PackWeaponKind | ''; group: string }) {
  const current = useEditor((s) => (s.tool === 'thing' ? s.brush.thing : ''));
  const list = packWeaponsFound(filter, kind, group);
  const groups = [...new Set(list.map((w) => w.group))];
  return (
    <section className="weapon-library" data-testid="weapon-library" aria-label="Weapon library">
      <h3 className="sub-head">
        Weapon library <span className="muted">({list.length})</span>
      </h3>
      <div className="thing-grid" data-testid="weapon-library-grid">
        {groups.flatMap((g) => {
          const cards = list.filter((w) => w.group === g);
          return [
            <h3 key={`h-${g}`} className="sub-head thing-group">
              {g} <span className="muted">({cards.length})</span>
            </h3>,
            ...cards.map((w) => <PackWeaponCard key={w.id} w={w} on={current === `weapon_${w.id}`} />),
          ];
        })}
      </div>
    </section>
  );
}
