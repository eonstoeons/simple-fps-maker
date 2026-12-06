/**
 * The floor navigator, drawn over the map like a lift panel: the map's floors
 * from top to bottom, the one being edited lit up. Click a floor to edit it;
 * the ⋯ button (or right-click, or a long press) offers the floor actions.
 */
import { Ellipsis, Plus } from 'lucide-react';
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
    { label: 'Rename or change height…', action: () => (store.switchFloor(id), store.focusProperties()) },
    { label: 'Duplicate floor (copy goes on top)', disabled: full, action: () => store.duplicateFloor(id) },
    { separator: true },
    { label: 'Move up', disabled: i >= level.floors.length - 1, action: () => store.moveFloor(id, 1) },
    { label: 'Move down', disabled: i <= 0, action: () => store.moveFloor(id, -1) },
    { separator: true },
    { label: 'Delete floor', danger: true, disabled: level.floors.length <= 1, action: () => store.deleteFloor(id) },
  ];
}

export function FloorBar() {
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

  return (
    <div className="floor-bar" data-testid="floor-bar" aria-label="Floors">
      <button
        className="fb-add"
        disabled={!!full}
        data-tip={full ?? 'Add a floor on top of the building'}
        data-tip-side="right"
        data-testid="floor-add-top"
        onClick={() => store.addFloor('top')}
      >
        <Plus size={13} /> Floor
      </button>
      <div className="fb-list" role="listbox" aria-label="Floors, top to bottom" ref={listRef}>
        {map.floors
          .map((f, i) => ({ f, i }))
          .reverse()
          .map(({ f, i }) => (
            <button
              key={f.id}
              role="option"
              aria-selected={f.id === current.id}
              className={`fb-floor${f.id === current.id ? ' on' : ''}`}
              data-testid={`floor-${i}`}
              data-tip={`${f.name} · height ${f.elevation}`}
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
              <span className="fb-name">{f.name}</span>
            </button>
          ))}
      </div>
      <div className="fb-row">
        <button
          className="fb-add"
          disabled={!!full}
          data-tip={full ?? 'Add a floor under the building (a basement)'}
          data-tip-side="right"
          data-testid="floor-add-bottom"
          onClick={() => store.addFloor('bottom')}
        >
          <Plus size={13} /> Below
        </button>
        <button
          className="fb-more"
          aria-label="Floor actions"
          data-tip="Rename, duplicate, move or delete this floor"
          data-tip-side="right"
          data-testid="floor-menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right + 4, y: r.top, id: current.id });
          }}
        >
          <Ellipsis size={15} />
        </button>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={floorMenu(map, menu.id)} onClose={() => setMenu(null)} />}
    </div>
  );
}
