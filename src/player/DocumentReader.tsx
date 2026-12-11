/**
 * Reading a document in the game: a note, journal, letter, report, or a
 * message on a computer screen. Pages turn with the arrows; an audio log can
 * be played. The game waits while it is open.
 */
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StoryDocument } from '../project/story';
import { isPixelArt, pictureUrl, soundUrl, type GameBundle } from './bundle';
import { pressesFocused, screenKeys } from './focusKeys';
import { useScreenOwner } from './paneContext';
import { usePrefs, voiceVolume } from './prefs';
import { RichText } from './richText';

export function DocumentReader({ bundle, doc, screen, onClose }: { bundle: GameBundle; doc: StoryDocument; screen: boolean; onClose: () => void }) {
  /** Split-screen: the player whose part of the screen this is (their controller's keys only). */
  const owner = useScreenOwner();
  const prefs = usePrefs();
  const [page, setPage] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pages = doc.pages.length ? doc.pages : [{ text: '', image: null }];
  const p = pages[Math.min(page, pages.length - 1)];
  const style = screen && doc.style !== 'screen' ? 'screen' : doc.style;
  const bg = pictureUrl(bundle, doc.background);
  const img = pictureUrl(bundle, p.image);
  const audio = soundUrl(bundle, doc.audio);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const toggleAudio = () => {
    if (!audio) return;
    let a = audioRef.current;
    if (!a) {
      a = new Audio(audio);
      a.onended = () => setPlaying(false);
      audioRef.current = a;
    }
    a.volume = voiceVolume(prefs);
    if (a.paused) {
      void a.play().catch(() => setPlaying(false));
      setPlaying(true);
    } else {
      a.pause();
      setPlaying(false);
    }
  };
  useEffect(() => () => audioRef.current?.pause(), []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Taken: nothing else sees the key, the game's own handler neither (not even for Android's Back, sent at window).
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      // A focused button (a page, the recording) takes its own Enter and Space.
      if (pressesFocused(e)) return;
      if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Tab') {
        stop();
        closeRef.current();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'PageDown') {
        stop();
        setPage((n) => Math.min(pages.length - 1, n + 1));
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'PageUp') {
        stop();
        setPage((n) => Math.max(0, n - 1));
      }
    };
    return screenKeys(key, owner);
  }, [pages.length]);

  return (
    <div className="doc-wrap" data-testid="doc-reader" role="dialog" aria-label={doc.title || doc.name} onClick={onClose}>
      <div
        className={`doc-sheet doc-${style}${bg ? ' has-bg' : ''}`}
        onClick={(e) => e.stopPropagation()}
        style={bg ? { backgroundImage: `url(${bg})` } : undefined}
      >
        <button className="doc-close" aria-label="Close" data-testid="doc-close" onClick={onClose}>
          <X size={18} />
        </button>
        {page === 0 && (
          <header className="doc-head">
            {style === 'classified' && <div className="doc-stamp">CLASSIFIED</div>}
            {doc.title && (
              <h2 className="doc-title" data-testid="doc-title">
                {doc.title}
              </h2>
            )}
            {(doc.author || doc.date) && (
              <div className="doc-meta">
                {doc.author && <span>{doc.author}</span>}
                {doc.date && <span>{doc.date}</span>}
              </div>
            )}
          </header>
        )}
        {img && <img className={`doc-image${isPixelArt(bundle, p.image) ? ' pixel' : ''}`} src={img} alt="" />}
        <div data-testid="doc-page-text">
          <RichText className="doc-text" text={p.text} />
        </div>
        <footer className="doc-foot">
          {audio && (
            <button className="doc-btn" data-testid="doc-audio" onClick={toggleAudio}>
              {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'Stop the recording' : 'Play the recording'}
            </button>
          )}
          {pages.length > 1 && (
            <span className="doc-pages">
              <button className="doc-btn" aria-label="Previous page" data-testid="doc-prev" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft size={16} />
              </button>
              <span data-testid="doc-page">
                {page + 1} / {pages.length}
              </span>
              <button className="doc-btn" aria-label="Next page" data-testid="doc-next" disabled={page >= pages.length - 1} onClick={() => setPage(page + 1)}>
                <ChevronRight size={16} />
              </button>
            </span>
          )}
        </footer>
      </div>
    </div>
  );
}
