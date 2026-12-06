/**
 * One tooltip layer for the whole app. Any element with a data-tip attribute
 * gets a styled tooltip after a short hover; data-key adds a shortcut badge
 * and data-tip-side="right" (or "left", "above") places it there instead of below.
 * data-tip-pic="tex:<id>", "sprite:<id>" or "art:<id>" adds a big picture: the
 * library's preview (a texture shows 2 × 2, so its seams show).
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getSprite, getTexture } from '../../assets/builtin';
import { store } from '../store';
import { ArtThumb } from './ArtThumb';

interface Tip {
  text: string;
  key?: string;
  left: number;
  top: number;
  side: 'below' | 'right' | 'left' | 'above';
  pic?: string;
}

/** Half the height a picture tooltip takes, to keep it on screen. */
const PIC_HALF = 118;

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let current: Element | null = null;
    const hide = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') ?? null;
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer = setTimeout(() => {
        if (!current || !document.contains(current)) return;
        const r = current.getBoundingClientRect();
        const side = (current.getAttribute('data-tip-side') as Tip['side']) || 'below';
        const pic = current.getAttribute('data-tip-pic') ?? undefined;
        const middle = r.top + r.height / 2;
        setTip({
          text: current.getAttribute('data-tip') ?? '',
          key: current.getAttribute('data-key') ?? undefined,
          side,
          pic,
          left: side === 'right' ? r.right + 8 : side === 'left' ? r.left - 8 : r.left + r.width / 2,
          top:
            side === 'right' || side === 'left'
              ? pic
                ? Math.max(PIC_HALF + 8, Math.min(window.innerHeight - PIC_HALF - 8, middle))
                : middle
              : side === 'above'
                ? r.top - 8
                : r.bottom + 8,
        });
      }, 420);
    };
    window.addEventListener('pointerover', over);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('keydown', hide);
    return () => {
      window.removeEventListener('pointerover', over);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('wheel', hide);
      window.removeEventListener('keydown', hide);
    };
  }, []);

  if (!tip || !tip.text) return null;
  return createPortal(
    <div
      className={`tooltip tooltip-${tip.side}${tip.pic ? ' tooltip-pic' : ''}`}
      style={{ left: tip.left, top: tip.top }}
      role="tooltip"
      data-testid={tip.pic ? 'tip-preview' : undefined}
    >
      {tip.pic && <TipPicture pic={tip.pic} />}
      <span>{tip.text}</span>
      {tip.key && <kbd>{tip.key}</kbd>}
    </div>,
    document.body,
  );
}

/** The big picture in a library card's tooltip. */
function TipPicture({ pic }: { pic: string }) {
  const at = pic.indexOf(':');
  const kind = pic.slice(0, at);
  const id = pic.slice(at + 1);
  if (kind === 'sprite') {
    const s = getSprite(id);
    return s ? <img className="tip-pic" src={s.url} alt="" draggable={false} /> : null;
  }
  if (kind === 'tex') {
    const t = getTexture(id);
    if (t) return <span className="tip-pic tip-tex" style={{ backgroundImage: `url(${t.url})` }} />;
    if (!store.getState().project?.assets.some((a) => a.id === id)) return null;
    return <ArtThumb id={id} size={200} tile />;
  }
  if (kind === 'art') return <ArtThumb id={id} size={200} />;
  return null;
}
