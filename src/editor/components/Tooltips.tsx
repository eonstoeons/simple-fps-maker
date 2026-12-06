/**
 * One tooltip layer for the whole app. Any element with a data-tip attribute
 * gets a styled tooltip after a short hover; data-key adds a shortcut badge
 * and data-tip-side="right" (or "left", "above") places it there instead of below.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface Tip {
  text: string;
  key?: string;
  left: number;
  top: number;
  side: 'below' | 'right' | 'left' | 'above';
}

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
        setTip({
          text: current.getAttribute('data-tip') ?? '',
          key: current.getAttribute('data-key') ?? undefined,
          side,
          left: side === 'right' ? r.right + 8 : side === 'left' ? r.left - 8 : r.left + r.width / 2,
          top: side === 'right' || side === 'left' ? r.top + r.height / 2 : side === 'above' ? r.top - 8 : r.bottom + 8,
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
    <div className={`tooltip tooltip-${tip.side}`} style={{ left: tip.left, top: tip.top }} role="tooltip">
      <span>{tip.text}</span>
      {tip.key && <kbd>{tip.key}</kbd>}
    </div>,
    document.body,
  );
}
