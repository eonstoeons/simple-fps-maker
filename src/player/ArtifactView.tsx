/** Looking at an artifact up close: its picture, name and text, and taking it (or leaving it). */
import { Hand, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { BUILTIN_SPRITES } from '../assets/builtin';
import type { ArtifactInfo } from '../project/story';
import { isPixelArt, pictureUrl, type GameBundle } from './bundle';
import { pressesFocused, screenKeys } from './focusKeys';
import { useScreenOwner } from './paneContext';
import { RichText } from './richText';

export function ArtifactView({ bundle, info, onTake, onClose }: { bundle: GameBundle; info: ArtifactInfo; onTake: () => void; onClose: () => void }) {
  /** Split-screen: the player whose part of the screen this is (their controller's keys only). */
  const owner = useScreenOwner();
  const own = pictureUrl(bundle, info.image) ?? pictureUrl(bundle, info.art);
  const builtin = own ? null : (BUILTIN_SPRITES.find((s) => s.id === info.art)?.url ?? null);
  const pixel = own ? isPixelArt(bundle, info.image ?? info.art) : true;
  const ref = useRef({ onTake, onClose, collect: info.collect });
  ref.current = { onTake, onClose, collect: info.collect };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // A focused button (Take, Leave) takes its own Enter and Space.
      if (pressesFocused(e)) return;
      // Taken: nothing else sees the key, the game's own handler neither (not even for Android's Back, sent at window).
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        ref.current.onClose();
      } else if (e.code === 'KeyE' || e.code === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (ref.current.collect) ref.current.onTake();
        else ref.current.onClose();
      }
    };
    return screenKeys(key, owner);
  }, []);
  return (
    <div className="artifact-wrap" data-testid="artifact-view" role="dialog" aria-label={info.name} onClick={onClose}>
      <div className="artifact-card" onClick={(e) => e.stopPropagation()}>
        <button className="doc-close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <div className="artifact-pic">{(own ?? builtin) && <img className={pixel ? 'pixel' : ''} src={(own ?? builtin)!} alt="" />}</div>
        <h2 className="artifact-name" data-testid="artifact-name">
          {info.name}
        </h2>
        {info.text && <p className="artifact-text">{info.text}</p>}
        {info.detail && <RichText className="artifact-detail" text={info.detail} />}
        <div className="artifact-actions">
          {info.collect && (
            <button className="btn btn-primary" data-testid="artifact-take" onClick={onTake}>
              <Hand size={15} /> Take it
            </button>
          )}
          <button className="btn" data-testid="artifact-leave" onClick={onClose}>
            {info.collect ? 'Leave it' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
