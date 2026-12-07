/**
 * The floor navigator: a slim strip like a lift panel down the left side of
 * the map (beside it, not over it, so a drag on the map never lands on a
 * button). The map's floors from top to bottom, the one being edited lit up.
 * Click a floor to edit it; + Above and + Below add floors; the ⋯ button (or
 * right-click, or a long press on a floor) offers the floor actions.
 * On a small screen the map needs every bit of width, so the floors fold up
 * into one small chip in the map's corner; it opens a menu with all of this.
 */
import { ChevronDown, Ellipsis, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cannotAddFloor } from '../../project/maps';
import type { Level } from '../../project/types';
import { store, useEditor } from '../store';
import { ContextMenu, type MenuItem } from './ContextMenu';

/** Short lift-button labels: B2, B1, G, 2, 3 … */
export function floorLabels(level: Level): string[] {
  const n = level.floors.length;
  let ground = level.floors.findIndex((f) => f.elevation >= 0);
  if (ground < 0) ground = n;
  return level.floors.map((_, i) => (i < ground ? `B${ground - i}` : i === ground ? 'G' : String(i - ground + 1)));
}

function floorMenu(level: Level, id: string): MenuItem[] {
  const i = level.floors.findIndex((f) => f.id === id);
  const full = !!cannotAddFloor(level);
  return [
    // The floor's settings show in Properties only with nothing selected.
    { label: 'Rename or change height…', action: () => (store.switchFloor(id), store.clearSelection(), store.focusProperties()) },
    { label: 'Duplicate floor (copy goes on top)', disabled: full, action: () => store.duplicateFloor(id) },
    { separator: true },
    { label: 'Move up', disabled: i >= level.floors.length - 1, action: () => store.moveFloor(id, 1) },
    { label: 'Move down', disabled: i <= 0, action: () => store.moveFloor(id, -1) },
    { separator: true },
    { label: 'Delete floor', danger: true, disabled: level.floors.length <= 1, action: () => store.deleteFloor(id) },
  ];
}

/** The small-screen menu: every floor, adding floors, and the floor actions. */
function chipMenu(level: Level, currentId: string): MenuItem[] {
  const labels = floorLabels(level);
  const full = !!cannotAddFloor(level);
  return [
    ...level.floors
      .map((f, i) => ({ f, i }))
      .reverse()
      .map(({ f, i }): MenuItem => ({
        label: `${labels[i]} · ${f.name}${f.id === currentId ? ' (editing)' : ''}`,
        action: () => store.switchFloor(f.id),
      })),
    { separator: true },
    { label: '+ Add a floor above', disabled: full, action: () => store.addFloor('top') },
    { label: '+ Add a floor below', disabled: full, action: () => store.addFloor('bottom') },
    { separator: true },
    ...floorMenu(level, currentId),
  ];
}

export function FloorBar() {
  const compact = useEditor((s) => s.compact);
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const floorId = useEditor((s) => s.floorId);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const map = project?.levels.find((l) => l.id === levelId) ?? null;
  const current = map ? (map.floors.find((f) => f.id === floorId) ?? map.floors[0]) : null;

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current?.id, map?.floors.length]);

  if (!map || !current) return null;
  const labels = floorLabels(map);
  const full = cannotAddFloor(map);
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  if (compact)
    return (
      <>
        <button
          className="floor-chip"
          data-testid="floor-chip"
          aria-haspopup="menu"
          aria-label={`Floor: ${current.name}. Tap for floors.`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom + 4, id: current.id });
          }}
        >
          <span className="fb-num">{labels[map.floors.indexOf(current)]}</span>
          <ChevronDown size={13} />
        </button>
        {menu && <ContextMenu x={menu.x} y={menu.y} items={chipMenu(map, current.id)} onClose={() => setMenu(null)} />}
      </>
    );

  return (
    <>
      <div className="floor-strip" data-testid="floor-bar" aria-label="Floors">
        <span className="fs-title" aria-hidden>
          Floors
        </span>
        <button
          className="fs-add"
          disabled={!!full}
          aria-label="Add a floor on top"
          data-tip={full ?? 'Add a floor on top of the building'}
          data-tip-side="right"
          data-testid="floor-add-top"
          onClick={() => store.addFloor('top')}
        >
          <Plus size={13} />
          <span>Above</span>
        </button>
        <div className="fs-list" role="listbox" aria-label="Floors, top to bottom" ref={listRef}>
          {map.floors
            .map((f, i) => ({ f, i }))
            .reverse()
            .map(({ f, i }) => (
              <button
                key={f.id}
                role="option"
                aria-selected={f.id === current.id}
                aria-label={f.name}
                className={`fs-floor${f.id === current.id ? ' on' : ''}`}
                data-testid={`floor-${i}`}
                data-tip={`${f.name} · height ${f.elevation}${f.id === current.id ? ' (editing)' : ''}`}
                data-tip-side="right"
                onClick={() => store.switchFloor(f.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, id: f.id });
                }}
                onPointerDown={(e) => {
                  if (e.pointerType !== 'touch') return;
                  const { clientX: x, clientY: y } = e;
                  cancelPress();
                  press.current = setTimeout(() => setMenu({ x, y, id: f.id }), 500);
                }}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
              >
                <span className="fb-num">{labels[i]}</span>
              </button>
            ))}
        </div>
        <button
          className="fs-add"
          disabled={!!full}
          aria-label="Add a floor below"
          data-tip={full ?? 'Add a floor under the building (a basement)'}
          data-tip-side="right"
          data-testid="floor-add-bottom"
          onClick={() => store.addFloor('bottom')}
        >
          <Plus size={13} />
          <span>Below</span>
        </button>
        <button
          className="fs-more"
          aria-label="Floor actions"
          data-tip={`${current.name}: rename, duplicate, move or delete it`}
          data-tip-side="right"
          data-testid="floor-menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right + 4, y: r.top, id: current.id });
          }}
        >
          <Ellipsis size={15} />
        </button>
        {menu && <ContextMenu x={menu.x} y={menu.y} items={floorMenu(map, menu.id)} onClose={() => setMenu(null)} />}
      </div>
      {map.floors.length > 1 && (
        // Which floor is being edited, written over the map's corner. Clicks and drags go through it to the map.
        <div className="fs-caption" data-testid="floor-caption" aria-hidden>
          <b>{labels[map.floors.indexOf(current)]}</b> {current.name}
        </div>
      )}
    </>
  );
}
