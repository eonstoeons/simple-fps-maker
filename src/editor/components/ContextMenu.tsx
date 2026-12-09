import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type MenuItem =
  | { separator: true }
  | {
      separator?: false;
      label: string;
      action?: () => unknown;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
    };

/** `bounds`: keep the menu inside this box (the 3D view's), as well as the window. Left out: the window only. */
export function ContextMenu({
  x,
  y,
  items,
  onClose,
  bounds,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
  bounds?: { left: number; top: number; right: number; bottom: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  // FXA: a menu opened by holding a finger down, moved to fit the screen, can open under that finger: lifting
  // it must not choose the item there. An item works once pressed on the menu (or from the keyboard).
  const pressed = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - r.width - 6);
    const top = Math.min(y, window.innerHeight - r.height - 6);
    setPos(
      bounds
        ? {
            left: Math.max(0, Math.max(bounds.left, Math.min(left, bounds.right - r.width - 6))),
            top: Math.max(0, Math.max(bounds.top, Math.min(top, bounds.bottom - r.height - 6))),
          }
        : { left, top },
    );
  }, [x, y]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc closes just the menu: the map selection stays.
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  // Drop separators at the ends or doubled up.
  const clean = items.filter((it, i, all) => {
    if (!it.separator) return true;
    const prev = all[i - 1];
    return i > 0 && i < all.length - 1 && prev && !prev.separator;
  });

  return createPortal(
    <div
      className="context-menu"
      ref={ref}
      style={pos}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => {
        pressed.current = true;
      }}
    >
      {clean.map((it, i) =>
        it.separator ? (
          <div key={i} className="context-sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`context-item${it.danger ? ' danger' : ''}`}
            disabled={it.disabled}
            onClick={(e) => {
              if (e.detail !== 0 && !pressed.current) return;
              onClose();
              it.action?.();
            }}
          >
            <span>{it.label}</span>
            {it.shortcut && <kbd>{it.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
