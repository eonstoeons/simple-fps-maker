/** Texture thumbnails, and a button that opens a texture grid to choose from. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { getTexture, texturesFor } from '../../assets/builtin';
import { OPEN, SKY } from '../../project/types';
import { store, useEditor } from '../store';
import { ArtThumb } from './ArtThumb';

export type TextureUse = 'wall' | 'floor' | 'ceiling' | 'door' | 'step';

export function TextureThumb({ id, size = 40 }: { id: string; size?: number }) {
  const t = getTexture(id);
  const assets = useEditor((s) => s.project?.assets);
  if (id === SKY) return <span className="tex-thumb tex-sky" style={{ width: size, height: size }} aria-label="Open sky" />;
  if (id === OPEN) return <span className="tex-thumb tex-open" style={{ width: size, height: size }} aria-label="Opening" />;
  if (!t) {
    if (assets?.some((a) => a.id === id && a.kind === 'texture'))
      return (
        <span className="tex-thumb" style={{ width: size, height: size }}>
          <ArtThumb id={id} size={size} />
        </span>
      );
    return <span className="tex-thumb tex-missing" style={{ width: size, height: size }} aria-label="Missing texture" />;
  }
  return <img className="tex-thumb" src={t.url} width={size} height={size} alt="" draggable={false} />;
}

export function textureName(id: string | null): string {
  if (id === null) return 'Mixed';
  return getTexture(id)?.name ?? store.getState().project?.assets.find((a) => a.id === id)?.name ?? `Missing: ${id}`;
}

/** The open project's own textures (pixel art), as picker items. */
export function useProjectTextures(category?: 'wall' | 'floor' | 'ceiling'): TextureItem[] {
  const assets = useEditor((s) => s.project?.assets);
  return (assets ?? []).filter((a) => a.kind === 'texture' && (!category || (a.category ?? 'wall') === category)).map((a) => ({ id: a.id, name: a.name }));
}

export interface TextureItem {
  id: string;
  name: string;
  packs?: string[];
  tags?: string[];
}

export function TexturePicker({
  value,
  use,
  onChange,
  testId,
  compact,
}: {
  value: string | null;
  use: TextureUse;
  onChange: (id: string) => void;
  testId?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const mine = useProjectTextures();
  return (
    <>
      <button
        type="button"
        ref={btn}
        className={`tex-picker${compact ? ' compact' : ''}`}
        data-testid={testId}
        data-tip={compact ? textureName(value) : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {value === null ? <span className="tex-thumb tex-mixed" style={{ width: 28, height: 28 }} /> : <TextureThumb id={value} size={28} />}
        {!compact && <span className="tex-picker-name">{textureName(value)}</span>}
        <ChevronDown size={14} className="tex-picker-caret" />
      </button>
      {open && btn.current && (
        <TextureGridPopover
          anchor={btn.current}
          items={texturesFor(use)}
          mine={mine}
          value={value}
          onPick={(id) => {
            setOpen(false);
            onChange(id);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function TextureGridPopover({
  anchor,
  items,
  mine,
  value,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  items: TextureItem[];
  mine: TextureItem[];
  value: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const el = ref.current!.getBoundingClientRect();
    let left = a.left;
    let top = a.bottom + 4;
    if (left + el.width > window.innerWidth - 8) left = window.innerWidth - el.width - 8;
    if (top + el.height > window.innerHeight - 8) top = Math.max(8, a.top - el.height - 4);
    setPos({ left, top });
  }, [anchor]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc closes just the pop-up: the map selection stays.
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div className="tex-popover" ref={ref} style={pos} role="listbox">
      {[...items, ...mine].map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="option"
          aria-selected={t.id === value}
          className={`tex-option${t.id === value ? ' on' : ''}${i === items.length ? ' first-mine' : ''}`}
          onClick={() => onPick(t.id)}
          data-testid={`tex-option-${t.id}`}
          data-tip={i >= items.length ? 'One of your own textures' : undefined}
        >
          <TextureThumb id={t.id} size={52} />
          <span>{t.name}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
